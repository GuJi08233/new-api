/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// 宗门是问道的经营板块：宗门存在玩家的局外存档(model.GameSave)里，产出与修炼由服务端按时间结算，所有经营
// 操作都锁住存档改写，不发游戏币。游戏币只从「宗门大比」来：大比是一局免费游戏，成绩是连胜场数，按领奖规则发放；大比
// 给宗门的声望、灵石与没用完的回春丹在结算的同一个事务里写回存档。

// sectTournamentGame 是宗门大比的对局与领奖规则用的游戏标识：大比有自己的开关与领奖规则，关掉它不影响问道的其他玩法。
const sectTournamentGame = "wendao_tournament"

// sectSecondsPerStep 是大比每一步最多算几秒有效游玩时长：要看对手的下一招、算伤害与五行。
const sectSecondsPerStep = 15

// sectTournamentState 是保存在对局里的大比状态与已经走了几步(用来判断操作是否快过人类)。
type sectTournamentState struct {
	Steps      int                `json:"steps"`
	Tournament *wendao.Tournament `json:"tournament"`
	// Defender 是论剑的守擂方，大比为 0。
	Defender int `json:"defender,omitempty"`
}

// sectInfo 是问道页里宗门板块的规则：大比、离线收益上限与宗门商店，附上宗门大比的领奖规则与今天的进度。
func sectInfo(ctx *gameContext) (gin.H, error) {
	rule, _ := ctx.Setting.SkillRuleOf(sectTournamentGame)
	info, err := skillInfo(ctx, sectTournamentGame, rule)
	if err != nil {
		return nil, err
	}
	info["tournament"] = gin.H{
		"rounds":            wendao.TournamentRounds,
		"team_size":         wendao.TeamSize,
		"pouch_pills":       wendao.PouchPills,
		"turns":             wendao.DuelTurns,
		"daily_reward_runs": wendao.DailyRewardRuns,
	}
	wendaoPartGate(ctx, info, sectTournamentGame)
	info["offline_cap"] = wendao.OfflineCap
	info["max_item_stack"] = wendao.MaxItemStack
	info["officers"] = wendao.OfficerRulesOf()
	info["grand_array"] = wendao.GrandArrayRulesOf()
	info["manuals"] = wendao.ManualRulesOf()
	info["charms"] = wendao.CharmRulesOf()
	info["expedition"] = wendao.ExpeditionRulesOf()
	info["disciple_study"] = gin.H{"routes": wendao.DiscipleStudyRouteCount, "daily": true}
	info["patrol_bounty"] = wendao.PatrolBountyRulesOf()
	info["path"] = gin.H{
		"sects": wendao.NpcSects, "rank_merit": wendao.RankMerit, "rank_realm": wendao.RankRealm,
		"rank_stipend": wendao.RankStipend, "found_realm": wendao.FoundRealm, "found_cost": wendao.FoundCost,
		"rejoin_wait": wendao.PathRejoinWait, "daily_merit": wendao.PathDailyMerit, "donate_rate": wendao.DonateRate,
		"perks": wendao.PerkValues,
	}
	ids, cents := make([]string, 0, len(wendao.ShopItems)), make([]int, 0, len(wendao.ShopItems))
	for _, item := range wendao.ShopItems {
		ids, cents = append(ids, item.Id), append(cents, item.Price)
	}
	if info["shop"], err = gameShopInfo(ctx.Setting, ids, cents); err != nil {
		return nil, err
	}
	return info, nil
}

// registerSectRoutes 在 /api/game/wendao/sect 下注册宗门板块的接口。
func registerSectRoutes(group *gin.RouterGroup) {
	group.POST("/action", middleware.GameActionRateLimit("sect-action"), actSect)
	group.POST("/path", middleware.GameActionRateLimit("sect-path"), actSectPath)
	group.GET("/outpost", middleware.GamePollRateLimit("sect-outpost"), getSectOutpost)
	group.POST("/outpost", middleware.GameActionRateLimit("sect-outpost"), actSectOutpost)
	group.GET("/lineage", middleware.GamePollRateLimit("sect-lineage"), getSectLineage)
	group.POST("/lineage", middleware.GameActionRateLimit("sect-lineage"), actSectLineage)
	group.GET("/tournament", middleware.GamePollRateLimit("sect-tournament"), getSectTournament)
	group.POST("/tournament/start", middleware.GamePlayRateLimit("sect-tournament-start"), startSectTournament)
	group.POST("/tournament/action", middleware.GameActionRateLimit("sect-tournament-action"), actSectTournament)
	group.POST("/shop/buy", middleware.GamePlayRateLimit("sect-shop"), buySectItem)
	group.GET("/arena", middleware.GamePollRateLimit("sect-arena"), getSectArena)
	group.POST("/arena/defense", middleware.GamePlayRateLimit("sect-arena-defense"), setSectArenaDefense)
	group.GET("/arena/battle", middleware.GamePollRateLimit("sect-arena-battle"), getSectArenaBattle)
	group.POST("/arena/start", middleware.GamePlayRateLimit("sect-arena-start"), startSectArena)
	group.POST("/arena/action", middleware.GameActionRateLimit("sect-arena-action"), actSectArena)
	group.POST("/arena/season/claim", middleware.GameActionRateLimit("sect-arena-season"), claimSectArenaSeason)
	group.GET("/alliance", middleware.GamePollRateLimit("sect-alliance"), getSectAlliance)
	group.POST("/alliance/create", middleware.GamePlayRateLimit("sect-alliance"), createSectAlliance)
	group.POST("/alliance/join", middleware.GamePlayRateLimit("sect-alliance"), joinSectAlliance)
	group.POST("/alliance/leave", middleware.GamePlayRateLimit("sect-alliance"), leaveSectAlliance)
	group.POST("/alliance/donate", middleware.GameActionRateLimit("sect-alliance-donate"), donateSectAlliance)
	group.POST("/alliance/assist", middleware.GameActionRateLimit("sect-alliance-assist"), assistSectAlliance)
	group.POST("/alliance/vault/buy", middleware.GameActionRateLimit("sect-alliance-vault"), buySectAllianceVault)
	group.POST("/alliance/upgrade", middleware.GamePlayRateLimit("sect-alliance"), upgradeSectAlliance)
	group.POST("/alliance/notice", middleware.GamePlayRateLimit("sect-alliance"), setSectAllianceNotice)
	group.POST("/alliance/attack", middleware.GamePlayRateLimit("sect-alliance-attack"), attackSectAlliance)
	group.POST("/alliance/banquet/toast", middleware.GameActionRateLimit("sect-alliance-banquet"), toastSectAllianceBanquet)
	group.POST("/alliance/wish/publish", middleware.GameActionRateLimit("sect-alliance-wish"), publishSectAllianceWish)
	group.POST("/alliance/wish/boost", middleware.GameActionRateLimit("sect-alliance-wish"), boostSectAllianceWish)
	group.POST("/alliance/wish/claim", middleware.GameActionRateLimit("sect-alliance-wish"), claimSectAllianceWish)
	group.POST("/alliance/astrolabe/infuse", middleware.GameActionRateLimit("sect-alliance-astrolabe"), infuseSectAllianceAstrolabe)
	group.POST("/alliance/astrolabe/claim", middleware.GameActionRateLimit("sect-alliance-astrolabe"), claimSectAllianceAstrolabe)
	group.POST("/alliance/gift/send", middleware.GameActionRateLimit("sect-alliance-gift"), sectAllianceGift(wendao.AllianceGiftSend))
	group.POST("/alliance/gift/claim", middleware.GameActionRateLimit("sect-alliance-gift"), sectAllianceGift(wendao.AllianceGiftClaim))
	group.POST("/alliance/bounty/claim", middleware.GameActionRateLimit("sect-alliance-bounty"), claimSectAllianceBounty)
	group.POST("/alliance/claim", middleware.GamePlayRateLimit("sect-alliance"), claimSectAlliance)
	registerSectGardenRoutes(group.Group("/garden"))
	registerSectMarketRoutes(group.Group("/market"))
}

// newSectSeed 是新宗门随机数的种子：两次 32 位安全随机数拼成 64 位。
func newSectSeed() (uint64, error) {
	high, err := newGameSeed()
	if err != nil {
		return 0, err
	}
	low, err := newGameSeed()
	return uint64(high)<<32 | uint64(low), err
}

// 存档解码和校验错误可能包含字段路径或原值，总览和各玩法只返回公开提示。
func wendaoSaveErrorMessage(err error) string {
	var field *json.UnmarshalTypeError
	var syntax *json.SyntaxError
	switch {
	case errors.Is(err, wendao.ErrNewerSave):
		return i18n.MsgGameWendaoNewerSave
	case errors.Is(err, wendao.ErrStaleState):
		return i18n.MsgGameWendaoStaleState
	case errors.Is(err, wendao.ErrInvalidSave), errors.As(err, &field), errors.As(err, &syntax):
		return i18n.MsgGamePlayFailed
	}
	return ""
}

// respondSectError 把规则包的错误写成响应。
func respondSectError(c *gin.Context, err error) {
	if message := wendaoSaveErrorMessage(err); message != "" {
		common.ApiErrorI18n(c, message)
		return
	}
	switch {
	case errors.Is(err, wendao.ErrCost):
		common.ApiErrorI18n(c, i18n.MsgGameSectResources)
	case errors.Is(err, wendao.ErrOutpostLevelChanged):
		common.ApiErrorI18n(c, i18n.MsgGameOutpostLevelChanged)
	case errors.Is(err, wendao.ErrFull):
		common.ApiErrorI18n(c, i18n.MsgGameWendaoElixirFull)
	case errors.Is(err, wendao.ErrUnavailable), errors.Is(err, wendao.ErrPendingStoryDisciple):
		common.ApiErrorI18n(c, i18n.MsgGameSectUnavailable)
	case errors.Is(err, wendao.ErrAction):
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
	case errors.Is(err, wendao.ErrNoItem):
		common.ApiErrorI18n(c, i18n.MsgGameShopNoItem)
	case errors.Is(err, wendao.ErrItemLimit):
		common.ApiErrorI18n(c, i18n.MsgGameShopItemLimit)
	case errors.Is(err, wendao.ErrRequestReused):
		common.ApiErrorI18n(c, i18n.MsgGameWendaoRequestReused)
	case errors.Is(err, wendao.ErrTideChanged):
		common.ApiErrorI18n(c, i18n.MsgGameWendaoTideChanged)
	case errors.Is(err, wendao.ErrBattleMoved):
		common.ApiErrorI18n(c, i18n.MsgGameWendaoBattleMoved)
	default:
		common.ApiError(c, err)
	}
}

// loadWendaoSave 读出玩家的问道存档，只读不写。
func loadWendaoSave(userId int) (*wendao.Save, error) {
	data, err := model.GetGameSave(userId, wendao.SaveKey)
	if err != nil {
		return nil, err
	}
	return wendao.ParseSave(data)
}

// decodeGardenBrewAction is deliberately stricter than the legacy shared
// sect decoder. The brew puzzle has a small, closed input surface, so aliases,
// duplicate keys and trailing documents must all be rejected before a receipt
// is admitted.
func decodeGardenBrewAction(raw []byte) (wendao.Action, bool) {
	var fields map[string]json.RawMessage
	if common.Unmarshal(raw, &fields) != nil || len(fields) == 0 {
		return wendao.Action{}, false
	}
	count := 0
	gjson.ParseBytes(raw).ForEach(func(_, _ gjson.Result) bool {
		count++
		return count <= len(fields)
	})
	if count != len(fields) {
		return wendao.Action{}, false
	}
	allowed := map[string]bool{"action": true, "type": true, "expected_day": true, "request_id": true, "ratios": true}
	for key := range fields {
		if !allowed[key] {
			return wendao.Action{}, false
		}
	}
	var action, typ string
	if value, ok := fields["action"]; ok {
		if common.GetJsonType(value) != "string" || common.Unmarshal(value, &action) != nil || action != "garden_brew" {
			return wendao.Action{}, false
		}
	}
	if value, ok := fields["type"]; ok {
		if common.GetJsonType(value) != "string" || common.Unmarshal(value, &typ) != nil || typ != "garden_brew" {
			return wendao.Action{}, false
		}
	}
	if action == "" && typ == "" || action != "" && typ != "" && action != typ {
		return wendao.Action{}, false
	}
	var expectedDay, requestID string
	var ratios []*int
	if common.GetJsonType(fields["expected_day"]) != "string" || common.Unmarshal(fields["expected_day"], &expectedDay) != nil || expectedDay == "" ||
		common.GetJsonType(fields["request_id"]) != "string" || common.Unmarshal(fields["request_id"], &requestID) != nil || strings.TrimSpace(requestID) == "" ||
		common.Unmarshal(fields["ratios"], &ratios) != nil || len(ratios) != 3 {
		return wendao.Action{}, false
	}
	for _, ratio := range ratios {
		if ratio == nil || *ratio < 1 || *ratio > 8 {
			return wendao.Action{}, false
		}
	}
	if ratios[0] == nil || ratios[1] == nil || ratios[2] == nil || *ratios[0]+*ratios[1]+*ratios[2] != 10 {
		return wendao.Action{}, false
	}
	return wendao.Action{Type: "garden_brew", ExpectedDay: expectedDay, RequestId: requestID, Ratios: ratios}, true
}

// 鉴宝独立于旧版经营动作。先校验完整 JSON，再逐个核对原始键，拒绝大小写别名、
// 转义后同名的键、显式 null 和落刀时夹带的探查手法。
func decodeMarketAppraiseAction(raw []byte) (wendao.MarketAppraiseAction, bool) {
	var a wendao.MarketAppraiseAction
	if common.Unmarshal(raw, &a) != nil || !a.Valid() {
		return a, false
	}
	if id, ok := normalizeGameRequestId(a.RequestID); !ok || id != a.RequestID {
		return a, false
	}
	seen := make(map[string]bool, 5)
	valid := true
	gjson.ParseBytes(raw).ForEach(func(k, v gjson.Result) bool {
		switch k.Str {
		case "action", "slot", "expected_day", "request_id":
		case "method":
			valid = a.Action == "probe"
		default:
			valid = false
		}
		valid = valid && !seen[k.Str] && v.Type != gjson.Null
		seen[k.Str] = true
		return valid
	})
	return a, valid
}

func actSectMarketAppraise(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	req, ok := decodeMarketAppraiseAction(raw)
	userID := c.GetInt("id")
	if err != nil || !ok || userID <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	payload := req
	payload.RequestID = ""
	sum, err := wendaoRequestSum("sect/market/appraise", payload)
	if err != nil {
		common.ApiError(c, err)
		return
	}

	var now int64
	var current *wendao.Save
	var receipt *wendao.Receipt
	_, err = model.UpdateGameSaveWithSessions(userID, wendao.SaveKey, nil, 0, func(data string, _ []*model.GameSession, level int) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			now = wendaoNow().Unix()
			if save.Sect == nil || !save.Sect.IsFounded() {
				return wendao.ErrUnavailable
			}
			current = save
			save.Sect.AllianceLevel = level
			if err := save.Admit(req.RequestID, sum, now); err != nil {
				if errors.Is(err, wendao.ErrReplayed) {
					receipt = save.MarketAppraiseReceipt(req, now)
					if receipt == nil {
						return wendao.ErrStaleState
					}
				}
				return err
			}
			if err := advanceWendaoActivityClock(save, now); err != nil {
				return err
			}
			save.TickHero(now)
			result, events, err := save.ApplyMarketAppraise(userID, req, now)
			if err != nil {
				return err
			}
			receipt = save.Receipt(req.RequestID)
			receipt.MarketAppraise, receipt.MarketAppraiseEvents = result, events
			return nil
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	if replayed && (current == nil || current.Sect == nil || receipt == nil || receipt.MarketAppraise == nil) {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	if replayed {
		// 只预览当前宗门，不写回。昨日收据与今日新盘分开返回。
		rollWendaoDailyAt(current, now)
		current.Sect.Tick(now)
		current.TickHero(now)
	}
	current.Sect.RollHaggleBooth(userID, now)
	sect := current.Sect.ViewForUser(userID, now)
	if req.Action == "probe" && receipt.MarketAppraise != nil && sect.MarketAppraise != nil &&
		sect.MarketAppraise.Day == receipt.MarketAppraise.Day {
		// A probe replay can arrive after the opening request has settled. Do
		// not let the current completed view turn that probe response into a
		// grade disclosure. The stored prefix is the complete public snapshot
		// for the probed step, while the permanent count and seals stay current.
		public := *sect.MarketAppraise
		public.MarketAppraiseResult = *receipt.MarketAppraise
		public.MarketAppraiseResult.Probes = slices.Clone(receipt.MarketAppraise.Probes)
		public.Full = false
		sect.MarketAppraise = &public
	}
	events := receipt.MarketAppraiseEvents
	if events == nil {
		events = []wendao.Ev{}
	}
	common.ApiSuccess(c, gin.H{
		"sect": sect, "market_appraise_result": receipt.MarketAppraise,
		"events": events, "replayed": replayed,
	})
}

// ensureStorehouse 在还没有储物处时给主角一个(散修的储物处：没有主殿与弟子)。开宗立派另走 path 接口。
func ensureStorehouse(save *wendao.Save, now int64) error {
	if save.Sect != nil {
		return nil
	}
	seed, err := newSectSeed()
	if err != nil {
		return err
	}
	save.Sect = wendao.NewStorehouse(seed, now)
	return nil
}

// actSect 在存档锁内结算并执行经营操作。sync 可建立散修储物处，开宗仍走 path。
func actSect(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	// 先识别动作。周考核只解析自己的字段，其他操作仍用原来的 Action（包括 int 类型的 tier）。
	var raw json.RawMessage
	var selector struct {
		Action string `json:"action"`
		Type   string `json:"type"`
	}
	bodyBytes, readErr := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if readErr != nil || common.Unmarshal(bodyBytes, &raw) != nil || common.Unmarshal(raw, &selector) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	weeklyExam := selector.Action == "weekly_exam_claim" || selector.Type == "weekly_exam_claim"
	var claim struct {
		Tier         *int   `json:"tier"`
		ExpectedWeek string `json:"expected_week"`
		RequestId    string `json:"request_id"`
	}
	// 畦田和药剂仅在护园时解码。其余动作仍按旧客户端的未知字段处理，不参与收据摘要。
	// 远征的进度字段则需要区分缺省和显式 null。
	var body struct {
		wendao.Action
		Route         *int            `json:"route"`
		Choice        *int            `json:"choice"`
		Bed           json.RawMessage `json:"bed"`
		Ward          json.RawMessage `json:"ward"`
		RunId         json.RawMessage `json:"run_id"`
		ExpectedStage json.RawMessage `json:"expected_stage"`
		Ratios        json.RawMessage `json:"ratios"`
	}
	if weeklyExam {
		if common.Unmarshal(raw, &claim) != nil || claim.Tier == nil || *claim.Tier < 0 ||
			*claim.Tier >= wendao.WeeklyExamTierCount || strings.TrimSpace(claim.ExpectedWeek) == "" {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		body.Type, body.RequestId = selector.Action, claim.RequestId
	} else if common.Unmarshal(raw, &body) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	req := body.Action
	// 支持 type 别名的动作在计算收据摘要前统一为 action。
	meritStipend := req.Type == "merit_stipend" || selector.Type == "merit_stipend"
	study := req.Type == "disciple_study" || selector.Type == "disciple_study"
	patrolBounty := req.Type == "patrol_bounty" || selector.Type == "patrol_bounty"
	gardenWard := req.Type == "garden_ward" || selector.Type == "garden_ward"
	gardenBrew := req.Type == "garden_brew" || selector.Type == "garden_brew"
	typedAction := meritStipend || study || patrolBounty || gardenWard || gardenBrew || weeklyExam
	if typedAction && req.Type == "" {
		req.Type = selector.Type
	}
	if req.Type == "" || (typedAction && selector.Type != "" && selector.Type != req.Type) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if gardenWard {
		if common.Unmarshal(body.Bed, &req.Bed) != nil || req.Bed == nil ||
			common.Unmarshal(body.Ward, &req.Ward) != nil || req.Ward == nil {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	if gardenBrew {
		strict, ok := decodeGardenBrewAction(raw)
		if !ok {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		req = strict
	}
	team := req.Team
	if study {
		// 接口只接受稳定的弟子编号，不能按可能已换序的名单下标派遣。
		team = req.DiscipleStudyPair()
		if body.Route == nil || len(team) != 2 || team[0] <= 0 || team[1] <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		req.Route = *body.Route
	}
	// 奇遇仍允许缺省为 0，论道台必须明确选择选项。
	if body.Choice != nil {
		req.Choice = *body.Choice
	}
	haggle := req.Type == "haggle_bid" || req.Type == "haggle_buy"
	dailyWithReceipt := haggle || req.Type == "hearth_tune" || req.Type == "dao_riddle" || req.Type == "tome_study" || meritStipend || patrolBounty || gardenWard || gardenBrew
	needReceipt := weeklyExam || dailyWithReceipt || req.Type == "unlock_sect_theme" || req.Type == "mentor_teach" || study || req.Type == "almanac_claim" || req.Type == "tome_milestone_claim"
	if (req.Type == "dao_riddle" && body.Choice == nil) || (needReceipt && strings.TrimSpace(req.RequestId) == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if (body.RunId != nil && common.Unmarshal(body.RunId, &req.RunId) != nil) ||
		(body.ExpectedStage != nil && common.Unmarshal(body.ExpectedStage, &req.ExpectedStage) != nil) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if req.Type == "expedition_step" && ((body.RunId != nil && req.RunId == nil) ||
		(body.ExpectedStage != nil && req.ExpectedStage == nil)) {
		respondSectError(c, wendao.ErrStaleState)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	var sumPayload any = req
	if weeklyExam {
		sumPayload = struct {
			Action       string `json:"action"`
			ExpectedWeek string `json:"expected_week"`
			Tier         int    `json:"tier"`
		}{req.Type, claim.ExpectedWeek, *claim.Tier}
	} else if meritStipend {
		// 功德碑只认动作名与预期日期，忽略其他宗门动作共用结构里的无关字段（如 tier）。
		sumPayload = wendao.Action{Type: req.Type, ExpectedDay: req.ExpectedDay}
	} else if patrolBounty {
		// 巡山收据只绑定本动作的四项输入。共用 Action 里的无关字段
		// （如 building、team 或 choice）不能破坏断网重放的幂等性。
		sumPayload = struct {
			Type        string `json:"action"`
			Sector      *int   `json:"sector,omitempty"`
			Disciple    int    `json:"disciple"`
			ExpectedDay string `json:"expected_day"`
		}{Type: req.Type, Sector: req.Sector, Disciple: req.Disciple, ExpectedDay: req.ExpectedDay}
	} else if gardenWard {
		// 只对护园的有效入参签收，重发时忽略其他经营操作的字段。
		sumPayload = struct {
			Action      string `json:"action"`
			Bed         *int   `json:"bed"`
			Ward        *int   `json:"ward"`
			ExpectedDay string `json:"expected_day"`
		}{req.Type, req.Bed, req.Ward, req.ExpectedDay}
	} else if gardenBrew {
		sumPayload = struct {
			Action      string `json:"action"`
			ExpectedDay string `json:"expected_day"`
			Ratios      []*int `json:"ratios"`
		}{req.Type, req.ExpectedDay, req.Ratios}
	}
	sum, err := wendaoRequestSum("sect", sumPayload)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	// 藏经阁与巡山令的独立收据也需要原始编号，编号本身不参与请求摘要。
	if req.Type == "tome_study" || req.Type == "tome_milestone_claim" || patrolBounty || gardenBrew {
		req.RequestId = requestId
	}
	userId := c.GetInt("id")
	if gardenBrew {
		req.UserID = userId
	}
	var now int64
	var examReceipt *wendao.WeeklyExamReceipt
	var brewReceipt *wendao.GardenBrewResult
	var evs []wendao.Ev
	var current *wendao.Save
	var games []string
	if req.Type == "start_expedition" || req.Type == "mentor_teach" || study || patrolBounty {
		games = []string{sectTournamentGame, sectArenaGame}
		now = wendaoNow().Unix()
	}
	if req.Type == "mentor_teach" || patrolBounty {
		team = []int{req.Disciple}
	}
	_, err = model.UpdateGameSaveWithSessions(userId, wendao.SaveKey, games, now-skillSessionTTL, func(data string, sessions []*model.GameSession, allianceLevel int) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			// 锁外时间只用于筛选对局。经营计分、日周限额与收据共用拿到锁后的时间。
			now = wendaoNow().Unix()
			if weeklyExam && (save.Sect == nil || !save.Sect.IsFounded()) {
				return wendao.ErrUnavailable
			}
			if patrolBounty && save.Sect != nil {
				if err := save.Sect.PatrolReceiptStatus(requestId, sum, now); err != nil {
					return err
				}
			}
			if err := save.Admit(requestId, sum, now); err != nil {
				if weeklyExam && errors.Is(err, wendao.ErrReplayed) {
					// 同一份锁内快照同时给出原周实收和本周进度，避免解锁后重复读档。
					current = save
					examReceipt = save.Receipt(requestId).WeeklyExam
				}
				if gardenBrew && errors.Is(err, wendao.ErrReplayed) {
					current = save
					if receipt := save.GardenBrewReceipt(requestId); receipt != nil {
						brewReceipt = receipt.GardenBrew
					}
				}
				return err
			}
			if err := ensureStorehouse(save, now); err != nil {
				return err
			}
			// 恢复可见时宗门页和顶部会同时心跳：先拿到锁的一方保存同一份真实回流结算。
			// 在 Resume 前刷新仙盟等级，沿用宗门同步按当前仙盟加成结算的规则。
			save.Sect.AllianceLevel = allianceLevel
			if req.Type == "sync" {
				save.Resume(now)
			}
			// 主角的闭关修为跟宗门一起结算，只经营宗门不会让主角的离线修为超过上限白白浪费。
			save.TickHero(now)
			if weeklyExam || meritStipend || study || patrolBounty || gardenWard || gardenBrew {
				// 已成功的重放由上面处理。新请求不能早于存档心跳、修炼或宗门结算。
				if err := advanceWendaoActivityClock(save, now); err != nil {
					return err
				}
			} else {
				rollWendaoDailyAt(save, now)
			}
			if len(games) > 0 {
				// 与大比、主动论剑开局共用同一把存档锁，守擂虚影不占用弟子。
				if patrolBounty {
					// 等待存档锁期间也可能有对局过期。
					sessions = slices.DeleteFunc(sessions, func(session *model.GameSession) bool {
						return session.CreatedAt < now-skillSessionTTL
					})
				}
				busy, err := sectOccupiedDisciples(save, sessions)
				if err != nil {
					return err
				}
				for _, id := range team {
					if slices.Contains(busy, id) {
						return wendao.ErrUnavailable
					}
				}
			}
			s := save.Sect
			if haggle || req.Type == "sync" {
				s.RollHaggleBooth(c.GetInt("id"), now)
			}
			if haggle {
				if err := s.Haggle.Admit(requestId, sum); err != nil {
					return err
				}
			}
			var err error
			switch req.Type {
			case "weekly_exam_claim":
				evs, examReceipt, err = save.ClaimWeeklyExam(claim.Tier, claim.ExpectedWeek, requestId, now)
				if err == nil {
					save.Receipt(requestId).WeeklyExam = examReceipt
				}
			case "hearth_tune":
				evs, err = save.TuneAlchemyHearth(userId, body.Action, now)
			default:
				evs, err = save.ApplySectAction(req, now)
			}
			if err != nil {
				return err
			}
			if gardenBrew {
				result := save.Sect.GardenBrewResultForReceipt(userId, now)
				if result == nil {
					return wendao.ErrStaleState
				}
				receipt := save.Receipt(requestId)
				if receipt == nil {
					return wendao.ErrStaleState
				}
				receipt.GardenBrew = result
				receipt.GardenBrewEvents = slices.Clone(evs)
				brewReceipt = result
			}
			if patrolBounty {
				s.PatrolRequestSum = sum
			}
			if save.Hero != nil && wendao.IsSectRoadActivity(req.Type, evs) {
				save.Hero.AddRoadPoints(s.Daily.Day, wendao.RoadPtsActivity)
			}
			// 编纂新秘卷时记下掌门名号(若有)，不改变请求摘要以确保幂等。
			if req.Type == "author_manual" && len(s.Manuals) > 0 {
				if author := c.GetString("username"); author != "" {
					last := s.Manuals[len(s.Manuals)-1]
					if last != nil && last.Author == "" {
						last.Author = author
					}
				}
			}
			// 苍穹远征结算的器魂记入主角器魂库存(若有主角)。
			if req.Type == "expedition_step" {
				save.CreditExpeditionEssence(evs)
			}
			// 宗门弟子领每日功课，宗门多记对应笔数贡献。
			if req.Type == "daily_claim" {
				evs = append(evs, save.GrantMerit(wendao.PathDailyMerit)...)
			} else if req.Type == "daily_claim_all" {
				claimed := 0
				for _, ev := range evs {
					if ev.K == "daily" {
						claimed++
					}
				}
				if claimed > 0 {
					evs = append(evs, save.GrantMerit(wendao.PathDailyMerit*claimed)...)
				}
			}
			current = save
			if gardenBrew {
				if receipt := save.GardenBrewReceipt(requestId); receipt != nil {
					brewReceipt = receipt.GardenBrew
				}
			}
			return nil
		})
	})
	if errors.Is(err, wendao.ErrReplayed) {
		// 这一步上次已经做完了，只是页面没收到回应：交回现在的样子，不再做一遍。
		if weeklyExam {
			respondSectManagement(c, current, now, nil, true, examReceipt)
			return
		}
		save, err := loadWendaoSave(userId)
		if err == nil && save.Sect == nil {
			err = wendao.ErrUnavailable
		}
		if err != nil {
			respondSectError(c, err)
			return
		}
		respondSectManagement(c, save, now, nil, true, examReceipt, brewReceipt)
		return
	}
	if err != nil {
		respondSectError(c, err)
		return
	}
	respondSectManagement(c, current, now, evs, false, examReceipt, brewReceipt)
}

func sectTournamentView(session *model.GameSession, state *sectTournamentState) gin.H {
	return gin.H{"session_id": session.Id, "version": session.Version, "status": session.Status,
		"tournament": state.Tournament.View(), "defender": state.Defender}
}

func parseSectTournament(session *model.GameSession) (*sectTournamentState, error) {
	state := &sectTournamentState{}
	if err := common.UnmarshalJsonStr(session.State, state); err != nil {
		return nil, err
	}
	if state.Tournament == nil {
		return nil, errors.New("sect tournament state is empty")
	}
	return state, nil
}

// sectDuelRule 是一种斗法的领奖规则：大比按管理员设的规则发游戏币，论剑不发(规则为空)。
func sectDuelRule(game string) operation_setting.SkillRule {
	rule, _ := operation_setting.GetGameSetting().SkillRuleOf(game)
	return rule
}

func getSectTournament(c *gin.Context) { getSectDuel(c, sectTournamentGame) }

// getSectDuel 读出进行中(或按 session_id 指定)的一场大比或论剑，game 是对局存在哪个游戏标识下。
func getSectDuel(c *gin.Context, game string) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var session *model.GameSession
	var err error
	if requested := c.Query("session_id"); requested != "" {
		id, parseErr := strconv.Atoi(requested)
		if parseErr != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		session, err = model.GetUserGameSession(c.GetInt("id"), game, id)
	} else {
		session, err = model.GetPlayingGameSession(c.GetInt("id"), game)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if session == nil || (session.Status == model.GameSessionStatusPlaying && common.GetTimestamp()-session.CreatedAt > skillSessionTTL) {
		common.ApiSuccess(c, gin.H{"session": nil})
		return
	}
	state, err := parseSectTournament(session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	view := sectTournamentView(session, state)
	if session.Status == model.GameSessionStatusFinished {
		result, err := skillSettledView(c, session, sectDuelRule(game))
		if err != nil {
			common.ApiError(c, err)
			return
		}
		view["result"] = result
	}
	common.ApiSuccess(c, gin.H{"session": view})
}

// startSectTournament 带选好的弟子参加大比。
func startSectTournament(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) || !requireGameEnabled(c, sectTournamentGame) {
		return
	}
	var req struct {
		Team []int `json:"team"`
	}
	if decodeGameRequest(c, &req) != nil || len(req.Team) == 0 || len(req.Team) > wendao.TeamSize {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	startSectDuel(c, sectTournamentGame, 0, func(seed uint64, s *wendao.Sect, now int64) (*wendao.Tournament, error) {
		return wendao.NewTournament(seed, s, req.Team, now)
	})
}

// startSectDuel 开一场大比或论剑：build 按宗门存档建出斗法(seed 为 0 时只检查报名弟子)。校验队伍、扣丹与创建会话在同一
// 存档锁事务里，派驻下院不会穿插在开局中间；开局失败不扣丹，已开局超时的丹药不退。defender 是论剑守擂方(大比为 0)。
func startSectDuel(c *gin.Context, game string, defender int, build func(seed uint64, s *wendao.Sect, now int64) (*wendao.Tournament, error)) {
	userId := c.GetInt("id")
	// 还有一场没打完时不能开新的：新的一局会作废旧的，旧的带走的回春丹就没了。
	playing, err := model.GetPlayingGameSession(userId, game)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if playing != nil && common.GetTimestamp()-playing.CreatedAt <= skillSessionTTL {
		common.ApiErrorI18n(c, i18n.MsgGameRoundOpen)
		return
	}
	// 先按当前存档检查报名的弟子，让「弟子受伤、外出」这类问题得到明确的提示，而不是笼统的开局失败。
	data, err := model.GetGameSave(userId, wendao.SaveKey)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	s, err := wendao.ParseSect(data)
	if err != nil {
		respondSectError(c, err)
		return
	}
	if s == nil {
		common.ApiErrorI18n(c, i18n.MsgGameSectUnavailable)
		return
	}
	now := common.GetTimestamp()
	if _, err := build(0, s, now); err != nil {
		respondSectError(c, err)
		return
	}
	if !passGamePlayTurnstile(c, operation_setting.GetGameSetting(), game, userId) {
		return
	}
	seed, err := newGameSeed()
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameStartFailed)
		return
	}
	var state *sectTournamentState
	session, err := model.CreateGameSessionAndSave(userId, game, seed, common.GetTimestamp()-skillSessionTTL, wendao.SaveKey, func(data string) (string, string, error) {
		saveData, err := updateSectSave(data, func(s *wendao.Sect) error {
			now := common.GetTimestamp()
			s.Tick(now)
			tournament, err := build(uint64(seed), s, now)
			if err != nil {
				return err
			}
			s.Pills[wendao.PillHeal] -= tournament.Taken
			state = &sectTournamentState{Tournament: tournament, Defender: defender}
			return nil
		})
		if err != nil {
			return "", "", err
		}
		encoded, err := common.Marshal(state)
		return string(encoded), saveData, err
	})
	if errors.Is(err, model.ErrGameRoundOpen) {
		common.ApiErrorI18n(c, i18n.MsgGameRoundOpen)
		return
	}
	if err != nil {
		respondSectError(c, err)
		return
	}
	common.ApiSuccess(c, sectTournamentView(session, state))
}

func actSectTournament(c *gin.Context) { actSectDuel(c, sectTournamentGame) }

// actSectDuel 在一场大比或论剑里走一步(选人上场、出招或认输)。结束时按连胜场数结算，并在同一个事务里把声望、灵石与没用完的
// 回春丹记进宗门；论剑另外按 Elo 改双方积分。
func actSectDuel(c *gin.Context, game string) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		SessionId int    `json:"session_id"`
		Version   int    `json:"version"`
		Action    string `json:"action"`
		Index     int    `json:"index"`
	}
	if decodeGameRequest(c, &req) != nil || req.Action == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	rule := sectDuelRule(game)
	session := loadSkillSession(c, game, rule, req.SessionId)
	if session == nil {
		return
	}
	if session.Version != req.Version {
		common.ApiErrorI18n(c, i18n.MsgGameRoundChanged)
		return
	}
	state, err := parseSectTournament(session)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	tournament := state.Tournament
	abandon := req.Action == "abandon"
	if !abandon {
		if err := tournament.Play(req.Action, req.Index); err != nil {
			common.ApiErrorI18n(c, i18n.MsgGameMoveInvalid)
			return
		}
		state.Steps++
		elapsed := max(int64(0), common.GetTimestamp()-session.CreatedAt)
		if int64(state.Steps) > (elapsed+2)*8 {
			common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
			return
		}
	}
	data, err := common.Marshal(state)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	view := sectTournamentView(session, state)
	if !tournament.Over() && !abandon {
		if err := model.UpdateGameSessionState(session, string(data), ""); err != nil {
			respondGameError(c, game, err)
			return
		}
		view["version"] = session.Version
		common.ApiSuccess(c, view)
		return
	}

	// 斗法结束时先预览奖励生成明细，事务里再按锁住的存档记一遍。
	arena := game == sectArenaGame
	at := wendaoNow()
	now, day := at.Unix(), model.GameCenterDay(at)
	record := func(s *wendao.Sect) (wendao.Cost, error) {
		if !arena {
			return s.RecordTournament(tournament, day, now), nil
		}
		// 零胜、满仓或超过每日奖励次数都可合法零收益，靠场次变化判断规则层是否接受结算。
		// 总场次已饱和时只在副本里预留一次增量，成功即恢复上限，拒绝则丢弃副本。
		if s.Arena.Battles == math.MaxInt {
			s.Arena.Battles--
		}
		battles := s.Arena.Battles
		reward := s.RecordArena(tournament, day, now)
		if s.Arena.Battles <= battles {
			return wendao.Cost{}, wendao.ErrStaleState
		}
		return reward, nil
	}
	saved, err := model.GetGameSave(session.UserId, wendao.SaveKey)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	preview, err := wendao.ParseSect(saved)
	if err != nil || preview == nil {
		respondGameFinishRetry(c)
		return
	}
	gained, err := record(preview)
	if err != nil {
		respondGameFinishRetry(c)
		return
	}
	save := &model.GameSaveUpdate{Game: wendao.SaveKey}
	if arena {
		save.Arena = &model.SectArenaSettlement{Defender: state.Defender, Win: tournament.Champion(), Wins: tournament.Wins}
	}
	save.Update = func(data string) (string, error) {
		return updateSectSave(data, func(s *wendao.Sect) error {
			actual, err := record(s)
			if err != nil {
				return err
			}
			if arena {
				if actual != gained {
					return wendao.ErrStaleState
				}
				s.RollArenaSeason(wendao.ArenaSeasonOfDay(day), save.Arena.Rating)
			}
			return nil
		})
	}
	outcome := skillOutcome{
		Score:   tournament.Score(),
		Seconds: min(session.PlayedSeconds(now), state.Steps*sectSecondsPerStep),
		State:   string(data),
		Detail: gin.H{"wins": tournament.Wins, "champion": tournament.Champion(), "abandoned": abandon,
			"stone": gained.Stone, "rep": gained.Rep, "pills": tournament.Pills, "defender": state.Defender},
		Save: save,
	}
	name := "问道宗门大比"
	if arena {
		name = "问道宗门论剑"
		outcome.day = day
	}
	result := settleSkillSession(c, name, rule, session, outcome)
	if result == nil {
		return
	}
	if arena && save.Arena.Battle != nil {
		view["battle"] = save.Arena.Battle
	}
	view["status"], view["result"], view["version"] = model.GameSessionStatusFinished, result, session.Version+1
	common.ApiSuccess(c, view)
}

// buySectItem 用游戏币买宗门道具：丹药直接进丹房，符箓进背包。还没有宗门时先开宗立派。
func buySectItem(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	priceOf := func(id string) (int, bool) {
		item, ok := wendao.ShopItemOf(id)
		return item.Price, ok
	}
	now := common.GetTimestamp()
	add := func(data string, id string, count int) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := ensureStorehouse(save, now); err != nil {
				return err
			}
			return save.Sect.AddItem(id, count)
		})
	}
	data, balance, replayed, ok := buyGameShopItem(c, "wendao_sect", wendao.SaveKey, priceOf, add, wendao.ErrItemLimit)
	if !ok {
		return
	}
	s, err := wendao.ParseSect(data)
	if err == nil && s == nil {
		err = wendao.ErrUnavailable
	}
	if err != nil {
		respondSectError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"sect": s.ViewForUser(c.GetInt("id"), now), "events": []wendao.Ev{}, "balance": balance, "replayed": replayed})
}
