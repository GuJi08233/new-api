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
	"github.com/QuantumNous/new-api/pkg/hanoi"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameHanoi           = "hanoi"
	hanoiMinMoveTime    = time.Second / 4
	hanoiSecondsPerMove = 6
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHanoi,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameHanoi, ctx.Setting.Hanoi)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("hanoi-state"), GetHanoiState)
			group.POST("/start", middleware.GamePlayRateLimit("hanoi-start"), StartHanoi)
			group.POST("/finish", middleware.GamePlayRateLimit("hanoi-finish"), FinishHanoi)
		},
	})
}

// Unmarshal validates the entire document, including any trailing bytes.
// Inspect the original keys too: decoding into a struct folds case and
// overwrites duplicate fields, including names written with JSON escapes.
func decodeHanoiRequest(c *gin.Context, target any, fields ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || common.Unmarshal(body, target) != nil {
		return false
	}
	seen := make(map[string]bool, len(fields))
	valid := true
	gjson.ParseBytes(body).ForEach(func(key, value gjson.Result) bool {
		name := key.Str
		if !slices.Contains(fields, name) || seen[name] || value.Type == gjson.Null {
			valid = false
			return false
		}
		seen[name] = true
		return true
	})
	return valid && len(seen) == len(fields)
}

type hanoiState struct {
	Difficulty  int         `json:"difficulty"`
	StartedAtNS int64       `json:"started_at_ns"`
	Moves       hanoi.Moves `json:"moves,omitempty"`
}

func (s hanoiState) elapsed(session *model.GameSession) time.Duration {
	// Preparing the state and creating the row can straddle a second.
	// Never round the start backwards to the beginning of that second.
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return time.Since(start)
}

func hanoiView(session *model.GameSession, game *hanoi.Game, elapsed time.Duration) gin.H {
	return gin.H{
		"session_id": session.Id, "difficulty": game.Difficulty,
		"disks": game.Disks, "minimum_moves": game.MinimumMoves(), "max_moves": hanoi.MaxMoves,
		"started_at": session.CreatedAt, "elapsed": max(0, int64(elapsed/time.Second)),
	}
}

func StartHanoi(c *gin.Context) {
	if !requireGameEnabled(c, gameHanoi) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if !decodeHanoiRequest(c, &req, "difficulty") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	game, err := hanoi.New(req.Difficulty)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	state := hanoiState{Difficulty: game.Difficulty}
	session := startSkillSession(c, gameHanoi, func(_ uint32) (string, error) {
		state.StartedAtNS = time.Now().UnixNano()
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, hanoiView(session, game, state.elapsed(session)))
	}
}

func GetHanoiState(c *gin.Context) {
	if !requireGameEnabled(c, gameHanoi) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameHanoi)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state hanoiState
	// The former step-by-step game had different disk counts and no
	// nanosecond timestamp. Its unfinished sessions cannot be resumed.
	if session == nil || common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	elapsed := state.elapsed(session)
	game, err := hanoi.New(state.Difficulty)
	if err != nil || elapsed < 0 || elapsed > skillSessionTTL*time.Second {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": hanoiView(session, game, elapsed)})
}

func FinishHanoi(c *gin.Context) {
	if !requireGameEnabled(c, gameHanoi) {
		return
	}
	var req struct {
		SessionID  int         `json:"session_id"`
		Difficulty int         `json:"difficulty"`
		Moves      hanoi.Moves `json:"moves"`
	}
	if !decodeHanoiRequest(c, &req, "session_id", "difficulty", "moves") || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Even a retry must contain a complete legal solution for this session.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameHanoi, req.SessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state hanoiState
	if common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 || req.Difficulty != state.Difficulty {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	elapsed := state.elapsed(session)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	game, err := hanoi.Replay(state.Difficulty, req.Moves)
	if err != nil || elapsed < time.Duration(len(req.Moves))*hanoiMinMoveTime {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Hanoi
	if session.Status == model.GameSessionStatusFinished {
		if !slices.Equal(req.Moves, state.Moves) {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		respondSettledSkill(c, session, rule)
		return
	}
	if session.Status != model.GameSessionStatusPlaying {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Bind retries to the accepted solution, including concurrent submissions.
	// Only the private session stores the moves. The public detail stays small.
	state.Moves = req.Moves
	data, err := common.Marshal(state)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	// Reversible detours must not inflate the upper bound on credited time.
	result := settleSkillSession(c, "汉诺塔", rule, session, skillOutcome{
		State:            string(data),
		RequireSameState: true,
		Score:            game.Difficulty,
		Seconds:          min(int(elapsed/time.Second), game.MinimumMoves()*hanoiSecondsPerMove),
		Detail: gin.H{
			"difficulty": game.Difficulty, "disks": game.Disks, "won": true,
			"moves": game.Moves, "minimum_moves": game.MinimumMoves(), "optimal": game.Optimal(),
		},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
