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
	"github.com/QuantumNous/new-api/pkg/magnets"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameMagnets           = "magnets"
	magnetsMinCellTime    = time.Second / 4
	magnetsSecondsPerCell = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameMagnets,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameMagnets, ctx.Setting.Magnets)
			if err != nil {
				return nil, err
			}
			info["levels"] = magnets.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("magnets-state"), GetMagnetsState)
			group.POST("/start", middleware.GamePlayRateLimit("magnets-start"), StartMagnets)
			finishLimit := middleware.GamePlayRateLimit("magnets-finish")
			group.POST("/submit", finishLimit, FinishMagnets)
			// The shared pending-replay client submits to /finish.
			group.POST("/finish", finishLimit, FinishMagnets)
		},
	})
}

// A serialized Unix timestamp loses Go's monotonic reading. Keep an offset
// from this process's origin as well, without an in-memory map of sessions.
var magnetsClockOrigin = time.Now()

type magnetsState struct {
	magnets.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
	// Grid is written only when a round is settled. It stays server-side and
	// makes a replay receipt specific to the exact accepted solution, even
	// when the puzzle has multiple legal solutions.
	Grid magnetsGrid `json:"grid,omitempty"`
}

func (s magnetsState) elapsed(session *model.GameSession) time.Duration {
	now := time.Now()
	if s.ClockOriginNS == magnetsClockOrigin.UnixNano() {
		return now.Sub(magnetsClockOrigin) - s.ClockOffset
	}
	// After a restart or on another node, only wall times are comparable.
	// Creation can cross a second after preparing the puzzle. Never round
	// the start backwards to the beginning of a wall-clock second.
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return now.Sub(start)
}

// Both endpoints project exactly these clues, even if private state grows.
func (s magnetsState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"rows":       s.Rows,
		"cols":       s.Cols,
		"dominoes":   s.Dominoes,
		"row_pos":    s.RowPos,
		"row_neg":    s.RowNeg,
		"col_pos":    s.ColPos,
		"col_neg":    s.ColNeg,
	}
}

func decodeMagnetsRequest(c *gin.Context, target any, fields ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(body, target) != nil {
		return false
	}
	// Unmarshal checks the whole document but accepts duplicate or case-folded
	// keys. Inspect each decoded key in the original order, including escapes.
	seen := make(map[string]bool, len(fields))
	valid := true
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		if value.Type == gjson.Null || seen[key.Str] || !slices.Contains(fields, key.Str) {
			valid = false
			return false
		}
		seen[key.Str] = true
		return true
	})
	return valid
}

func StartMagnets(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMagnets) {
		return
	}
	var req struct {
		Level int `json:"level"`
	}
	if !decodeMagnetsRequest(c, &req, "level") || req.Level < 1 || req.Level > len(magnets.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state magnetsState
	session := startSkillSession(c, gameMagnets, func(seed uint32) (string, error) {
		p, _, err := magnets.Generate(req.Level, seed)
		if err != nil {
			return "", err
		}
		now := time.Now()
		state = magnetsState{
			Puzzle:        p,
			StartedAtNS:   now.UnixNano(),
			ClockOriginNS: magnetsClockOrigin.UnixNano(),
			ClockOffset:   now.Sub(magnetsClockOrigin),
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetMagnetsState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMagnets) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameMagnets)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state magnetsState
	if session == nil || common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 || !state.Valid() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	elapsed := state.elapsed(session)
	if elapsed < 0 || elapsed > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

// Decode literal poles before verifying the puzzle. A null decoded into
// an integer would silently become a neutral cell, as would -0.
type magnetsGrid [][]int

func (grid *magnetsGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if err := common.Unmarshal(data, &rows); err != nil {
		return err
	}
	var sized bool
	for _, level := range magnets.Levels {
		if len(rows) == level.Rows && len(rows[0]) == level.Cols {
			sized = true
			break
		}
	}
	if !sized {
		return errors.New("invalid magnets grid dimensions")
	}
	decoded := make([][]int, len(rows))
	for r, row := range rows {
		if len(row) != len(rows[0]) {
			return errors.New("inconsistent magnets row length")
		}
		decoded[r] = make([]int, len(row))
		for c, cell := range row {
			switch string(cell) {
			case "-1":
				decoded[r][c] = -1
			case "0":
				continue
			case "1":
				decoded[r][c] = 1
			default:
				return errors.New("invalid magnetic pole")
			}
		}
	}
	*grid = decoded
	return nil
}

func FinishMagnets(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameMagnets) {
		return
	}
	var req struct {
		SessionID int         `json:"session_id"`
		Grid      magnetsGrid `json:"grid"`
		Level     *int        `json:"level"`
	}
	if !decodeMagnetsRequest(c, &req, "session_id", "grid", "level") || req.SessionID <= 0 || len(req.Grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Only the newest session may still be playing. Older finished
	// sessions remain eligible for a validated, idempotent receipt.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameMagnets)
	if err == nil && session != nil && req.SessionID < session.Id {
		session, err = model.GetUserGameSession(userID, gameMagnets, req.SessionID)
		if err == nil && session.Status != model.GameSessionStatusFinished {
			err = model.ErrGameSessionNotFound
		}
	}
	if errors.Is(err, model.ErrGameSessionNotFound) || (err == nil && (session == nil || session.Id != req.SessionID)) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state magnetsState
	if common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if (req.Level != nil && *req.Level != state.Level) ||
		!magnets.Verify(state.Puzzle, req.Grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Magnets
	var result gin.H
	if session.Status == model.GameSessionStatusFinished {
		if len(state.Grid) == 0 || !sameMagnetsGrid(state.Grid, req.Grid) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	} else {
		cells := state.Rows * state.Cols
		if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(cells)*magnetsMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = req.Grid
		stored, marshalErr := common.Marshal(state)
		if marshalErr != nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "磁铁谜题", rule, session, skillOutcome{
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*magnetsSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "won": true},
			State:            string(stored),
			RequireSameState: true,
		})
		if result == nil {
			return
		}
	}
	// Both paths can return a persisted receipt (including a lost race).
	// Never pass through raw audit detail or extra fields from the shared view.
	common.ApiSuccess(c, gin.H{
		"session_id":       session.Id,
		"score":            result["score"],
		"reward":           result["reward"],
		"limited_by":       result["limited_by"],
		"balance":          result["balance"],
		"best_score":       result["best_score"],
		"progress":         result["progress"],
		"rule":             result["rule"],
		"free_daily_limit": result["free_daily_limit"],
	})
}

func sameMagnetsGrid(a, b magnetsGrid) bool {
	if len(a) != len(b) {
		return false
	}
	for r := range a {
		if len(a[r]) != len(b[r]) {
			return false
		}
		for c := range a[r] {
			if a[r][c] != b[r][c] {
				return false
			}
		}
	}
	return true
}
