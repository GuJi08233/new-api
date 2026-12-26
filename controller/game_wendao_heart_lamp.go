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

func getHeartLamp(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	save, err := loadWendaoSave(userID)
	if err != nil {
		respondSectError(c, err)
		return
	}
	at := wendaoNow()
	view := save.HeartLampViewForDay(userID, at.Unix(), model.GameCenterDay(at))
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

func actHeartLamp(kind string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		var action wendao.HeartLampAction
		raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
		if err != nil || common.Unmarshal(raw, &action) != nil || (kind == "settle") != (action.Taps != nil) {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		userID := c.GetInt("id")
		var result *wendao.HeartLampView
		var events []wendao.Ev
		_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
			at := wendaoNow()
			day := model.GameCenterDay(at)
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				var err error
				result, events, err = save.ApplyHeartLamp(action, userID, at.Unix(), day)
				if err == nil {
					save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
				}
				return err
			})
		})
		replayed := errors.Is(err, wendao.ErrReplayed)
		if err != nil && !replayed {
			respondSectError(c, err)
			return
		}
		if result == nil || result.Done != (kind == "settle") {
			respondSectError(c, wendao.ErrStaleState)
			return
		}
		// 只返回本步回执，避免重发照影时夹带后续进度。
		common.ApiSuccess(c, gin.H{"heart_lamp_result": result, "events": events, "replayed": replayed})
	}
}
