package controller

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestRequestPluginErrorsNeverRetryOrPenalizeChannel(t *testing.T) {
	gin.SetMode(gin.TestMode)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)

	rejectErr := types.NewErrorWithStatusCode(
		errors.New("rejected (code: history.final_turns_exceeded)"),
		types.ErrorCodeRequestRejected,
		http.StatusBadRequest,
		types.ErrOptionWithSkipRetry(),
	)
	failErr := types.NewErrorWithStatusCode(
		errors.New("plugin failed"),
		types.ErrorCodeRequestPluginFailed,
		http.StatusInternalServerError,
		types.ErrOptionWithSkipRetry(),
	)
	// Even without SkipRetry option set, isRequestPluginError must still block retry.
	failErrNoSkip := types.NewErrorWithStatusCode(
		errors.New("plugin failed"),
		types.ErrorCodeRequestPluginFailed,
		http.StatusInternalServerError,
	)

	setting := dto.ChannelSettings{RetryStatusCodes: "400,500"}
	assert.True(t, isRequestPluginError(rejectErr))
	assert.True(t, isRequestPluginError(failErr))
	assert.False(t, shouldRetry(c, rejectErr, 3))
	assert.False(t, shouldRetry(c, failErr, 3))
	assert.False(t, shouldRetry(c, failErrNoSkip, 3))
	assert.False(t, shouldRetryWithChannelSetting(c, rejectErr, 3, setting))
	assert.False(t, shouldRetryWithChannelSetting(c, failErr, 3, setting))
	assert.False(t, shouldRetryWithChannelSetting(c, failErrNoSkip, 3, setting))
}

func TestProcessChannelErrorWithInfoAttachesRequestPluginLogsAndSkipsAutoBan(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Log{}, &model.User{}, &model.Channel{}))
	require.NoError(t, db.Create(&model.Channel{Id: 42, Name: "ch-test", Type: constant.ChannelTypeOpenAI, Status: common.ChannelStatusEnabled}).Error)

	prevDB, prevLogDB := model.DB, model.LOG_DB
	prevRedis := common.RedisEnabled
	prevErrorLog := constant.ErrorLogEnabled
	prevAutoDisable := common.AutomaticDisableChannelEnabled
	model.DB, model.LOG_DB = db, db
	common.RedisEnabled = false
	constant.ErrorLogEnabled = true
	common.AutomaticDisableChannelEnabled = true
	t.Cleanup(func() {
		model.DB, model.LOG_DB = prevDB, prevLogDB
		common.RedisEnabled = prevRedis
		constant.ErrorLogEnabled = prevErrorLog
		common.AutomaticDisableChannelEnabled = prevAutoDisable
	})

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	c.Set("id", 7)
	c.Set("token_id", 9)
	c.Set("token_name", "tok")
	c.Set("original_model", "gpt-5")
	c.Set("channel_id", 42)
	c.Set("channel_name", "ch-test")
	c.Set("channel_type", constant.ChannelTypeOpenAI)
	common.SetContextKey(c, constant.ContextKeyUsingGroup, "default")
	common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{
		AutoDisableStatusCodes: "400,500",
	})

	relayInfo := &relaycommon.RelayInfo{
		RequestPluginRecord: []relaycommon.RequestPluginRecord{
			{
				Plugin:   "liyw0205_history_guard",
				Name:     map[string]string{"en": "History Guard"},
				Stage:    "egress",
				Rejected: &relaycommon.RequestPluginRejected{Code: "history.final_turns_exceeded"},
			},
		},
		RequestPluginSteps: []relaycommon.RequestPluginStep{
			{
				Instance: "rp_hg",
				Name:     "HG",
				Plugin:   "liyw0205_history_guard",
				Stage:    "egress",
				Action:   "reject",
			},
		},
	}

	rejectErr := types.NewErrorWithStatusCode(
		errors.New("History Guard rejected (code: history.final_turns_exceeded)"),
		types.ErrorCodeRequestRejected,
		http.StatusBadRequest,
		types.ErrOptionWithSkipRetry(),
	)

	// AutoBan is true AND AutoDisableStatusCodes includes 400, yet DisableChannel must NOT run
	// (model.DB is nil so DisableChannel would fail/panic if called).
	processChannelErrorWithInfo(c, *types.NewChannelError(42, constant.ChannelTypeOpenAI, "ch-test", false, "sk-k", true), rejectErr, relayInfo)

	var logs []model.Log
	require.NoError(t, db.Find(&logs).Error)
	require.Len(t, logs, 1)

	var other map[string]any
	require.NoError(t, common.Unmarshal([]byte(logs[0].Other), &other))
	assert.Contains(t, other, "request_plugins")
	adminInfo, ok := other["admin_info"].(map[string]any)
	require.True(t, ok)
	assert.Contains(t, adminInfo, "request_plugins")

	var ch model.Channel
	require.NoError(t, db.First(&ch, 42).Error)
	assert.Equal(t, common.ChannelStatusEnabled, ch.Status)
}
