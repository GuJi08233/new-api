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

func getArenaDrill(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	c.Header("Cache-Control", "private, no-store")
	userID := c.GetInt("id")
	save, err := loadWendaoSave(userID)
	if err != nil {
		respondSectError(c, err)
		return
	}
	at := wendaoNow()
	view := save.ArenaDrillViewForDay(userID, at.Unix(), model.GameCenterDay(at))
	if view == nil {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	common.ApiSuccess(c, view)
}

// 结构体和连招的解码器校验完整 JSON 与值域，再遍历原始键，拒绝转义重名及大小写别名。
func decodeArenaDrill(c *gin.Context) (wendao.ArenaDrillAction, bool) {
	var a wendao.ArenaDrillAction
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || common.Unmarshal(raw, &a) != nil || !a.Valid() {
		return a, false
	}
	seen := make(map[string]bool, 3)
	valid := true
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		valid = !seen[name] && value.Type != gjson.Null &&
			(name == "expected_day" || name == "request_id" || name == "combo")
		seen[name] = true
		return valid
	})
	return a, valid && len(seen) == 3
}

func actArenaDrill(settle bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		c.Header("Cache-Control", "private, no-store")
		action, ok := decodeArenaDrill(c)
		if !ok {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		action.Settle = settle
		userID := c.GetInt("id")
		var result *wendao.ArenaDrillView
		_, err := model.UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
			at := wendaoNow()
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				var err error
				result, err = save.ApplyArenaDrill(action, userID, at.Unix(), model.GameCenterDay(at), model.GameCenterDay(at.AddDate(0, 0, -1)))
				return err
			})
		})
		replayed := errors.Is(err, wendao.ErrReplayed)
		if err != nil && !replayed {
			respondSectError(c, err)
			return
		}
		if result == nil || result.Done != settle {
			respondSectError(c, wendao.ErrStaleState)
			return
		}
		if !settle {
			// 即便在结算后重放试招，也只交回这一步的三个字段。
			if len(result.Probes) == 0 || result.Probes[len(result.Probes)-1].Combo != action.Combo {
				respondSectError(c, wendao.ErrStaleState)
				return
			}
			common.ApiSuccess(c, result.Probes[len(result.Probes)-1])
			return
		}
		common.ApiSuccess(c, struct {
			*wendao.ArenaDrillView
			Replayed bool `json:"replayed,omitempty"`
		}{result, replayed})
	}
}
