package controller

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/shakashaka"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameShakashaka = "shakashaka"
	// A completed board must take at least one quarter second per floor cell.
	// This keeps scripted instant submissions from earning a reward while still
	// making a small board comfortable to play.
	shakashakaMinCellTime = 250 * time.Millisecond
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameShakashaka,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameShakashaka, ctx.Setting.Shakashaka)
			if err != nil {
				return nil, err
			}
			info["levels"] = shakashaka.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("shakashaka-state"), GetShakashakaState)
			group.POST("/start", middleware.GamePlayRateLimit("shakashaka-start"), StartShakashaka)
			limit := middleware.GamePlayRateLimit("shakashaka-finish")
			group.POST("/finish", limit, FinishShakashaka)
			group.POST("/submit", limit, FinishShakashaka)
		},
	})
}

type shakashakaState struct {
	shakashaka.Puzzle
	StartedAtNS int64  `json:"started_at_ns"`
	MarksHash   string `json:"marks_hash,omitempty"`
}

type shakashakaClockKey struct {
	userID, sessionID int
	seed              int64
}

func shakashakaClockFor(session *model.GameSession) shakashakaClockKey {
	return shakashakaClockKey{session.UserId, session.Id, session.Seed}
}

var shakashakaStartClocks = struct {
	sync.Mutex
	values    map[shakashakaClockKey]time.Time
	nextSweep time.Time
}{values: make(map[shakashakaClockKey]time.Time)}

func rememberShakashakaStart(session *model.GameSession, start time.Time) {
	clocks := &shakashakaStartClocks
	clocks.Lock()
	defer clocks.Unlock()
	if !start.Before(clocks.nextSweep) {
		for key, value := range clocks.values {
			if start.Sub(value) > skillSessionTTL*time.Second {
				delete(clocks.values, key)
			}
		}
		clocks.nextSweep = start.Add(time.Minute)
	}
	clocks.values[shakashakaClockFor(session)] = start
}

func forgetShakashakaStart(session *model.GameSession) {
	shakashakaStartClocks.Lock()
	delete(shakashakaStartClocks.values, shakashakaClockFor(session))
	shakashakaStartClocks.Unlock()
}

func (s shakashakaState) timing(session *model.GameSession, now time.Time) (time.Duration, bool) {
	wall := now.Sub(time.Unix(0, s.StartedAtNS))
	elapsed := min(wall, now.Sub(time.Unix(session.CreatedAt, 0)))
	expired := session.CreatedAt < now.Unix()-skillSessionTTL || wall > skillSessionTTL*time.Second
	shakashakaStartClocks.Lock()
	local, ok := shakashakaStartClocks.values[shakashakaClockFor(session)]
	shakashakaStartClocks.Unlock()
	if ok {
		monotonic := now.Sub(local)
		elapsed = min(elapsed, monotonic)
		expired = expired || monotonic > skillSessionTTL*time.Second
	}
	return max(0, elapsed), expired || elapsed < 0
}

func (s shakashakaState) view(id int) gin.H {
	return gin.H{"session_id": id, "level": s.Level, "size": s.Size, "walls": s.Walls}
}

// decodeShakashakaRequest is deliberately stricter than encoding/json. It
// catches duplicate keys, unknown keys, nulls, signed zeroes and trailing JSON
// values before handing each value to the project's common decoder.
func decodeShakashakaRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeShakashakaFields(string(body), fields, false)
}

func decodeShakashakaFields(raw string, fields map[string]any, stored bool) bool {
	if len(raw) > gameRequestMaxBytes || !gjson.Valid(raw) {
		return false
	}
	object := gjson.Parse(raw)
	if !object.IsObject() {
		return false
	}
	ok := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := fields[name]
		if !known {
			ok = stored
			return ok
		}
		if target == nil || strings.Contains(value.Raw, "null") ||
			strings.Contains(value.Raw, "-0") ||
			common.UnmarshalJsonStr(value.Raw, target) != nil {
			ok = false
			return false
		}
		fields[name] = nil
		return true
	})
	return ok
}

func loadShakashakaState(c *gin.Context, session *model.GameSession) *shakashakaState {
	var state shakashakaState
	valid := decodeShakashakaFields(session.State, map[string]any{
		"level": &state.Level, "size": &state.Size,
		"walls": &state.Walls, "started_at_ns": &state.StartedAtNS, "marks_hash": &state.MarksHash,
	}, true)
	if !valid || state.StartedAtNS <= 0 || session.CreatedAt <= 0 || !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func StartShakashaka(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShakashaka) {
		return
	}
	var level int
	if !decodeShakashakaRequest(c, map[string]any{"level": &level}) || shakashaka.Size(level) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state shakashakaState
	var startedAt time.Time
	session := startSkillSession(c, gameShakashaka, func(seed uint32) (string, error) {
		p, _, err := shakashaka.Generate(level, seed)
		if err != nil {
			return "", err
		}
		startedAt = time.Now()
		state = shakashakaState{Puzzle: p, StartedAtNS: startedAt.UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		rememberShakashakaStart(session, startedAt)
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetShakashakaState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShakashaka) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameShakashaka)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || session.CreatedAt < common.GetTimestamp()-skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadShakashakaState(c, session)
	if state == nil {
		return
	}
	_, expired := state.timing(session, time.Now())
	if expired {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
}

func FinishShakashaka(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameShakashaka) {
		return
	}
	var id int
	var level, size *int
	var answer [][]int
	fields := map[string]any{
		"session_id": &id, "level": &level, "size": &size,
		"marks": &answer,
	}
	if !decodeShakashakaRequest(c, fields) || id <= 0 || len(answer) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameShakashaka)
	if err == nil && session != nil && session.Id > id {
		session, err = model.GetUserGameSession(userID, gameShakashaka, id)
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
	state := loadShakashakaState(c, session)
	if state == nil {
		return
	}
	elapsed, expired := state.timing(session, submittedAt)
	if session.Status == model.GameSessionStatusPlaying && expired {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if (level != nil && *level != state.Level) || (size != nil && *size != state.Size) || !shakashaka.Verify(state.Puzzle, answer) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Any valid solution may win. Once committed, only that matrix may
	// retrieve the receipt, including a competing request that lost the CAS.
	marks, err := common.Marshal(answer)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	digest := sha256.Sum256(marks)
	fingerprint := hex.EncodeToString(digest[:])
	rule := operation_setting.GetGameSetting().Shakashaka
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		if state.MarksHash != fingerprint {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		floor := 0
		for _, value := range state.Walls {
			if value == shakashaka.White {
				floor++
			}
		}
		minimum := time.Duration(floor) * shakashakaMinCellTime
		if elapsed < minimum {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		state.MarksHash = fingerprint
		settled, err := common.Marshal(state)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
		result = settleSkillSession(c, "三角折纸", rule, session, skillOutcome{
			State:            string(settled),
			RequireSameState: true,
			Expired: func() bool {
				_, expired := state.timing(session, time.Now())
				return expired
			},
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), floor*15),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
	default:
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	forgetShakashakaStart(session)
	view := gin.H{}
	for _, key := range []string{"session_id", "score", "reward", "limited_by", "progress", "balance", "best_score", "rule", "free_daily_limit"} {
		view[key] = result[key]
	}
	common.ApiSuccess(c, view)
}
