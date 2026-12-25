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
	"github.com/QuantumNous/new-api/pkg/battleship"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

const (
	gameBattleship           = "battleship"
	battleshipMinCellTime    = time.Second
	battleshipSecondsPerCell = 30
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameBattleship,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			info, err := skillInfo(ctx, gameBattleship, ctx.Setting.Battleship)
			if err != nil {
				return nil, err
			}
			info["levels"] = battleship.Levels
			return info, nil
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("battleship-state"), GetBattleshipState)
			group.POST("/start", middleware.GamePlayRateLimit("battleship-start"), StartBattleship)
			limit := middleware.GamePlayRateLimit("battleship-finish")
			group.POST("/submit", limit, FinishBattleship)
			group.POST("/finish", limit, FinishBattleship)
		},
	})
}

// Store the monotonic offset in the session itself. No process map or
// lookup by a reusable user/session ID is needed, even after a DB reset.
var battleshipClockOrigin = time.Now()

type battleshipState struct {
	battleship.Puzzle
	StartedAtNS   int64         `json:"started_at_ns"`
	ClockOriginNS int64         `json:"clock_origin_ns"`
	ClockOffset   time.Duration `json:"clock_offset_ns"`
}

func (s *battleshipState) load(session *model.GameSession) bool {
	// A missing hint list would remove constraints on replay and serialize
	// as null on resume. Every issued board has at least one locked clue.
	return session != nil && common.UnmarshalJsonStr(session.State, s) == nil &&
		s.StartedAtNS > 0 && len(s.Hints) > 0 && s.Valid()
}

func (s battleshipState) elapsed(session *model.GameSession, at time.Time) time.Duration {
	// Only this process can interpret the stored monotonic offset.
	if s.ClockOriginNS == battleshipClockOrigin.UnixNano() {
		return at.Sub(battleshipClockOrigin) - s.ClockOffset
	}
	start := time.Unix(0, s.StartedAtNS)
	if session.CreatedAt > start.Unix() {
		start = time.Unix(session.CreatedAt, 0)
	}
	return at.Sub(start)
}

func (s battleshipState) view(id int) gin.H {
	return gin.H{
		"session_id": id,
		"level":      s.Level,
		"size":       s.Size,
		"fleet":      s.Fleet,
		"row_clues":  s.RowClues,
		"col_clues":  s.ColClues,
		"hints":      s.Hints,
	}
}

// A map gives case-sensitive keys. Also count the original keys before
// duplicate names (including escaped spellings) can silently collapse.
func battleshipFields(c *gin.Context, count int) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil || len(fields) != count {
		return nil
	}
	gjson.ParseBytes(body).ForEach(func(_, _ gjson.Result) bool {
		count--
		return count >= 0
	})
	if count != 0 {
		return nil
	}
	return fields
}

func StartBattleship(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBattleship) {
		return
	}
	var level int
	if common.Unmarshal(battleshipFields(c, 1)["level"], &level) != nil || level < 1 || level > len(battleship.Levels) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var state battleshipState
	session := startSkillSession(c, gameBattleship, func(seed uint32) (string, error) {
		puzzle, _, err := battleship.Generate(level, seed)
		if err != nil {
			return "", err
		}
		now := time.Now()
		state = battleshipState{
			Puzzle:        puzzle,
			StartedAtNS:   now.UnixNano(),
			ClockOriginNS: battleshipClockOrigin.UnixNano(),
			ClockOffset:   now.Sub(battleshipClockOrigin),
		}
		data, err := common.Marshal(state)
		return string(data), err
	})
	if session != nil {
		common.ApiSuccess(c, state.view(session.Id))
	}
}

func GetBattleshipState(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBattleship) {
		return
	}
	session, err := model.GetResumableSkillSession(c.GetInt("id"), gameBattleship)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	var state battleshipState
	if state.load(session) {
		elapsed := state.elapsed(session, time.Now())
		if elapsed >= 0 && elapsed <= skillSessionTTL*time.Second {
			common.ApiSuccess(c, gin.H{"session": state.view(session.Id)})
			return
		}
	}
	common.ApiSuccess(c, gin.H{"session": nil})
}

func FinishBattleship(c *gin.Context) {
	submittedAt := time.Now()
	c.Header("Cache-Control", "no-store")
	if !requireGameEnabled(c, gameBattleship) {
		return
	}
	fields := battleshipFields(c, 2)
	var id int
	if common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 || fields["grid"] == nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// loadSkillSession would return an unchecked receipt for finished games.
	userID := c.GetInt("id")
	session, err := model.GetLatestGameSession(userID, gameBattleship)
	if err == nil && session != nil && session.Id > id {
		// A prior receipt remains replayable. A prior playing row left by
		// concurrent starts must never be resumed, even after the latest win.
		session, err = model.GetUserGameSession(userID, gameBattleship, id)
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
	var state battleshipState
	if !state.load(session) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	if session.Status == model.GameSessionStatusPlaying && state.elapsed(session, time.Now()) > skillSessionTTL*time.Second {
		common.ApiErrorI18n(c, i18n.MsgGameSessionExpired)
		return
	}
	// Only a binary matrix is accepted. Go otherwise converts null and -0
	// to a winning water cell. Bound allocation before decoding nested arrays.
	raw := fields["grid"]
	var grid [][]int
	if bytes.Contains(raw, []byte("null")) || bytes.IndexByte(raw, '-') >= 0 ||
		bytes.Count(raw, []byte(",")) >= state.Size*state.Size || common.Unmarshal(raw, &grid) != nil ||
		!battleship.Verify(state.Puzzle, grid) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Battleship
	var result gin.H
	switch session.Status {
	case model.GameSessionStatusFinished:
		result, err = skillSettledView(c, session, rule)
		if err != nil {
			respondGameFinishRetry(c)
			return
		}
	case model.GameSessionStatusPlaying:
		// Do not credit the request upload or time queued for the database.
		elapsed := state.elapsed(session, submittedAt)
		cells := state.HullCells()
		if elapsed < time.Duration(cells)*battleshipMinCellTime {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		result = settleSkillSession(c, "海战舰队谜题", rule, session, skillOutcome{
			Score:   state.Level,
			Seconds: min(int(elapsed/time.Second), cells*battleshipSecondsPerCell),
			Detail:  gin.H{"level": state.Level, "size": state.Size, "won": true},
		})
		if result == nil {
			return
		}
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
