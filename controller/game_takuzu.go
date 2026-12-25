package controller

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/takuzu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameTakuzu           = "takuzu"
	takuzuMinCellTime    = 500 * time.Millisecond
	takuzuSecondsPerCell = 6
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTakuzu,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameTakuzu, ctx.Setting.Takuzu)
			if err != nil {
				return nil, err
			}
			info["levels"] = takuzu.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("takuzu-state"), GetTakuzuState)
			group.POST("/start", middleware.GamePlayRateLimit("takuzu-start"), StartTakuzu)
			group.POST("/finish", middleware.GamePlayRateLimit("takuzu-finish"), FinishTakuzu)
		},
	})
}

type takuzuState struct {
	Puzzle      takuzu.Puzzle `json:"puzzle"`
	StartedAtNS int64         `json:"started_at_ns"`
	Grid        []int         `json:"grid,omitempty"`
}

func (s takuzuState) elapsed(session *model.GameSession) time.Duration {
	start := time.Unix(0, s.StartedAtNS)
	if s.StartedAtNS > 0 {
		// Preparing a puzzle and inserting its session can cross a wall-clock
		// second. CreatedAt is only second precision, so use it as a lower
		// bound without rounding a precise start backwards.
		if created := time.Unix(session.CreatedAt, 0); created.After(start) {
			start = created
		}
	}
	return time.Since(start)
}

// takuzuView is an explicit public allow-list. In particular, the server
// never returns the seed, a complete solution, or private timing metadata.
func takuzuView(session *model.GameSession, puzzle takuzu.Puzzle) gin.H {
	return gin.H{
		"session_id": session.Id,
		"size":       puzzle.Size,
		"givens":     puzzle.Givens,
	}
}

func decodeTakuzuRequest(c *gin.Context, target any, required ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(body, target) != nil {
		return false
	}
	// Keep each endpoint's envelope narrow. Size is the only optional field
	// on /finish, while /start accepts difficulty alone.
	allowed := make(map[string]bool, len(required)+1)
	for _, name := range required {
		allowed[name] = true
	}
	if slices.Contains(required, "grid") {
		allowed["size"] = true
	}
	seen := make(map[string]bool, len(required))
	valid := true
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		name := key.Str
		if !allowed[name] || seen[name] || value.Type == gjson.Null {
			valid = false
			return false
		}
		seen[name] = true
		return true
	})
	if !valid {
		return false
	}
	for _, name := range required {
		if !seen[name] {
			return false
		}
	}
	return true
}

func loadTakuzuState(c *gin.Context, session *model.GameSession) *takuzuState {
	var state takuzuState
	if common.UnmarshalJsonStr(session.State, &state) != nil || !state.Puzzle.Valid() || state.StartedAtNS <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartTakuzu(c *gin.Context) {
	if !requireGameEnabled(c, gameTakuzu) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if !decodeTakuzuRequest(c, &req, "difficulty") || takuzu.Size(req.Difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state takuzuState
	session := startSkillSession(c, gameTakuzu, func(seed uint32) (string, error) {
		puzzle, _, err := takuzu.Generate(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		state = takuzuState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, takuzuView(session, state.Puzzle))
	}
}

func GetTakuzuState(c *gin.Context) {
	if !requireGameEnabled(c, gameTakuzu) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameTakuzu)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadTakuzuState(c, session)
	if state == nil {
		return
	}
	if elapsed := state.elapsed(session); elapsed < 0 || elapsed > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": takuzuView(session, state.Puzzle)})
}

type takuzuFinishRequest struct {
	SessionID  int   `json:"session_id"`
	Difficulty int   `json:"difficulty"`
	Size       *int  `json:"size"`
	Grid       []int `json:"grid"`
}

func FinishTakuzu(c *gin.Context) {
	if !requireGameEnabled(c, gameTakuzu) {
		return
	}
	var req takuzuFinishRequest
	if !decodeTakuzuRequest(c, &req, "session_id", "difficulty", "grid") || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	session, err := model.GetUserGameSession(c.GetInt("id"), gameTakuzu, req.SessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadTakuzuState(c, session)
	if state == nil {
		return
	}
	puzzle := state.Puzzle
	if req.Difficulty != puzzle.Difficulty || (req.Size != nil && *req.Size != puzzle.Size) || !takuzu.Verify(puzzle, req.Grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if session.Status == model.GameSessionStatusFinished {
		if len(state.Grid) != len(req.Grid) || !slices.Equal(state.Grid, req.Grid) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		respondSettledSkill(c, session, operation_setting.GetGameSetting().Takuzu)
		return
	}
	if session.Status != model.GameSessionStatusPlaying {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := state.elapsed(session)
	if elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	blanks := 0
	for _, given := range puzzle.Givens {
		if given < 0 {
			blanks++
		}
	}
	if elapsed < time.Duration(blanks)*takuzuMinCellTime {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	state.Grid = slices.Clone(req.Grid)
	data, err := common.Marshal(state)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	rule := operation_setting.GetGameSetting().Takuzu
	result := settleSkillSession(c, "双色数独", rule, session, skillOutcome{
		State: string(data), RequireSameState: true,
		Score:   puzzle.Difficulty,
		Seconds: min(int(elapsed/time.Second), blanks*takuzuSecondsPerCell),
		Detail:  gin.H{"difficulty": puzzle.Difficulty, "size": puzzle.Size, "blanks": blanks, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
