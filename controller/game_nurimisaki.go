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
	"github.com/QuantumNous/new-api/pkg/nurimisaki"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameNurimisaki = "nurimisaki"
	// Time is bounded by board area so alternative solutions with fewer
	// black squares receive the same credit for the same puzzle.
	nurimisakiMinCellTime    = 250 * time.Millisecond
	nurimisakiSecondsPerCell = 5
	nurimisakiTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameNurimisaki,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameNurimisaki, ctx.Setting.Nurimisaki)
			if err != nil {
				return nil, err
			}
			info["levels"] = nurimisaki.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("nurimisaki-state"), GetNurimisakiState)
			group.POST("/start", middleware.GamePlayRateLimit("nurimisaki-start"), StartNurimisaki)
			limit := middleware.GamePlayRateLimit("nurimisaki-finish")
			group.POST("/submit", limit, FinishNurimisaki)
			group.POST("/finish", limit, FinishNurimisaki)
		},
	})
}

type nurimisakiClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var nurimisakiStarts = hot.NewHotCache[nurimisakiClockKey, time.Time](hot.LRU, 16384).Build()

func nurimisakiKey(session *model.GameSession) nurimisakiClockKey {
	return nurimisakiClockKey{session.UserId, session.Id, session.Seed}
}

type nurimisakiState struct {
	nurimisaki.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Only stored clues allow -1 (a circle with no number). Walking
// the original names also catches escaped duplicates before they collapse.
// Only persisted sessions can contain additional private metadata.
func decodeNurimisaki(raw string, targets map[string]any, stored bool) bool {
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
		// Go would otherwise decode null and negative zero as absent clues.
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-0") ||
			strings.Count(value.Raw, "[") > nurimisaki.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= nurimisaki.MaxSize*nurimisaki.MaxSize ||
			common.UnmarshalJsonStr(value.Raw, dest) != nil {
			valid = false
			return false
		}
		targets[name] = nil
		remaining--
		return true
	})
	return valid && remaining == 0
}

func nurimisakiRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeNurimisaki(string(body), targets, false)
}

func (s *nurimisakiState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && decodeNurimisaki(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

// Keep the local monotonic reading separate from wall time. A jump forward
// must not earn extra seconds, and neither clock may extend the other's TTL.
type nurimisakiWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s nurimisakiState) playWindow(session *model.GameSession) nurimisakiWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := nurimisakiStarts.Get(nurimisakiKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(nurimisakiTTL)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return nurimisakiWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w nurimisakiWindow) wallExpired() bool {
	now := time.Now()
	return now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s nurimisakiState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues,
	}
}

func StartNurimisaki(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNurimisaki) {
		return
	}
	var level int
	if !nurimisakiRequest(c, map[string]any{"level": &level}) || nurimisaki.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state nurimisakiState
	var start time.Time
	session := startSkillSession(c, gameNurimisaki, func(seed uint32) (string, error) {
		puzzle, _, err := nurimisaki.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = nurimisakiState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		nurimisakiStarts.Set(nurimisakiKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetNurimisakiState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNurimisaki) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameNurimisaki)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state nurimisakiState
	if state.load(session) {
		window := state.playWindow(session)
		now := time.Now()
		if !now.Before(window.start) && !now.After(window.start.Add(nurimisakiTTL)) && !window.wallExpired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishNurimisaki(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNurimisaki) {
		return
	}
	var id int
	var grid [][]int
	if !nurimisakiRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameNurimisaki)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameNurimisaki, id)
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
	var state nurimisakiState
	// Validate the public clues on every request, including receipt retries.
	// Two different legal solutions can only settle the same session once.
	if !state.load(session) || !nurimisaki.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Nurimisaki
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
		deadline := window.start.Add(nurimisakiTTL)
		if time.Now().After(deadline) || window.wallExpired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Upload and lock wait time cannot make an early submission eligible.
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		cells := state.Size * state.Size
		if elapsed < time.Duration(cells)*nurimisakiMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "涂岬", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.wallExpired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*nurimisakiSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		nurimisakiStarts.Delete(nurimisakiKey(session))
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
