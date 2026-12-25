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
	"github.com/QuantumNous/new-api/pkg/slant"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameSlant           = "slant"
	slantMinCellTime    = time.Second
	slantSecondsPerCell = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSlant,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameSlant, ctx.Setting.Slant)
			if err != nil {
				return nil, err
			}
			info["levels"] = slant.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("slant-state"), GetSlantState)
			group.POST("/start", middleware.GamePlayRateLimit("slant-start"), StartSlant)
			limit := middleware.GamePlayRateLimit("slant-finish")
			group.POST("/submit", limit, FinishSlant)
			group.POST("/finish", limit, FinishSlant)
		},
	})
}

type slantClockKey struct {
	userID, sessionID int
	seed              int64
}

// Keep the monotonic reading only in this process. The session still stores a
// wall-clock fallback so a restart can safely resume an unfinished round.
var slantStarts = hot.NewHotCache[slantClockKey, time.Time](hot.LRU, 16384).Build()
var slantClockOrigin = time.Now()

type slantState struct {
	slant.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
	Grid          slantGrid     `json:"grid,omitempty"`
}

func slantSessionKey(session *model.GameSession) slantClockKey {
	return slantClockKey{userID: session.UserId, sessionID: session.Id, seed: session.Seed}
}

func (s *slantState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && s.Valid()
}

// Use a single clock reading for admission and the transaction deadline.
// On cache eviction the process origin still reconstructs monotonic time.
// After a restart the persisted wall clock must not predate session creation.
func (s slantState) window(session *model.GameSession) (time.Time, time.Time) {
	start, found, _ := slantStarts.Get(slantSessionKey(session))
	if !found {
		if s.ClockOriginNS == slantClockOrigin.UnixNano() {
			start = slantClockOrigin.Add(s.ClockOffset)
		} else {
			start = time.Unix(0, s.StartedAtNS)
			if session.CreatedAt > start.Unix() {
				start = time.Unix(session.CreatedAt, 0)
			}
		}
	}
	end := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// CreatedAt has second precision. The whole last second is valid.
		end = time.Unix(session.CreatedAt+skillSessionTTL+1, -1)
	}
	return start, end
}

func (s slantState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"size":       s.Size,
		"clues":      s.Clues,
	}
}

// slantFields rejects unknown and duplicate keys before decoding values. A
// second JSON document, escaped duplicate key, null value, or trailing byte is
// rejected by the complete-document decoder and the original-key walk.
func slantFields(c *gin.Context, allowed ...string) map[string]json.RawMessage {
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

func StartSlant(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSlant) {
		return
	}
	fields := slantFields(c, "level")
	var level int
	if fields == nil || common.Unmarshal(fields["level"], &level) != nil || level < 1 || level > len(slant.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state slantState
	var startedAt time.Time
	session := startSkillSession(c, gameSlant, func(seed uint32) (string, error) {
		p, _, err := slant.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = slantState{
			Puzzle:        p,
			StartedAtNS:   startedAt.UnixNano(),
			ClockOriginNS: slantClockOrigin.UnixNano(),
			ClockOffset:   startedAt.Sub(slantClockOrigin),
		}
		data, marshalErr := common.Marshal(state)
		return string(data), marshalErr
	})
	if session != nil {
		slantStarts.Set(slantSessionKey(session), startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetSlantState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSlant) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameSlant)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state slantState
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

// Only the literal integers 1 and 2 are legal in a submitted board.
type slantGrid [][]int

func (grid *slantGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if common.Unmarshal(data, &rows) != nil ||
		!slices.ContainsFunc(slant.Levels, func(l slant.Level) bool { return l.Size == len(rows) }) {
		return errors.New("invalid slant grid")
	}
	decoded := make([][]int, len(rows))
	for row, values := range rows {
		if len(values) != len(rows) {
			return errors.New("invalid slant grid dimensions")
		}
		decoded[row] = make([]int, len(values))
		for col, value := range values {
			switch string(value) {
			case "1":
				decoded[row][col] = 1
			case "2":
				decoded[row][col] = 2
			default:
				return errors.New("invalid slant cell")
			}
		}
	}
	*grid = decoded
	return nil
}

func FinishSlant(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSlant) {
		return
	}
	fields := slantFields(c, "session_id", "grid")
	var id int
	var grid slantGrid
	if fields == nil || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || common.Unmarshal(fields["grid"], &grid) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameSlant)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameSlant, id)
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
	var state slantState
	if !state.load(session) || !slant.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Slant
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
		cells := state.Size * state.Size
		start, deadline := state.window(session)
		if submittedAt.After(deadline) {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		elapsed := submittedAt.Sub(start)
		if elapsed < time.Duration(cells)*slantMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = grid
		stored, marshalErr := common.Marshal(state)
		if marshalErr != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "斜线网格", rule, session, skillOutcome{
			Deadline:         deadline,
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*slantSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "size": state.Size, "won": true},
			State:            string(stored),
			RequireSameState: true,
		})
		if result == nil {
			return
		}
		slantStarts.Delete(slantSessionKey(session))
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
