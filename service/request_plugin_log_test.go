package service

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateTextOtherInfoAttachesRequestPluginLogs(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	startTime := time.Unix(100, 0)
	relayInfo := &relaycommon.RelayInfo{
		StartTime:         startTime,
		FirstResponseTime: startTime.Add(time.Millisecond),
		ChannelMeta:       &relaycommon.ChannelMeta{},
		RequestPluginRecord: []relaycommon.RequestPluginRecord{
			{
				Plugin: "liyw0205_history_guard",
				Name:   map[string]string{"en": "History Guard"},
				Stage:  "outbound",
				Findings: []relaycommon.RequestPluginFinding{
					{Rule: "history.turns_removed", Count: 84},
				},
			},
		},
		RequestPluginSteps: []relaycommon.RequestPluginStep{
			{
				Instance:   "rp_hg",
				Name:       "HG Default",
				Plugin:     "liyw0205_history_guard",
				Version:    "0.2.0",
				Stage:      "outbound",
				Action:     "continue",
				Effects:    1,
				DurationMS: 5,
			},
		},
	}

	other := GenerateTextOtherInfo(ctx, relayInfo, 1, 1, 1, 0, 0, 0, 1)
	require.NotNil(t, other)

	pub, ok := other["request_plugins"].([]relaycommon.RequestPluginRecord)
	require.True(t, ok)
	require.Len(t, pub, 1)
	assert.Equal(t, "liyw0205_history_guard", pub[0].Plugin)
	require.Len(t, pub[0].Findings, 1)
	assert.Equal(t, "history.turns_removed", pub[0].Findings[0].Rule)

	adminInfo, ok := other["admin_info"].(map[string]interface{})
	require.True(t, ok)
	steps, ok := adminInfo["request_plugins"].([]relaycommon.RequestPluginStep)
	require.True(t, ok)
	require.Len(t, steps, 1)
	assert.Equal(t, "rp_hg", steps[0].Instance)
	assert.Equal(t, "continue", steps[0].Action)
}

func TestCapRequestPluginRecordEnforcesEntryAndByteBounds(t *testing.T) {
	records := make([]relaycommon.RequestPluginRecord, 0, 40)
	for i := 0; i < 40; i++ {
		records = append(records, relaycommon.RequestPluginRecord{
			Plugin: fmt.Sprintf("plugin_%02d", i),
			Name:   map[string]string{"en": fmt.Sprintf("Plugin %d", i)},
			Stage:  "outbound",
			Findings: []relaycommon.RequestPluginFinding{
				{Rule: "rule.hit", Count: i + 1},
			},
		})
	}
	capped := relaycommon.CapRequestPluginRecord(records)
	require.NotEmpty(t, capped)
	assert.LessOrEqual(t, len(capped), 33) // at most 32 entries + 1 truncated marker
	assert.Equal(t, 8, capped[len(capped)-1].Truncated)

	encoded, err := common.Marshal(capped)
	require.NoError(t, err)
	assert.LessOrEqual(t, len(encoded), 8<<10)
}
