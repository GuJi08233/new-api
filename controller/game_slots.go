package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/slots"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

const gameSlots = "slots"

// spinSlots 转一次老虎机，停点来自密码学安全的随机数。测试里替换成固定的停点。
var spinSlots = slots.Spin

func init() {
	registerGame(&gameDefinition{
		Key:  gameSlots,
		Kind: operation_setting.GameKindWager,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := wagerInfo(ctx, gameSlots, ctx.Setting.Slots.MaxBet)
			if err != nil {
				return nil, err
			}
			// 转轮、赔付表与返还率随游戏信息下发，浏览器据此画出转轮、公示规则，把转轮转到服务端给出的停点。
			paid, combos := slots.Payback()
			info["reels"] = slots.Strips
			info["paytable"] = slots.Paytable
			info["payback"] = float64(paid) / float64(combos)
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/spin", middleware.GameSpinRateLimit("slots-spin"), SpinSlots)
		},
	})
}

type slotsSpinRequest struct {
	Bet       model.GameCoins `json:"bet"`
	RequestId string          `json:"request_id"`
}

// slotsDetail 是老虎机一局的明细，存在对局的 Detail 里供事后核查。
type slotsDetail struct {
	Stops      [3]int `json:"stops"`
	Multiplier int    `json:"multiplier"`
}

type slotsOutcomeState struct {
	Stops      [3]int    `json:"stops"`
	Line       [3]string `json:"line"`
	Multiplier int       `json:"multiplier"`
	Matched    int       `json:"matched"`
}

// SpinSlots 转一次老虎机：服务端决定三个转轮的停点并按赔付表算出派彩，扣注与派彩在同一个事务里完成，
// 浏览器只负责把转轮转到返回的停点。
func SpinSlots(c *gin.Context) {
	rule := operation_setting.GetGameSetting().Slots
	if !requireGameEnabled(c, gameSlots) {
		return
	}
	var req slotsSpinRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId, ok := normalizeGameRequestId(req.RequestId)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if !validWagerBet(c, req.Bet, rule.MaxBet) {
		return
	}
	requestHash, err := gameRequestHash(struct {
		Bet model.GameCoins `json:"bet"`
	}{Bet: req.Bet})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var outcome slotsOutcomeState
	result, err := model.SettleGameWager(c.GetInt("id"), gameSlots, model.GameWager{
		Bet:         req.Bet,
		RequestId:   requestId,
		RequestHash: requestHash,
		PlayOutcome: func() (model.GameWagerOutcome, error) {
			spin, err := spinSlots()
			if err != nil {
				return model.GameWagerOutcome{}, err
			}
			win, err := safeWagerMul(req.Bet, spin.Multiplier)
			if err != nil {
				return model.GameWagerOutcome{}, err
			}
			outcome = slotsOutcomeState{
				Stops:      spin.Stops,
				Line:       spin.Line,
				Multiplier: spin.Multiplier,
				Matched:    spin.Matched,
			}
			state, err := common.Marshal(outcome)
			if err != nil {
				return model.GameWagerOutcome{}, err
			}
			detail, err := common.Marshal(slotsDetail{Stops: spin.Stops, Multiplier: spin.Multiplier})
			if err != nil {
				return model.GameWagerOutcome{}, err
			}
			return model.GameWagerOutcome{Win: win, Detail: string(detail), State: string(state)}, nil
		},
		Day: gameCenterDay(),
		Ip:  gameRewardIpKey(c.ClientIP()),
	})
	if err != nil {
		respondGameError(c, gameSlots, err)
		return
	}
	if result.Replayed {
		if err := common.UnmarshalJsonStr(result.Session.State, &outcome); err != nil {
			respondGameError(c, gameSlots, err)
			return
		}
	} else {
		auditGameWin(c, gameSlots, "老虎机", result.Session)
	}
	view := wagerResultView(result)
	view["stops"] = outcome.Stops
	view["line"] = outcome.Line
	view["multiplier"] = outcome.Multiplier
	view["matched"] = outcome.Matched
	common.ApiSuccess(c, view)
}
