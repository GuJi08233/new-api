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
	"github.com/QuantumNous/new-api/pkg/fillomino"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameFillomino           = "fillomino"
	fillominoMinCellTime    = time.Second / 4
	fillominoSecondsPerCell = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameFillomino,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameFillomino, ctx.Setting.Fillomino)
			if err != nil {
				return nil, err
			}
			info["levels"] = fillomino.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("fillomino-state"), GetFillominoState)
			group.POST("/start", middleware.GamePlayRateLimit("fillomino-start"), StartFillomino)
			limit := middleware.GamePlayRateLimit("fillomino-finish")
			group.POST("/submit", limit, FinishFillomino)
			group.POST("/finish", limit, FinishFillomino)
		},
	})
}

type fillominoClockKey struct {
	userID, sessionID int
	seed              int64
}

// A bounded cache retains the monotonic reading locally. After eviction or
// restart use the persisted nanoseconds, never a rounded-down start.
var fillominoStarts = hot.NewHotCache[fillominoClockKey, time.Time](hot.LRU, 16384).Build()

func fillominoKey(session *model.GameSession) fillominoClockKey {
	return fillominoClockKey{session.UserId, session.Id, session.Seed}
}

type fillominoState struct {
	fillomino.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
	// Only the winning submission can replay its receipt.
	Grid fillominoGrid `json:"grid,omitempty"`
}

func (s *fillominoState) load(session *model.GameSession) bool {
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil && s.StartedAtNS > 0 && s.Valid()
}

func (s fillominoState) startTime(session *model.GameSession) time.Time {
	if start, found, _ := fillominoStarts.Get(fillominoKey(session)); found {
		return start
	}
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		return time.Unix(session.CreatedAt, 0)
	}
	return start
}

func (s fillominoState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"size":       s.Size,
		"max_digit":  s.MaxDigit,
		"clues":      s.Clues,
	}
}

// Unmarshal validates the full document. Inspect the original keys too,
// since the decoder accepts duplicate and case-folded field names.
func decodeFillominoRequest(c *gin.Context, target any, fields ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.GetJsonType(body) != "object" || common.Unmarshal(body, target) != nil {
		return false
	}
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

func StartFillomino(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameFillomino) {
		return
	}
	var req struct {
		Level int `json:"level"`
	}
	if !decodeFillominoRequest(c, &req, "level") || req.Level < 1 || req.Level > len(fillomino.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state fillominoState
	var start time.Time
	session := startSkillSession(c, gameFillomino, func(seed uint32) (string, error) {
		p, _, err := fillomino.Generate(req.Level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = fillominoState{Puzzle: p, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		fillominoStarts.Set(fillominoKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetFillominoState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameFillomino) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameFillomino)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state fillominoState
	if state.load(session) {
		elapsed := time.Since(state.startTime(session))
		if elapsed >= 0 && elapsed <= skillSessionTTL*time.Second {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

// fillominoGrid decodes each scalar literally. In particular, null, -0,
// floating-point spellings and strings never become a zero cell by accident.
type fillominoGrid [][]int

func (grid *fillominoGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if err := common.Unmarshal(data, &rows); err != nil {
		return err
	}
	size := len(rows)
	if !slices.ContainsFunc(fillomino.Levels, func(level fillomino.Level) bool { return level.Size == size }) {
		return errors.New("invalid fillomino dimensions")
	}
	decoded := make([][]int, size)
	for r, row := range rows {
		if len(row) != size {
			return errors.New("invalid fillomino row")
		}
		decoded[r] = make([]int, size)
		for c, raw := range row {
			// All three levels use single digits from 1 to the board width.
			if len(raw) != 1 || raw[0] < '1' || raw[0] > '0'+byte(size) {
				return errors.New("invalid fillomino cell")
			}
			decoded[r][c] = int(raw[0] - '0')
		}
	}
	*grid = decoded
	return nil
}

func FinishFillomino(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameFillomino) {
		return
	}
	var req struct {
		SessionID int           `json:"session_id"`
		Grid      fillominoGrid `json:"grid"`
		Level     *int          `json:"level"`
	}
	if !decodeFillominoRequest(c, &req, "session_id", "grid", "level") || req.SessionID <= 0 || len(req.Grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameFillomino)
	if err == nil && session != nil && session.Id > req.SessionID {
		session, err = model.GetUserGameSession(userID, gameFillomino, req.SessionID)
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
	var state fillominoState
	if !state.load(session) || (req.Level != nil && *req.Level != state.Level) ||
		!fillomino.Verify(state.Puzzle, req.Grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Fillomino
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusPlaying:
		start := state.startTime(session)
		elapsed := submittedAt.Sub(start)
		if elapsed > skillSessionTTL*time.Second {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*fillominoMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.Grid = req.Grid
		stored, err := common.Marshal(state)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		result = settleSkillSession(c, "填数分格", rule, session, skillOutcome{
			Deadline:         start.Add(skillSessionTTL * time.Second),
			State:            string(stored),
			RequireSameState: true,
			Score:            state.Level,
			Seconds:          min(int(elapsed/time.Second), cells*fillominoSecondsPerCell),
			Detail:           gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		fillominoStarts.Delete(fillominoKey(session))
	case model.GameSessionStatusFinished:
		if !slices.EqualFunc(state.Grid, req.Grid, slices.Equal[[]int]) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	common.ApiSuccess(c, fillominoReceipt(session.Id, result))
}

func fillominoReceipt(sessionID int, result gin.H) gin.H {
	return gin.H{
		"session_id": sessionID, "score": result["score"], "reward": result["reward"],
		"balance": result["balance"], "best_score": result["best_score"], "limited_by": result["limited_by"],
		"progress": result["progress"], "rule": result["rule"], "free_daily_limit": result["free_daily_limit"],
	}
}
