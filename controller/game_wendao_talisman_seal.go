package controller

import (
	"errors"
	"io"
	"net/http"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

func getTalismanSeal(c *gin.Context) {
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
	v := save.TalismanSealView(userID, wendaoNow().Unix())
	if v == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, v)
}

// 结构体解码会接受大小写别名和重复键。逐个检查解转义后的键名，再允许进入收据窗口。
func decodeTalismanSeal(c *gin.Context) (wendao.TalismanSealAction, bool) {
	var a wendao.TalismanSealAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || common.Unmarshal(raw, &a) != nil || !a.Valid() {
		return a, false
	}
	seen := make(map[string]bool, 3)
	valid := true
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		valid = !seen[name] && value.Type != gjson.Null &&
			(name == "request_id" || name == "expected_day" || name == "moves")
		seen[name] = true
		return valid
	})
	return a, valid && len(seen) == 3
}

func settleTalismanSeal(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	a, ok := decodeTalismanSeal(c)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	var current *wendao.Save
	var at time.Time
	var result *wendao.TalismanSealView
	var events []wendao.Ev
	_, err := model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
		at = wendaoNow()
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			var err error
			result, events, err = save.SettleTalismanSeal(a, userID, at.Unix(),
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
	view["events"], view["talisman_seal_result"] = events, result
	if replayed {
		view["replayed"] = true
	}
	// 首次结算也可能在事务提交期间跨过 UTC 零点。原战报仍属于提交日。
	if now := wendaoNow(); result.Day != now.UTC().Format(time.DateOnly) {
		view["talisman_seal"] = current.TalismanSealView(userID, now.Unix())
	}
	common.ApiSuccess(c, view)
}
