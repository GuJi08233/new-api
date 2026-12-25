package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/slitherlink"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

const (
	gameSlitherlink              = "slitherlink"
	slitherlinkMaxEdgesPerSecond = 6
	slitherlinkSecondsPerEdge    = 10
)

func init() {
	registerGame(&gameDefinition{
		Key:  gameSlitherlink,
		Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			return skillInfo(ctx, gameSlitherlink, ctx.Setting.Slitherlink)
		},
		Routes: func(group *gin.RouterGroup) {
			group.GET("/state", middleware.GamePollRateLimit("slitherlink-state"), GetSlitherlinkState)
			group.POST("/start", middleware.GamePlayRateLimit("slitherlink-start"), StartSlitherlink)
			group.POST("/finish", middleware.GamePlayRateLimit("slitherlink-finish"), FinishSlitherlink)
		},
	})
}

// 开局和恢复共用白名单，禁止直接序列化会话、存档或生成器的答案。
func slitherlinkView(id int, puzzle slitherlink.Puzzle) gin.H {
	return gin.H{
		"session_id": id, "difficulty": puzzle.Difficulty,
		"size": puzzle.Size, "clues": puzzle.Clues,
	}
}

// 仅恢复当前玩家未过期的题目。玩家画的边和叉号只保存在本地。
func GetSlitherlinkState(c *gin.Context) {
	if !requireGameEnabled(c, gameSlitherlink) {
		return
	}
	c.Header("Cache-Control", "no-store")
	session, err := model.GetPlayingGameSession(c.GetInt("id"), gameSlitherlink)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	if session == nil || common.GetTimestamp()-session.CreatedAt > skillSessionTTL {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	var puzzle slitherlink.Puzzle
	if err := common.UnmarshalJsonStr(session.State, &puzzle); err != nil || !puzzle.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	common.ApiSuccess(c, gin.H{"session": slitherlinkView(session.Id, puzzle)})
}

// 最大盘面共 180 条边。整段解析，开局和结算都拒绝超长请求和尾随 JSON。
func decodeSlitherlinkRequest(c *gin.Context, req any) error {
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 4<<10))
	if err != nil {
		return err
	}
	return common.Unmarshal(body, req)
}

func StartSlitherlink(c *gin.Context) {
	if !requireGameEnabled(c, gameSlitherlink) {
		return
	}
	var req struct {
		Difficulty int `json:"difficulty"`
	}
	if err := decodeSlitherlinkRequest(c, &req); err != nil || slitherlink.Size(req.Difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	// 保存开局时的线索，发版更新生成算法也不会改变已有对局的题目。
	var puzzle slitherlink.Puzzle
	session := startSkillSession(c, gameSlitherlink, func(seed uint32) (string, error) {
		var err error
		puzzle, _, err = slitherlink.Generate(req.Difficulty, seed)
		if err != nil {
			return "", err
		}
		state, err := common.Marshal(puzzle)
		return string(state), err
	})
	if session == nil {
		return
	}
	c.Header("Cache-Control", "no-store")
	common.ApiSuccess(c, slitherlinkView(session.Id, puzzle))
}

type slitherlinkFinishRequest struct {
	SessionID  int     `json:"session_id"`
	Difficulty int     `json:"difficulty"`
	HEdges     []*bool `json:"h_edges"`
	VEdges     []*bool `json:"v_edges"`
}

func FinishSlitherlink(c *gin.Context) {
	if !requireGameEnabled(c, gameSlitherlink) {
		return
	}
	var req slitherlinkFinishRequest
	if err := decodeSlitherlinkRequest(c, &req); err != nil || req.SessionID <= 0 || slitherlink.Size(req.Difficulty) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	rule := operation_setting.GetGameSetting().Slitherlink
	session := loadSkillSession(c, gameSlitherlink, rule, req.SessionID)
	if session == nil {
		return
	}
	var puzzle slitherlink.Puzzle
	if err := common.UnmarshalJsonStr(session.State, &puzzle); err != nil || !puzzle.Valid() {
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
		return
	}
	length := puzzle.Size * (puzzle.Size + 1)
	if req.Difficulty != puzzle.Difficulty || len(req.HEdges) != length || len(req.VEdges) != length {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	h, v := make([]bool, length), make([]bool, length)
	edges := 0
	for i := range h {
		if req.HEdges[i] == nil || req.VEdges[i] == nil {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
		h[i], v[i] = *req.HEdges[i], *req.VEdges[i]
		if h[i] {
			edges++
		}
		if v[i] {
			edges++
		}
	}
	// 每条实边至少需要一次点击。只按服务端核实的实边数限制速度与可累计的时长，打叉与撤销不计。
	elapsed := common.GetTimestamp() - session.CreatedAt
	if int64(edges) > elapsed*slitherlinkMaxEdgesPerSecond || !slitherlink.Verify(puzzle, h, v) {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	result := settleSkillSession(c, "数回", rule, session, skillOutcome{
		Score:   puzzle.Difficulty,
		Seconds: int(min(elapsed, int64(edges*slitherlinkSecondsPerEdge))),
		Detail:  gin.H{"difficulty": puzzle.Difficulty, "edges": edges, "won": true},
	})
	if result != nil {
		common.ApiSuccess(c, result)
	}
}
