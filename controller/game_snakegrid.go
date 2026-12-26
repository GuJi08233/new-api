// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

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
	"github.com/QuantumNous/new-api/pkg/snakegrid"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameSnakegrid = "snakegrid"
	// A board must receive a small amount of real interaction time before it
	// can be settled. The reward itself still uses the configured 180-second
	// daily play-time gate in SkillRule.
	snakegridMinCellTime = 250 * time.Millisecond
	// Bound idle credit by the size of the verified board, independently of
	// which valid path was submitted, as for other single-submit puzzles.
	snakegridSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSnakegrid,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameSnakegrid, ctx.Setting.Snakegrid)
			if err != nil {
				return nil, err
			}
			info["levels"] = snakegrid.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("snakegrid-state"), GetSnakegridState)
			group.POST("/start", middleware.GamePlayRateLimit("snakegrid-start"), StartSnakegrid)
			limit := middleware.GamePlayRateLimit("snakegrid-finish")
			group.POST("/finish", limit, FinishSnakegrid)
			group.POST("/submit", limit, FinishSnakegrid)
		},
	})
}

type snakegridState struct {
	snakegrid.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

type snakegridClockKey struct {
	userID, sessionID int
	seed              int64
}

func snakegridClockFor(session *model.GameSession) snakegridClockKey {
	return snakegridClockKey{session.UserId, session.Id, session.Seed}
}

var snakegridStarts = hot.NewHotCache[snakegridClockKey, time.Time](hot.LRU, 16384).Build()

type snakegridWindow struct {
	start, wallStart, wallDeadline time.Time
}

func (s snakegridState) window(session *model.GameSession) snakegridWindow {
	wall := time.Unix(0, s.StartedAtNS)
	start, cached, _ := snakegridStarts.Get(snakegridClockFor(session))
	if !cached {
		start = wall
	}
	deadline := wall.Add(skillSessionTTL * time.Second)
	if session.CreatedAt < wall.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	} else if session.CreatedAt > wall.Unix() {
		wall = time.Unix(session.CreatedAt, 0)
	}
	return snakegridWindow{start: start, wallStart: wall, wallDeadline: deadline}
}

func (w snakegridWindow) elapsed(now time.Time) time.Duration {
	return min(now.Sub(w.start), now.Sub(w.wallStart))
}

func (w snakegridWindow) expired() bool {
	now := time.Now()
	return w.elapsed(now) < 0 || now.After(w.wallDeadline) || now.After(w.start.Add(skillSessionTTL*time.Second))
}

func (s snakegridState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"size":       s.Size,
		"row_clues":  s.RowClues,
		"col_clues":  s.ColClues,
		"head":       s.Head,
		"tail":       s.Tail,
		"obstacles":  s.Obstacles,
	}
}

// snakegridFields rejects duplicate keys, unknown public fields, nulls,
// negative zero, trailing data, and oversized arrays before decoding.
func snakegridFields(raw string, targets map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	object := gjson.Parse(raw)
	if !object.IsObject() {
		return false
	}
	const width = snakegrid.MaxSize
	ok := true
	seen := make(map[string]bool)
	object.ForEach(func(key, value gjson.Result) bool {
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
		switch dest := target.(type) {
		case *snakegrid.Point:
			ok = snakegridFields(value.Raw, map[string]any{"row": &dest.Row, "col": &dest.Col}, false)
		case *[]snakegrid.Point:
			if !value.IsArray() {
				ok = false
				return false
			}
			*dest = []snakegrid.Point{}
			value.ForEach(func(_, entry gjson.Result) bool {
				var point snakegrid.Point
				ok = len(*dest) < width*width && snakegridFields(entry.Raw, map[string]any{
					"row": &point.Row, "col": &point.Col,
				}, false)
				if ok {
					*dest = append(*dest, point)
				}
				return ok
			})
		default:
			ok = target != nil && !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-0") &&
				strings.Count(value.Raw, "[") <= width+1 && strings.Count(value.Raw, ",") < width*width &&
				common.UnmarshalJsonStr(value.Raw, target) == nil
		}
		delete(targets, name)
		return ok
	})
	if stored {
		// Only the compatibility alias is optional in persisted states.
		delete(targets, "blocked")
	}
	return ok && len(targets) == 0
}

func decodeSnakegridRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && snakegridFields(string(body), fields, false)
}

func (s *snakegridState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 {
		return false
	}
	fields := map[string]any{
		"level": &s.Level, "size": &s.Size, "row_clues": &s.RowClues, "col_clues": &s.ColClues,
		"head": &s.Head, "tail": &s.Tail,
		"obstacles": &s.Obstacles, "blocked": &s.Blocked,
		"started_at_ns": &s.StartedAtNS,
	}
	if !snakegridFields(session.State, fields, true) || s.StartedAtNS <= 0 || !s.Valid() {
		return false
	}
	// Expose and verify the same canonical list of fixed white cells.
	s.Obstacles = append(s.Obstacles, s.Blocked...)
	s.Blocked = nil
	return true
}

func StartSnakegrid(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSnakegrid) {
		return
	}
	var level int
	if !decodeSnakegridRequest(c, map[string]any{"level": &level}) || snakegrid.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameSnakegrid, userID) {
		return
	}
	seed, err := newGameSeed()
	var state snakegridState
	if err == nil {
		state.Puzzle, _, err = snakegrid.Generate(level, seed)
	}
	var session *model.GameSession
	var startedAt time.Time
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameSnakegrid, seed, func(start time.Time) (string, error) {
			startedAt = start
			state.StartedAtNS = start.UnixNano()
			data, marshalErr := common.Marshal(state)
			return string(data), marshalErr
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start snakegrid for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	snakegridStarts.Set(snakegridClockFor(session), startedAt)
	common.ApiSuccess(c, state.view(session.Id))
}

func GetSnakegridState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSnakegrid) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameSnakegrid)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state snakegridState
	if !state.load(session) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	window := state.window(session)
	if window.expired() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishSnakegrid(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameSnakegrid) {
		return
	}
	var id int
	var grid [][]int
	if !decodeSnakegridRequest(c, map[string]any{"session_id": &id, "grid": &grid}) || id <= 0 || len(grid) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameSnakegrid)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameSnakegrid, id)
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
	var state snakegridState
	if !state.load(session) || !snakegrid.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Snakegrid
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
		deadline := window.start.Add(skillSessionTTL * time.Second)
		elapsed := window.elapsed(submittedAt)
		if elapsed < 0 || submittedAt.After(deadline) || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		cells := state.Size * state.Size
		minimum := time.Duration(cells) * snakegridMinCellTime
		if elapsed < minimum {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "灵蛇行径", rule, session, skillOutcome{
			Deadline: deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), cells*snakegridSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	snakegridStarts.Delete(snakegridClockFor(session))
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
