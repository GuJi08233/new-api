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
	"github.com/QuantumNous/new-api/pkg/aquarium"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameAquarium           = "aquarium"
	aquariumMinCellTime    = time.Second / 4
	aquariumSecondsPerCell = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameAquarium,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameAquarium, ctx.Setting.Aquarium)
			if err != nil {
				return nil, err
			}
			info["levels"] = aquarium.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("aquarium-state"), GetAquariumState)
			group.POST("/start", middleware.GamePlayRateLimit("aquarium-start"), StartAquarium)
			finishLimit := middleware.GamePlayRateLimit("aquarium-finish")
			group.POST("/submit", finishLimit, FinishAquarium)
			// The shared pending-replay client submits to /finish.
			group.POST("/finish", finishLimit, FinishAquarium)
		},
	})
}

// A serialized Unix timestamp loses Go's monotonic reading. Keep an offset
// from this process's origin as well, without an in-memory map of sessions.
var aquariumClockOrigin = time.Now()

type aquariumState struct {
	aquarium.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
}

func (s aquariumState) elapsed(session *model.GameSession) time.Duration {
	now := time.Now()
	if s.ClockOriginNS == aquariumClockOrigin.UnixNano() {
		return now.Sub(aquariumClockOrigin) - s.ClockOffset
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
func (s aquariumState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"size":       s.Size,
		"tanks":      s.Tanks,
		"row_clues":  s.RowClues,
		"col_clues":  s.ColClues,
	}
}

func decodeAquariumRequest(c *gin.Context, target any, fields ...string) bool {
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

func StartAquarium(c *gin.Context) {
	if !requireGameEnabled(c, gameAquarium) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if !decodeAquariumRequest(c, &req, "difficulty") || aquarium.Size(req.Difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state aquariumState
	session := startSkillSession(c, gameAquarium, func(seed uint32) (string, error) {
		p, _, err := aquarium.Generate(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		now := time.Now()
		state = aquariumState{
			Puzzle:        p,
			StartedAtNS:   now.UnixNano(),
			ClockOriginNS: aquariumClockOrigin.UnixNano(),
			ClockOffset:   now.Sub(aquariumClockOrigin),
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetAquariumState(c *gin.Context) {
	if !requireGameEnabled(c, gameAquarium) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameAquarium)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state aquariumState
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

// A JSON null decoded into an int silently becomes a dry cell. Accept only
// the literal digits 0 and 1, including on retries of a settled session.
type aquariumGrid [][]int

func (grid *aquariumGrid) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if err := common.Unmarshal(data, &rows); err != nil {
		return err
	}
	n := len(rows)
	if n < aquarium.Size(1) || n > aquarium.Size(len(aquarium.Levels)) {
		return errors.New("invalid aquarium grid size")
	}
	decoded := make([][]int, n)
	for r, row := range rows {
		if len(row) != n {
			return errors.New("invalid aquarium row length")
		}
		decoded[r] = make([]int, n)
		for c, cell := range row {
			if len(cell) != 1 || (cell[0] != '0' && cell[0] != '1') {
				return errors.New("invalid aquarium cell")
			}
			decoded[r][c] = int(cell[0] - '0')
		}
	}
	*grid = decoded
	return nil
}

func FinishAquarium(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameAquarium) {
		return
	}
	var req struct {
		SessionID  int          `json:"session_id"`
		Grid       aquariumGrid `json:"grid"`
		Difficulty *int         `json:"difficulty"`
		Size       *int         `json:"size"`
	}
	if !decodeAquariumRequest(c, &req, "session_id", "grid", "difficulty", "size") || req.SessionID <= 0 || len(req.Grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return the receipt before checking a retry.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameAquarium, req.SessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state aquariumState
	if common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if (req.Difficulty != nil && *req.Difficulty != state.Difficulty) ||
		(req.Size != nil && *req.Size != state.Size) || !aquarium.Verify(state.Puzzle, req.Grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Aquarium
	detail := gin.H{"difficulty": state.Difficulty, "size": state.Size, "won": true}
	var result gin.H
	if session.Status == model.GameSessionStatusFinished {
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	} else {
		cells := state.Size * state.Size
		if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(cells)*aquariumMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "蓄水池谜题", rule, session, skillOutcome{
			Score:   state.Difficulty,
			Seconds: min(int(elapsed/time.Second), cells*aquariumSecondsPerCell),
			Detail:  detail,
		})
		if result == nil {
			return
		}
	}
	// Both paths can return a persisted receipt (including a lost race).
	// Never pass through raw audit detail or extra fields from the shared view.
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "detail": detail,
		"reward": result["reward"], "limited_by": result["limited_by"],
		"balance": result["balance"], "best_score": result["best_score"],
		"progress": result["progress"], "rule": result["rule"],
		"free_daily_limit": result["free_daily_limit"],
	})
}
