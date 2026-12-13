package middleware

import (
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// handleVirtualRequestCapture intercepts requests matching an active virtual
// recording model, stores the raw client request (scrubbed of credentials),
// and responds locally with a valid protocol-shaped 200 mock response without
// hitting any upstream channel or deducting quota.
func handleVirtualRequestCapture(c *gin.Context, modelName string) bool {
	if c == nil || c.Request == nil || !service.MatchVirtualRequestCapture(c.GetInt("id"), modelName) {
		return false
	}

	defer common.CleanupBodyStorage(c)

	bodySample, bodySize, truncated := readVirtualCaptureBody(c)
	clientPath := ""
	if c.Request.URL != nil {
		clientPath = c.Request.URL.RequestURI()
	}

	saved, recorded := service.RecordVirtualRequestCapture(service.CapturedChannelRequest{
		RequestID:          c.GetString(common.RequestIdKey),
		Method:             c.Request.Method,
		ClientPath:         clientPath,
		UpstreamURL:        "(virtual-capture-mock)",
		OriginModel:        modelName,
		UpstreamModel:      modelName,
		PassThroughBody:    true,
		PassThroughHeaders: true,
		ClientHeaders:      service.CloneHTTPHeaderMap(c.Request.Header),
		UpstreamHeaders:    map[string][]string{},
		RequestBody:        string(bodySample),
		RequestBodySize:    bodySize,
		RequestBodyTrunc:   truncated,
		UpstreamStatus:     http.StatusOK,
	})
	if !recorded {
		return false
	}

	writeVirtualCaptureMockResponse(c, modelName, saved, bodySample)
	c.Abort()
	return true
}

func readVirtualCaptureBody(c *gin.Context) ([]byte, int64, bool) {
	if storageRaw, exists := c.Get(common.KeyBodyStorage); exists && storageRaw != nil {
		if storage, ok := storageRaw.(common.BodyStorage); ok {
			reader, err := storage.NewReader()
			if err == nil {
				defer reader.Close()
				totalSize := storage.Size()
				data, readErr := io.ReadAll(io.LimitReader(reader, service.ChannelCaptureMaxBodyBytes+1))
				if readErr == nil {
					truncated := int64(len(data)) > service.ChannelCaptureMaxBodyBytes
					if truncated {
						data = data[:service.ChannelCaptureMaxBodyBytes]
					}
					if totalSize < int64(len(data)) {
						totalSize = int64(len(data))
					}
					return data, totalSize, truncated
				}
			}
		}
	}
	if cached, exists := c.Get(common.KeyRequestBody); exists && cached != nil {
		if raw, ok := cached.([]byte); ok {
			totalSize := int64(len(raw))
			if totalSize > service.ChannelCaptureMaxBodyBytes {
				return slices.Clone(raw[:service.ChannelCaptureMaxBodyBytes]), totalSize, true
			}
			return slices.Clone(raw), totalSize, false
		}
	}
	return nil, 0, false
}

func writeVirtualCaptureMockResponse(c *gin.Context, modelName string, saved service.CapturedChannelRequest, rawBody []byte) {
	path := ""
	if c.Request != nil && c.Request.URL != nil {
		path = strings.ToLower(c.Request.URL.Path)
	}
	shortID := saved.ID
	if len(shortID) > 12 {
		shortID = shortID[:12]
	}
	replyText := fmt.Sprintf("[new-api request captured] id=%s model=%s headers=%d body=%dB", shortID, modelName, len(saved.ClientHeaders), saved.RequestBodySize)
	now := time.Now().Unix()

	if strings.HasSuffix(path, "/count_tokens") || strings.HasSuffix(path, "/input_tokens") {
		c.JSON(http.StatusOK, gin.H{"input_tokens": 1})
		return
	}

	isStream := false
	if strings.Contains(path, "/models/") && (strings.Contains(path, ":streamgeneratecontent") || strings.EqualFold(c.Query("alt"), "sse")) {
		isStream = true
	} else if len(rawBody) > 0 && gjson.ValidBytes(rawBody) {
		isStream = gjson.GetBytes(rawBody, "stream").Bool()
	}

	switch {
	case strings.Contains(path, "/messages"):
		writeAnthropicMockResponse(c, shortID, modelName, replyText, isStream)
	case strings.Contains(path, "/responses"):
		writeResponsesMockResponse(c, shortID, modelName, replyText, now, isStream)
	case strings.Contains(path, "/models/"):
		writeGeminiMockResponse(c, modelName, replyText, isStream)
	default:
		writeOpenAIChatMockResponse(c, shortID, modelName, replyText, now, isStream)
	}
}

func writeSSEEvent(c *gin.Context, eventName string, payload any) {
	raw, err := common.Marshal(payload)
	if err != nil {
		return
	}
	if eventName != "" {
		_, _ = fmt.Fprintf(c.Writer, "event: %s\n", eventName)
	}
	_, _ = fmt.Fprintf(c.Writer, "data: %s\n\n", raw)
}

func startSSEResponse(c *gin.Context) {
	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Status(http.StatusOK)
}

func writeAnthropicMockResponse(c *gin.Context, shortID, modelName, replyText string, isStream bool) {
	msgID := "msg_capture_" + shortID
	if !isStream {
		c.JSON(http.StatusOK, map[string]any{
			"id":            msgID,
			"type":          "message",
			"role":          "assistant",
			"model":         modelName,
			"content":       []map[string]any{{"type": "text", "text": replyText}},
			"stop_reason":   "end_turn",
			"stop_sequence": nil,
			"usage":         map[string]any{"input_tokens": 1, "output_tokens": 1},
		})
		return
	}
	startSSEResponse(c)
	writeSSEEvent(c, "message_start", map[string]any{
		"type": "message_start",
		"message": map[string]any{
			"id":            msgID,
			"type":          "message",
			"role":          "assistant",
			"model":         modelName,
			"content":       []any{},
			"stop_reason":   nil,
			"stop_sequence": nil,
			"usage":         map[string]any{"input_tokens": 1, "output_tokens": 0},
		},
	})
	writeSSEEvent(c, "content_block_start", map[string]any{
		"type":          "content_block_start",
		"index":         0,
		"content_block": map[string]any{"type": "text", "text": ""},
	})
	writeSSEEvent(c, "content_block_delta", map[string]any{
		"type":  "content_block_delta",
		"index": 0,
		"delta": map[string]any{"type": "text_delta", "text": replyText},
	})
	writeSSEEvent(c, "content_block_stop", map[string]any{
		"type":  "content_block_stop",
		"index": 0,
	})
	writeSSEEvent(c, "message_delta", map[string]any{
		"type":  "message_delta",
		"delta": map[string]any{"stop_reason": "end_turn", "stop_sequence": nil},
		"usage": map[string]any{"output_tokens": 1},
	})
	writeSSEEvent(c, "message_stop", map[string]any{"type": "message_stop"})
	c.Writer.Flush()
}

func writeResponsesMockResponse(c *gin.Context, shortID, modelName, replyText string, now int64, isStream bool) {
	respID := "resp_capture_" + shortID
	itemID := "msg_capture_" + shortID
	completed := map[string]any{
		"id":         respID,
		"object":     "response",
		"created_at": now,
		"status":     "completed",
		"model":      modelName,
		"output": []map[string]any{
			{
				"id":     itemID,
				"type":   "message",
				"status": "completed",
				"role":   "assistant",
				"content": []map[string]any{
					{
						"type":        "output_text",
						"text":        replyText,
						"annotations": []any{},
					},
				},
			},
		},
		"usage": map[string]any{
			"input_tokens":  1,
			"output_tokens": 1,
			"total_tokens":  2,
		},
	}
	if !isStream {
		c.JSON(http.StatusOK, completed)
		return
	}
	startSSEResponse(c)
	writeSSEEvent(c, "response.created", map[string]any{
		"type": "response.created",
		"response": map[string]any{
			"id":         respID,
			"object":     "response",
			"created_at": now,
			"status":     "in_progress",
			"model":      modelName,
			"output":     []any{},
		},
	})
	writeSSEEvent(c, "response.output_item.added", map[string]any{
		"type":         "response.output_item.added",
		"output_index": 0,
		"item": map[string]any{
			"id":      itemID,
			"type":    "message",
			"status":  "in_progress",
			"role":    "assistant",
			"content": []any{},
		},
	})
	writeSSEEvent(c, "response.content_part.added", map[string]any{
		"type":          "response.content_part.added",
		"item_id":       itemID,
		"output_index":  0,
		"content_index": 0,
		"part":          map[string]any{"type": "output_text", "text": "", "annotations": []any{}},
	})
	writeSSEEvent(c, "response.output_text.delta", map[string]any{
		"type":          "response.output_text.delta",
		"item_id":       itemID,
		"output_index":  0,
		"content_index": 0,
		"delta":         replyText,
	})
	writeSSEEvent(c, "response.output_text.done", map[string]any{
		"type":          "response.output_text.done",
		"item_id":       itemID,
		"output_index":  0,
		"content_index": 0,
		"text":          replyText,
	})
	writeSSEEvent(c, "response.content_part.done", map[string]any{
		"type":          "response.content_part.done",
		"item_id":       itemID,
		"output_index":  0,
		"content_index": 0,
		"part":          map[string]any{"type": "output_text", "text": replyText, "annotations": []any{}},
	})
	writeSSEEvent(c, "response.output_item.done", map[string]any{
		"type":         "response.output_item.done",
		"output_index": 0,
		"item":         completed["output"].([]map[string]any)[0],
	})
	writeSSEEvent(c, "response.completed", map[string]any{
		"type":     "response.completed",
		"response": completed,
	})
	c.Writer.Flush()
}

func writeGeminiMockResponse(c *gin.Context, modelName, replyText string, isStream bool) {
	payload := map[string]any{
		"candidates": []map[string]any{
			{
				"content": map[string]any{
					"role":  "model",
					"parts": []map[string]any{{"text": replyText}},
				},
				"finishReason": "STOP",
				"index":        0,
			},
		},
		"usageMetadata": map[string]any{
			"promptTokenCount":     1,
			"candidatesTokenCount": 1,
			"totalTokenCount":      2,
		},
		"modelVersion": modelName,
	}
	if !isStream {
		c.JSON(http.StatusOK, payload)
		return
	}
	startSSEResponse(c)
	writeSSEEvent(c, "", payload)
	c.Writer.Flush()
}

func writeOpenAIChatMockResponse(c *gin.Context, shortID, modelName, replyText string, now int64, isStream bool) {
	chatID := "chatcmpl-capture-" + shortID
	if !isStream {
		c.JSON(http.StatusOK, map[string]any{
			"id":      chatID,
			"object":  "chat.completion",
			"created": now,
			"model":   modelName,
			"choices": []map[string]any{
				{
					"index":         0,
					"message":       map[string]any{"role": "assistant", "content": replyText},
					"finish_reason": "stop",
				},
			},
			"usage": map[string]any{
				"prompt_tokens":     1,
				"completion_tokens": 1,
				"total_tokens":      2,
			},
		})
		return
	}
	startSSEResponse(c)
	writeSSEEvent(c, "", map[string]any{
		"id":      chatID,
		"object":  "chat.completion.chunk",
		"created": now,
		"model":   modelName,
		"choices": []map[string]any{
			{
				"index":         0,
				"delta":         map[string]any{"role": "assistant", "content": replyText},
				"finish_reason": nil,
			},
		},
	})
	writeSSEEvent(c, "", map[string]any{
		"id":      chatID,
		"object":  "chat.completion.chunk",
		"created": now,
		"model":   modelName,
		"choices": []map[string]any{
			{
				"index":         0,
				"delta":         map[string]any{},
				"finish_reason": "stop",
			},
		},
		"usage": map[string]any{
			"prompt_tokens":     1,
			"completion_tokens": 1,
			"total_tokens":      2,
		},
	})
	_, _ = fmt.Fprint(c.Writer, "data: [DONE]\n\n")
	c.Writer.Flush()
}
