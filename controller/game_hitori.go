package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/hitori"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameHitori           = "hitori"
	hitoriCellsPerSecond = 4
	hitoriSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHitori,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameHitori, ctx.Setting.Hitori)
			if err != nil {
				return nil, err
			}
			info["levels"] = hitori.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("hitori-state"), GetHitoriState)
			group.POST("/start", middleware.GamePlayRateLimit("hitori-start"), StartHitori)
			group.POST("/finish", middleware.GamePlayRateLimit("hitori-finish"), FinishHitori)
		},
	})
}

type hitoriState struct {
	hitori.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// The same allowlist applies to a new round and a restored round.
func (s hitoriState) view(id int) gin.H {
	return gin.H{"session_id": id, "size": s.Size, "grid": s.Grid}
}

func loadHitoriState(c *gin.Context, session *model.GameSession) *hitoriState {
	var state hitoriState
	if common.UnmarshalJsonStr(session.State, &state) != nil || !state.Valid() || state.StartedAtNS <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func (s hitoriState) timing(createdAt int64) (elapsed time.Duration, expired bool) {
	// Either clock can expire a round. Only count play time from the later
	// start, preserving the fractional second when both timestamps agree.
	now := time.Now()
	start := time.Unix(0, s.StartedAtNS)
	expired = createdAt < now.Unix()-skillSessionTTL || now.Sub(start) > skillSessionTTL*time.Second
	if start.Unix() < createdAt {
		start = time.Unix(createdAt, 0)
	}
	return now.Sub(start), expired
}

// This flat protocol only admits integer fields and a list of bits. Each
// colon must introduce a distinct field, including after JSON unescaping.
// Reading the complete bounded body also rejects trailing JSON documents.
func hitoriRequest(c *gin.Context) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil || bytes.Count(body, []byte(":")) != len(fields) {
		return nil
	}
	return fields
}

func StartHitori(c *gin.Context) {
	if !requireGameEnabled(c, gameHitori) {
		return
	}
	fields := hitoriRequest(c)
	var difficulty int
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &difficulty) != nil || hitori.Size(difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state hitoriState
	session := startSkillSession(c, gameHitori, func(seed uint32) (string, error) {
		p, _, err := hitori.Generate(difficulty, seed)
		if err != nil {
			return "", err
		}
		state = hitoriState{Puzzle: p, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetHitoriState(c *gin.Context) {
	if !requireGameEnabled(c, gameHitori) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameHitori)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadHitoriState(c, session)
	if state == nil {
		return
	}
	if _, expired := state.timing(session.CreatedAt); expired {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

// Parse exact tokens: null must never silently become an unshaded cell.
func hitoriMask(raw json.RawMessage, n int) []int {
	var values []json.RawMessage
	if n == 0 || common.Unmarshal(raw, &values) != nil || len(values) != n*n {
		return nil
	}
	cells := make([]int, len(values))
	for i, v := range values {
		switch string(v) {
		case "1":
			cells[i] = 1
		case "0":
		default:
			return nil
		}
	}
	return cells
}

func FinishHitori(c *gin.Context) {
	if !requireGameEnabled(c, gameHitori) {
		return
	}
	fields := hitoriRequest(c)
	var id, difficulty int
	if len(fields) != 3 || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		common.Unmarshal(fields["difficulty"], &difficulty) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	cells := hitoriMask(fields["cells"], hitori.Size(difficulty))
	if cells == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Validate even a replay against the original grid before returning a receipt.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameHitori, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadHitoriState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session.CreatedAt)
	if session.Status == model.GameSessionStatusPlaying && expired {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if difficulty != state.Difficulty || !hitori.Verify(state.Puzzle, cells) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Hitori
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	minSeconds := (len(cells) + hitoriCellsPerSecond - 1) / hitoriCellsPerSecond
	if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(minSeconds)*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "数一谜题", rule, session, skillOutcome{
		Score:   state.Difficulty,
		Seconds: min(int(elapsed/time.Second), len(cells)*hitoriSecondsPerCell),
		Detail:  gin.H{"difficulty": state.Difficulty, "size": state.Size, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
