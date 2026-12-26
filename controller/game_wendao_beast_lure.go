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

// 每日解谜只返回公开业务错误。解码和存储错误可能带有私有存档片段。
func respondDailyPuzzleError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, wendao.ErrStaleState), errors.Is(err, wendao.ErrNewerSave),
		errors.Is(err, wendao.ErrUnavailable), errors.Is(err, wendao.ErrAction),
		errors.Is(err, wendao.ErrRequestReused), errors.Is(err, wendao.ErrItemLimit):
		respondSectError(c, err)
	default:
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
	}
}

func getBeastLure(c *gin.Context) {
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
	view := save.BeastLureViewForDay(userID, at.Unix(), model.GameCenterDay(at))
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

func actBeastLure(settle bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		var action wendao.BeastLureAction
		raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
		if err != nil || common.Unmarshal(raw, &action) != nil {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		userID := c.GetInt("id")
		var result *wendao.BeastLureView
		var events []wendao.Ev
		_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
			at := wendaoNow()
			day := model.GameCenterDay(at)
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				var err error
				result, events, err = save.ApplyBeastLure(action, settle, userID, at.Unix(), day)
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
		// 只返回请求当时的视图，旧试投绝不夹带后来的战报或角色进度。
		common.ApiSuccess(c, gin.H{"beast_lure_result": result, "events": events, "replayed": replayed})
	}
}
