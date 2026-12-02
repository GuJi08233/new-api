package controller

import (
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// GetGameAdminAnalytics 返回管理端游戏经济与游玩统计面板，days 默认 7、允许 1–90 天。
func GetGameAdminAnalytics(c *gin.Context) {
	days := 7
	if raw, present := c.GetQuery("days"); present {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 90 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		days = parsed
	}
	report, err := model.GetGameAnalytics(days)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, report)
}

// GetGameAdminDiagnostics 返回管理端只读风控与积压诊断结果。
func GetGameAdminDiagnostics(c *gin.Context) {
	report, err := model.GetGameDiagnostics(requestCtxOrBackground(c))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, report)
}
