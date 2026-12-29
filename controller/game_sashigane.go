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
	"github.com/QuantumNous/new-api/pkg/sashigane"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameSashigane = "sashigane"
	// Use board area so alternative solutions earn identical time credit.
	sashiganeMinCellTime    = 250 * time.Millisecond
	sashiganeSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSashigane,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameSashigane, ctx.Setting.Sashigane)
			if err != nil {
				common.SysError(fmt.Sprintf("failed to read sashigane progress for user %d: %v", ctx.UserId, err))
				return nil, errors.New(i18n.T(ctx.Context, i18n.MsgGamePlayFailed))
			}
			info["levels"] = sashigane.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("sashigane-state"), GetSashiganeState)
			group.POST("/start", middleware.GamePlayRateLimit("sashigane-start"), StartSashigane)
			limit := middleware.GamePlayRateLimit("sashigane-finish")
			group.POST("/finish", limit, FinishSashigane)
			group.POST("/submit", limit, FinishSashigane)
		},
	})
}

type sashiganeState struct {
	sashigane.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// Session IDs may be reused when a database is replaced. Only a clock
// belonging to this user's exact round can constrain its persisted times.
type sashiganeClockKey struct {
	userID, sessionID int
	seed              int64
}

func sashiganeClockFor(session *model.GameSession) sashiganeClockKey {
	return sashiganeClockKey{session.UserId, session.Id, session.Seed}
}

// A bounded LRU retains the monotonic reading for live rounds. After
// eviction or restart the two persisted clocks still constrain play.
var sashiganeStarts = hot.NewHotCache[sashiganeClockKey, time.Time](hot.LRU, 16384).Build()

type sashiganeWindow struct {
	start, deadline time.Time // persisted wall clock
	local           time.Time // optional monotonic reading
}

func (s sashiganeState) window(session *model.GameSession) sashiganeWindow {
	start := time.Unix(0, s.StartedAtNS)
	deadline := start.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < start.Unix() {
		// The coarse timestamp includes the whole last second.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	local, _, _ := sashiganeStarts.Get(sashiganeClockFor(session))
	return sashiganeWindow{start: start, deadline: deadline, local: local}
}

func (w sashiganeWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

// A clock adjustment during upload or lock contention can change which
// deadline comes first. Check both against the same fresh reading.
func (w sashiganeWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > skillSessionTTL*time.Second)
}

func (s sashiganeState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues}
}

// Consume exact, decoded field names once. Only stored sessions can carry
// private metadata, which never enters the public response.
func sashiganeFields(obj gjson.Result, targets map[string]any, stored bool) bool {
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
		delete(targets, name)
		switch dest := target.(type) {
		case *[]sashigane.Clue:
			ok = value.IsArray()
			if !ok {
				return false
			}
			value.ForEach(func(_, entry gjson.Result) bool {
				var q sashigane.Clue
				fields := map[string]any{"r": &q.R, "c": &q.C, "type": &q.Type}
				if entry.Get("dir").Exists() {
					fields["dir"] = &q.Dir
				}
				numbered := entry.Get("number").Exists()
				if numbered {
					fields["number"] = &q.Number
				}
				ok = len(*dest) < sashigane.MaxSize*sashigane.MaxSize && sashiganeFields(entry, fields, false) &&
					(!numbered || q.Number >= 3)
				if ok {
					*dest = append(*dest, q)
				}
				return ok
			})
		case *[][]int:
			// Bound allocations before decoding. JSON null would silently
			// become an open edge on decoding into an integer slice.
			raw := value.Raw
			ok = value.IsArray() && !strings.Contains(raw, "null") && !strings.ContainsAny(raw, "-.eE+") &&
				strings.Count(raw, "[") <= sashigane.MaxSize+1 &&
				strings.Count(raw, ",") < sashigane.MaxSize*sashigane.MaxSize &&
				common.UnmarshalJsonStr(raw, dest) == nil
		case *string:
			ok = value.Type == gjson.String && value.String() != ""
			*dest = value.String()
		default:
			ok = value.Type == gjson.Number && !strings.ContainsAny(value.Raw, "-.eE+") && common.UnmarshalJsonStr(value.Raw, target) == nil
		}
		return ok
	})
	return ok && len(targets) == 0
}

func decodeSashiganeRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && gjson.ValidBytes(body) && sashiganeFields(gjson.ParseBytes(body), fields, false)
}

func (s *sashiganeState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && len(session.State) <= gameRequestMaxBytes && gjson.Valid(session.State) &&
		sashiganeFields(gjson.Parse(session.State), map[string]any{
			"level": &s.Level, "size": &s.Size, "clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
		}, true) && s.StartedAtNS > 0 && len(s.Clues) > 0 && s.Valid()
}

func StartSashigane(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSashigane) {
		return
	}
	var level int
	if !decodeSashiganeRequest(c, map[string]any{"level": &level}) || sashigane.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameSashigane, userID) {
		return
	}
	seed, err := newGameSeed()
	var state sashiganeState
	if err == nil {
		state.Puzzle, _, err = sashigane.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameSashigane, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, err := common.Marshal(state)
			return string(data), err
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start sashigane for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Publish only after commit, using the same instant as the persisted
	// clocks so cache eviction cannot shift a threshold by the commit delay.
	sashiganeStarts.Set(sashiganeClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetSashiganeState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSashigane) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameSashigane)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state sashiganeState
	if !state.load(session) || state.window(session).expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishSashigane(c *gin.Context) {
	// Never count time spent uploading or waiting for database locks as play.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSashigane) {
		return
	}
	var id int
	var edges sashigane.Edges
	if !decodeSashiganeRequest(c, map[string]any{"session_id": &id, "hEdges": &edges.HEdges, "vEdges": &edges.VEdges}) || id <= 0 || len(edges.HEdges) == 0 || len(edges.VEdges) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameSashigane)
	// A previous receipt remains replayable. Older playing rows left by
	// competing starts may never be played, even after the latest win.
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameSashigane, id)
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
	var state sashiganeState
	if !state.load(session) || !sashigane.Verify(state.Puzzle, edges) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Sashigane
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
		count := state.Size * state.Size
		if elapsed < time.Duration(count)*sashiganeMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "曲尺折域", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), count*sashiganeSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	sashiganeStarts.Delete(sashiganeClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
