/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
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
		respondSectError(c, err)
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

// 手札只接收登录身份，不支持指定玩家，也不加载仙盟成员列表。
func getWendaoJourneyMemoir(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	c.Header("Cache-Control", "private, no-store")
	if userID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgUnauthorized)
		return
	}
	save, err := loadWendaoSave(userID)
	if err != nil {
		if errors.Is(err, wendao.ErrNewerSave) {
			respondSectError(c, err)
			return
		}
		common.ApiErrorI18n(c, i18n.MsgDatabaseError)
		return
	}
	level := 0
	if save.Hero != nil {
		level, err = model.GetSectAllianceLevel(userID)
		if err != nil {
			common.ApiErrorI18n(c, i18n.MsgDatabaseError)
			return
		}
	}
	common.ApiSuccess(c, wendao.JourneyMemoirFromSave(save, wendaoNow().Unix(), level))
}
