package dto

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestGeneralOpenAIRequestPreserveExplicitZeroValues(t *testing.T) {
	raw := []byte(`{
		"model":"gpt-4.1",
		"stream":false,
		"max_tokens":0,
		"max_completion_tokens":0,
		"top_p":0,
		"top_k":0,
		"n":0,
		"frequency_penalty":0,
		"presence_penalty":0,
		"seed":0,
		"logprobs":false,
		"top_logprobs":0,
		"dimensions":0,
		"return_images":false,
		"return_related_questions":false
	}`)

	var req GeneralOpenAIRequest
	err := common.Unmarshal(raw, &req)
	require.NoError(t, err)

	encoded, err := common.Marshal(req)
	require.NoError(t, err)

	require.True(t, gjson.GetBytes(encoded, "stream").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_completion_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_p").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_k").Exists())
	require.True(t, gjson.GetBytes(encoded, "n").Exists())
	require.True(t, gjson.GetBytes(encoded, "frequency_penalty").Exists())
	require.True(t, gjson.GetBytes(encoded, "presence_penalty").Exists())
	require.True(t, gjson.GetBytes(encoded, "seed").Exists())
	require.True(t, gjson.GetBytes(encoded, "logprobs").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_logprobs").Exists())
	require.True(t, gjson.GetBytes(encoded, "dimensions").Exists())
	require.True(t, gjson.GetBytes(encoded, "return_images").Exists())
	require.True(t, gjson.GetBytes(encoded, "return_related_questions").Exists())
}

func TestOpenAIResponsesRequestPreserveExplicitZeroValues(t *testing.T) {
	raw := []byte(`{
		"model":"gpt-4.1",
		"max_output_tokens":0,
		"max_tool_calls":0,
		"stream":false,
		"top_p":0
	}`)

	var req OpenAIResponsesRequest
	err := common.Unmarshal(raw, &req)
	require.NoError(t, err)

	encoded, err := common.Marshal(req)
	require.NoError(t, err)

	require.True(t, gjson.GetBytes(encoded, "max_output_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_tool_calls").Exists())
	require.True(t, gjson.GetBytes(encoded, "stream").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_p").Exists())
}

func TestGeneralOpenAIRequestGetSystemRoleName(t *testing.T) {
	tests := []struct {
		name  string
		model string
		want  string
	}{
		{name: "o1 uses developer", model: "o1", want: "developer"},
		{name: "o3 family uses developer", model: "o3-mini-high", want: "developer"},
		{name: "o4 family uses developer", model: "o4-mini", want: "developer"},
		{name: "o1 mini stays system", model: "o1-mini", want: "system"},
		{name: "o1 preview stays system", model: "o1-preview", want: "system"},
		{name: "gpt 5 uses developer", model: "gpt-5", want: "developer"},
		{name: "omni is not o series", model: "omni-moderation-latest", want: "system"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := GeneralOpenAIRequest{Model: tt.model}

			require.Equal(t, tt.want, req.GetSystemRoleName())
		})
	}
}

func TestMessageImageUrlOmitsInternalMimeTypeInJSON(t *testing.T) {
	encoded, err := common.Marshal(MessageImageUrl{
		Url:      "data:image/png;base64,abc",
		Detail:   "high",
		MimeType: "image/png",
	})
	require.NoError(t, err)
	require.JSONEq(t, `{"url":"data:image/png;base64,abc","detail":"high"}`, string(encoded))

	encodedMinimal, err := common.Marshal(MessageImageUrl{
		Url: "https://example.test/a.png",
	})
	require.NoError(t, err)
	require.JSONEq(t, `{"url":"https://example.test/a.png"}`, string(encodedMinimal))
}

func TestStreamOptionsAndGeminiThinkingPreserveExplicitZeroValues(t *testing.T) {
	var streamOpts StreamOptions
	require.NoError(t, common.Unmarshal([]byte(`{"include_usage":false,"include_obfuscation":false}`), &streamOpts))
	encodedOpts, err := common.Marshal(streamOpts)
	require.NoError(t, err)
	require.True(t, gjson.GetBytes(encodedOpts, "include_usage").Exists())
	require.False(t, gjson.GetBytes(encodedOpts, "include_usage").Bool())
	require.True(t, gjson.GetBytes(encodedOpts, "include_obfuscation").Exists())
	require.False(t, gjson.GetBytes(encodedOpts, "include_obfuscation").Bool())

	var thinking GeminiThinkingConfig
	require.NoError(t, common.Unmarshal([]byte(`{"include_thoughts":false,"thinking_budget":0}`), &thinking))
	encodedThinking, err := common.Marshal(thinking)
	require.NoError(t, err)
	require.True(t, gjson.GetBytes(encodedThinking, "includeThoughts").Exists())
	require.False(t, gjson.GetBytes(encodedThinking, "includeThoughts").Bool())
	require.True(t, gjson.GetBytes(encodedThinking, "thinkingBudget").Exists())
	require.EqualValues(t, 0, gjson.GetBytes(encodedThinking, "thinkingBudget").Int())
}

