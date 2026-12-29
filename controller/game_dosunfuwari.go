/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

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
	"github.com/QuantumNous/new-api/pkg/dosunfuwari"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameDosunfuwari = "dosunfuwari"
	// Use the board area so every correct solution earns the same time credit.
	dosunfuwariMinCellTime    = 250 * time.Millisecond
	dosunfuwariSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameDosunfuwari,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameDosunfuwari, ctx.Setting.Dosunfuwari)
			if err != nil {
				common.SysError(fmt.Sprintf("failed to load dosunfuwari info for user %d: %v", ctx.UserId, err))
				return nil, errors.New(common.TranslateMessage(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = dosunfuwari.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("dosunfuwari-state"), GetDosunfuwariState)
			group.POST("/start", middleware.GamePlayRateLimit("dosunfuwari-start"), StartDosunfuwari)
			limit := middleware.GamePlayRateLimit("dosunfuwari-finish")
			group.POST("/finish", limit, FinishDosunfuwari)
			group.POST("/submit", limit, FinishDosunfuwari)
		},
	})
}

type dosunfuwariState struct {
	dosunfuwari.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type dosunfuwariClockKey struct {
	userID, sessionID int
	seed              int64
}

func dosunfuwariClockFor(session *model.GameSession) dosunfuwariClockKey {
	return dosunfuwariClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var dosunfuwariStarts = hot.NewHotCache[dosunfuwariClockKey, time.Time](hot.LRU, 16384).Build()

type dosunfuwariWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s dosunfuwariState) window(session *model.GameSession) dosunfuwariWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := dosunfuwariStarts.Get(dosunfuwariClockFor(session))
	return dosunfuwariWindow{start: start, deadline: deadline, local: local}
}

func (w dosunfuwariWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w dosunfuwariWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s dosunfuwariState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "walls": s.Walls, "regions": s.Regions}
}

// Match names exactly, including escaped spellings. Consume each target
// only once so duplicate fields cannot collapse during unmarshalling.
// Only the persisted region matrix may contain negative labels.
func dosunfuwariFields(raw string, targets map[string]any, stored bool, optional ...string) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	// Bound slice allocations before decoding. The largest matrix
	// contains n rows and n*n region IDs.
	const width = dosunfuwari.MaxSize
	ok := true
	seen := make(map[string]bool)
	optionalFields := make(map[string]bool, len(optional))
	for _, name := range optional {
		optionalFields[name] = true
	}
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
		ok = !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-0") &&
			(stored && name == "regions" || !strings.Contains(value.Raw, "-")) &&
			strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < width*width &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	if !ok {
		return false
	}
	for name := range targets {
		if !optionalFields[name] && !seen[name] {
			return false
		}
	}
	return true
}

func decodeDosunfuwariRequest(c *gin.Context, fields map[string]any, optional ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && dosunfuwariFields(string(body), fields, false, optional...)
}

func loadDosunfuwariState(c *gin.Context, session *model.GameSession) *dosunfuwariState {
	var state dosunfuwariState
	ok := dosunfuwariFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size, "walls": &state.Walls, "regions": &state.Regions, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartDosunfuwari(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDosunfuwari) {
		return
	}
	var level int
	if !decodeDosunfuwariRequest(c, map[string]any{"level": &level}) || dosunfuwari.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameDosunfuwari, userID) {
		return
	}
	seed, err := newGameSeed()
	var state dosunfuwariState
	if err == nil {
		state.Puzzle, _, err = dosunfuwari.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameDosunfuwari, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start dosunfuwari for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish the transaction timestamp only once the new round commits.
	dosunfuwariStarts.Set(dosunfuwariClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetDosunfuwariState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDosunfuwari) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameDosunfuwari)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadDosunfuwariState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishDosunfuwari(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDosunfuwari) {
		return
	}
	var id int
	var level, size *int
	var grid [][]int
	if !decodeDosunfuwariRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"grid": &grid,
	}, "level", "size") || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameDosunfuwari)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameDosunfuwari, id)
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
	state := loadDosunfuwariState(c, session)
	if state == nil {
		return
	}
	window := state.window(session)
	elapsed := window.elapsed(submittedAt)
	if session.Status == model.GameSessionStatusPlaying && (elapsed < 0 || window.expired()) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted placement before returning even a settled receipt.
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !dosunfuwari.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Dosunfuwari
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := state.Size * state.Size
		if elapsed < time.Duration(count)*dosunfuwariMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "沉浮气球", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*dosunfuwariSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	dosunfuwariStarts.Delete(dosunfuwariClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
