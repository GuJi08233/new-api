package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// decodePillRefineRequest rejects aliases, duplicate keys, nulls, fractional
// numbers and trailing JSON documents before a request can reserve a receipt.
func decodePillRefineRequest(c *gin.Context) (wendao.PillRefineAction, bool) {
	var empty wendao.PillRefineAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || !gjson.ValidBytes(raw) {
		return empty, false
	}
	var fields map[string]json.RawMessage
	if common.Unmarshal(raw, &fields) != nil || len(fields) != 4 {
		return empty, false
	}
	allowed := map[string]bool{"expected_day": true, "request_id": true, "herbs": true, "fire": true}
	seen := 0
	valid := true
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		seen++
		name := key.String()
		if !allowed[name] || value.Type == gjson.Null || seen > len(fields) {
			valid = false
			return false
		}
		return true
	})
	if !valid || seen != len(fields) {
		return empty, false
	}

	var expectedDay, requestID string
	var herbs []*int
	var fire int
	if common.GetJsonType(fields["expected_day"]) != "string" || common.Unmarshal(fields["expected_day"], &expectedDay) != nil ||
		common.GetJsonType(fields["request_id"]) != "string" || common.Unmarshal(fields["request_id"], &requestID) != nil ||
		common.GetJsonType(fields["herbs"]) != "array" || common.Unmarshal(fields["herbs"], &herbs) != nil ||
		common.GetJsonType(fields["fire"]) != "number" || common.Unmarshal(fields["fire"], &fire) != nil ||
		strings.HasPrefix(strings.TrimSpace(string(fields["fire"])), "-") || !wendao.ValidPillRefineRequestID(requestID) {
		return empty, false
	}
	if _, err := time.Parse(time.DateOnly, expectedDay); err != nil || len(herbs) != 3 {
		return empty, false
	}
	values := make([]int, len(herbs))
	for i, herb := range herbs {
		if herb == nil || strings.HasPrefix(strings.TrimSpace(gjson.ParseBytes(fields["herbs"]).Array()[i].Raw), "-") {
			return empty, false
		}
		values[i] = *herb
	}
	action := wendao.PillRefineAction{Herbs: values, Fire: fire, ExpectedDay: expectedDay, RequestID: requestID}
	return action, action.Valid() || action.ValidWithoutKind()
}

func actPillRefine(c *gin.Context, kind string) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	a, ok := decodePillRefineRequest(c)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	a.Action = kind
	payload := a
	payload.RequestID = ""
	sum, err := wendao.PillRefineRequestSum(payload)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userID := c.GetInt("id")
	var current *wendao.Save
	var now int64
	var localDay string
	_, err = model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
		at := wendaoNow()
		now, localDay = at.Unix(), model.GameCenterDay(at)
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			if err := save.Admit(a.RequestID, sum, now); err != nil {
				return err
			}
			save.RollSaveDaily(localDay, model.GameCenterDay(at.AddDate(0, 0, -1)))
			return save.ApplyPillRefine(a, userID, now, wendao.PillRefineDay(now))
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	if replayed {
		current.TickHero(now)
	}
	view := heroView(current, now, localDay, userID)
	if replayed {
		view["replayed"] = true
	}
	view["events"] = []wendao.Ev{}
	if receipt := current.PillRefineReceiptFor(a, userID, now); receipt != nil {
		view["pill_refine_result"] = receipt.PillRefine
		view["events"] = receipt.PillRefineEvents
		// A replay of an old probe must not include the now-completed board.
		if replayed && !receipt.PillRefine.Done {
			if hv, ok := view["hero"].(*wendao.HeroView); ok {
				result := *receipt.PillRefine
				result.TargetHerbs = nil
				result.TargetFire = nil
				result.Grade = ""
				result.Reward = nil
				result.Done = false
				hv.PillRefine = &wendao.PillRefineView{PillRefineResult: result}
			}
		}
	}
	common.ApiSuccess(c, view)
}

func getPillRefine(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	save, err := loadWendaoSave(c.GetInt("id"))
	if err != nil {
		respondSectError(c, err)
		return
	}
	view := save.PillRefineView(c.GetInt("id"), wendaoNow().Unix())
	common.ApiSuccess(c, gin.H{"pill_refine": view})
}
