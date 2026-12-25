package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/tents"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameTents            = "tents"
	tentsSecondsPerTent  = 30
	tentsMinSecondsFloor = 10
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameTents,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameTents, ctx.Setting.Tents)
			if err != nil {
				return nil, err
			}
			info["levels"] = tents.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("tents-state"), GetTentsState)
			group.POST("/start", middleware.GamePlayRateLimit("tents-start"), StartTents)
			group.POST("/submit", middleware.GamePlayRateLimit("tents-submit"), SubmitTents)
			// Keep the conventional finish alias for clients that share the skill
			// game hook. The public contract uses /submit.
			group.POST("/finish", middleware.GamePlayRateLimit("tents-finish"), SubmitTents)
			group.POST("/abandon", middleware.GamePlayRateLimit("tents-abandon"), AbandonTents)
		},
	})
}

type tentsState struct {
	tents.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

func tentsView(session *model.GameSession, state *tentsState, elapsed time.Duration) gin.H {
	return gin.H{
		"session_id": session.Id,
		"level":      state.Level,
		"size":       state.Size,
		"trees":      state.Trees,
		"row_clues":  state.RowClues,
		"col_clues":  state.ColClues,
		"started_at": session.CreatedAt,
		"elapsed":    max(int64(0), int64(elapsed/time.Second)),
	}
}

// tentsResultView is an explicit public allowlist. Skill settlement receipts
// contain an internal detail field for audit and replay diagnostics, which is
// intentionally never part of the tents wire contract.
func tentsResultView(view gin.H) gin.H {
	public := gin.H{}
	for _, key := range []string{
		"session_id", "score", "reward", "limited_by", "progress", "balance",
		"best_score", "rule", "free_daily_limit",
	} {
		if value, ok := view[key]; ok {
			public[key] = value
		}
	}
	return public
}

func respondSettledTents(c *gin.Context, session *model.GameSession, rule operation_setting.SkillRule) {
	view, err := skillSettledView(c, session, rule)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	common.ApiSuccess(c, tentsResultView(view))
}

func tentsElapsed(session *model.GameSession, startedAtNS int64, now time.Time) time.Duration {
	start := time.Unix(0, startedAtNS)
	created := time.Unix(session.CreatedAt, 0)
	if created.After(start) {
		start = created
	}
	return now.Sub(start)
}

func tentsExpired(session *model.GameSession, state *tentsState, now time.Time) bool {
	elapsed := tentsElapsed(session, state.StartedAtNS, now)
	return session.CreatedAt < now.Unix()-skillSessionTTL || elapsed > skillSessionTTL*time.Second
}

func loadTentsState(c *gin.Context, session *model.GameSession) *tentsState {
	var state tentsState
	if common.UnmarshalJsonStr(session.State, &state) != nil || state.StartedAtNS <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

// decodeTentsFields is a small strict object decoder. gjson validates the
// complete document, while the seen map rejects duplicate keys before values
// are decoded. This prevents a later duplicate from replacing a safe value.
func decodeTentsFields(c *gin.Context, targets map[string]any) (map[string]bool, bool) {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !gjson.ValidBytes(body) {
		return nil, false
	}
	object := gjson.ParseBytes(body)
	if !object.IsObject() {
		return nil, false
	}
	seen := make(map[string]bool, len(targets))
	valid := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := targets[name]
		if !known || seen[name] || target == nil || value.Type == gjson.Null {
			valid = false
			return false
		}
		seen[name] = true
		valid = common.UnmarshalJsonStr(value.Raw, target) == nil && !negativeJSONValue(value)
		return valid
	})
	return seen, valid
}

func negativeJSONValue(value gjson.Result) bool {
	if value.Type == gjson.Number {
		return strings.HasPrefix(strings.TrimSpace(value.Raw), "-")
	}
	if value.IsArray() {
		negative := false
		value.ForEach(func(_, item gjson.Result) bool {
			if item.Type == gjson.Number && strings.HasPrefix(strings.TrimSpace(item.Raw), "-") {
				negative = true
				return false
			}
			return true
		})
		return negative
	}
	return false
}

func StartTents(c *gin.Context) {
	if !requireGameEnabled(c, gameTents) {
		return
	}
	var level int
	fields, ok := decodeTentsFields(c, map[string]any{"level": &level})
	if !ok || len(fields) != 1 || tents.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state tentsState
	session := startSkillSession(c, gameTents, func(seed uint32) (string, error) {
		puzzle, _, err := tents.Generate(level, seed)
		if err != nil {
			return "", err
		}
		state = tentsState{Puzzle: puzzle, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, tentsView(session, &state, tentsElapsed(session, state.StartedAtNS, time.Now())))
	}
}

func GetTentsState(c *gin.Context) {
	if !requireGameEnabled(c, gameTents) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameTents)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadTentsState(c, session)
	if state == nil {
		return
	}
	now := time.Now()
	if tentsExpired(session, state, now) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": tentsView(session, state, tentsElapsed(session, state.StartedAtNS, now))})
}

func decodeTentsPlacement(raw json.RawMessage, size int) ([]int, bool) {
	array := gjson.ParseBytes(raw)
	if !array.IsArray() || len(array.Array()) == 0 {
		return nil, false
	}
	var cells []int
	flat := true
	array.ForEach(func(_, item gjson.Result) bool {
		if item.Type != gjson.Number || strings.HasPrefix(strings.TrimSpace(item.Raw), "-") {
			flat = false
			return false
		}
		return true
	})
	if flat && common.Unmarshal(raw, &cells) == nil {
		seen := make(map[int]bool, len(cells))
		for _, cell := range cells {
			if cell < 0 || cell >= size*size || seen[cell] {
				return nil, false
			}
			seen[cell] = true
		}
		return cells, true
	}
	validPairs := true
	array.ForEach(func(_, item gjson.Result) bool {
		if !item.IsArray() || len(item.Array()) != 2 {
			validPairs = false
			return false
		}
		for _, value := range item.Array() {
			if value.Type != gjson.Number || strings.HasPrefix(strings.TrimSpace(value.Raw), "-") {
				validPairs = false
				return false
			}
		}
		return true
	})
	if !validPairs {
		return nil, false
	}
	var pairs [][]int
	if common.Unmarshal(raw, &pairs) != nil {
		return nil, false
	}
	cells = make([]int, len(pairs))
	seen := make(map[int]bool, len(pairs))
	for i, pair := range pairs {
		if len(pair) != 2 || pair[0] < 0 || pair[1] < 0 || pair[0] >= size || pair[1] >= size {
			return nil, false
		}
		cells[i] = pair[0]*size + pair[1]
		if seen[cells[i]] {
			return nil, false
		}
		seen[cells[i]] = true
	}
	return cells, true
}

func submitTentsRequest(c *gin.Context) (sessionID, level, size int, placed []int, ok bool) {
	var id, requestedLevel, requestedSize int
	var rawPlacement json.RawMessage
	fields, valid := decodeTentsFields(c, map[string]any{
		"session_id": &id,
		"level":      &requestedLevel,
		"size":       &requestedSize,
		"tents":      &rawPlacement,
	})
	if !valid || !fields["session_id"] || !fields["level"] || !fields["tents"] || id <= 0 || requestedLevel <= 0 {
		return 0, 0, 0, nil, false
	}
	if fields["size"] && requestedSize <= 0 {
		return 0, 0, 0, nil, false
	}
	if requestedSize == 0 {
		requestedSize = tents.Size(requestedLevel)
	}
	values, valid := decodeTentsPlacement(rawPlacement, requestedSize)
	if !valid {
		return 0, 0, 0, nil, false
	}
	return id, requestedLevel, requestedSize, values, true
}

func SubmitTents(c *gin.Context) {
	if !requireGameEnabled(c, gameTents) {
		return
	}
	sessionID, level, size, placed, ok := submitTentsRequest(c)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	session, err := model.GetUserGameSession(c.GetInt("id"), gameTents, sessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadTentsState(c, session)
	if state == nil {
		return
	}
	if level != state.Level || (size > 0 && size != state.Size) || !tents.Verify(state.Puzzle, placed) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Tents
	now := time.Now()
	elapsed := tentsElapsed(session, state.StartedAtNS, now)
	if session.Status == model.GameSessionStatusPlaying && elapsed > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if session.Status == model.GameSessionStatusFinished {
		respondSettledTents(c, session, rule)
		return
	}
	minSeconds := max(tentsMinSecondsFloor, len(state.Trees)*2)
	if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(minSeconds)*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	seconds := int(elapsed / time.Second)
	result := settleSkillSession(c, "帐篷与树", rule, session, skillOutcome{
		Score:   state.Level,
		Seconds: min(seconds, len(state.Trees)*tentsSecondsPerTent),
		Detail:  gin.H{"level": state.Level, "size": state.Size, "tents": len(state.Trees), "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, tentsResultView(result))
	}
}

func AbandonTents(c *gin.Context) {
	if !requireGameEnabled(c, gameTents) {
		return
	}
	var sessionID int
	fields, ok := decodeTentsFields(c, map[string]any{"session_id": &sessionID})
	if !ok || len(fields) != 1 || sessionID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	session, err := model.GetUserGameSession(c.GetInt("id"), gameTents, sessionID)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadTentsState(c, session)
	if state == nil {
		return
	}
	if session.Status == model.GameSessionStatusFinished {
		respondSettledTents(c, session, operation_setting.GetGameSetting().Tents)
		return
	}
	if tentsExpired(session, state, time.Now()) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	result := settleSkillSession(c, "帐篷与树", operation_setting.GetGameSetting().Tents, session, skillOutcome{
		Score: 0, Seconds: 0,
		Detail: gin.H{"level": state.Level, "size": state.Size, "tents": len(state.Trees), "won": false, "abandoned": true},
	})
	if result != nil {
		common.ApiSuccess(c, tentsResultView(result))
	}
}
