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
	"github.com/QuantumNous/new-api/pkg/renban"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameRenban = "renban"
	// Use the board area so every correct solution earns the same time credit.
	renbanMinCellTime    = 250 * time.Millisecond
	renbanSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameRenban,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameRenban, ctx.Setting.Renban)
			if err != nil {
				common.SysError(fmt.Sprintf("failed to load renban info for user %d: %v", ctx.UserId, err))
				return nil, errors.New(common.TranslateMessage(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = renban.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("renban-state"), GetRenbanState)
			group.POST("/start", middleware.GamePlayRateLimit("renban-start"), StartRenban)
			limit := middleware.GamePlayRateLimit("renban-finish")
			group.POST("/finish", limit, FinishRenban)
			group.POST("/submit", limit, FinishRenban)
		},
	})
}

type renbanState struct {
	renban.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type renbanClockKey struct {
	userID, sessionID int
	seed              int64
}

func renbanClockFor(session *model.GameSession) renbanClockKey {
	return renbanClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var renbanStarts = hot.NewHotCache[renbanClockKey, time.Time](hot.LRU, 16384).Build()

type renbanWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s renbanState) window(session *model.GameSession) renbanWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := renbanStarts.Get(renbanClockFor(session))
	return renbanWindow{start: start, deadline: deadline, local: local}
}

func (w renbanWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w renbanWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s renbanState) view(id int) gin.H {
	return gin.H{"session_id": id, "difficulty": s.Difficulty, "size": s.Size, "givens": s.Givens, "cages": s.Cages}
}

// Decode exact, unique field names, including escaped spellings.
// Only persisted rounds may include private metadata.
func renbanFields(raw string, fields map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	object := gjson.Parse(raw)
	if !object.IsObject() {
		return false
	}
	seen := make(map[string]bool)
	ok := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if seen[name] {
			ok = false
			return false
		}
		seen[name] = true
		target, known := fields[name]
		if !known {
			ok = stored
			return ok
		}
		// JSON null would otherwise silently decode as a zero clue or cell index.
		if strings.Contains(value.Raw, "null") || strings.Contains(value.Raw, "-") {
			ok = false
			return false
		}
		if name == "cages" {
			if !value.IsArray() {
				ok = false
				return false
			}
			value.ForEach(func(_, cage gjson.Result) bool {
				ok = cage.IsObject() && strings.Count(cage.Raw, ":") == 1 && cage.Get("cells").IsArray()
				return ok
			})
			if !ok {
				return false
			}
		}
		ok = common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	if !ok {
		return false
	}
	for name := range fields {
		if !seen[name] {
			return false
		}
	}
	return true
}

func decodeRenbanRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && renbanFields(string(body), fields, false)
}

func loadRenbanState(c *gin.Context, session *model.GameSession) *renbanState {
	var state renbanState
	ok := renbanFields(session.State, map[string]any{
		"difficulty": &state.Difficulty, "size": &state.Size, "givens": &state.Givens, "cages": &state.Cages, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartRenban(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRenban) {
		return
	}
	var difficulty int
	if !decodeRenbanRequest(c, map[string]any{"difficulty": &difficulty}) || renban.Size(difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameRenban, userID) {
		return
	}
	seed, err := newGameSeed()
	var state renbanState
	if err == nil {
		state.Puzzle, _, err = renban.Generate(difficulty, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameRenban, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start renban for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish the transaction timestamp only once the new round commits.
	renbanStarts.Set(renbanClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetRenbanState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRenban) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameRenban)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadRenbanState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishRenban(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameRenban) {
		return
	}
	var id, difficulty int
	var grid []int
	if !decodeRenbanRequest(c, map[string]any{
		"session_id": &id, "difficulty": &difficulty,
		"grid": &grid,
	}) || id <= 0 || int64(id) > 1<<53-1 || renban.Size(difficulty) == 0 || len(grid) != renban.Size(difficulty)*renban.Size(difficulty) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameRenban)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameRenban, id)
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
	state := loadRenbanState(c, session)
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
	if difficulty != state.Difficulty || !renban.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Renban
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
		if elapsed < time.Duration(count)*renbanMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "连号组数独", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Difficulty,
			Seconds:  min(int(elapsed/time.Second), count*renbanSecondsPerCell),
			Detail:   gin.H{"difficulty": state.Difficulty, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	renbanStarts.Delete(renbanClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
