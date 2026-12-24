package openai

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/relayconvert"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
)

func OaiResponsesHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	defer service.CloseResponseBodyGracefully(resp)

	// read response body
	var responsesResponse dto.OpenAIResponsesResponse
	responseBody, err := service.ReadResponseBody(c, resp)
	if err != nil {
		return nil, types.NewOpenAIError(err, types.ErrorCodeReadResponseBodyFailed, http.StatusInternalServerError)
	}
	err = common.Unmarshal(responseBody, &responsesResponse)
	if err != nil {
		return nil, types.NewOpenAIError(err, types.ErrorCodeBadResponseBody, http.StatusInternalServerError)
	}
	if oaiError := responsesResponse.GetOpenAIError(); oaiError != nil && oaiError.Type != "" {
		return nil, types.WithOpenAIError(*oaiError, resp.StatusCode)
	}
	if info != nil {
		if tier := strings.TrimSpace(responsesResponse.ServiceTier); tier != "" {
			info.ActualServiceTier = tier
		}
	}

	// 写入新的 response body
	service.IOCopyRawBytesGracefully(c, resp, responseBody)

	// compute usage
	usage := relayconvert.UsageFromResponsesUsage(responsesResponse.Usage)
	for i := range responsesResponse.Output {
		if responsesResponse.Output[i].Type == dto.ResponsesOutputTypeImageGenerationCall && !responsesImageCallsBillable(responsesResponse.Status) {
			continue
		}
		info.CountResponsesToolCall(&responsesResponse.Output[i])
	}
	return usage, nil
}

// ResponsesStreamEventTracker inspects OpenAI Responses streaming events (used by
// both HTTP/SSE OaiResponsesStreamHandler and Responses over WebSocket) without
// mutating or stripping the raw event payload.
type ResponsesStreamEventTracker struct {
	info                *relaycommon.RelayInfo
	usage               *dto.Usage
	responseTextBuilder strings.Builder
	toolOutputs         []dto.ResponsesOutput
	seenToolIDs         map[string]bool
	imageCallsBillable  bool
	terminalOutputSeen  bool
	usageSeen           bool
	responseID          string
	responseModel       string
}

func NewResponsesStreamEventTracker(info *relaycommon.RelayInfo) *ResponsesStreamEventTracker {
	return &ResponsesStreamEventTracker{
		info:               info,
		usage:              &dto.Usage{},
		seenToolIDs:        make(map[string]bool),
		imageCallsBillable: true,
	}
}

type ResponsesTrackedEvent struct {
	Event           dto.ResponsesStreamResponse
	IsTerminal      bool
	IsCompleted     bool
	IsError         bool
	ResponseID      string
	CompletedStatus string
}

func (t *ResponsesStreamEventTracker) ProcessEvent(c *gin.Context, data string) (ResponsesTrackedEvent, error) {
	var streamResponse dto.ResponsesStreamResponse
	if err := common.UnmarshalJsonStr(data, &streamResponse); err != nil {
		return ResponsesTrackedEvent{}, err
	}
	result := ResponsesTrackedEvent{
		Event: streamResponse,
	}
	if t.info != nil {
		t.info.SetFirstResponseTime()
	}
	if streamResponse.Response != nil {
		if id := strings.TrimSpace(streamResponse.Response.ID); id != "" {
			t.responseID = id
			result.ResponseID = id
		}
		if modelName := strings.TrimSpace(streamResponse.Response.Model); modelName != "" {
			t.responseModel = modelName
			if c != nil {
				common.SetContextKey(c, constant.ContextKeyResponseModelName, modelName)
			}
		}
		if t.info != nil {
			if tier := strings.TrimSpace(streamResponse.Response.ServiceTier); tier != "" {
				t.info.ActualServiceTier = tier
			}
		}
	}

	switch streamResponse.Type {
	case "response.completed", "response.done", "response.failed", "response.incomplete", "response.cancelled", "response.canceled":
		result.IsTerminal = true
		if streamResponse.Response != nil {
			if streamResponse.Response.Usage != nil {
				t.usage = relayconvert.UsageFromResponsesUsage(streamResponse.Response.Usage)
				t.usageSeen = true
			}
			t.imageCallsBillable = responsesImageCallsBillable(streamResponse.Response.Status)
			// 完整终态优先，避免 item.done 与终态重复收费；保留每张图片的实际质量。
			if streamResponse.Response.Output != nil {
				t.toolOutputs = streamResponse.Response.Output
				t.terminalOutputSeen = true
			}
			var status string
			if common.Unmarshal(streamResponse.Response.Status, &status) == nil {
				result.CompletedStatus = status
				if (streamResponse.Type == "response.completed" || streamResponse.Type == "response.done") && status == "completed" {
					result.IsCompleted = true
				}
			}
		}
		if streamResponse.Type != "response.completed" && streamResponse.Type != "response.done" {
			t.imageCallsBillable = false
		}
	case "error":
		result.IsTerminal = true
		result.IsError = true
		t.imageCallsBillable = false
	case "response.output_text.delta":
		t.responseTextBuilder.WriteString(streamResponse.Delta)
	case dto.ResponsesOutputTypeItemDone:
		if streamResponse.Item != nil && !t.terminalOutputSeen {
			item := streamResponse.Item
			key := item.ID
			if key == "" && streamResponse.OutputIndex != nil {
				key = fmt.Sprintf("index:%d", *streamResponse.OutputIndex)
			}
			if key != "" && t.seenToolIDs[key] {
				break
			}
			if key != "" {
				t.seenToolIDs[key] = true
			}
			t.toolOutputs = append(t.toolOutputs, *item)
		}
	}
	return result, nil
}

func (t *ResponsesStreamEventTracker) ResponseID() string {
	return t.responseID
}

func (t *ResponsesStreamEventTracker) HasOutputOrUsage() bool {
	return t.usageSeen || t.usage.CompletionTokens > 0 || t.responseTextBuilder.Len() > 0 || len(t.toolOutputs) > 0
}

func (t *ResponsesStreamEventTracker) FinalizeUsage() *dto.Usage {
	if !t.usageSeen && t.usage.CompletionTokens == 0 {
		tempStr := t.responseTextBuilder.String()
		if len(tempStr) > 0 && t.info != nil {
			t.usage.CompletionTokens = service.CountTextToken(tempStr, t.info.UpstreamModelName)
		}
	}
	if !t.usageSeen && t.usage.PromptTokens == 0 && t.usage.CompletionTokens != 0 && t.info != nil {
		t.usage.PromptTokens = t.info.GetEstimatePromptTokens()
	}
	t.usage.TotalTokens = t.usage.PromptTokens + t.usage.CompletionTokens
	if t.info != nil {
		for i := range t.toolOutputs {
			if t.toolOutputs[i].Type == dto.ResponsesOutputTypeImageGenerationCall && !t.imageCallsBillable {
				continue
			}
			t.info.CountResponsesToolCall(&t.toolOutputs[i])
		}
	}
	return t.usage
}

func OaiResponsesStreamHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	if resp == nil || resp.Body == nil {
		logger.LogError(c, "invalid response or response body")
		return nil, types.NewError(fmt.Errorf("invalid response"), types.ErrorCodeBadResponse)
	}

	defer service.CloseResponseBodyGracefully(resp)

	tracker := NewResponsesStreamEventTracker(info)

	helper.StreamScannerHandler(c, resp, info, func(data string, sr *helper.StreamResult) {
		tracked, err := tracker.ProcessEvent(c, data)
		if err != nil {
			logger.LogError(c, "failed to unmarshal stream response: "+err.Error())
			sr.Error(err)
			return
		}
		if err := helper.ResponseChunkData(c, tracked.Event, data); err != nil {
			sr.Stop(err)
			return
		}
		if tracked.IsCompleted {
			sr.Done()
		}
	})

	return tracker.FinalizeUsage(), nil
}

func responsesImageCallsBillable(status []byte) bool {
	var value string
	_ = common.Unmarshal(status, &value)
	switch value {
	case "failed", "incomplete", "cancelled", "canceled":
		return false
	default:
		return true
	}
}
