package controller

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/yajikazu"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameYajikazu = "yajikazu"
	// A full board must take a short, measurable amount of time. The elapsed
	// time is capped by the board area before it reaches reward accounting.
	yajikazuMinCellTime    = 250 * time.Millisecond
	yajikazuSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameYajikazu,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameYajikazu, ctx.Setting.Yajikazu)
			if err != nil {
				return nil, err
			}
			info["levels"] = yajikazu.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("yajikazu-state"), GetYajikazuState)
			group.POST("/start", middleware.GamePlayRateLimit("yajikazu-start"), StartYajikazu)
			limit := middleware.GamePlayRateLimit("yajikazu-finish")
			group.POST("/submit", limit, FinishYajikazu)
			group.POST("/finish", limit, FinishYajikazu)
		},
	})
}

type yajikazuClockKey struct {
	userID, sessionID int
	seed              int64
}

var yajikazuStarts = hot.NewHotCache[yajikazuClockKey, time.Time](hot.LRU, 16384).Build()

func yajikazuKey(session *model.GameSession) yajikazuClockKey {
	return yajikazuClockKey{session.UserId, session.Id, session.Seed}
}

type yajikazuState struct {
	yajikazu.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// decodeYajikazu rejects duplicate keys, unknown request fields, non-integral
// numbers, negative zero, nulls and trailing bytes before unmarshalling.
func decodeYajikazu(raw string, targets map[string]any, stored bool) bool {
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
		if dest == nil || strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") ||
			strings.Count(value.Raw, "[") > yajikazu.MaxSize+1 ||
			strings.Count(value.Raw, ",") >= 2*yajikazu.MaxSize*yajikazu.MaxSize ||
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

func yajikazuRequest(c *gin.Context, targets map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeYajikazu(string(body), targets, false)
}

func (s *yajikazuState) load(session *model.GameSession) bool {
	var clues [][]json.RawMessage
	if session == nil || session.CreatedAt <= 0 || !decodeYajikazu(session.State, map[string]any{
		"level": &s.Level, "size": &s.Size, "clues": &clues, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || s.Size <= 0 || yajikazu.Size(s.Level) != s.Size || len(clues) != s.Size {
		return false
	}
	// A missing count must never be interpreted as a legitimate zero.
	s.Clues = make([][]yajikazu.Clue, s.Size)
	for r, row := range clues {
		if len(row) != s.Size {
			return false
		}
		s.Clues[r] = make([]yajikazu.Clue, s.Size)
		for c, raw := range row {
			clue := &s.Clues[r][c]
			if !decodeYajikazu(string(raw), map[string]any{"dir": &clue.Dir, "count": &clue.Count}, false) {
				return false
			}
		}
	}
	return s.Valid()
}

type yajikazuWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s yajikazuState) playWindow(session *model.GameSession) yajikazuWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := yajikazuStarts.Get(yajikazuKey(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < wall.Unix() {
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return yajikazuWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w yajikazuWindow) expired() bool {
	now := time.Now()
	return now.Before(w.start) || now.After(w.start.Add(skillSessionTTL*time.Second)) ||
		now.Before(w.wallStart) || now.After(w.wallDeadline)
}

func (s yajikazuState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

func StartYajikazu(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameYajikazu) {
		return
	}
	var level int
	if !yajikazuRequest(c, map[string]any{"level": &level}) || yajikazu.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameYajikazu, userID) {
		return
	}
	seed, err := newGameSeed()
	var state yajikazuState
	if err == nil {
		state.Puzzle, _, err = yajikazu.Generate(level, seed)
	}
	var session *model.GameSession
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameYajikazu, seed, func(start time.Time) (string, error) {
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start yajikazu for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// The local clock also excludes time spent persisting and committing the board.
	yajikazuStarts.Set(yajikazuKey(session), time.Now())
	common.ApiSuccess(c, state.view(session.Id))
}

func GetYajikazuState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameYajikazu) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameYajikazu)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state yajikazuState
	if state.load(session) {
		window := state.playWindow(session)
		if !window.expired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishYajikazu(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameYajikazu) {
		return
	}
	var id int
	var grid [][]int
	if !yajikazuRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameYajikazu)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameYajikazu, id)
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
	var state yajikazuState
	if !state.load(session) || !yajikazu.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Yajikazu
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
		if submittedAt.Before(window.start) || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		cells := state.Size * state.Size
		elapsed := min(submittedAt.Sub(window.start), submittedAt.Sub(window.wallStart))
		if elapsed < time.Duration(cells)*yajikazuMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "箭数消格", rule, session, skillOutcome{
			Deadline: window.start.Add(skillSessionTTL * time.Second),
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*yajikazuSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
		yajikazuStarts.Delete(yajikazuKey(session))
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
