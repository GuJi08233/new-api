package controller

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/pkg/bridges"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const gameBridges = "bridges"

func init() {
	registerGame(&gameDefinition{
		Key:  gameBridges,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameBridges, ctx.Setting.Bridges)
		},
		Routes: func(group *gin.RouterGroup) {
			group.POST("/start", middleware.GamePlayRateLimit("bridges-start"), StartBridges)
			group.POST("/finish", middleware.GamePlayRateLimit("bridges-finish"), FinishBridges)
		},
	})
}

func bridgesRequest(c *gin.Context) map[string]json.RawMessage {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	var fields map[string]json.RawMessage
	if err != nil || common.Unmarshal(body, &fields) != nil {
		return nil
	}
	return fields
}

func StartBridges(c *gin.Context) {
	if !requireGameEnabled(c, gameBridges) {
		return
	}
	fields := bridgesRequest(c)
	var difficulty int
	if len(fields) != 1 || common.Unmarshal(fields["difficulty"], &difficulty) != nil || difficulty < 1 || difficulty > 3 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var puzzle bridges.Puzzle
	session := startSkillSession(c, gameBridges, func(seed uint32) (string, error) {
		var err error
		puzzle, _, err = bridges.Generate(difficulty, seed)
		return strconv.Itoa(difficulty), err
	})
	if session != nil {
		// The seed also reconstructs the solution. Only send public clues.
		common.ApiSuccess(c, gin.H{"session_id": session.Id, "difficulty": difficulty, "puzzle": puzzle})
	}
}

func FinishBridges(c *gin.Context) {
	if !requireGameEnabled(c, gameBridges) {
		return
	}
	fields := bridgesRequest(c)
	var id int
	var rows []map[string]*int
	if len(fields) != 2 || common.Unmarshal(fields["session_id"], &id) != nil || id <= 0 ||
		common.Unmarshal(fields["bridges"], &rows) != nil || len(rows) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Bridges
	session := loadSkillSession(c, gameBridges, rule, id)
	if session == nil {
		return
	}
	level, err := strconv.Atoi(session.State)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	puzzle, _, err := bridges.Generate(level, uint32(session.Seed))
	if err != nil || len(rows) > 2*len(puzzle.Islands) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	edges := make([]bridges.Bridge, len(rows))
	for i, row := range rows {
		// Index zero is valid. Never substitute it for a missing or null field.
		if len(row) != 3 || row["from"] == nil || row["to"] == nil || row["count"] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		edges[i] = bridges.Bridge{From: *row["from"], To: *row["to"], Count: *row["count"]}
	}
	if !bridges.Verify(puzzle, edges) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	// Every solution has exactly sum(degrees)/2 spans. Allow four placements
	// per second and credit at most five seconds per verified placement.
	spans := 0
	for _, edge := range edges {
		spans += edge.Count
	}
	elapsed := common.GetTimestamp() - session.CreatedAt
	if elapsed*4 < int64(spans) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "数桥", rule, session, skillOutcome{
		Score:   level,
		Seconds: int(min(elapsed, int64(spans*5))),
		Detail:  gin.H{"difficulty": level, "bridges": spans, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
