package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/numberlink"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/hot"
	"github.com/tidwall/gjson"
)

const (
	gameNumberlink           = "numberlink"
	numberlinkMinPairTime    = time.Second
	numberlinkSecondsPerCell = 5
	numberlinkTTL            = skillSessionTTL * time.Second
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameNumberlink,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			ctx.Header("Cache-Control", "no-store")
			info, err := skillInfo(ctx, gameNumberlink, ctx.Setting.Numberlink)
			if err != nil {
				return nil, err
			}
			info["levels"] = numberlink.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("numberlink-state"), GetNumberlinkState)
			group.POST("/start", middleware.GamePlayRateLimit("numberlink-start"), StartNumberlink)
			limit := middleware.GamePlayRateLimit("numberlink-finish")
			group.POST("/submit", limit, FinishNumberlink)
			group.POST("/finish", limit, FinishNumberlink)
		},
	})
}

type numberlinkClockKey struct {
	userID, sessionID int
	seed              int64
}

// Retain the monotonic reading locally. Abandoned games cannot grow the
// cache without bound. A different process or an eviction uses the DB clock.
var numberlinkStarts = hot.NewHotCache[numberlinkClockKey, time.Time](hot.LRU, 16384).Build()

func numberlinkKey(session *model.GameSession) numberlinkClockKey {
	return numberlinkClockKey{session.UserId, session.Id, session.Seed}
}

type numberlinkState struct {
	numberlink.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s *numberlinkState) load(session *model.GameSession) bool {
	if session == nil || session.CreatedAt <= 0 || len(session.State) > gameRequestMaxBytes {
		return false
	}
	fields := numberlinkFields([]byte(session.State))
	clues := fields["clues"]
	// Allow unrelated future private metadata, but never coerce invalid clues
	// to blank cells or trust a cached answer.
	return common.Unmarshal(fields["level"], &s.Level) == nil &&
		common.Unmarshal(fields["size"], &s.Size) == nil &&
		common.Unmarshal(fields["started_at_ns"], &s.StartedAtNS) == nil && s.StartedAtNS > 0 &&
		!bytes.Contains(clues, []byte("null")) && bytes.IndexByte(clues, '-') < 0 &&
		common.Unmarshal(clues, &s.Clues) == nil && s.Valid()
}

// Keep the monotonic play clock independent of the persisted expiry. Neither
// a clock adjustment nor a cache hit may extend the other clock's deadline.
func (s numberlinkState) playWindow(session *model.GameSession) (time.Time, time.Time) {
	saved := time.Unix(0, s.StartedAtNS)
	start, cached, _ := numberlinkStarts.Get(numberlinkKey(session))
	if !cached {
		start = saved
		if session.CreatedAt > saved.Unix() {
			start = time.Unix(session.CreatedAt, 0)
		}
	}
	deadline := saved.Add(numberlinkTTL)
	if session.CreatedAt < saved.Unix() {
		// CreatedAt is truncated to seconds, so its final second is inclusive.
		deadline = time.Unix(session.CreatedAt+skillSessionTTL, int64(time.Second-1))
	}
	return start, deadline
}

func (s numberlinkState) view(id int) gin.H {
	return gin.H{
		"session_id": id, "level": s.Level, "size": s.Size, "clues": s.Clues,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func numberlinkFields(body []byte) map[string]json.RawMessage {
	var fields map[string]json.RawMessage
	if common.Unmarshal(body, &fields) != nil {
		return nil
	}
	count := len(fields)
	gjson.ParseBytes(body).ForEach(func(_, _ gjson.Result) bool {
		count--
		return count >= 0
	})
	if count != 0 {
		return nil
	}
	return fields
}

func numberlinkRequest(c *gin.Context, required ...string) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil {
		return nil
	}
	fields := numberlinkFields(body)
	if len(fields) != len(required) {
		return nil
	}
	for _, key := range required {
		if raw := fields[key]; raw == nil || bytes.Equal(raw, []byte("null")) {
			return nil
		}
	}
	return fields
}

func numberlinkPaths(raw []byte) [][][2]int {
	// Unmarshalling directly into [2]int would pad short coordinates and
	// truncate long ones. Bound the work before allocating nested slices.
	const n = numberlink.MaxSize
	if bytes.Count(raw, []byte("[")) > 1+numberlink.MaxPairs+n*n || bytes.Count(raw, []byte(",")) >= 2*n*n ||
		bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 {
		return nil
	}
	var input [][][]int
	if common.Unmarshal(raw, &input) != nil || len(input) < numberlink.MinPairs || len(input) > numberlink.MaxPairs {
		return nil
	}
	paths := make([][][2]int, len(input))
	total := 0
	for _, line := range input {
		if len(line) < 3 {
			return nil
		}
		total += len(line)
	}
	size := 0
	for _, level := range numberlink.Levels {
		if total == level.Size*level.Size {
			size = level.Size
			break
		}
	}
	if size == 0 {
		return nil
	}
	for i, line := range input {
		paths[i] = make([][2]int, len(line))
		for j, cell := range line {
			if len(cell) != 2 || cell[0] >= size || cell[1] >= size {
				return nil
			}
			paths[i][j] = [2]int(cell)
		}
	}
	return paths
}

func StartNumberlink(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNumberlink) {
		return
	}
	var level int
	if common.Unmarshal(numberlinkRequest(c, "level")["level"], &level) != nil || numberlink.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state numberlinkState
	var start time.Time
	session := startSkillSession(c, gameNumberlink, func(seed uint32) (string, error) {
		puzzle, _, err := numberlink.Generate(level, seed)
		if err != nil {
			return "", err
		}
		start = time.Now()
		state = numberlinkState{Puzzle: puzzle, StartedAtNS: start.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		numberlinkStarts.Set(numberlinkKey(session), start)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetNumberlinkState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNumberlink) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameNumberlink)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state numberlinkState
	if state.load(session) {
		start, deadline := state.playWindow(session)
		now := time.Now()
		if elapsed := now.Sub(start); elapsed >= 0 && elapsed <= numberlinkTTL && !now.After(deadline) {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishNumberlink(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameNumberlink) {
		return
	}
	fields := numberlinkRequest(c, "session_id", "paths")
	var id int
	paths := numberlinkPaths(fields["paths"])
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || paths == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameNumberlink)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameNumberlink, id)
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
	var state numberlinkState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var elapsed time.Duration
	var start, deadline time.Time
	if session.Status == model.GameSessionStatusPlaying {
		start, deadline = state.playWindow(session)
		if now := time.Now(); now.Sub(start) > numberlinkTTL || now.After(deadline) {
			common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
			return
		}
		// Do not credit the request upload or time queued for the database.
		elapsed = submittedAt.Sub(start)
	}
	if !numberlink.Verify(state.Puzzle, paths) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Numberlink
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		count := len(paths)
		if elapsed < time.Duration(count)*numberlinkMinPairTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		// Charge time only for a verified board, capped by the cells checked.
		result = settleSkillSession(c, "连线成对", rule, session, skillOutcome{
			Score:    state.Level,
			Deadline: deadline,
			Expired:  func() bool { return time.Since(start) > numberlinkTTL },
			Seconds:  min(int(elapsed/time.Second), state.Size*state.Size*numberlinkSecondsPerCell),
			Detail:   gin.H{"level": state.Level, "size": state.Size, "pairs": count, "won": true},
		})
		if result == nil {
			return
		}
		// Keep the bounded cache for live games. Replays never need a clock.
		numberlinkStarts.Delete(numberlinkKey(session))
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Project both fresh and replayed receipts. Audit detail stays private.
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "reward": result["reward"],
		"balance": result["balance"], "best_score": result["best_score"], "limited_by": result["limited_by"],
		"progress": result["progress"], "rule": result["rule"], "free_daily_limit": result["free_daily_limit"],
	})
}
