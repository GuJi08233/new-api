package controller

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

func getRelicDig(c *gin.Context) {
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
	view := save.RelicDigView(userID, wendaoNow().Unix())
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

func decodeRelicDig(c *gin.Context, coordinate string) (wendao.RelicDigAction, bool) {
	var a wendao.RelicDigAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(raw, &a) != nil || !a.Valid() {
		return a, false
	}
	return a, (coordinate == "cell" && a.Cell != nil) || (coordinate == "target" && a.Target != nil)
}

func actRelicDig(coordinate string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		a, ok := decodeRelicDig(c, coordinate)
		if !ok {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		userID := c.GetInt("id")
		var at time.Time
		var current *wendao.Save
		var result *wendao.RelicDigView
		var events []wendao.Ev
		_, err := model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
			at = wendaoNow()
			now, day := at.Unix(), model.GameCenterDay(at)
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				err := save.ApplyRelicDig(a, userID, now, day)
				if err != nil && !errors.Is(err, wendao.ErrReplayed) {
					return err
				}
				result, events = save.RelicDigReceipt(a, userID, now)
				if result == nil {
					return wendao.ErrStaleState
				}
				if err == nil {
					save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
					current = save
				}
				return err
			})
		})
		if err != nil && !errors.Is(err, wendao.ErrReplayed) {
			respondSectError(c, err)
			return
		}
		// 事务提交后才构造完整主角。重放只允许返回原步骤，不能夹带 hero.relic_dig 中的后续线索或全盘。
		answer := gin.H{"replayed": true}
		if err == nil {
			answer = heroView(current, at.Unix(), model.GameCenterDay(at), userID)
		}
		answer["relic_dig_result"], answer["events"] = result, events
		common.ApiSuccess(c, answer)
	}
}
