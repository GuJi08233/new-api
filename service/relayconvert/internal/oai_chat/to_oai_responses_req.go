package oaichat

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/samber/lo"
)

func normalizeChatImageURLToString(v any) any {
	switch vv := v.(type) {
	case string:
		return vv
	case map[string]any:
		if url := common.Interface2String(vv["url"]); url != "" {
			return url
		}
		return v
	case dto.MessageImageUrl:
		if vv.Url != "" {
			return vv.Url
		}
		return v
	case *dto.MessageImageUrl:
		if vv != nil && vv.Url != "" {
			return vv.Url
		}
		return v
	default:
		return v
	}
}

func convertChatResponseFormatToResponsesText(reqFormat *dto.ResponseFormat) json.RawMessage {
	if reqFormat == nil || strings.TrimSpace(reqFormat.Type) == "" {
		return nil
	}

	format := map[string]any{
		"type": reqFormat.Type,
	}

	if reqFormat.Type == "json_schema" && len(reqFormat.JsonSchema) > 0 {
		var chatSchema map[string]any
		if err := common.Unmarshal(reqFormat.JsonSchema, &chatSchema); err == nil {
			for key, value := range chatSchema {
				if key == "type" {
					continue
				}
				format[key] = value
			}

			if nested, ok := format["json_schema"].(map[string]any); ok {
				for key, value := range nested {
					if _, exists := format[key]; !exists {
						format[key] = value
					}
				}
				delete(format, "json_schema")
			}
		} else {
			format["json_schema"] = reqFormat.JsonSchema
		}
	}

	textRaw, _ := common.Marshal(map[string]any{
		"format": format,
	})
	return textRaw
}

func ChatCompletionsRequestToResponsesRequest(req *dto.GeneralOpenAIRequest) (*dto.OpenAIResponsesRequest, error) {
	if req == nil {
		return nil, errors.New("request is nil")
	}
	if req.Model == "" {
		return nil, errors.New("model is required")
	}
	if lo.FromPtrOr(req.N, 1) > 1 {
		return nil, fmt.Errorf("n>1 is not supported in responses compatibility mode")
	}

	var instructionsParts []string
	inputItems := make([]map[string]any, 0, len(req.Messages))

	for _, msg := range req.Messages {
		role := strings.TrimSpace(msg.Role)
		if role == "" {
			continue
		}

		if role == "tool" || role == "function" {
			callID := strings.TrimSpace(msg.ToolCallId)

			var output any
			if msg.Content == nil {
				output = ""
			} else if msg.IsStringContent() {
				output = msg.StringContent()
			} else {
				parts, err := chatContentToResponses(msg.Content, "tool")
				if err != nil {
					return nil, fmt.Errorf("convert tool output: %w", err)
				}
				output = parts
			}

			if callID == "" {
				inputItems = append(inputItems, map[string]any{
					"role":    "user",
					"content": fmt.Sprintf("[tool_output_missing_call_id] %v", output),
				})
				continue
			}

			inputItems = append(inputItems, map[string]any{
				"type":    "function_call_output",
				"call_id": callID,
				"output":  output,
			})
			continue
		}

		// Prefer mapping system/developer messages into `instructions`.
		if role == "system" || role == "developer" {
			if msg.Content == nil {
				continue
			}
			if msg.IsStringContent() {
				if s := strings.TrimSpace(msg.StringContent()); s != "" {
					instructionsParts = append(instructionsParts, s)
				}
				continue
			}
			parts := msg.ParseContent()
			var sb strings.Builder
			for _, part := range parts {
				if part.Type == dto.ContentTypeText && strings.TrimSpace(part.Text) != "" {
					if sb.Len() > 0 {
						sb.WriteString("\n")
					}
					sb.WriteString(part.Text)
				}
			}
			if s := strings.TrimSpace(sb.String()); s != "" {
				instructionsParts = append(instructionsParts, s)
			}
			continue
		}
		if role == "assistant" && msg.GetReasoningContent() != "" {
			inputItems = append(inputItems, map[string]any{
				"id":      "rs_" + common.GetUUID(),
				"type":    "reasoning",
				"summary": []any{},
				"content": []map[string]any{
					{"type": "reasoning_text", "text": msg.GetReasoningContent()},
				},
			})
		}

		item := map[string]any{
			"role": role,
		}

		if msg.Content == nil {
			item["content"] = ""
			inputItems = append(inputItems, item)

			if role == "assistant" {
				for _, tc := range msg.ParseToolCalls() {
					if strings.TrimSpace(tc.ID) == "" {
						continue
					}
					if tc.Type != "" && tc.Type != "function" {
						continue
					}
					name := strings.TrimSpace(tc.Function.Name)
					if name == "" {
						continue
					}
					inputItems = append(inputItems, map[string]any{
						"type":      "function_call",
						"call_id":   tc.ID,
						"name":      name,
						"arguments": tc.Function.Arguments,
					})
				}
			}
			continue
		}

		if msg.IsStringContent() {
			item["content"] = msg.StringContent()
			inputItems = append(inputItems, item)

			if role == "assistant" {
				for _, tc := range msg.ParseToolCalls() {
					if strings.TrimSpace(tc.ID) == "" {
						continue
					}
					if tc.Type != "" && tc.Type != "function" {
						continue
					}
					name := strings.TrimSpace(tc.Function.Name)
					if name == "" {
						continue
					}
					inputItems = append(inputItems, map[string]any{
						"type":      "function_call",
						"call_id":   tc.ID,
						"name":      name,
						"arguments": tc.Function.Arguments,
					})
				}
			}
			continue
		}

		contentParts, err := chatContentToResponses(msg.Content, role)
		if err != nil {
			return nil, err
		}
		item["content"] = contentParts
		inputItems = append(inputItems, item)

		if role == "assistant" {
			for _, tc := range msg.ParseToolCalls() {
				if strings.TrimSpace(tc.ID) == "" {
					continue
				}
				if tc.Type != "" && tc.Type != "function" {
					continue
				}
				name := strings.TrimSpace(tc.Function.Name)
				if name == "" {
					continue
				}
				inputItems = append(inputItems, map[string]any{
					"type":      "function_call",
					"call_id":   tc.ID,
					"name":      name,
					"arguments": tc.Function.Arguments,
				})
			}
		}
	}

	inputRaw, err := common.Marshal(inputItems)
	if err != nil {
		return nil, err
	}

	var instructionsRaw json.RawMessage
	if len(instructionsParts) > 0 {
		instructions := strings.Join(instructionsParts, "\n\n")
		instructionsRaw, _ = common.Marshal(instructions)
	}

	var toolsRaw json.RawMessage
	if req.Tools != nil {
		tools := make([]map[string]any, 0, len(req.Tools))
		for _, tool := range req.Tools {
			switch tool.Type {
			case "function":
				function := map[string]any{
					"type":        "function",
					"name":        tool.Function.Name,
					"description": tool.Function.Description,
					"parameters":  tool.Function.Parameters,
				}
				if tool.Function.Strict != nil {
					function["strict"] = *tool.Function.Strict
				}
				tools = append(tools, function)
			default:
				// Preserve non-function hosted tools (e.g. clock) and their extra fields cleanly.
				b, err := common.Marshal(tool)
				if err != nil {
					return nil, fmt.Errorf("marshal tool %q: %w", tool.Type, err)
				}
				var m map[string]any
				if err := common.Unmarshal(b, &m); err != nil {
					return nil, fmt.Errorf("unmarshal tool %q: %w", tool.Type, err)
				}
				if len(m) == 0 {
					m = map[string]any{"type": tool.Type}
				}
				tools = append(tools, m)
			}
		}
		toolsRaw, err = common.Marshal(tools)
		if err != nil {
			return nil, fmt.Errorf("marshal tools: %w", err)
		}
	}

	var toolChoiceRaw json.RawMessage
	if req.ToolChoice != nil {
		switch v := req.ToolChoice.(type) {
		case string:
			toolChoiceRaw, _ = common.Marshal(v)
		default:
			var m map[string]any
			if b, err := common.Marshal(v); err == nil {
				_ = common.Unmarshal(b, &m)
			}
			if m == nil {
				toolChoiceRaw, _ = common.Marshal(v)
			} else if t, _ := m["type"].(string); t == "function" {
				// Chat: {"type":"function","function":{"name":"..."}}
				// Responses: {"type":"function","name":"..."}
				if name, ok := m["name"].(string); ok && name != "" {
					toolChoiceRaw, _ = common.Marshal(map[string]any{
						"type": "function",
						"name": name,
					})
				} else if fn, ok := m["function"].(map[string]any); ok {
					if name, ok := fn["name"].(string); ok && name != "" {
						toolChoiceRaw, _ = common.Marshal(map[string]any{
							"type": "function",
							"name": name,
						})
					} else {
						toolChoiceRaw, _ = common.Marshal(v)
					}
				} else {
					toolChoiceRaw, _ = common.Marshal(v)
				}
			} else {
				toolChoiceRaw, _ = common.Marshal(v)
			}
		}
	}

	var parallelToolCallsRaw json.RawMessage
	if req.ParallelTooCalls != nil {
		parallelToolCallsRaw, _ = common.Marshal(*req.ParallelTooCalls)
	}

	textRaw := convertChatResponseFormatToResponsesText(req.ResponseFormat)

	maxOutputTokens := req.MaxTokens
	if req.MaxCompletionTokens != nil {
		maxOutputTokens = req.MaxCompletionTokens
	}

	var topP *float64
	if req.TopP != nil {
		topP = common.GetPointer(lo.FromPtr(req.TopP))
	}

	out := &dto.OpenAIResponsesRequest{
		Model:             req.Model,
		Input:             inputRaw,
		Instructions:      instructionsRaw,
		Stream:            req.Stream,
		Temperature:       req.Temperature,
		Text:              textRaw,
		ToolChoice:        toolChoiceRaw,
		Tools:             toolsRaw,
		TopP:              topP,
		User:              req.User,
		ParallelToolCalls: parallelToolCallsRaw,
		Store:             req.Store,
		Metadata:          req.Metadata,
		FrequencyPenalty:  req.FrequencyPenalty,
		PresencePenalty:   req.PresencePenalty,
		EnableThinking:    req.EnableThinking,
		ThinkingBudget:    req.ThinkingBudget,
	}
	if req.PromptCacheKey != "" {
		out.PromptCacheKey, err = common.Marshal(req.PromptCacheKey)
		if err != nil {
			return nil, fmt.Errorf("marshal prompt_cache_key: %w", err)
		}
	}
	if maxOutputTokens != nil {
		out.MaxOutputTokens = lo.ToPtr(*maxOutputTokens)
	}

	if len(req.ServiceTier) > 0 && common.GetJsonType(req.ServiceTier) != "null" {
		var serviceTier string
		if err := common.Unmarshal(req.ServiceTier, &serviceTier); err != nil {
			return nil, fmt.Errorf("invalid service_tier: %w", err)
		}
		out.ServiceTier = strings.TrimSpace(serviceTier)
	}

	if len(req.Reasoning) > 0 && common.GetJsonType(req.Reasoning) != "null" {
		var reasoningObj dto.Reasoning
		if err := common.Unmarshal(req.Reasoning, &reasoningObj); err != nil {
			return nil, fmt.Errorf("invalid reasoning: %w", err)
		}
		if !reasoningObj.HasPersistent() && strings.TrimSpace(reasoningObj.Effort) == "" && strings.TrimSpace(req.ReasoningEffort) != "" {
			reasoningObj.Effort = strings.TrimSpace(req.ReasoningEffort)
		}
		out.Reasoning = &reasoningObj
	} else if effort := strings.TrimSpace(req.ReasoningEffort); effort != "" {
		out.Reasoning = &dto.Reasoning{
			Effort: effort,
		}
		if !strings.EqualFold(effort, "none") {
			out.Reasoning.Summary = "detailed"
		}
	}

	return out, nil
}

func chatContentToResponses(value any, role string) ([]map[string]any, error) {
	data, err := common.Marshal(value)
	if err != nil {
		return nil, fmt.Errorf("encode Chat content: %w", err)
	}
	var parts []dto.MediaContent
	if err := common.Unmarshal(data, &parts); err != nil {
		return nil, fmt.Errorf("invalid Chat content: %w", err)
	}
	content := make([]map[string]any, 0, len(parts))
	for _, part := range parts {
		switch part.Type {
		case dto.ContentTypeText:
			textType := "input_text"
			if role == "assistant" {
				textType = "output_text"
			}
			content = append(content, map[string]any{"type": textType, "text": part.Text})
		case dto.ContentTypeImageURL:
			image := map[string]any{"type": "input_image", "image_url": normalizeChatImageURLToString(part.ImageUrl)}
			if media := part.GetImageMedia(); media != nil && media.Detail != "" {
				image["detail"] = media.Detail
			}
			content = append(content, image)
		case dto.ContentTypeFile:
			data, err := common.Marshal(part.File)
			if err != nil {
				return nil, fmt.Errorf("encode input file: %w", err)
			}
			var fields map[string]json.RawMessage
			if err := common.Unmarshal(data, &fields); err != nil {
				return nil, fmt.Errorf("invalid input file: %w", err)
			}
			file := map[string]any{"type": "input_file"}
			for _, name := range []string{"file_id", "file_data", "file_url", "filename"} {
				if value, ok := fields[name]; ok {
					file[name] = value
				}
			}
			content = append(content, file)
		case dto.ContentTypeInputAudio:
			content = append(content, map[string]any{"type": "input_audio", "input_audio": part.InputAudio})
		case dto.ContentTypeVideoUrl:
			content = append(content, map[string]any{"type": "input_video", "video_url": part.VideoUrl})
		default:
			return nil, fmt.Errorf("unsupported Chat content type %q for Responses", part.Type)
		}
	}
	return content, nil
}
