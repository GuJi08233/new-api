package controller

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

// getWendaoWeeklyDigest is a read-only projection of the current user's own
// save. It never accepts a target user and never reads another player's save.
func getWendaoWeeklyDigest(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	data, err := model.GetGameSave(userID, wendao.SaveKey)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	save, err := wendao.ParseSave(data)
	if err != nil {
		if errors.Is(err, wendao.ErrNewerSave) {
			respondSectError(c, err)
			return
		}
		common.ApiError(c, err)
		return
	}

	day := gameCenterDay()
	week, _ := wendao.WeekOf(day)
	allianceData := wendao.WeeklyDigestAlliance{}
	alliance, member, err := model.GetSectAllianceOf(userID)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if alliance != nil {
		allianceData.Name = alliance.Name
		allianceData.Level = alliance.Level
	}
	if member != nil {
		allianceData.Contribution = member.Contribution
		if member.Week == week {
			allianceData.Week = member.Week
			allianceData.WeekDamage = member.WeekDamage
			allianceData.WeekAttacks = member.WeekAttacks
		}
	}

	digest := wendao.WeeklyDigestFromSave(save, day, week, time.Now().Unix(), allianceData)
	common.ApiSuccess(c, digest)
}
