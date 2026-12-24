package operation_setting

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResponsesWSSettingDefaultsAndValidation(t *testing.T) {
	cfg := GetResponsesWSSetting()
	assert.True(t, cfg.Enabled)
	assert.Equal(t, DefaultResponsesWSMaxConcurrentTurns, cfg.MaxConcurrentTurnsPerConn)
	assert.Equal(t, int64(DefaultResponsesWSMaxFrameBytes), cfg.MaxFrameBytes)
	assert.Equal(t, DefaultResponsesWSReadTimeoutSec, cfg.ReadTimeoutSeconds)
	assert.Equal(t, DefaultResponsesWSIdleTimeoutSec, cfg.IdleTimeoutSeconds)
	assert.Equal(t, DefaultResponsesWSMaxConnDurationSec, cfg.MaxConnDurationSeconds)
	assert.Equal(t, DefaultResponsesWSPingIntervalSec, cfg.PingIntervalSeconds)
	assert.Equal(t, DefaultResponsesWSPongTimeoutSec, cfg.PongTimeoutSeconds)
	assert.Equal(t, DefaultResponsesWSMaxConnsPerUser, cfg.MaxConnsPerUser)
	assert.Equal(t, DefaultResponsesWSUpstreamDialSec, cfg.UpstreamDialTimeoutSeconds)

	require.NoError(t, ValidateResponsesWSSettingOption("responses_ws_setting.enabled", "true"))
	require.NoError(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_concurrent_turns_per_conn", "1"))
	require.NoError(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_frame_bytes", "4194304"))
	require.NoError(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_conns_per_user", "10"))

	require.Error(t, ValidateResponsesWSSettingOption("responses_ws_setting.enabled", "not-bool"))
	require.Error(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_concurrent_turns_per_conn", "0"))
	require.Error(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_frame_bytes", "100"))
	require.Error(t, ValidateResponsesWSSettingOption("responses_ws_setting.max_conns_per_user", "0"))
	require.Error(t, ValidateResponsesWSSettingOption("responses_ws_setting.unknown_key", "1"))
}
