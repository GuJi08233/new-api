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
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

func getPillBalance(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	save, err := loadWendaoSave(userID)
	if err != nil {
		respondDailyPuzzleError(c, err)
		return
	}
	at := wendaoNow()
	view := save.PillBalanceViewForDay(userID, at.Unix(), model.GameCenterDay(at))
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

func actPillBalance(settle bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		var action wendao.PillBalanceAction
		raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
		if err != nil || common.Unmarshal(raw, &action) != nil || (action.Pick != nil) != settle {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		userID := c.GetInt("id")
		var result *wendao.PillBalanceView
		var events []wendao.Ev
		_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
			at := wendaoNow()
			day := model.GameCenterDay(at)
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				var err error
				result, events, err = save.ApplyPillBalance(action, userID, at.Unix(), day)
				if err == nil && settle {
					save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
				}
				return err
			})
		})
		replayed := errors.Is(err, wendao.ErrReplayed)
		if err != nil && !replayed {
			respondDailyPuzzleError(c, err)
			return
		}
		if result == nil || result.Done != settle {
			respondSectError(c, wendao.ErrStaleState)
			return
		}
		// 只返回请求当时的视图，旧称量绝不夹带后来的战报或角色进度。
		common.ApiSuccess(c, gin.H{"pill_balance_result": result, "events": events, "replayed": replayed})
	}
}
