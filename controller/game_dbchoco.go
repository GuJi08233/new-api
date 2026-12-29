// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package controller

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dbchoco"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameDbchoco           = "dbchoco"
	dbchocoMinWallTime    = 100 * time.Millisecond
	dbchocoSessionTTL     = skillSessionTTL * time.Second
	dbchocoSecondsPerCell = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameDbchoco,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameDbchoco, ctx.Setting.Dbchoco)
			if err != nil {
				return nil, err
			}
			info["levels"] = dbchoco.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("dbchoco-state"), GetDbchocoState)
			group.POST("/start", middleware.GamePlayRateLimit("dbchoco-start"), StartDbchoco)
			limit := middleware.GamePlayRateLimit("dbchoco-finish")
			group.POST("/submit", limit, FinishDbchoco)
			group.POST("/finish", limit, FinishDbchoco)
		},
	})
}

type dbchocoClockKey struct {
	userID, sessionID int
	seed              int64
}

var dbchocoStarts = hot.NewHotCache[dbchocoClockKey, time.Time](hot.LRU, 16384).Build()

func dbchocoKey(session *model.GameSession) dbchocoClockKey {
	return dbchocoClockKey{session.UserId, session.Id, session.Seed}
}

type dbchocoState struct {
	dbchoco.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *dbchocoState) load(session *model.GameSession) bool {
	return session != nil && session.CreatedAt > 0 && dbchocoFields(session.State, map[string]any{
		"level": &s.Level, "rows": &s.Rows, "cols": &s.Cols, "colors": &s.Colors,
		"clues": &s.Clues, "started_at_ns": &s.StartedAtNS,
	}, true) && s.StartedAtNS > 0 && s.Valid()
}

type dbchocoWindow struct {
	start, deadline, local time.Time
}

func (s dbchocoState) window(session *model.GameSession) dbchocoWindow {
	start := time.Unix(0, s.StartedAtNS)
	created := time.Unix(session.CreatedAt, 0)
	// CreatedAt is only precise to a second. Neither stored clock nor the
	// optional process-local monotonic reading can extend the other clocks.
	deadline := start.Add(dbchocoSessionTTL)
	if created.Before(start.Truncate(time.Second)) {
		deadline = created.Add(dbchocoSessionTTL + time.Second - 1)
	}
	if created.After(start) {
		start = created
	}
	local, _, _ := dbchocoStarts.Get(dbchocoKey(session))
	return dbchocoWindow{start, deadline, local}
}

func (w dbchocoWindow) elapsed(now time.Time) time.Duration {
	elapsed := now.Sub(w.start)
	if !w.local.IsZero() {
		elapsed = min(elapsed, now.Sub(w.local))
	}
	return elapsed
}

func (w dbchocoWindow) expired() bool {
	now := time.Now()
	return now.After(w.deadline) || w.elapsed(now) < 0 ||
		(!w.local.IsZero() && now.Sub(w.local) > dbchocoSessionTTL)
}

func (s dbchocoState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "rows": s.Rows, "cols": s.Cols, "colors": s.Colors, "clues": s.Clues}
}

var dbchocoInteger = regexp.MustCompile(`^(0|[1-9][0-9]*)$`)

// dbchocoMatrix parses binary matrices literally. This prevents null, -0,
// decimal spellings and strings from collapsing into valid zero entries.
type dbchocoMatrix [][]int

func (m *dbchocoMatrix) UnmarshalJSON(data []byte) error {
	var rows [][]json.RawMessage
	if err := common.Unmarshal(data, &rows); err != nil {
		return err
	}
	if len(rows) == 0 || len(rows) > dbchoco.MaxRows {
		return errors.New("invalid dbchoco matrix")
	}
	out := make([][]int, len(rows))
	for r, row := range rows {
		if len(row) == 0 || len(row) > dbchoco.MaxCols {
			return errors.New("invalid dbchoco row")
		}
		out[r] = make([]int, len(row))
		for c, raw := range row {
			if !dbchocoInteger.Match(raw) {
				return errors.New("invalid dbchoco cell")
			}
			if err := common.Unmarshal(raw, &out[r][c]); err != nil || out[r][c] > 1 {
				return errors.New("invalid dbchoco wall")
			}
		}
	}
	*m = out
	return nil
}

type dbchocoRequest struct {
	SessionID int           `json:"session_id"`
	Level     *int          `json:"level"`
	Rows      *int          `json:"rows"`
	Cols      *int          `json:"cols"`
	HWalls    dbchocoMatrix `json:"hWalls"`
	VWalls    dbchocoMatrix `json:"vWalls"`
}

// Decode each field exactly once. Numeric fields and matrices contain only
// nonnegative integers. Bound allocations before decoding even stored boards.
func dbchocoFields(raw string, fields map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	obj := gjson.Parse(raw)
	if !obj.IsObject() {
		return false
	}
	seen := make(map[string]bool)
	valid := true
	obj.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if seen[name] {
			valid = false
			return false
		}
		seen[name] = true
		target, known := fields[name]
		if !known {
			valid = stored // Legacy private metadata is never part of the public view.
			return valid
		}
		valid = !strings.Contains(value.Raw, "null") && !strings.Contains(value.Raw, "-") &&
			strings.Count(value.Raw, "[") <= dbchoco.MaxRows+1 &&
			strings.Count(value.Raw, ",") < dbchoco.MaxRows*dbchoco.MaxCols &&
			common.UnmarshalJsonStr(value.Raw, target) == nil
		return valid
	})
	return valid
}

func decodeDbchocoRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && dbchocoFields(string(body), fields, false)
}

func StartDbchoco(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDbchoco) {
		return
	}
	var req struct {
		Level int `json:"level"`
	}
	if !decodeDbchocoRequest(c, map[string]any{"level": &req.Level}) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	rows, cols := dbchoco.Size(req.Level)
	if rows == 0 || cols == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userID := c.GetInt("id")
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), gameDbchoco, userID) {
		return
	}
	seed, err := newGameSeed()
	var state dbchocoState
	if err == nil {
		state.Puzzle, _, err = dbchoco.Generate(req.Level, seed)
	}
	var session *model.GameSession
	if err == nil {
		session, err = model.CreateTimedGameSession(userID, gameDbchoco, seed, func(at time.Time) (string, error) {
			state.StartedAtNS = at.UnixNano()
			data, marshalErr := common.Marshal(state)
			return string(data), marshalErr
		})
	}
	if err != nil {
		common.SysError(fmt.Sprintf("failed to start dbchoco for user %d: %v", userID, err))
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	// Do not credit time spent committing the start transaction.
	dbchocoStarts.Set(dbchocoKey(session), time.Now())
	common.ApiSuccess(c, state.view(session.Id))
}

func GetDbchocoState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDbchoco) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameDbchoco)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state dbchocoState
	if session != nil {
		if !state.load(session) {
			common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
			return
		}
		if !state.window(session).expired() {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishDbchoco(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameDbchoco) {
		return
	}
	var req dbchocoRequest
	if !decodeDbchocoRequest(c, map[string]any{
		"session_id": &req.SessionID, "hWalls": &req.HWalls, "vWalls": &req.VWalls,
		"level": &req.Level, "rows": &req.Rows, "cols": &req.Cols,
	}) || req.SessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameDbchoco)
	if err == nil && session != nil && session.Id > req.SessionID {
		session, err = model.GetUserGameSession(userID, gameDbchoco, req.SessionID)
		if err == nil && session.Status != model.GameSessionStatusFinished {
			err = model.ErrGameSessionNotFound
		}
	}
	if errors.Is(err, model.ErrGameSessionNotFound) || (err == nil && (session == nil || session.Id != req.SessionID)) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state dbchocoState
	if !state.load(session) ||
		req.Level != nil && *req.Level != state.Level ||
		req.Rows != nil && *req.Rows != state.Rows ||
		req.Cols != nil && *req.Cols != state.Cols ||
		!dbchoco.Verify(state.Puzzle, dbchoco.Walls{HWalls: req.HWalls, VWalls: req.VWalls}) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Dbchoco
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusPlaying:
		window := state.window(session)
		elapsed := window.elapsed(submittedAt)
		if elapsed < 0 || window.expired() {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		wallCount := 0
		for _, row := range req.HWalls {
			for _, wall := range row {
				wallCount += wall
			}
		}
		for _, row := range req.VWalls {
			for _, wall := range row {
				wallCount += wall
			}
		}
		if elapsed < time.Duration(max(1, wallCount))*dbchocoMinWallTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "双色巧克", rule, session, skillOutcome{
			Deadline: window.deadline,
			Expired:  window.expired,
			Score:    state.Level,
			Seconds:  min(int(elapsed/time.Second), state.Rows*state.Cols*dbchocoSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "rows": state.Rows, "cols": state.Cols, "won": true},
		})
		if result == nil {
			return
		}
		dbchocoStarts.Delete(dbchocoKey(session))
	case model.GameSessionStatusFinished:
		// Any independently verified solution can recover this receipt.
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	common.ApiSuccess(c, dbchocoReceipt(session.Id, result))
}

func dbchocoReceipt(sessionID int, result gin.H) gin.H {
	view := gin.H{"session_id": sessionID}
	for _, key := range []string{"score", "reward", "balance", "best_score", "limited_by", "progress", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	return view
}
