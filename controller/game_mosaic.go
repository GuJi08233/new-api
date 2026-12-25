package controller

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/mosaic"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameMosaic                 = "mosaic"
	mosaicCellsPerSecond       = 4
	mosaicSecondsPerCellCredit = 5
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameMosaic,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameMosaic, ctx.Setting.Mosaic)
			if err != nil {
				return nil, err
			}
			info["levels"] = mosaic.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("mosaic-state"), GetMosaicState)
			group.POST("/start", middleware.GamePlayRateLimit("mosaic-start"), StartMosaic)
			group.POST("/finish", middleware.GamePlayRateLimit("mosaic-finish"), FinishMosaic)
		},
	})
}

type mosaicState struct {
	mosaic.Puzzle
	StartedAtNS int64 `json:"started_at_ns"`
}

// The session ID is needed for settlement. Size and clues are the entire
// public puzzle, even if the stored state gains additional fields.
func mosaicView(id int, p mosaic.Puzzle) gin.H {
	return gin.H{
		"session_id": id,
		"size":       p.Size,
		"clues":      p.Clues,
	}
}

func decodeMosaicRequest(c *gin.Context, fields map[string]any) bool {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	return err == nil && decodeMosaicFields(string(body), fields, false)
}

// Match exact names before decoding values. A struct decoder merges
// duplicates and would let a private "CLUES" field override "clues".
// Only server-side saves may contain additional fields.
func decodeMosaicFields(raw string, fields map[string]any, allowExtra bool) bool {
	if !gjson.Valid(raw) {
		return false
	}
	object := gjson.Parse(raw)
	if !object.IsObject() {
		return false
	}
	valid := true
	object.ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		target, known := fields[name]
		if !known {
			valid = allowExtra
			return valid
		}
		valid = target != nil && value.Type != gjson.Null && common.UnmarshalJsonStr(value.Raw, target) == nil
		fields[name] = nil // Repeated names remain known but cannot be decoded again.
		return valid
	})
	return valid
}

func loadMosaicState(c *gin.Context, session *model.GameSession) *mosaicState {
	var state mosaicState
	var clues []*int
	ok := decodeMosaicFields(session.State, map[string]any{
		"difficulty": &state.Difficulty, "size": &state.Size,
		"clues": &clues, "started_at_ns": &state.StartedAtNS,
	}, true)
	if !ok || state.StartedAtNS <= 0 || session.CreatedAt <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	state.Clues = make([]int, len(clues))
	for i, clue := range clues {
		if clue == nil {
			common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
			return nil
		}
		state.Clues[i] = *clue
	}
	if !state.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return nil
	}
	return &state
}

func (s *mosaicState) expired(createdAt int64, now time.Time) bool {
	// CreatedAt has second precision. Keep the exact boundary within the
	// final second, and never extend the TTL if the timestamps disagree.
	return createdAt < now.Unix()-skillSessionTTL ||
		now.Sub(time.Unix(0, s.StartedAtNS)) > skillSessionTTL*time.Second
}

func StartMosaic(c *gin.Context) {
	if !requireGameEnabled(c, gameMosaic) {
		return
	}
	var difficulty int
	if !decodeMosaicRequest(c, map[string]any{"difficulty": &difficulty}) || mosaic.Size(difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state mosaicState
	session := startSkillSession(c, gameMosaic, func(seed uint32) (string, error) {
		p, _, err := mosaic.Generate(difficulty, seed)
		if err != nil {
			return "", err
		}
		state = mosaicState{Puzzle: p, StartedAtNS: time.Now().UnixNano()}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		c.Header("Cache-Control", "no-store")
		common.ApiSuccess(c, mosaicView(session.Id, state.Puzzle))
	}
}

func GetMosaicState(c *gin.Context) {
	if !requireGameEnabled(c, gameMosaic) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameMosaic)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state := loadMosaicState(c, session)
	if state == nil {
		return
	}
	if state.expired(session.CreatedAt, time.Now()) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	common.ApiSuccess(c, gin.H{"session": mosaicView(session.Id, state.Puzzle)})
}

func FinishMosaic(c *gin.Context) {
	if !requireGameEnabled(c, gameMosaic) {
		return
	}
	var id, difficulty int
	var size *int
	// Reject null and signed numbers (including -0) even for white cells.
	var cells []*uint8
	if !decodeMosaicRequest(c, map[string]any{
		"session_id": &id, "difficulty": &difficulty, "size": &size, "grid": &cells,
	}) || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	n := mosaic.Size(difficulty)
	if n == 0 || len(cells) != n*n || (size != nil && *size != n) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	grid := make([]int, len(cells))
	for i, cell := range cells {
		if cell == nil || *cell > 1 {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		grid[i] = int(*cell)
	}

	// Database contention must not add playing time to this submission.
	now := time.Now()
	// Revalidate retries too, before returning an existing receipt.
	session, err := model.GetUserGameSession(c.GetInt("id"), gameMosaic, id)
	if errors.Is(err, model.ErrGameSessionNotFound) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionNotFound)
		return
	}
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	state := loadMosaicState(c, session)
	if state == nil {
		return
	}
	if session.Status == model.GameSessionStatusPlaying && state.expired(session.CreatedAt, now) {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	if state.Difficulty != difficulty || !mosaic.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Mosaic
	if session.Status == model.GameSessionStatusFinished {
		respondSettledSkill(c, session, rule)
		return
	}
	// Preparation can cross a second before insertion. Credit time only
	// from the later of the two server timestamps.
	elapsed := min(now.Sub(time.Unix(0, state.StartedAtNS)), now.Sub(time.Unix(session.CreatedAt, 0)))
	minSeconds := (len(grid) + mosaicCellsPerSecond - 1) / mosaicCellsPerSecond
	if session.Status != model.GameSessionStatusPlaying || elapsed < time.Duration(minSeconds)*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "数字涂色", rule, session, skillOutcome{
		Score:   difficulty,
		Seconds: min(int(elapsed/time.Second), len(grid)*mosaicSecondsPerCellCredit),
		Detail:  gin.H{"difficulty": difficulty, "size": n, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
