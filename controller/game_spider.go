package controller

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/spider"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameSpider           = "spider"
	spiderFinishMaxBytes = 64*spider.MaxActions + 1024
	spiderSecondsPerCard = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSpider,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSpider, ctx.Setting.Spider)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("spider-start"), StartSpider)
			group.POST("/finish", middleware.GamePlayRateLimit("spider-finish"), FinishSpider)
		},
	})
}

type spiderSession struct {
	Difficulty int `json:"difficulty"`
}

func StartSpider(c *gin.Context) {
	if !requireGameEnabled(c, gameSpider) {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	var req spiderSession
	if err != nil || common.Unmarshal(body, &fields) != nil || len(fields) != 1 ||
		common.Unmarshal(fields["difficulty"], &req.Difficulty) != nil || (req.Difficulty != 1 && req.Difficulty != 2) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session := startSkillSession(c, gameSpider, func(uint32) (string, error) {
		state, err := common.Marshal(req)
		return string(state), err
	})
	if session != nil {
		common.ApiSuccess(c, gin.H{
			"session_id":             session.Id,
			"seed":                   uint32(session.Seed),
			"difficulty":             req.Difficulty,
			"max_actions":            spider.MaxActions,
			"max_actions_per_second": spider.MaxActionsPerSecond,
		})
	}
}

// Column zero is valid. Missing or null column indices must never default to zero.
func spiderActions(data json.RawMessage, allowed int64) ([]spider.Action, error) {
	var raw []map[string]json.RawMessage
	if common.Unmarshal(data, &raw) != nil || len(raw) == 0 || int64(len(raw)) > allowed {
		return nil, spider.ErrInvalid
	}
	actions := make([]spider.Action, len(raw))
	for i, fields := range raw {
		a := &actions[i]
		if common.Unmarshal(fields["type"], &a.Type) != nil {
			return nil, spider.ErrInvalid
		}
		switch a.Type {
		case "move":
			if len(fields) != 4 {
				return nil, spider.ErrInvalid
			}
			a.Move = &spider.Move{}
			for key, dst := range map[string]*int{"from": &a.From, "to": &a.To, "count": &a.Count} {
				if common.GetJsonType(fields[key]) != "number" || common.Unmarshal(fields[key], dst) != nil {
					return nil, spider.ErrInvalid
				}
			}
		case "deal", "undo":
			if len(fields) != 1 {
				return nil, spider.ErrInvalid
			}
		default:
			return nil, spider.ErrInvalid
		}
	}
	return actions, nil
}

func FinishSpider(c *gin.Context) {
	if !requireGameEnabled(c, gameSpider) {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, spiderFinishMaxBytes))
	var fields map[string]json.RawMessage
	var id int
	if err != nil || common.Unmarshal(body, &fields) != nil || len(fields) != 2 ||
		common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || fields["actions"] == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Spider
	session := loadSkillSession(c, gameSpider, rule, id)
	if session == nil {
		return
	}
	// Count all actions, including undos, with one second of clock slack.
	elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
	allowed := min(spider.MaxActions, (elapsed+1)*spider.MaxActionsPerSecond)
	actions, err := spiderActions(fields["actions"], allowed)
	var state spiderSession
	if err != nil || common.UnmarshalJsonStr(session.State, &state) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	game, err := spider.Replay(state.Difficulty, uint32(session.Seed), actions)
	if err != nil || !game.Won() {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Only cards still collected at settlement earn time. Reversible transfers
	// and collecting the same run again after undo cannot raise this cap.
	collected := len(game.Completed) * spider.CardsPerRun
	result := settleSkillSession(c, "蜘蛛纸牌", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: int(min(elapsed, int64(collected)*spiderSecondsPerCard)),
		Detail: gin.H{
			"difficulty": state.Difficulty,
			"won":        true,
			"moves":      game.Moves,
			"completed":  len(game.Completed),
			"points":     game.Points(),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
