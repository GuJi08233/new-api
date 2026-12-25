package controller

import (
	"errors"
	"io"
	"net/http"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// 先解码整个限长对象，再逐键校验。结构体解码本身允许重复键、大小写别名和 null。
func decodeForgeTemper(c *gin.Context) (wendao.ForgeTemperAction, bool) {
	var input wendao.ForgeTemperAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || common.Unmarshal(raw, &input) != nil || !input.Valid() {
		return input, false
	}
	seen := make(map[string]bool, 3)
	valid := true
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		valid = value.Type == gjson.String && !seen[name] &&
			(name == "action" || name == "expected_day" || name == "request_id")
		seen[name] = true
		return valid
	})
	return input, valid && len(seen) == 3
}

func actForgeTemper(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	a, ok := decodeForgeTemper(c)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	payload := a
	payload.RequestID = ""
	sum, err := wendaoRequestSum("cave_forge_temper", payload)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userID := c.GetInt("id")
	var current *wendao.Save
	var now int64
	var day string
	_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
		at := wendaoNow()
		now, day = at.Unix(), model.GameCenterDay(at)
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			if err := save.Admit(a.RequestID, sum, now); err != nil {
				return err
			}
			save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
			return save.ApplyForgeTemper(a, userID, now, day)
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	// 重试使用锁内快照，昨日收据不会覆盖今日炉况，也不写回预览结算。
	if replayed {
		current.TickHero(now)
	}
	view := heroView(current, now, day, userID)
	if replayed {
		view["replayed"] = true
	}
	view["events"] = []wendao.Ev{}
	if receipt := current.ForgeTemperReceipt(a, now); receipt != nil {
		view["forge_temper_result"] = receipt.ForgeTemper.View()
		view["events"] = receipt.ForgeTemperEvents
	}
	common.ApiSuccess(c, view)
}
