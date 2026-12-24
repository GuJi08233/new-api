package oaichat

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	relaymedia "github.com/QuantumNous/new-api/service/relayconvert/internal/media"
	sharedclaude "github.com/QuantumNous/new-api/service/relayconvert/internal/shared/claude"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/reasoning"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const (
	webSearchMaxUsesLow    = 1
	webSearchMaxUsesMedium = 5
	webSearchMaxUsesHigh   = 10
)

type openRouterRequestReasoning struct {
	Enabled   bool   `json:"enabled"`
	Effort    string `json:"effort,omitempty"`
	MaxTokens int    `json:"max_tokens,omitempty"`
	Exclude   bool   `json:"exclude,omitempty"`
}

func OpenAIChatRequestToClaudeMessages(c *gin.Context, textRequest dto.GeneralOpenAIRequest) (*dto.ClaudeRequest, error) {
	claudeTools := make([]any, 0, len(textRequest.Tools))

	for _, tool := range textRequest.Tools {
		toolType := strings.TrimSpace(tool.Type)
		if toolType != "" && toolType != "function" {
			return nil, fmt.Errorf("Claude Messages API does not support non-function tool type %q", toolType)
		}
		if params, ok := tool.Function.Parameters.(map[string]any); ok || toolType == "function" {
			claudeTool := dto.Tool{
				Name:        tool.Function.Name,
				Description: tool.Function.Description,
			}
			claudeTool.InputSchema = make(map[string]interface{})
			for key, value := range params {
				claudeTool.InputSchema[key] = value
			}
			if claudeTool.InputSchema["type"] == nil {
				claudeTool.InputSchema["type"] = "object"
			}
			if claudeTool.InputSchema["properties"] == nil {
				claudeTool.InputSchema["properties"] = map[string]any{}
			}
			claudeTools = append(claudeTools, &claudeTool)
		}
	}

	if textRequest.WebSearchOptions != nil {
		webSearchTool := dto.ClaudeWebSearchTool{
			Type: "web_search_20250305",
			Name: "web_search",
		}

		if textRequest.WebSearchOptions.UserLocation != nil {
			anthropicUserLocation := &dto.ClaudeWebSearchUserLocation{
				Type: "approximate",
			}

			var userLocationMap map[string]interface{}
			if err := common.Unmarshal(textRequest.WebSearchOptions.UserLocation, &userLocationMap); err == nil {
				if approximateData, ok := userLocationMap["approximate"].(map[string]interface{}); ok {
					if timezone, ok := approximateData["timezone"].(string); ok && timezone != "" {
						anthropicUserLocation.Timezone = timezone
					}
					if country, ok := approximateData["country"].(string); ok && country != "" {
						anthropicUserLocation.Country = country
					}
					if region, ok := approximateData["region"].(string); ok && region != "" {
						anthropicUserLocation.Region = region
					}
					if city, ok := approximateData["city"].(string); ok && city != "" {
						anthropicUserLocation.City = city
					}
				}
			}

			webSearchTool.UserLocation = anthropicUserLocation
		}

		switch textRequest.WebSearchOptions.SearchContextSize {
		case "low":
			webSearchTool.MaxUses = webSearchMaxUsesLow
		case "medium":
			webSearchTool.MaxUses = webSearchMaxUsesMedium
		case "high":
			webSearchTool.MaxUses = webSearchMaxUsesHigh
		}

		claudeTools = append(claudeTools, &webSearchTool)
	}

	claudeRequest := dto.ClaudeRequest{
		Model:         textRequest.Model,
		StopSequences: nil,
		Temperature:   textRequest.Temperature,
	}
	if len(claudeTools) > 0 {
		claudeRequest.Tools = claudeTools
	}
	if maxTokens := textRequest.GetMaxTokens(); maxTokens > 0 {
		claudeRequest.MaxTokens = common.GetPointer(maxTokens)
	}
	if textRequest.TopP != nil {
		claudeRequest.TopP = common.GetPointer(*textRequest.TopP)
	}
	if textRequest.TopK != nil {
		claudeRequest.TopK = common.GetPointer(*textRequest.TopK)
	}
	if textRequest.IsStream(nil) {
		claudeRequest.Stream = common.GetPointer(true)
	}

	if textRequest.ToolChoice != nil || textRequest.ParallelTooCalls != nil {
		claudeToolChoice := sharedclaude.MapOpenAIToolChoice(textRequest.ToolChoice, textRequest.ParallelTooCalls)
		if claudeToolChoice != nil {
			claudeRequest.ToolChoice = claudeToolChoice
		}
	}

	if claudeRequest.MaxTokens == nil || *claudeRequest.MaxTokens == 0 {
		defaultMaxTokens := uint(model_setting.GetClaudeSettings().GetDefaultMaxTokens(textRequest.Model))
		claudeRequest.MaxTokens = &defaultMaxTokens
	}

	if baseModel, effortLevel, ok := reasoning.TrimEffortSuffix(textRequest.Model); ok && effortLevel != "" &&
		(strings.HasPrefix(textRequest.Model, "claude-opus-4-6") ||
			strings.HasPrefix(textRequest.Model, "claude-opus-4-7") ||
			strings.HasPrefix(textRequest.Model, "claude-opus-4-8")) {
		claudeRequest.Model = baseModel
		claudeRequest.Thinking = &dto.Thinking{
			Type: "adaptive",
		}
		claudeRequest.OutputConfig = mergeChatToClaudeOutputConfigEffort(claudeRequest.OutputConfig, effortLevel)
		if strings.HasPrefix(baseModel, "claude-opus-4-7") ||
			strings.HasPrefix(baseModel, "claude-opus-4-8") {
			claudeRequest.Thinking.Display = "summarized"
			claudeRequest.Temperature = nil
			claudeRequest.TopP = nil
			claudeRequest.TopK = nil
		} else {
			claudeRequest.TopP = nil
			claudeRequest.Temperature = common.GetPointer[float64](1.0)
		}
	} else if model_setting.GetClaudeSettings().ThinkingAdapterEnabled &&
		strings.HasSuffix(textRequest.Model, "-thinking") {

		trimmedModel := strings.TrimSuffix(textRequest.Model, "-thinking")
		if strings.HasPrefix(trimmedModel, "claude-opus-4-7") ||
			strings.HasPrefix(trimmedModel, "claude-opus-4-8") {
			claudeRequest.Thinking = &dto.Thinking{Type: "adaptive", Display: "summarized"}
			claudeRequest.OutputConfig = mergeChatToClaudeOutputConfigEffort(claudeRequest.OutputConfig, "high")
			claudeRequest.Temperature = nil
			claudeRequest.TopP = nil
			claudeRequest.TopK = nil
		} else {
			if claudeRequest.MaxTokens == nil || *claudeRequest.MaxTokens < 1280 {
				claudeRequest.MaxTokens = common.GetPointer[uint](1280)
			}

			claudeRequest.Thinking = &dto.Thinking{
				Type:         "enabled",
				BudgetTokens: common.GetPointer[int](int(float64(*claudeRequest.MaxTokens) * model_setting.GetClaudeSettings().ThinkingAdapterBudgetTokensPercentage)),
			}
			claudeRequest.TopP = nil
			claudeRequest.Temperature = common.GetPointer[float64](1.0)
		}
		if !model_setting.ShouldPreserveThinkingSuffix(textRequest.Model) {
			claudeRequest.Model = trimmedModel
		}
	}

	if err := applyChatReasoningToClaude(&textRequest, &claudeRequest); err != nil {
		return nil, err
	}
	if err := applyChatServiceTierToClaude(textRequest.ServiceTier, &claudeRequest); err != nil {
		return nil, err
	}

	if textRequest.Stop != nil {
		switch stop := textRequest.Stop.(type) {
		case string:
			claudeRequest.StopSequences = []string{stop}
		case []interface{}:
			stopSequences := make([]string, 0)
			for _, item := range stop {
				stopSequences = append(stopSequences, item.(string))
			}
			claudeRequest.StopSequences = stopSequences
		}
	}

	formatMessages := make([]dto.Message, 0)
	lastMessage := dto.Message{
		Role: "tool",
	}
	lastMessageHasPlaceholder := false
	for i, message := range textRequest.Messages {
		if message.Role == "" {
			textRequest.Messages[i].Role = "user"
		}
		fmtMessage := dto.Message{
			Role:    message.Role,
			Content: message.Content,
		}
		if message.Role == "tool" {
			fmtMessage.ToolCallId = message.ToolCallId
		}
		if message.Role == "assistant" && message.ToolCalls != nil {
			fmtMessage.ToolCalls = message.ToolCalls
		}
		if lastMessage.Role == message.Role && lastMessage.Role != "tool" {
			if lastMessage.IsStringContent() && message.IsStringContent() {
				previousCalls := lastMessage.ParseToolCalls()
				currentCalls := fmtMessage.ParseToolCalls()
				if len(previousCalls) > 0 || len(currentCalls) > 0 {
					texts := make([]string, 0, 2)
					if text := lastMessage.StringContent(); text != "" && !(lastMessageHasPlaceholder && len(previousCalls) > 0) {
						texts = append(texts, text)
					}
					if text := message.StringContent(); text != "" {
						texts = append(texts, text)
					}
					fmtMessage.SetStringContent(strings.Join(texts, " "))
					fmtMessage.SetToolCalls(append(previousCalls, currentCalls...))
				} else {
					fmtMessage.SetStringContent(strings.Trim(fmt.Sprintf("%s %s", lastMessage.StringContent(), message.StringContent()), "\""))
				}
				formatMessages = formatMessages[:len(formatMessages)-1]
			}
		}
		hasPlaceholder := fmtMessage.Content == nil || (fmtMessage.IsStringContent() && fmtMessage.StringContent() == "")
		if hasPlaceholder {
			fmtMessage.SetStringContent("...")
		}
		formatMessages = append(formatMessages, fmtMessage)
		lastMessage = fmtMessage
		lastMessageHasPlaceholder = hasPlaceholder
	}

	claudeMessages := make([]dto.ClaudeMessage, 0)
	isFirstMessage := true
	var systemMessages []dto.ClaudeMediaMessage

	for _, message := range formatMessages {
		if message.Role == "system" {
			if message.IsStringContent() {
				if text := message.StringContent(); text != "" {
					systemMessages = append(systemMessages, dto.ClaudeMediaMessage{
						Type: "text",
						Text: common.GetPointer[string](text),
					})
				}
			} else {
				for _, ctx := range message.ParseContent() {
					if ctx.Type == "text" && ctx.Text != "" {
						systemMessages = append(systemMessages, dto.ClaudeMediaMessage{
							Type: "text",
							Text: common.GetPointer[string](ctx.Text),
						})
					}
				}
			}
			continue
		}

		if isFirstMessage {
			isFirstMessage = false
			if message.Role != "user" {
				claudeMessage := dto.ClaudeMessage{
					Role: "user",
					Content: []dto.ClaudeMediaMessage{
						{
							Type: "text",
							Text: common.GetPointer[string]("..."),
						},
					},
				}
				claudeMessages = append(claudeMessages, claudeMessage)
			}
		}

		claudeMessage := dto.ClaudeMessage{
			Role: message.Role,
		}
		if message.Role == "tool" {
			if len(claudeMessages) > 0 && claudeMessages[len(claudeMessages)-1].Role == "user" {
				lastClaudeMessage := claudeMessages[len(claudeMessages)-1]
				if content, ok := lastClaudeMessage.Content.(string); ok {
					lastClaudeMessage.Content = []dto.ClaudeMediaMessage{
						{
							Type: "text",
							Text: common.GetPointer[string](content),
						},
					}
				}
				lastClaudeMessage.Content = append(lastClaudeMessage.Content.([]dto.ClaudeMediaMessage), dto.ClaudeMediaMessage{
					Type:      "tool_result",
					ToolUseId: message.ToolCallId,
					Content:   message.Content,
				})
				claudeMessages[len(claudeMessages)-1] = lastClaudeMessage
				continue
			}

			claudeMessage.Role = "user"
			claudeMessage.Content = []dto.ClaudeMediaMessage{
				{
					Type:      "tool_result",
					ToolUseId: message.ToolCallId,
					Content:   message.Content,
				},
			}
		} else if message.IsStringContent() && message.ToolCalls == nil {
			text := message.StringContent()
			if text == "" {
				text = "..."
			}
			claudeMessage.Content = text
		} else {
			claudeMediaMessages := make([]dto.ClaudeMediaMessage, 0)
			for _, mediaMessage := range message.ParseContent() {
				switch mediaMessage.Type {
				case "text":
					if mediaMessage.Text != "" {
						claudeMediaMessages = append(claudeMediaMessages, dto.ClaudeMediaMessage{
							Type: "text",
							Text: common.GetPointer[string](mediaMessage.Text),
						})
					}
				default:
					source := mediaMessage.ToFileSource()
					if source == nil {
						continue
					}
					base64Data, mimeType, err := relaymedia.ResolveBase64Data(c, source, "formatting image for Claude")
					if err != nil {
						return nil, fmt.Errorf("get file data failed: %s", err.Error())
					}
					claudeMediaMessage := dto.ClaudeMediaMessage{
						Source: &dto.ClaudeMessageSource{
							Type: "base64",
						},
					}
					if strings.HasPrefix(mimeType, "application/pdf") {
						claudeMediaMessage.Type = "document"
					} else {
						claudeMediaMessage.Type = "image"
					}

					claudeMediaMessage.Source.MediaType = mimeType
					claudeMediaMessage.Source.Data = base64Data
					claudeMediaMessages = append(claudeMediaMessages, claudeMediaMessage)
					continue
				}
			}

			if message.ToolCalls != nil {
				for _, toolCall := range message.ParseToolCalls() {
					inputObj := make(map[string]any)
					if args := toolCall.Function.Arguments; args != "" {
						if err := common.Unmarshal([]byte(args), &inputObj); err != nil {
							common.SysLog("tool call function arguments is not a map[string]any: " + fmt.Sprintf("%v", toolCall.Function.Arguments))
						}
					}
					claudeMediaMessages = append(claudeMediaMessages, dto.ClaudeMediaMessage{
						Type:  "tool_use",
						Id:    toolCall.ID,
						Name:  toolCall.Function.Name,
						Input: inputObj,
					})
				}
			}
			claudeMessage.Content = claudeMediaMessages
		}
		claudeMessages = append(claudeMessages, claudeMessage)
	}

	if len(systemMessages) > 0 {
		claudeRequest.System = systemMessages
	}

	claudeRequest.Prompt = ""
	claudeRequest.Messages = claudeMessages
	return &claudeRequest, nil
}

func isChatClaudeAdaptiveModel(model string) bool {
	lower := strings.ToLower(strings.TrimSpace(model))
	return strings.Contains(lower, "opus-4-6") ||
		strings.Contains(lower, "opus-4-7") ||
		strings.Contains(lower, "opus-4-8") ||
		strings.Contains(lower, "sonnet-4-6")
}

func mergeChatToClaudeOutputConfigEffort(existing json.RawMessage, effort string) json.RawMessage {
	base := []byte("{}")
	if gjson.ValidBytes(existing) && gjson.ParseBytes(existing).IsObject() {
		base = existing
	}
	updated, err := sjson.SetBytes(base, "effort", effort)
	if err != nil {
		return existing
	}
	return json.RawMessage(updated)
}

func applyChatReasoningToClaude(textRequest *dto.GeneralOpenAIRequest, claudeRequest *dto.ClaudeRequest) error {
	effort := strings.ToLower(strings.TrimSpace(textRequest.ReasoningEffort))
	var summary string
	var explicitBudget int

	if len(textRequest.Reasoning) > 0 && common.GetJsonType(textRequest.Reasoning) != "null" {
		var dtoReasoning dto.Reasoning
		if err := common.Unmarshal(textRequest.Reasoning, &dtoReasoning); err != nil {
			return err
		}
		if dtoReasoning.HasPersistent() || dtoReasoning.HasExperimental() {
			return errors.New("Claude Messages API does not support reasoning.experimental / persistent")
		}
		if dtoReasoning.HasMode() {
			return errors.New("Claude Messages API does not support reasoning.mode")
		}
		if e := strings.ToLower(strings.TrimSpace(dtoReasoning.Effort)); e != "" {
			effort = e
		}
		summary = strings.ToLower(strings.TrimSpace(dtoReasoning.EffectiveSummary()))

		var reasoningConfig openRouterRequestReasoning
		if err := common.Unmarshal(textRequest.Reasoning, &reasoningConfig); err != nil {
			return err
		}
		explicitBudget = reasoningConfig.MaxTokens
	}

	if explicitBudget > 0 {
		claudeRequest.Thinking = &dto.Thinking{
			Type:         "enabled",
			BudgetTokens: &explicitBudget,
		}
	} else {
		switch effort {
		case "":
		case "none":
			claudeRequest.Thinking = &dto.Thinking{
				Type: "disabled",
			}
		case "minimal", "low", "medium", "high", "xhigh", "max":
			if isChatClaudeAdaptiveModel(claudeRequest.Model) {
				claudeRequest.Thinking = &dto.Thinking{
					Type: "adaptive",
				}
				mappedEffort := effort
				if mappedEffort == "minimal" {
					mappedEffort = "low"
				}
				claudeRequest.OutputConfig = mergeChatToClaudeOutputConfigEffort(claudeRequest.OutputConfig, mappedEffort)
			} else {
				budgets := map[string]int{
					"minimal": 1024,
					"low":     1280,
					"medium":  2048,
					"high":    4096,
					"xhigh":   8192,
					"max":     16384,
				}
				budget := budgets[effort]
				if claudeRequest.MaxTokens != nil && *claudeRequest.MaxTokens > 1024 && budget >= int(*claudeRequest.MaxTokens) {
					budget = int(*claudeRequest.MaxTokens) - 1
				}
				claudeRequest.Thinking = &dto.Thinking{
					Type:         "enabled",
					BudgetTokens: common.GetPointer(budget),
				}
			}
		}
	}

	if summary != "" && claudeRequest.Thinking != nil && claudeRequest.Thinking.Type != "disabled" {
		if summary == "none" {
			claudeRequest.Thinking.Display = "omitted"
		} else {
			claudeRequest.Thinking.Display = "summarized"
		}
	}
	return nil
}

func applyChatServiceTierToClaude(raw json.RawMessage, claudeRequest *dto.ClaudeRequest) error {
	if len(raw) == 0 || common.GetJsonType(raw) == "null" {
		return nil
	}
	var tier string
	if err := common.Unmarshal(raw, &tier); err != nil {
		return fmt.Errorf("invalid service_tier: %w", err)
	}
	tier = strings.ToLower(strings.TrimSpace(tier))
	switch tier {
	case "":
		return nil
	case "priority", "fast":
		claudeRequest.Speed = json.RawMessage(`"fast"`)
		return nil
	case "default":
		claudeRequest.Speed = json.RawMessage(`"standard"`)
		return nil
	case "auto":
		claudeRequest.ServiceTier = "auto"
		return nil
	default:
		return fmt.Errorf("Claude Messages API does not support OpenAI service_tier %q", tier)
	}
}
