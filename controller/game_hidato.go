package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/hidato"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameHidato           = "hidato"
	hidatoMinCellTime    = time.Second
	hidatoSecondsPerCell = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHidato,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameHidato, ctx.Setting.Hidato)
			if err != nil {
				return nil, err
			}
			info["levels"] = hidato.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("hidato-state"), GetHidatoState)
			group.POST("/start", middleware.GamePlayRateLimit("hidato-start"), StartHidato)
			limit := middleware.GamePlayRateLimit("hidato-finish")
			group.POST("/submit", limit, FinishHidato)
			group.POST("/finish", limit, FinishHidato)
		},
	})
}

type hidatoClockKey struct {
	userID, sessionID int
	seed              int64
}

var hidatoStarts = hot.NewHotCache[hidatoClockKey, time.Time](hot.LRU, 16384).Build()
var hidatoClockOrigin = time.Now()

func hidatoSessionKey(session *model.GameSession) hidatoClockKey {
	return hidatoClockKey{userID: session.UserId, sessionID: session.Id, seed: session.Seed}
}

type hidatoState struct {
	hidato.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
	Grid          [][]int       `json:"grid,omitempty"`
}

func (s *hidatoState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid()
}

// Preserve monotonic elapsed time after cache eviction via the process origin.
// A different process can only use the persisted wall time and creation bound.
func (s hidatoState) window(session *model.GameSession) (time.Time, time.Time) {
	start, found, _ := hidatoStarts.Get(hidatoSessionKey(session))
	if !found {
		if s.ClockOriginNS == hidatoClockOrigin.UnixNano() {
			start = hidatoClockOrigin.Add(s.ClockOffset)
		} else {
			start = time.Unix(0, s.StartedAtNS)
			if session.CreatedAt > start.Unix() {
				start = time.Unix(session.CreatedAt, 0)
			}
		}
	}
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// CreatedAt has second precision. Keep the monotonic reading when
		// applying the earlier bound, including its entire last second.
		cutoff := time.Unix(session.CreatedAt+skillSessionTTL+1, -1)
		deadline = start.Add(cutoff.Sub(start))
	}
	return start, deadline
}

func (s hidatoState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// hidatoFields reads one complete JSON object and checks original key names so
// escaped duplicates, null values, unknown keys, and trailing documents fail.
func hidatoFields(c *gin.Context, allowed ...string) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil
	}
	var fields map[string]json.RawMessage
	if common.Unmarshal(body, &fields) != nil || fields == nil || len(fields) != len(allowed) {
		return nil
	}
	seen := make(map[string]bool, len(allowed))
	valid := true
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		if value.Type == gjson.Null || seen[key.Str] || !slices.Contains(allowed, key.Str) {
			valid = false
			return false
		}
		seen[key.Str] = true
		return true
	})
	if !valid || len(seen) != len(allowed) {
		return nil
	}
	return fields
}

func StartHidato(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHidato) {
		return
	}
	fields := hidatoFields(c, "level")
	var level int
	if fields == nil || common.Unmarshal(fields["level"], &level) != nil || level < 1 || level > len(hidato.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state hidatoState
	var startedAt time.Time
	session := startSkillSession(c, gameHidato, func(seed uint32) (string, error) {
		puzzle, _, err := hidato.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = hidatoState{
			Puzzle:        puzzle,
			StartedAtNS:   startedAt.UnixNano(),
			ClockOriginNS: hidatoClockOrigin.UnixNano(),
			ClockOffset:   startedAt.Sub(hidatoClockOrigin),
		}
		data, marshalErr := common.Marshal(state)
		return string(data), marshalErr
	})
	if session != nil {
		hidatoStarts.Set(hidatoSessionKey(session), startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetHidatoState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHidato) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameHidato)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state hidatoState
	if state.load(session) {
		start, deadline := state.window(session)
		now := time.Now()
		if !now.Before(start) && !now.After(deadline) {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishHidato(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHidato) {
		return
	}
	fields := hidatoFields(c, "session_id", "grid")
	var id int
	// Decode directly into integers. Verify also rejects zero (including JSON null),
	// missing rows, ragged grids, and values outside this level's range.
	var grid [][]int
	if fields == nil || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || common.Unmarshal(fields["grid"], &grid) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameHidato)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameHidato, id)
		if err == nil && session.Status != model.GameSessionStatusFinished {
			err = model.ErrGameSessionNotFound
		}
	}
	if errors.Is(err, model.ErrGameSessionNotFound) || (err == nil && (session == nil || session.Id != id)) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state hidatoState
	if !state.load(session) || !hidato.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Hidato
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		if !slices.EqualFunc(state.Grid, grid, slices.Equal[[]int]) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		start, deadline := state.window(session)
		if submittedAt.After(deadline) {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		elapsed := submittedAt.Sub(start)
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*hidatoMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = grid
		stored, marshalErr := common.Marshal(state)
		if marshalErr != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "蛇形连数", rule, session, skillOutcome{
			Deadline:         deadline,
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*hidatoSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "size": state.Size, "won": true},
			State:            string(stored),
			RequireSameState: true,
		})
		if result == nil {
			return
		}
		hidatoStarts.Delete(hidatoSessionKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "reward": result["reward"],
		"balance": result["balance"], "best_score": result["best_score"], "limited_by": result["limited_by"],
		"progress": result["progress"], "rule": result["rule"], "free_daily_limit": result["free_daily_limit"],
	})
}
