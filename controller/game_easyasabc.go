package controller

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/easyasabc"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameEasyAsABC = "easyasabc"
	// Use the same per-cell limits as Futoshiki, with every cell editable.
	easyasabcMinCellTime    = 500 * time.Millisecond
	easyasabcSecondsPerCell = 15
	easyasabcTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameEasyAsABC,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameEasyAsABC, ctx.Setting.EasyAsABC)
			if err != nil {
				return nil, err
			}
			info["levels"] = easyasabc.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("easyasabc-state"), GetEasyAsABCState)
			group.POST("/start", middleware.GamePlayRateLimit("easyasabc-start"), StartEasyAsABC)
			limit := middleware.GamePlayRateLimit("easyasabc-finish")
			group.POST("/submit", limit, FinishEasyAsABC)
			group.POST("/finish", limit, FinishEasyAsABC)
		},
	})
}

type easyasabcClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var easyasabcStarts = hot.NewHotCache[easyasabcClockKey, time.Time](hot.LRU, 16384).Build()

func easyasabcKey(session *model.GameSession) easyasabcClockKey {
	return easyasabcClockKey{session.UserId, session.Id, session.Seed}
}

type easyasabcState struct {
	easyasabc.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// All public fields are nonnegative integers or matrices of them. Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeEasyAsABC(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	valid := true
	remaining := len(targets)
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		dest, known := targets[name]
		if !known {
			valid = stored
			return valid
		}
		// Decoding null or negative zero as a blank would change the puzzle.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			strings.Count(value.Raw, "[") > easyasabc.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= easyasabc.MaxSize*easyasabc.MaxSize ||
			common.UnmarshalJsonStr(value.Raw, dest) != nil {
			valid = false
			return false
		}
		targets[name] = nil
		remaining--
		return true
	})
	// The generator issues perimeter-only rounds. A stored board may
	// additionally pin some of its letters.
	return valid && (remaining == 0 || (stored && remaining == 1 && targets["givens"] != nil))
}

func easyasabcRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeEasyAsABC(string(body), targets, false)
}

func (s *easyasabcState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeEasyAsABC(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size,
		"top": &s.Top, "bottom": &s.Bottom, "left": &s.Left, "right": &s.Right,
		"givens": &s.Givens, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type easyasabcWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s easyasabcState) playWindow(session *model.GameSession) easyasabcWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := easyasabcStarts.Get(easyasabcKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(easyasabcTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return easyasabcWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w easyasabcWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s easyasabcState) view(id int) gin.H {
	view := gin.H{
		"session_id": id, "level": s.Level, "size": s.Size,
		"top": s.Top, "bottom": s.Bottom, "left": s.Left, "right": s.Right,
	}
	if s.Givens != nil {
		view["givens"] = s.Givens
	}
	return view
}

func StartEasyAsABC(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameEasyAsABC) {
		return
	}
	var level int
	if !easyasabcRequest(c, map[string]any{"level": &level}) || easyasabc.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state easyasabcState
	var start time.Time
	session := startSkillSession(c, gameEasyAsABC, func(seed uint32) (string, error) {
		puzzle, _, err := easyasabc.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = easyasabcState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		easyasabcStarts.Set(easyasabcKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetEasyAsABCState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameEasyAsABC) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameEasyAsABC)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state easyasabcState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(easyasabcTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishEasyAsABC(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameEasyAsABC) {
		return
	}
	var id int
	var grid [][]int
	if !easyasabcRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameEasyAsABC)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameEasyAsABC, id)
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
	var state easyasabcState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !easyasabc.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().EasyAsABC
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		window := state.playWindow(session)
		deadline := window.start.Add(easyasabcTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*easyasabcMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "字母视线", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*easyasabcSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		easyasabcStarts.Delete(easyasabcKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	view := gin.H{}
	for _, k := range []string{"session_id", "score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"} {
		view[k] = result[k]
	}
	common.ApiSuccess(c, view)
}
