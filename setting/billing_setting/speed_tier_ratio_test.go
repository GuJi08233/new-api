package billing_setting

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSpeedTierRatioValidationAndLookup(t *testing.T) {
	require.NoError(t, ValidateSpeedTierRatioMapJSONString(""))
	require.NoError(t, ValidateSpeedTierRatioMapJSONString("{}"))
	require.NoError(t, ValidateSpeedTierRatioMapJSONString(`{"openai:priority":2,"claude:fast":6,"openai:flex":0.5}`))

	require.Error(t, ValidateSpeedTierRatioMapJSONString(`{"openai:priority":0}`))
	require.Error(t, ValidateSpeedTierRatioMapJSONString(`{"openai:priority":-1}`))
	require.Error(t, ValidateSpeedTierRatioMapJSONString(`{"openai:priority":1001}`))
	require.Error(t, ValidateSpeedTierRatioMapJSONString(`{"":2}`))
	require.Error(t, ValidateSpeedTierRatioMapJSONString(`not-json`))

	// Default empty config produces 1.0x (no change to existing billing).
	cleanupEmpty := SetSpeedTierRatioForTest(nil)
	ratio, key, ok := ResolveSpeedTierRatio("openai", "gpt-5", "priority")
	assert.False(t, ok)
	assert.Equal(t, 1.0, ratio)
	assert.Equal(t, "", key)
	cleanupEmpty()

	// Specificity precedence: provider:model:tier > provider:tier > tier.
	cleanup := SetSpeedTierRatioForTest(map[string]float64{
		"fast":                       3.0,
		"openai:fast":                2.0,
		"openai:gpt-6.3-astra:fast":  2.5,
		"claude:fast":                6.0,
		"openai:priority":            2.0,
		"openai:ultrafast":           4.0,
		"openai:flex":                0.5,
	})
	defer cleanup()

	ratio, key, ok = ResolveSpeedTierRatio("openai", "gpt-6.3-astra", "fast")
	require.True(t, ok)
	assert.Equal(t, 2.5, ratio)
	assert.Equal(t, "openai:gpt-6.3-astra:fast", key)

	ratio, key, ok = ResolveSpeedTierRatio("openai", "gpt-5.4", "fast")
	require.True(t, ok)
	assert.Equal(t, 2.0, ratio)
	assert.Equal(t, "openai:fast", key)

	ratio, key, ok = ResolveSpeedTierRatio("claude", "claude-opus-4-6", "fast")
	require.True(t, ok)
	assert.Equal(t, 6.0, ratio)
	assert.Equal(t, "claude:fast", key)

	ratio, key, ok = ResolveSpeedTierRatio("other", "m", "fast")
	require.True(t, ok)
	assert.Equal(t, 3.0, ratio)
	assert.Equal(t, "fast", key)

	ratio, key, ok = ResolveSpeedTierRatio("openai", "gpt-5.4", "default")
	assert.False(t, ok)
	assert.Equal(t, 1.0, ratio)
	assert.Equal(t, "", key)
}
