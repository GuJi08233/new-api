package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

func registerMeditationRoutes(group *gin.RouterGroup) {
	group.GET("", middleware.GamePollRateLimit("wendao-world"), getWorldActivities)
	group.POST("/action", middleware.GameActionRateLimit("wendao-meditation"), actMeditation)
}

// actMeditation 的开始、离座与请求收据一起保存；修为按旧活动结清后才切换，不另设一份可重复领取的奖励。
func actMeditation(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Action    string `json:"action"`
		Region    *int   `json:"region,omitempty"`
		Token     string `json:"token,omitempty"`
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || (req.Action != "start" && req.Action != "leave") ||
		(req.Action == "start" && req.Region == nil) || (req.Action == "leave" && req.Token == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	// 同一份收据也用于游历；加上活动种类，不能拿游历的 start 编号伪装成打坐请求。
	sum, err := wendaoRequestSum("meditation", req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	answer := updateWorldActivity(c, req.Action, requestId, sum, func(save *wendao.Save, now int64) error {
		if req.Action == "start" {
			return save.StartMeditation(*req.Region, now)
		}
		return save.LeaveMeditation(req.Token, now)
	})
	if answer != nil {
		common.ApiSuccess(c, answer)
	}
}
