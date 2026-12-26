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

func getMeridianFlow(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	save, err := loadWendaoSave(userID)
	if err != nil {
		respondSectError(c, err)
		return
	}
	if save.Hero == nil || save.Sect == nil {
		respondSectError(c, wendao.ErrUnavailable)
		return
	}
	v := save.MeridianFlowView(userID, wendaoNow().Unix())
	if v == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, v)
}

func settleMeridianFlow(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var a wendao.MeridianFlowAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(raw, &a) != nil || !a.Valid() {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	var current *wendao.Save
	var at time.Time
	var result *wendao.MeridianFlowView
	var events []wendao.Ev
	_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
		at = wendaoNow()
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			var err error
			result, events, err = save.SettleMeridianFlow(a, userID, at.Unix(),
				model.GameCenterDay(at), model.GameCenterDay(at.AddDate(0, 0, -1)))
			return err
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	if result == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	if replayed {
		current.TickHero(at.Unix())
	}
	view := heroView(current, at.Unix(), model.GameCenterDay(at), userID)
	view["events"], view["meridian_flow_result"] = events, result
	if replayed {
		view["replayed"] = true
	}
	// 首次结算也可能在事务提交期间跨过 UTC 零点。原战报仍属于提交日。
	if now := wendaoNow(); result.Day != now.UTC().Format(time.DateOnly) {
		view["meridian_flow"] = current.MeridianFlowView(userID, now.Unix())
	}
	common.ApiSuccess(c, view)
}
