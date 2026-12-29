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
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/hotaru"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameHotaru = "hotaru"
	// Credit only time supported by the number of edges in the verified network.
	hotaruMinEdgeTime    = 250 * time.Millisecond
	hotaruSecondsPerEdge = 15
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameHotaru,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameHotaru, ctx.Setting.Hotaru)
			if err != nil {
				common.SysError(fmt.Sprintf("failed to read hotaru progress for user %d: %v", ctx.UserId, err))
				return nil, errors.New(i18n.T(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = hotaru.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("hotaru-state"), GetHotaruState)
			group.POST("/start", middleware.GamePlayRateLimit("hotaru-start"), StartHotaru)
			limit := middleware.GamePlayRateLimit("hotaru-finish")
			group.POST("/finish", limit, FinishHotaru)
			group.POST("/submit", limit, FinishHotaru)
		},
	})
}

type hotaruState struct {
	hotaru.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type hotaruClockKey struct {
	userID, sessionID int
	seed              int64
}

func hotaruClockFor(session *model.GameSession) hotaruClockKey {
	return hotaruClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var hotaruStarts = hot.NewHotCache[hotaruClockKey, time.Time](hot.LRU, 16384).Build()

type hotaruWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s hotaruState) window(session *model.GameSession) hotaruWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := hotaruStarts.Get(hotaruClockFor(session))
	return hotaruWindow{start: start, deadline: deadline, local: local}
}

func (w hotaruWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w hotaruWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s hotaruState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// Decode exact, case-sensitive names before Go can fold case or collapse
// duplicate keys. Only stored rounds may have private top-level metadata.
func hotaruFields(obj gjson.Result, targets map[string]any, stored bool, optional ...string) bool {
	if !obj.IsObject() {
		return false
	}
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
			ok = stored
			return ok
		}
		if clues, isClues := target.(*[]hotaru.Clue); isClues {
			if !value.IsArray() {
				ok = false
				return false
			}
			value.ForEach(func(_, item gjson.Result) bool {
				var clue hotaru.Clue
				ok = len(*clues) < hotaru.MaxSize*hotaru.MaxSize && hotaruFields(item, map[string]any{
					"row": &clue.Row, "col": &clue.Col, "dir": &clue.Dir, "turns": &clue.Turns,
				}, false)
				if ok {
					*clues = append(*clues, clue)
				}
				return ok
			})
			return ok
		}
		// All numeric fields are unsigned. Reject null and -0 before the
		// integer decoder normalizes them. Bound allocations for both matrices.
		ok = !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			strings.Count(value.Raw, "[") <= hotaru.MaxSize+1 && strings.Count(value.Raw, ",") < hotaru.MaxSize*hotaru.MaxSize &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		return ok
	})
	if !ok {
		return false
	}
	for name := range targets {
		if !seen[name] && !slices.Contains(optional, name) {
			return false
		}
	}
	return true
}

func decodeHotaruRequest(c *gin.Context, fields map[string]any, optional ...string) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && gjson.ValidBytes(body) && hotaruFields(gjson.ParseBytes(body), fields, false, optional...)
}

func loadHotaruState(c *gin.Context, session *model.GameSession) *hotaruState {
	var state hotaruState
	ok := len(session.State) <= gameRequestMaxBytes && gjson.Valid(session.State) && hotaruFields(gjson.Parse(session.State), map[string]any{
		"level": &state.Level, "size": &state.Size, "clues": &state.Clues, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartHotaru(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHotaru) {
		return
	}
	var level int
	if !decodeHotaruRequest(c, map[string]any{"level": &level}) || hotaru.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameHotaru, userID) {
		return
	}
	seed, err := newGameSeed()
	var state hotaruState
	if err == nil {
		state.Puzzle, _, err = hotaru.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameHotaru, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start hotaru for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish the transaction timestamp only once the new round commits.
	hotaruStarts.Set(hotaruClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetHotaruState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHotaru) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameHotaru)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadHotaruState(c, session)
	if state == nil {
		return
	}
	if state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishHotaru(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameHotaru) {
		return
	}
	var id int
	var level, size *int
	var answer hotaru.Edges
	if !decodeHotaruRequest(c, map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"hEdges": &answer.HEdges, "vEdges": &answer.VEdges,
	}, "level", "size") || id <= 0 || len(answer.HEdges) == 0 || len(answer.VEdges) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameHotaru)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameHotaru, id)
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
	state := loadHotaruState(c, session)
	if state == nil {
		return
	}
	window := state.window(session)
	elapsed := window.elapsed(submittedAt)
	if session.Status == model.GameSessionStatusPlaying && (elapsed < 0 || window.expired()) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Recheck the submitted geometry before returning even a settled receipt.
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !hotaru.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Hotaru
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := answer.Length()
		if elapsed < time.Duration(count)*hotaruMinEdgeTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "萤火连束", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*hotaruSecondsPerEdge),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	hotaruStarts.Delete(hotaruClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
