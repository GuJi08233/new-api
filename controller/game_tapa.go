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
	"github.com/QuantumNous/new-api/pkg/tapa"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameTapa           = "tapa"
	tapaMinCellTime    = time.Second
	tapaSecondsPerCell = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTapa,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameTapa, ctx.Setting.Tapa)
			if err != nil {
				return nil, err
			}
			info["levels"] = tapa.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("tapa-state"), GetTapaState)
			group.POST("/start", middleware.GamePlayRateLimit("tapa-start"), StartTapa)
			limit := middleware.GamePlayRateLimit("tapa-finish")
			group.POST("/submit", limit, FinishTapa)
			group.POST("/finish", limit, FinishTapa)
		},
	})
}

type tapaGrid [][]int

func (grid *tapaGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if common.Unmarshal(data, &rows) != nil {
		return errors.New("invalid tapa grid")
	}
	n := len(rows)
	if !validTapaGridSize(n) {
		return errors.New("invalid tapa grid size")
	}
	decoded := make(tapaGrid, n)
	for r, row := range rows {
		if len(row) != n {
			return errors.New("invalid tapa grid dimensions")
		}
		decoded[r] = make([]int, n)
		for c, value := range row {
			switch string(value) {
			case "0":
				decoded[r][c] = 0
			case "1":
				decoded[r][c] = 1
			default:
				return errors.New("invalid tapa cell")
			}
		}
	}
	*grid = decoded
	return nil
}

func validTapaGridSize(size int) bool {
	for _, level := range tapa.Levels {
		if level.Size == size {
			return true
		}
	}
	return false
}

type tapaState struct {
	tapa.Puzzle
	StartedAtNS int64    `json:"started_at_ns"`
	Grid        tapaGrid `json:"grid,omitempty"`
}

type tapaClockKey struct {
	userID, sessionID int
	seed              int64
}

// Bound abandoned starts even if a player repeatedly opens new boards.
var tapaStarts = hot.NewHotCache[tapaClockKey, time.Time](hot.LRU, 16384).Build()

func tapaSessionKey(session *model.GameSession) tapaClockKey {
	return tapaClockKey{session.UserId, session.Id, session.Seed}
}

// Pin the local monotonic reading for the entire request, including lock
// waits. After a restart the persisted clocks can only narrow the window.
func (state tapaState) window(session *model.GameSession) (time.Time, time.Time) {
	start, cached, _ := tapaStarts.Get(tapaSessionKey(session))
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

func (state tapaState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": state.Level, "size": state.Size, "clues": state.Clues}
}

// tapaFields parses one complete object and rejects unknown names, duplicate
// names, nulls, a second JSON document, and trailing bytes.
func tapaFields(c *gin.Context, allowed ...string) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil
	}
	var fields map[string]json.RawMessage
	if common.Unmarshal(body, &fields) != nil || fields == nil || len(fields) != len(allowed) {
		return nil
	}
	// Count original keys, including duplicates that collapsed in the map.
	// Validate names against the decoded map so escaped aliases count too.
	count := 0
	gjson.ParseBytes(body).ForEach(func(_, _ gjson.Result) bool {
		count++
		return count <= len(allowed)
	})
	if count != len(allowed) {
		return nil
	}
	for _, name := range allowed {
		if raw, ok := fields[name]; !ok || string(raw) == "null" {
			return nil
		}
	}
	return fields
}

func (state *tapaState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 &&
		common.UnmarshalJsonStr(session.State, state) == nil && state.StartedAtNS > 0 && state.Valid()
}

func StartTapa(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTapa) {
		return
	}
	fields := tapaFields(c, "level")
	var level int
	if fields == nil || common.Unmarshal(fields["level"], &level) != nil || tapa.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state tapaState
	var started time.Time
	session := startSkillSession(c, gameTapa, func(seed uint32) (string, error) {
		puzzle, _, err := tapa.Generate(level, seed)
		if err != nil {
			return "", err
		}
		started = time.Now()
		state = tapaState{Puzzle: puzzle, StartedAtNS: started.UnixNano()}
		data, marshalErr := common.Marshal(state)
		return string(data), marshalErr
	})
	if session != nil {
		tapaStarts.Set(tapaSessionKey(session), started)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetTapaState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTapa) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameTapa)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var state tapaState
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

func FinishTapa(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameTapa) {
		return
	}
	fields := tapaFields(c, "session_id", "grid")
	var id int
	var grid tapaGrid
	if fields == nil || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		common.Unmarshal(fields["grid"], &grid) != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameTapa)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameTapa, id)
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
	var state tapaState
	if !state.load(session) || !tapa.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Tapa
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
		if elapsed < time.Duration(cells)*tapaMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = grid
		stored, marshalErr := common.Marshal(state)
		if marshalErr != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "黑壁线索", rule, session, skillOutcome{
			Deadline:         deadline,
			Expired:          func() bool { return time.Since(start) > skillSessionTTL*time.Second },
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*tapaSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "size": state.Size, "won": true},
			State:            string(stored),
			RequireSameState: true,
		})
		if result == nil {
			return
		}
		tapaStarts.Delete(tapaSessionKey(session))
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
