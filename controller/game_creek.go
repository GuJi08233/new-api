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
	"github.com/QuantumNous/new-api/pkg/creek"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameCreek           = "creek"
	creekMinCellTime    = time.Second
	creekSecondsPerCell = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameCreek,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameCreek, ctx.Setting.Creek)
			if err != nil {
				return nil, err
			}
			info["levels"] = creek.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("creek-state"), GetCreekState)
			group.POST("/start", middleware.GamePlayRateLimit("creek-start"), StartCreek)
			limit := middleware.GamePlayRateLimit("creek-finish")
			group.POST("/submit", limit, FinishCreek)
			group.POST("/finish", limit, FinishCreek)
		},
	})
}

type creekGrid [][]int

func (grid *creekGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if common.Unmarshal(data, &rows) != nil {
		return errors.New("invalid creek grid")
	}
	n := len(rows)
	if !slices.ContainsFunc(creek.Levels, func(level creek.Level) bool { return level.Size == n }) {
		return errors.New("invalid creek grid size")
	}
	decoded := make(creekGrid, n)
	for r, row := range rows {
		if len(row) != n {
			return errors.New("invalid creek grid dimensions")
		}
		decoded[r] = make([]int, n)
		for c, value := range row {
			switch string(value) {
			case "0":
				continue
			case "1":
				decoded[r][c] = 1
			default:
				return errors.New("invalid creek cell")
			}
		}
	}
	*grid = decoded
	return nil
}

type creekState struct {
	creek.Puzzle
	StartedAtNS int64     `json:"started_at_ns"`
	Grid        creekGrid `json:"grid,omitempty"`
}

type creekClockKey struct {
	userID, sessionID int
	seed              int64
}

// Bound abandoned starts even if a player repeatedly opens new boards.
var creekStarts = hot.NewHotCache[creekClockKey, time.Time](hot.LRU, 16384).Build()

func creekSessionKey(session *model.GameSession) creekClockKey {
	return creekClockKey{session.UserId, session.Id, session.Seed}
}

// Pin the local monotonic reading for the entire request, including lock
// waits. After a restart the persisted clocks can only narrow the window.
func (state creekState) window(session *model.GameSession) (time.Time, time.Time) {
	start, cached, _ := creekStarts.Get(creekSessionKey(session))
	if !cached {
		start = time.Unix(0, state.StartedAtNS)
	}
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The database timestamp has only second precision.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL+1, -1)
	} else if !cached && session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return start, deadline
}

func (state creekState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": state.Level, "size": state.Size, "clues": state.Clues}
}

// creekFields parses one complete object and rejects unknown names, duplicate
// names, nulls, a second JSON document, and trailing bytes.
func creekFields(c *gin.Context, allowed ...string) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil
	}
	var fields map[string]json.RawMessage
	if common.Unmarshal(body, &fields) != nil || fields == nil || len(fields) != len(allowed) {
		return nil
	}
	allowedNames := make(map[string]struct{}, len(allowed))
	for _, name := range allowed {
		allowedNames[name] = struct{}{}
	}
	// Walk the original object so duplicate names cannot disappear when the
	// JSON object is decoded into a map. gjson returns decoded key strings, so
	// escaped aliases are checked against the same allowlist as plain names.
	seen := make(map[string]struct{}, len(allowed))
	valid := true
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		if value.Type == gjson.Null {
			valid = false
			return false
		}
		if _, ok := allowedNames[key.Str]; !ok {
			valid = false
			return false
		}
		if _, ok := seen[key.Str]; ok {
			valid = false
			return false
		}
		seen[key.Str] = struct{}{}
		return true
	})
	if !valid || len(seen) != len(allowed) {
		return nil
	}
	for _, name := range allowed {
		if _, ok := fields[name]; !ok {
			return nil
		}
	}
	return fields
}

func (state *creekState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 &&
		common.UnmarshalJsonStr(session.State, state) == nil && state.StartedAtNS > 0 && state.Valid()
}

func StartCreek(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCreek) {
		return
	}
	fields := creekFields(c, "level")
	var level int
	if fields == nil || common.Unmarshal(fields["level"], &level) != nil || creek.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state creekState
	var started time.Time
	session := startSkillSession(c, gameCreek, func(seed uint32) (string, error) {
		puzzle, _, err := creek.Generate(level, seed)
		if err != nil {
			return "", err
		}
		started = time.Now()
		state = creekState{Puzzle: puzzle, StartedAtNS: started.UnixNano()}
		data, marshalErr := common.Marshal(state)
		return string(data), marshalErr
	})
	if session != nil {
		creekStarts.Set(creekSessionKey(session), started)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetCreekState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCreek) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameCreek)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var state creekState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	start, deadline := state.window(session)
	now := time.Now()
	if now.Before(start) || now.After(deadline) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishCreek(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameCreek) {
		return
	}
	fields := creekFields(c, "session_id", "grid")
	var id int
	var grid creekGrid
	if fields == nil || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		common.Unmarshal(fields["grid"], &grid) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameCreek)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameCreek, id)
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
	var state creekState
	if !state.load(session) || !creek.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Creek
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
		if elapsed < time.Duration(cells)*creekMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = grid
		stored, marshalErr := common.Marshal(state)
		if marshalErr != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "溪流连白", rule, session, skillOutcome{
			Deadline:         deadline,
			Expired:          func() bool { return time.Since(start) > skillSessionTTL*time.Second },
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*creekSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "size": state.Size, "won": true},
			State:            string(stored),
			RequireSameState: true,
		})
		if result == nil {
			return
		}
		creekStarts.Delete(creekSessionKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
