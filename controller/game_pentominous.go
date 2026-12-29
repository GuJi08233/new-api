// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

package controller

import (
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
	"github.com/QuantumNous/new-api/pkg/pentominous"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gamePentominous = "pentominous"
	// Use board area so alternative solutions earn identical time credit.
	pentominousMinCellTime    = 250 * time.Millisecond
	pentominousSecondsPerCell = 6
)

func init() {
	registerGame(&gameDefinition{
		Key:  gamePentominous,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gamePentominous, ctx.Setting.Pentominous)
			if err != nil {
				// The registry sends the returned message directly to the client.
				common.SysError("failed to load pentominous info: " + err.Error())
				return nil, errors.New(common.TranslateMessage(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = pentominous.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("pentominous-state"), GetPentominousState)
			group.POST("/start", middleware.GamePlayRateLimit("pentominous-start"), StartPentominous)
			limit := middleware.GamePlayRateLimit("pentominous-finish")
			group.POST("/finish", limit, FinishPentominous)
			group.POST("/submit", limit, FinishPentominous)
		},
	})
}

type pentominousState struct {
	pentominous.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type pentominousClockKey struct {
	userID, sessionID int
	seed              int64
}

func pentominousClockFor(session *model.GameSession) pentominousClockKey {
	return pentominousClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var pentominousStarts = hot.NewHotCache[pentominousClockKey, time.Time](hot.LRU, 16384).Build()

type pentominousWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s pentominousState) window(session *model.GameSession) pentominousWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := pentominousStarts.Get(pentominousClockFor(session))
	return pentominousWindow{start: start, deadline: deadline, local: local}
}

func (w pentominousWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w pentominousWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s pentominousState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "rows": s.Rows, "cols": s.Cols, "clues": s.Clues}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// All public inputs are unsigned integers or binary matrices.
func pentominousFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	// Bound slice allocations before decoding. Each dimension is at most
	// MaxCols. The public matrices contain only 0 and 1.
	const width = pentominous.MaxCols
	ok := true
	seen := make(map[string]bool)
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if seen[name] {
			ok = false
			return false
		}
		seen[name] = true
		target, known := targets[name]
		if !known {
			// Ignore private metadata on persisted rounds only.
			ok = stored
			return ok
		}
		ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < width*width &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		delete(targets, name)
		return ok
	})
	return ok && len(targets) == 0
}

func decodePentominousRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && pentominousFields(string(body), fields, false)
}

func (s *pentominousState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 || !pentominousFields(session.State, map[string]any{
		"level": &s.Level, "rows": &s.Rows, "cols": &s.Cols, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// A round with all clues erased cannot be an issued puzzle.
	for _, row := range s.Clues {
		for _, clue := range row {
			if clue != pentominous.NoClue {
				return true
			}
		}
	}
	return false
}

func StartPentominous(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gamePentominous) {
		return
	}
	var level int
	if !decodePentominousRequest(c, map[string]any{"level": &level}) || level < 1 || level > len(pentominous.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gamePentominous, userID) {
		return
	}
	seed, err := newGameSeed()
	var state pentominousState
	if err == nil {
		state.Puzzle, _, err = pentominous.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gamePentominous, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start pentominous for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish only after commit, using the same instant as the persisted
	// clocks so cache eviction cannot shift a threshold by the commit delay.
	pentominousStarts.Set(pentominousClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetPentominousState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gamePentominous) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gamePentominous)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state pentominousState
	if !state.load(session) || state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishPentominous(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gamePentominous) {
		return
	}
	var id int
	var walls pentominous.Walls
	if !decodePentominousRequest(c, map[string]any{"session_id": &id, "hWalls": &walls.HWalls, "vWalls": &walls.VWalls}) || id <= 0 || int64(id) > 1<<53-1 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gamePentominous)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gamePentominous, id)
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
	// Validate every solution against the public clues, including receipt retries.
	var state pentominousState
	if !state.load(session) || !pentominous.Verify(state.Puzzle, walls) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Pentominous
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		window := state.window(session)
		elapsed := window.elapsed(submittedAt)
		if elapsed < 0 || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		count := state.Rows * state.Cols
		if elapsed < time.Duration(count)*pentominousMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "五格骨牌", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), max(180, count*pentominousSecondsPerCell)),
			Detail:   gin.H{"level": state.Level, "rows": state.Rows, "cols": state.Cols, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	pentominousStarts.Delete(pentominousClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
