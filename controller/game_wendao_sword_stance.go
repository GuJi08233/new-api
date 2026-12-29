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

func getSwordStance(c *gin.Context) {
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
	if !save.CanPlaySwordStance() {
		respondSectError(c, wendao.ErrUnavailable)
		return
	}
	at := wendaoNow()
	view := save.SwordStanceViewForDay(userID, at.Unix(), model.GameCenterDay(at))
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

func solveSwordStance(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var action wendao.SwordStanceAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(raw, &action) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	var result *wendao.SwordStanceView
	var events []wendao.Ev
	_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
		at := wendaoNow()
		day := model.GameCenterDay(at)
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			var err error
			result, events, err = save.ApplySwordStance(action, userID, at.Unix(), day)
			if err == nil {
				save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
			}
			return err
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	retry := errors.Is(err, wendao.ErrSwordStanceRetry)
	if err != nil && !replayed && !retry {
		respondDailyPuzzleError(c, err)
		return
	}
	if result == nil || (!result.Done && !result.Retryable) {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	if retry {
		events = []wendao.Ev{}
	}
	common.ApiSuccess(c, gin.H{"sword_stance_result": result, "events": events, "replayed": replayed})
}
