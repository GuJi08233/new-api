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

// 两种坐标只能选一种，统一为 0..8 后再计算收据摘要。结构体解码会折叠大小写和
// 覆盖重复键，因此还要遍历原始对象，包括用 Unicode 转义拼写的键。
func decodeStarObservation(c *gin.Context) (wendao.HeroAction, bool) {
	var input struct {
		RequestID   string `json:"request_id"`
		ExpectedDay string `json:"expected_day"`
		Cell        *int   `json:"cell"`
		Row         *int   `json:"row"`
		Col         *int   `json:"col"`
	}
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || common.Unmarshal(raw, &input) != nil || !wendao.ValidStarRequestID(input.RequestID) {
		return wendao.HeroAction{}, false
	}
	if _, err := time.Parse(time.DateOnly, input.ExpectedDay); err != nil {
		return wendao.HeroAction{}, false
	}
	seen := make(map[string]bool, 4)
	valid := true
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		switch name {
		case "cell", "row", "col", "request_id", "expected_day":
			valid = !seen[name] && value.Type != gjson.Null
			seen[name] = true
		default:
			valid = false
		}
		return valid
	})
	if !valid {
		return wendao.HeroAction{}, false
	}
	if input.Cell == nil {
		if input.Row == nil || input.Col == nil || *input.Row < 0 || *input.Row >= 3 || *input.Col < 0 || *input.Col >= 3 {
			return wendao.HeroAction{}, false
		}
		cell := *input.Row*3 + *input.Col
		input.Cell = &cell
	} else if input.Row != nil || input.Col != nil || *input.Cell < 0 || *input.Cell >= 9 {
		return wendao.HeroAction{}, false
	}
	return wendao.HeroAction{Type: "star_observatory", UserID: c.GetInt("id"), RequestId: input.RequestID,
		ExpectedDay: input.ExpectedDay, Cell: input.Cell}, true
}

func observeStar(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	action, ok := decodeStarObservation(c)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var current *wendao.Save
	var at time.Time
	var day string
	_, err := model.UpdateGameSave(action.UserID, wendao.SaveKey, func(data string) (string, error) {
		at = wendaoNow()
		day = model.GameCenterDay(at)
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			if err := save.AdmitStarObservation(action, at.Unix()); err != nil {
				return err
			}
			save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
			_, err := save.HeroApply(action, at.Unix(), day, 0)
			return err
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	// 重放只在锁内取得的副本上预览，不提交切日、闭关或收据队列的变动。
	if replayed {
		current.TickHero(at.Unix())
	}
	view := heroView(current, at.Unix(), day, action.UserID)
	view["events"] = []wendao.Ev{}
	if replayed {
		view["replayed"] = true
	}
	if result, events := current.StarObservatoryReceipt(action, at.Unix()); result != nil {
		view["star_observatory_result"], view["events"] = result, events
	}
	common.ApiSuccess(c, view)
}
