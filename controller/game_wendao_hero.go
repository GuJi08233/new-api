package controller

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// 历练是问道的主线板块：主角存在问道存档里(wendao.Save.Hero)，所有操作都锁住存档改写，战斗的每一步也一样。历练不发
// 游戏币。斗法在浏览器里运行，提交后服务端重放，再锁住存档结算修为、法宝、丹符与资源。

// journeyInfo 是问道页里历练板块的规则：章节节点(带上敌人强度)、问心阶的每一级、突破要的机缘、参悟价格与各种上限。
func journeyInfo() gin.H {
	nodes := make([]gin.H, 0, len(wendao.JourneyNodes))
	for i := range wendao.JourneyNodes {
		n := &wendao.JourneyNodes[i]
		view := gin.H{"id": n.Id, "chapter": n.Chapter, "kind": n.Kind, "requires": n.Requires, "enemies": n.Enemies,
			"exp": n.Exp, "first": n.First, "repeat": n.Repeat, "relic": n.Relic, "potions": n.Potions, "key": n.Key,
			"cooldown": n.Cooldown, "side": n.Side, "options": n.Options}
		if n.Id == wendao.StarEmperorID {
			view["first_essence"] = wendao.StarEmperorFirstEssence
			view["first_gear_min_quality"] = wendao.StarEmperorFirstMinQuality
		}
		if len(n.Enemies) > 0 {
			hp, dmg := wendao.EnemyScale(n)
			view["scale"] = []int{hp, dmg}
		}
		nodes = append(nodes, view)
	}
	beastBondRules := wendao.BeastBondRulesOf()
	return gin.H{
		"nodes":                 nodes,
		"chapters":              wendao.Chapters,
		"break_keys":            wendao.BreakKeys,
		"upgrade_cost":          wendao.UpgradeCost,
		"deck_min":              wendao.DeckMin,
		"deck_max":              wendao.DeckMax,
		"max_presets":           wendao.MaxPresets,
		"max_preset_name":       wendao.MaxPresetName,
		"max_build_presets":     wendao.MaxBuildPresets,
		"max_build_preset_name": wendao.MaxBuildPresetName,
		"max_cards":             wendao.MaxCards,
		"salvage_daily":         wendao.SalvageDaily,
		"daily_repeat_rewards":  wendao.DailyRepeatRewards,
		"classes":               dungeon.Classes,
		"potion_recipes":        wendao.PotionRecipes,
		"max_potion_stack":      wendao.MaxPotionStack,
		"companion_max":         wendao.CompanionMax,
		"steps":                 wendao.Steps(),
		"steps_unlock":          wendao.StepsUnlock,
		"cave":                  wendao.CaveRulesOf(),
		"cave_quotes":           true,
		"cave_themes":           wendao.CaveThemeRulesOf(),
		"basin":                 wendao.BasinRulesOf(),
		"refine":                wendao.RefineRulesOf(),
		"equip":                 wendao.EquipRulesOf(),
		"meridian":              wendao.MeridianRulesOf(),
		"meridian_resonance":    wendao.MeridianResonanceRulesOf(),
		"tide":                  wendao.TideRulesOf(),
		"arm_comprehend":        wendao.ArmComprehendRulesOf(),
		"elixir":                wendao.ElixirRulesOf(),
		"beast":                 wendao.BeastRulesOf(),
		"beast_care":            wendao.BeastCareRulesOf(),
		"beast_bonds": gin.H{
			"bonds":          wendao.BeastBondRulesOfCultivation(),
			"max_aptitude":   beastBondRules.MaxAptitude,
			"refine_pill":    beastBondRules.RefinePill,
			"refine_essence": beastBondRules.RefineEssence,
		},
		"beast_patrol": wendao.BeastPatrolRulesOf(),
		"weekly":       wendao.WeeklyRulesOf(),
		"tower":        wendao.TowerRulesOf(),
		"road":         wendao.RoadRulesOf(),
		"achieves":     wendao.AchieveRulesOf(),
	}
}

// registerHeroRoutes 在 /api/game/wendao/hero 下注册历练板块的接口。
func registerHeroRoutes(group *gin.RouterGroup) {
	group.GET("", middleware.GamePollRateLimit("wendao-hero"), getHero)
	group.POST("/action", middleware.GameActionRateLimit("wendao-hero-action"), actHero)
	group.POST("/clear", middleware.GameActionRateLimit("wendao-hero-clear"), clearHeroFight)
}

func heroResources(save *wendao.Save) gin.H {
	view := gin.H{"hero": nil, "res": nil, "pills": nil, "rare": nil}
	if save.Sect != nil {
		view["res"], view["pills"], view["rare"] = save.Sect.Res, save.Sect.Pills, save.Sect.Rare
	}
	return view
}

// heroView 只给主角与储物处的概况，斗法的种子和开局只在开战的回应里发出。
func heroView(save *wendao.Save, now int64, day string, userID int) gin.H {
	view := heroResources(save)
	if save.Hero != nil && save.Sect != nil {
		hv := save.Hero.View(save.Sect, now, day)
		if save.ActivityClockAhead(now) {
			hv.BeastHunt = nil
		}
		if save.HeartLamp != nil {
			if lamp := save.HeartLampViewForDay(userID, now, day); lamp != nil {
				hv.HeartLamp = &lamp.HeartLampMarks
			}
		}
		hv.HeartMirror = save.Hero.HeartMirrorView(userID, now)
		hv.ArrayTuning = save.Hero.ArrayTuningView(save.Sect, userID, now)
		hv.LeylineGather = save.LeylineGatherView(userID, now)
		hv.BeastLureMarks = save.BeastLureMarks(userID, now)
		hv.BeastFormation = save.BeastFormationView(userID, now)
		hv.ForgeTemper = save.ForgeTemperView(userID, now)
		hv.StarObservatory = save.StarObservatoryView(userID, now)
		hv.RelicDig = save.RelicDigView(userID, now)
		hv.PillRefine = save.PillRefineView(userID, now)
		hv.RealmCompass = save.RealmCompassView(userID, now)
		hv.SteleCipher = save.SteleCipherView(userID, now)
		hv.Achieves = wendao.AchieveView(save)
		hv.DuelInsight = save.Hero.DuelInsightView(userID, now)
		hv.SparBounty = save.SparBountyView(userID, now)
		view["hero"] = hv
	}
	return view
}

// getHero 读出主角，只读不写：闭关修为按现在算给页面看，下一次操作时再记进存档。
func getHero(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	save, err := loadWendaoSave(c.GetInt("id"))
	if err != nil {
		respondSectError(c, err)
		return
	}
	at := wendaoNow()
	save.TickHero(at.Unix())
	common.ApiSuccess(c, heroView(save, at.Unix(), model.GameCenterDay(at), c.GetInt("id")))
}

const heroDuelVersion = 1

func acceptsHeroTypeAlias(name string) bool {
	switch name {
	case "tune_array", "beast_sniff", "spar_bounty", "leyline_gather", "beast_formation", "stele_cipher", "realm_compass":
		return true
	}
	return false
}

// 结构体解码会覆盖重复键。所有动作都检查动作名，古碑与罗盘另按白名单校验整个请求。
func validHeroActionFields(data []byte, action string) bool {
	strict := action == "stele_cipher" || action == "realm_compass"
	seen := make(map[string]bool, 6)
	valid := true
	gjson.ParseBytes(data).ForEach(func(key, value gjson.Result) bool {
		name := key.String()
		if !strict {
			if !strings.EqualFold(name, "action") && !strings.EqualFold(name, "type") {
				return true
			}
			name = strings.ToLower(name)
		}
		if seen[name] {
			valid = false
			return false
		}
		seen[name] = true
		switch name {
		case "action", "type":
			valid = !strict || (value.Type == gjson.String && value.Str == action)
		case "request_id", "expected_day":
			valid = value.Type == gjson.String
		case "guess":
			valid = action == "stele_cipher" && value.IsArray()
		case "row", "col":
			valid = action == "realm_compass" && value.Type == gjson.Number
		default:
			valid = false
		}
		return valid
	})
	if !valid || !strict {
		return valid
	}
	if (!seen["action"] && !seen["type"]) || !seen["request_id"] || !seen["expected_day"] {
		return false
	}
	if action == "realm_compass" {
		return seen["row"] && seen["col"]
	}
	return seen["guess"]
}

// actHero 执行一次历练操作：锁住存档，先结算闭关修为，再执行操作。创建主角时先创建散修储物处。
func actHero(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var input struct {
		wendao.HeroAction
		ActionType any             `json:"type"`
		Steps      json.RawMessage `json:"steps"`
		Picks      json.RawMessage `json:"picks"`
		Guess      json.RawMessage `json:"guess"`
		Row        json.RawMessage `json:"row"`
		Col        json.RawMessage `json:"col"`
		Count      *int            `json:"count"`
		Grade      *int            `json:"grade"`
		Index      *int            `json:"index"`
		Title      *string         `json:"title"`
	}
	// 读取完整的限长请求，拒绝首个 JSON 对象之后的第二个值或残余内容。
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || !utf8.Valid(raw) || common.Unmarshal(raw, &input) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	action := input.HeroAction
	action.UserID = c.GetInt("id")
	// 别名在计算摘要前归一。其他动作的 type 仍是旧客户端的额外分类。
	alias, isString := input.ActionType.(string)
	if action.Type == "" && acceptsHeroTypeAlias(alias) {
		action.Type = alias
	}
	if action.Type == "star_observatory" || !validHeroActionFields(raw, action.Type) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "stele_cipher" || action.Type == "realm_compass" {
		_, dayErr := time.Parse(time.DateOnly, action.ExpectedDay)
		if dayErr != nil || len(action.RequestId) > wendao.RequestIdMaxLen {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		if action.Type == "stele_cipher" {
			if common.Unmarshal(input.Guess, &action.Guess) != nil {
				common.ApiErrorI18n(c, i18n.MsgInvalidParams)
				return
			}
		} else if common.Unmarshal(input.Row, &action.Row) != nil ||
			common.Unmarshal(input.Col, &action.Col) != nil || !action.ValidRealmCompassCell() {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	if acceptsHeroTypeAlias(action.Type) || acceptsHeroTypeAlias(alias) {
		if (input.ActionType != nil && (!isString || (alias != "" && alias != action.Type))) ||
			strings.TrimSpace(action.RequestId) == "" || action.ExpectedDay == "" {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	usesPicks := action.Type == "leyline_gather" || action.Type == "beast_formation"
	if action.Type == "" ||
		(action.Type != "spar_bounty" && !usesPicks && len(action.Moves) > 1) ||
		(action.Type == "beast_sniff" && action.Cell == nil) ||
		(action.Type == "spar_bounty" && len(action.Moves) != 3) ||
		(usesPicks && common.Unmarshal(input.Picks, &action.Picks) != nil) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "tune_array" {
		var steps []*int
		if common.Unmarshal(input.Steps, &steps) != nil || len(steps) == 0 || len(steps) > wendao.ArrayMaxSteps {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		// null 不能被解成合法的第零个阵眼，尤其不能误中已成功的收据。
		action.Steps = make([]int, len(steps))
		for i, step := range steps {
			if step == nil || *step < 0 || *step >= wendao.Elements {
				common.ApiErrorI18n(c, i18n.MsgInvalidParams)
				return
			}
			action.Steps[i] = *step
		}
	}
	if action.Type == "forge_temper" && strings.TrimSpace(action.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	// 旧收据摘要会把缺失的 choice 当作 0。心魔镜必须先拒绝缺参，避免误中第一项的收据。
	if action.Type == "heart_mirror_choose" && (action.Step == nil || action.Choice == nil ||
		action.ExpectedDay == "" || strings.TrimSpace(action.RequestId) == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "tower_milestone_claim" && strings.TrimSpace(action.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "beast_pet" && strings.TrimSpace(action.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if (action.Type == "read_gazette" || action.Type == "claim_gazette_milestone") && strings.TrimSpace(action.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "duel_insight_answer" {
		// 旧收据摘要会把未传的 choice 归为 0，必须先区分缺失与显式的第零招。
		if action.Choice == nil || strings.TrimSpace(action.RequestId) == "" || action.ExpectedDay == "" {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		action.UserID = c.GetInt("id")
	}
	if action.Type == "light_incense" && (action.Kind == nil || action.ExpectedDay == "" || strings.TrimSpace(action.RequestId) == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "atlas_claim" && (action.Region == nil || strings.TrimSpace(action.RequestId) == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "equip_title" {
		// 只有显式空串才能卸下。道号标识须参与收据摘要，防止同一编号换戴另一枚。
		if input.Title == nil || action.RequestId == "" {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		action.Title = *input.Title
	}
	if input.Count != nil {
		action.Count = *input.Count
	} else if action.Type == "shake_spirit_tree" {
		action.Count = 1
	}
	if action.Type == "shake_spirit_tree" && action.Count == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if action.Type == "shake_fortune_tree" && (strings.TrimSpace(action.RequestId) == "" || (input.Count != nil && action.Count != 1)) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	hasGrade := input.Grade != nil
	hasIndex := input.Index != nil
	if hasGrade {
		action.Grade = *input.Grade
	}
	if hasIndex {
		action.Index = *input.Index
	} else if action.Type == "claim_road" || action.Type == "treasure_buy" || action.Type == "claim_mastery_trial" {
		// 缺失或 null 不能按第 1 档计算摘要，否则会误命中显式 index=0 的收据。
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	// 旧卡牌页面也会发这三种开局请求，但无法接手实时斗法。无尽塔没有旧版入口。
	requiresDuelVersion := action.Type == "fight" || action.Type == "climb" || action.Type == "trial"
	if requiresDuelVersion && action.DuelVersion != heroDuelVersion {
		common.ApiErrorI18n(c, i18n.MsgGameWendaoDuelVersion)
		return
	}
	requestId := action.RequestId
	action.RequestId = ""
	// 嵌入的 HeroAction 直接接收零级报价、散功快照与批量熔炼预览，省略时保留旧收据摘要。
	var sumPayload any = action
	if usesPicks {
		// 采集和演阵只认动作名、UTC 日期和有序选择，其他历练字段不能让同号重试冲突。
		sumPayload = struct {
			Action      string              `json:"action"`
			ExpectedDay string              `json:"expected_day"`
			Picks       wendao.ElementPicks `json:"picks"`
		}{action.Type, action.ExpectedDay, action.Picks}
	} else if action.Type == "stele_cipher" {
		sumPayload = struct {
			Action      string            `json:"action"`
			ExpectedDay string            `json:"expected_day"`
			Guess       wendao.SteleGuess `json:"guess"`
		}{action.Type, action.ExpectedDay, action.Guess}
	} else if action.Type == "realm_compass" {
		sumPayload = struct {
			Action      string `json:"action"`
			ExpectedDay string `json:"expected_day"`
			Row         int    `json:"row"`
			Col         int    `json:"col"`
		}{action.Type, action.ExpectedDay, *action.Row, *action.Col}
	}
	sum, err := wendaoRequestSum("hero", sumPayload)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	// 聚宝树与灵兽嗅探按 UTC 日保留请求编号，编号本身不参与通用收据摘要。
	if action.Type == "shake_fortune_tree" || action.Type == "beast_sniff" {
		action.RequestId = requestId
	}
	var seed uint64
	isFight := requiresDuelVersion || action.Type == "tower"
	if isFight {
		var err error
		if seed, err = newSectSeed(); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	// 退走和判负会在随行弟子受伤前结算全宗产出，沿用宗门同步时的当前仙盟等级。
	var allianceLevel int
	if action.Type == "flee" {
		allianceLevel, err = model.GetSectAllianceLevel(c.GetInt("id"))
		if err != nil {
			common.ApiError(c, err)
			return
		}
	}
	var now int64
	var day string
	var evs []wendao.Ev
	var view gin.H
	var current *wendao.Save
	update := func(data string) (string, error) {
		// 存档已加锁，按同一时刻结算并切日，避免排队的旧请求把进度退回上周。
		at := wendaoNow()
		now, day = at.Unix(), model.GameCenterDay(at)
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			// 空快照没有可散功的经脉。omitempty 会使它与旧请求同摘要，须先拒绝，避免误命中旧收据。
			if action.Type == "reset_meridians" && action.ExpectedMeridians != nil && len(action.ExpectedMeridians) == 0 {
				return wendao.ErrStaleState
			}
			if err := save.Admit(requestId, sum, now); err != nil {
				return err
			}
			switch action.Type {
			case "open_curio_box", "tune_array", "leyline_gather", "beast_formation", "stele_cipher", "realm_compass":
				// 编号不参与请求摘要，规则层仍需校验。
				action.RequestId = requestId
			case "tribulation_start", "tribulation_strike", "claim_spark", "treasure_buy", "treasure_refresh",
				"start_beast_patrol", "claim_beast_patrol", "cancel_beast_patrol", "claim_activity_chest", "claim_mastery_trial",
				"transmog_unlock", "transmog_equip", "tree_dew":
				if requestId == "" {
					return wendao.ErrAction
				}
			case "batch_dismantle_gear":
				if !hasGrade {
					return wendao.ErrAction
				}
			case "save_build_preset", "apply_build_preset", "delete_build_preset":
				if !hasIndex {
					return wendao.ErrAction
				}
			}
			if action.Type == "create" {
				if err := ensureStorehouse(save, now); err != nil {
					return err
				}
			}
			save.RollSaveDaily(day, model.GameCenterDay(at.AddDate(0, 0, -1)))
			fled := action.Type == "flee" && save.Hero != nil && save.Hero.Battle != nil
			if fled && save.Sect != nil {
				save.Sect.AllianceLevel = allianceLevel
			}
			var err error
			if evs, err = save.HeroApply(action, now, day, seed); err != nil {
				return err
			}
			if action.Type == "shake_spirit_tree" && requestId != "" {
				save.Receipt(requestId).SpiritTree = evs
			}
			if action.Type == "shake_fortune_tree" {
				save.Receipt(requestId).FortuneTree = evs
			}
			if action.Type == "beast_sniff" {
				save.Receipt(requestId).BeastSniff = evs
			}
			if action.Type == "tree_dew" && requestId != "" {
				save.Receipt(requestId).SpiritTreeDew = evs
			}
			if action.Type == "light_incense" {
				save.Receipt(requestId).Incense = evs
			}
			if action.Type == "tune_array" {
				save.Receipt(requestId).ArrayTuning = evs
			}
			if action.Type == "leyline_gather" {
				receipt := save.Receipt(requestId)
				receipt.LeylineGather = save.Hero.LeylineResult
				receipt.LeylineGatherEvents = evs
			}
			if action.Type == "beast_formation" {
				receipt := save.Receipt(requestId)
				receipt.BeastFormation = save.Hero.BeastFormationResult
				receipt.BeastFormationEvents = evs
			}
			if action.Type == "claim_spark" {
				save.Receipt(requestId).Spark = evs
			}
			if action.Type == "spar_bounty" {
				receipt := save.Receipt(requestId)
				receipt.SparBounty = save.Hero.SparBountyResult
				receipt.SparBountyEvents = evs
			}
			view = heroView(save, now, day, action.UserID)
			if action.Type == "atlas_claim" {
				view["atlas"] = save.TravelAtlasView()
				view["travel"] = save.TravelView(now)
			}
			// 和签文一起更新受影响的地域预览，避免连续求签、改运时旧倍率覆盖新倍率。
			if action.Type == "divine_lot" || action.Type == "reroll_lot" {
				switch save.Hero.Divination.Blessing {
				case "travel":
					view["travel"] = save.TravelView(now)
				case "cultivate":
					view["meditation"] = save.MeditationView(now)
				}
			}
			if isFight {
				save.Hero.Battle.RequestId = requestId
				active := save.Hero.Battle.Fight
				view["fight"] = gin.H{"seed": active.Seed, "setup": active.Setup, "issued": active.Issued, "token": save.Hero.Battle.Token}
			}
			if fled {
				view["ended"] = gin.H{"won": false, "fled": true}
			}
			return nil
		})
	}
	if isFight {
		_, err = model.UpdateGameSaveWithoutSession(c.GetInt("id"), wendao.SaveKey, riftGame, common.GetTimestamp()-riftRunTTL, update)
	} else {
		_, err = model.UpdateGameSave(c.GetInt("id"), wendao.SaveKey, update)
	}
	if errors.Is(err, model.ErrGameRoundOpen) {
		common.ApiErrorI18n(c, i18n.MsgGameRoundOpen)
		return
	}
	if errors.Is(err, wendao.ErrReplayed) {
		// 用判重时的锁内快照和时刻预览。解锁后再读可能跨日或已被后续操作挤掉收据。
		save := current
		save.TickHero(now)
		view = heroView(save, now, day, action.UserID)
		if action.Type == "atlas_claim" {
			view["atlas"] = save.TravelAtlasView()
			view["travel"] = save.TravelView(now)
		}
		if isFight && save.Hero != nil && save.Hero.Battle != nil && save.Hero.Battle.RequestId == requestId {
			active := save.Hero.Battle.Fight
			view["fight"] = gin.H{"seed": active.Seed, "setup": active.Setup, "issued": active.Issued, "token": save.Hero.Battle.Token}
		}
		view["events"], view["replayed"] = []wendao.Ev{}, true
		if receipt := save.Receipt(requestId); receipt != nil {
			if action.Type == "shake_spirit_tree" && receipt.SpiritTree != nil {
				view["events"] = receipt.SpiritTree
			}
			if action.Type == "shake_fortune_tree" && receipt.FortuneTree != nil {
				view["events"] = receipt.FortuneTree
			}
			if action.Type == "beast_sniff" {
				if receipt.BeastSniff != nil {
					view["events"] = receipt.BeastSniff
				} else if save.Hero != nil {
					// 通用收据已淘汰，本次 Admit 的空收据随事务回滚。按当日记录还原嗅探结果。
					view["events"] = save.Hero.BeastHunt.Replay(requestId)
				}
			}
			if action.Type == "tree_dew" && receipt.SpiritTreeDew != nil {
				view["events"] = receipt.SpiritTreeDew
			}
			if action.Type == "light_incense" && receipt.Incense != nil {
				view["events"] = receipt.Incense
			}
			if action.Type == "tune_array" && receipt.ArrayTuning != nil {
				view["events"] = receipt.ArrayTuning
			}
			if action.Type == "claim_spark" {
				view["events"] = sparkEvents(receipt.Spark)
			}
		}
	} else if err != nil {
		respondSectError(c, err)
		return
	} else {
		if evs == nil {
			evs = []wendao.Ev{}
		}
		view["events"] = evs
		if action.Type == "claim_spark" {
			view["events"] = sparkEvents(evs)
		}
	}
	if action.Type == "spar_bounty" {
		// 当前主角视图始终属于今天。跨日重试从原收据单独返回当时的战报和实收。
		receipt := current.Receipt(requestId)
		if receipt != nil && receipt.At <= now && receipt.SparBounty.ValidForDay(action.ExpectedDay) {
			view["spar_bounty_result"] = receipt.SparBounty
			view["events"] = receipt.SparBountyEvents
		}
	}
	if action.Type == "leyline_gather" {
		// 旧收据单独返回，不能覆盖今日盘面，也不能在回拨时提前展示未来的结算。
		receipt := current.Receipt(requestId)
		if receipt != nil && receipt.At <= now && receipt.LeylineGather != nil && receipt.LeylineGather.Day == action.ExpectedDay {
			view["leyline_gather_result"] = receipt.LeylineGather
			view["events"] = receipt.LeylineGatherEvents
		}
	}
	if action.Type == "beast_formation" {
		receipt := current.Receipt(requestId)
		if receipt != nil && receipt.At <= now && receipt.BeastFormation != nil && receipt.BeastFormation.Day == action.ExpectedDay {
			view["beast_formation_result"] = receipt.BeastFormation
			view["events"] = receipt.BeastFormationEvents
		}
	}
	if action.Type == "stele_cipher" {
		if receipt := current.SteleCipherReceipt(requestId, action.ExpectedDay, now); receipt != nil {
			view["stele_cipher_result"] = receipt.SteleCipher
			view["events"] = receipt.SteleCipherEvents
		}
	}
	if action.Type == "realm_compass" {
		if receipt := current.RealmCompassReceipt(requestId, action.ExpectedDay, now); receipt != nil {
			// 换日后主角只保留新盘，旧收据的最后一格仍须与本次请求一致。
			attempts := receipt.RealmCompass.Attempts
			last := attempts[len(attempts)-1]
			if last.Row == *action.Row && last.Col == *action.Col {
				view["realm_compass_result"] = receipt.RealmCompass
				view["events"] = receipt.RealmCompassEvents
			}
		}
	}
	// 世界页会保留各地的收益预览。贯通、散功和重试都要同步更新，已出发的游历仍用原快照。
	if action.Type == "open_meridian" || action.Type == "reset_meridians" {
		view["travel"] = current.TravelView(now)
		view["meditation"] = current.MeditationView(now)
	}
	common.ApiSuccess(c, view)
}

// 通用事件省略 n=0，灵光的第一个选项须显式回传 0，且不改变其他事件和存档的编码。
func sparkEvents(evs []wendao.Ev) []any {
	out := make([]any, len(evs))
	for i, ev := range evs {
		if ev.K == "hero_spark" {
			out[i] = struct {
				wendao.Ev
				Choice int `json:"n"`
			}{ev, ev.N}
		} else {
			out[i] = ev
		}
	}
	return out
}

// clearHeroFight 核对操作记录，只结算发给这个页面的那一场。重放在数据库事务之外执行，锁内再次核对场次，
// 防止另一个页面已经退走、结算或重开；请求收据与奖励在同一次存档更新里落下，断网重交只结算一次。
func clearHeroFight(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Inputs    string  `json:"inputs"`
		Seed      *uint32 `json:"seed"`
		Issued    int64   `json:"issued"`
		Token     string  `json:"battle_token"`
		RequestId string  `json:"request_id,omitempty"`
	}
	if decodeDoufaRequest(c, &req) != nil || req.Seed == nil || req.Issued <= 0 || req.Token == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	sum, err := wendaoRequestSum("hero_clear", req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userId, receivedAt := c.GetInt("id"), wendaoNow()
	save, err := loadWendaoSave(userId)
	if err != nil {
		respondSectError(c, err)
		return
	}
	// 在这份只读副本上先认收据：上次已经结算的请求即便新开了一场，也不拿旧记录去重放新的一场。
	if err := save.Admit(requestId, sum, receivedAt.Unix()); err != nil {
		if !errors.Is(err, wendao.ErrReplayed) {
			respondSectError(c, err)
			return
		}
		save.TickHero(receivedAt.Unix())
		view := heroView(save, receivedAt.Unix(), model.GameCenterDay(receivedAt), userId)
		view["events"], view["replayed"] = []wendao.Ev{}, true
		if receipt := save.Receipt(requestId); receipt != nil && receipt.HeroFight != nil {
			res := receipt.HeroFight
			if res.Events != nil {
				view["events"] = res.Events
			}
			view["ended"] = gin.H{"won": res.Won, "kills": res.Kills, "ticks": res.Ticks,
				"hp": res.HP, "max_hp": res.MaxHP, "damage_taken": res.DamageTaken, "damage_dealt": res.DamageDealt}
		}
		common.ApiSuccess(c, view)
		return
	}
	if save.Hero == nil || save.Hero.Battle == nil || save.Hero.Battle.Fight == nil {
		respondSectError(c, wendao.ErrUnavailable)
		return
	}
	active := save.Hero.Battle.Fight
	token := save.Hero.Battle.Token
	if active.Seed != *req.Seed || active.Issued != req.Issued || token != req.Token {
		respondSectError(c, wendao.ErrBattleMoved)
		return
	}
	inputs, err := doufa.DecodeInputs(req.Inputs)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	fight, err := doufa.Replay(active.Seed, active.Setup, inputs)
	if err != nil || !fight.Over || (receivedAt.Unix()-active.Issued+riftGraceSeconds)*5*doufa.FPS < int64(fight.Tick)*4 {
		common.ApiErrorI18n(c, i18n.MsgGameReplayInvalid)
		return
	}
	var allianceLevel int
	if !fight.Won {
		allianceLevel, err = model.GetSectAllianceLevel(userId)
		if err != nil {
			common.ApiError(c, err)
			return
		}
	}
	var evs []wendao.Ev
	var settledAt time.Time
	_, err = model.UpdateGameSave(userId, wendao.SaveKey, func(data string) (string, error) {
		// 排队和重放可能跨日；收包时刻只用于锁外预检，结算统一按拿到锁的时刻。
		settledAt = wendaoNow()
		return wendao.UpdateSave(data, func(sv *wendao.Save) error {
			save = sv
			if err := sv.Admit(requestId, sum, settledAt.Unix()); err != nil {
				return err
			}
			if sv.Hero == nil || sv.Sect == nil || sv.Hero.Battle == nil || sv.Hero.Battle.Fight == nil {
				return wendao.ErrUnavailable
			}
			current := sv.Hero.Battle.Fight
			if current.Seed != active.Seed || current.Issued != active.Issued || sv.Hero.Battle.Token != token {
				return wendao.ErrBattleMoved
			}
			day := model.GameCenterDay(settledAt)
			sv.RollSaveDaily(day, model.GameCenterDay(settledAt.AddDate(0, 0, -1)))
			sv.Hero.RollDaily(day)
			if !fight.Won {
				sv.Sect.AllianceLevel = allianceLevel
			}
			var err error
			evs, err = sv.FinishHeroFight(fight, settledAt.Unix())
			if err != nil {
				return err
			}
			if receipt := sv.Receipt(requestId); receipt != nil {
				receipt.HeroFight = &wendao.HeroFightResult{
					Won: fight.Won, Kills: fight.Kills, Ticks: fight.Tick,
					HP: fight.P.HP, MaxHP: fight.P.MaxHP, DamageTaken: fight.Taken, DamageDealt: fight.Dealt, Events: evs,
				}
			}
			return nil
		})
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	view := heroView(save, settledAt.Unix(), model.GameCenterDay(settledAt), userId)
	if replayed {
		view["events"], view["replayed"] = []wendao.Ev{}, true
		if receipt := save.Receipt(requestId); receipt != nil && receipt.HeroFight != nil {
			res := receipt.HeroFight
			if res.Events != nil {
				view["events"] = res.Events
			}
			view["ended"] = gin.H{"won": res.Won, "kills": res.Kills, "ticks": res.Ticks,
				"hp": res.HP, "max_hp": res.MaxHP, "damage_taken": res.DamageTaken, "damage_dealt": res.DamageDealt}
		}
	} else {
		view["events"] = evs
		view["ended"] = gin.H{"won": fight.Won, "kills": fight.Kills, "ticks": fight.Tick,
			"hp": fight.P.HP, "max_hp": fight.P.MaxHP, "damage_taken": fight.Taken, "damage_dealt": fight.Dealt}
	}
	common.ApiSuccess(c, view)
}
