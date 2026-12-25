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
	"github.com/QuantumNous/new-api/pkg/akari"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameAkari         = "akari"
	akariMinSolveTime = time.Second
	akariSecondsCap   = 9 * 60
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameAkari,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameAkari, ctx.Setting.Akari)
			if err != nil {
				return nil, err
			}
			info["levels"] = akari.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("akari-state"), GetAkariState)
			group.POST("/start", middleware.GamePlayRateLimit("akari-start"), StartAkari)
			limit := middleware.GamePlayRateLimit("akari-finish")
			group.POST("/finish", limit, FinishAkari)
			group.POST("/submit", limit, FinishAkari)
		},
	})
}

type akariState struct {
	akari.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func (s akariState) valid() bool {
	return s.StartedAtNS > 0 && s.Puzzle.Valid()
}

func (s akariState) startTime(session *model.GameSession) time.Time {
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return start
}

// view is the complete public allowlist. In particular it never includes the
// session seed, start timestamp, or generated witness.
func (s akariState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"size":       s.Size,
		"walls":      s.Walls,
	}
}

// akariFields parses one bounded JSON object and rejects unknown, duplicate,
// null, and trailing fields before any value is decoded.
func akariFields(c *gin.Context, allowed map[string]struct{}) map[string]json.RawMessage {
	return akariFieldsWithCount(c, allowed, len(allowed))
}

func akariFieldsWithCount(c *gin.Context, allowed map[string]struct{}, want int) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !gjson.ValidBytes(body) {
		return nil
	}
	root := gjson.ParseBytes(body)
	if !root.IsObject() {
		return nil
	}
	fields := make(map[string]json.RawMessage, len(allowed))
	valid := true
	root.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if _, ok := allowed[name]; !ok || value.Type == gjson.Null {
			valid = false
			return false
		}
		if _, duplicate := fields[name]; duplicate {
			valid = false
			return false
		}
		fields[name] = json.RawMessage(value.Raw)
		return true
	})
	if !valid || len(fields) != want {
		return nil
	}
	return fields
}

func akariInteger(raw json.RawMessage, value *int) bool {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 || bytes.Contains(raw, []byte(".")) || bytes.ContainsAny(raw, "eE") {
		return false
	}
	return common.Unmarshal(raw, value) == nil
}

func akariBulbs(raw json.RawMessage, n int) []int {
	var values []json.RawMessage
	if common.Unmarshal(raw, &values) != nil {
		return nil
	}
	if len(values) == n*n && (len(values) == 0 || len(values[0]) == 0 || values[0][0] != '[') {
		bulbs := make([]int, len(values))
		for i, value := range values {
			switch string(value) {
			case "0":
			case "1":
				bulbs[i] = 1
			default:
				return nil
			}
		}
		return bulbs
	}
	{
		// Coordinate submissions are also accepted. This makes the protocol
		// compact for clients that keep a set of bulbs instead of a bitmap.
		bulbs := make([]int, n*n)
		for _, value := range values {
			var pair []json.RawMessage
			if common.Unmarshal(value, &pair) != nil || len(pair) != 2 {
				return nil
			}
			var row, col int
			if !akariInteger(pair[0], &row) || !akariInteger(pair[1], &col) || row >= n || col >= n {
				return nil
			}
			index := row*n + col
			if bulbs[index] != 0 {
				return nil
			}
			bulbs[index] = 1
		}
		return bulbs
	}
}

func StartAkari(c *gin.Context) {
	if !requireGameEnabled(c, gameAkari) {
		return
	}
	fields := akariFields(c, map[string]struct{}{"level": {}})
	var level int
	if fields == nil || !akariInteger(fields["level"], &level) || akari.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state akariState
	session := startSkillSession(c, gameAkari, func(seed uint32) (string, error) {
		p, _, err := akari.Generate(level, seed)
		if err != nil {
			return "", err
		}
		state = akariState{Puzzle: p, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetAkariState(c *gin.Context) {
	if !requireGameEnabled(c, gameAkari) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameAkari)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state akariState
	if session == nil || session.Status != model.GameSessionStatusPlaying || common.UnmarshalJsonStr(session.State, &state) != nil || !state.valid() {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	start := state.startTime(session)
	if elapsed := time.Since(start); elapsed < 0 || elapsed > skillSessionTTL*time.Second ||
		(session.CreatedAt > 0 && time.Now().Unix()-session.CreatedAt > skillSessionTTL) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishAkari(c *gin.Context) {
	// Take this timestamp before body parsing and database work. The upload and
	// contention time are never counted as play time.
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameAkari) {
		return
	}
	// `grid` is accepted as an alias for clients from the older puzzle pages.
	fields := akariFieldsWithCount(c, map[string]struct{}{"session_id": {}, "bulbs": {}, "grid": {}}, 2)
	var id int
	if fields == nil || !akariInteger(fields["session_id"], &id) || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	session, err := model.GetUserGameSession(c.GetInt("id"), gameAkari, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	var state akariState
	if common.UnmarshalJsonStr(session.State, &state) != nil || !state.valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	bulbs := akariBulbs(fields["bulbs"], state.Size)
	if bulbs == nil {
		bulbs = akariBulbs(fields["grid"], state.Size)
	}
	if bulbs == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	start := state.startTime(session)
	elapsed := submittedAt.Sub(start)
	if session.Status == model.GameSessionStatusPlaying && (elapsed > skillSessionTTL*time.Second ||
		(session.CreatedAt > 0 && submittedAt.Unix()-session.CreatedAt > skillSessionTTL)) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if !akari.Verify(state.Puzzle, bulbs) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Akari
	detail := gin.H{"level": state.Level, "size": state.Size, "won": true}
	if session.Status == model.GameSessionStatusFinished {
		result, err := skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		common.ApiSuccess(c, gin.H{
			"session_id": session.Id, "score": result["score"], "detail": detail,
			"reward": result["reward"], "limited_by": result["limited_by"],
			"progress": result["progress"], "balance": result["balance"],
			"best_score": result["best_score"], "rule": result["rule"],
			"free_daily_limit": result["free_daily_limit"],
		})
		return
	}
	if session.Status != model.GameSessionStatusPlaying || elapsed < akariMinSolveTime {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	seconds := int(elapsed / time.Second)
	if seconds > akariSecondsCap {
		seconds = akariSecondsCap
	}
	result := settleSkillSession(c, "美术馆照明", rule, session, skillOutcome{
		Score: state.Level, Seconds: seconds, Detail: detail,
	})
	if result == nil {
		return
	}
	common.ApiSuccess(c, gin.H{
		"session_id": session.Id, "score": result["score"], "detail": detail,
		"reward": result["reward"], "limited_by": result["limited_by"],
		"progress": result["progress"], "balance": result["balance"],
		"best_score": result["best_score"], "rule": result["rule"],
		"free_daily_limit": result["free_daily_limit"],
	})
}
