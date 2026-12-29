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
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// 问道是游戏中心里的一款长线修仙游戏，由三个板块组成，共用一份存档(pkg/wendao.Save)：
//   - 历练：主角的修仙路，主线剧情与卡牌战斗，见 game_wendao_hero.go；
//   - 宗门：经营、大比、论剑与仙盟，见 game_sect*.go；
//   - 九幽秘境：即时斗法的肉鸽，见 game_rift.go。
//
// 游戏标识 wendao 的开关管整个问道，它的领奖规则是九幽秘境的(成绩是打通的重数)；宗门大比另有开关与领奖规则(wendao_tournament)。
// 世界设定与发游戏币的规则见 pkg/wendao/world.md。

const wendaoGame = "wendao"

var wendaoRulesCache struct {
	sync.Once
	etag     string
	body     []byte
	sections map[string][]byte
}

// wendaoStaticRules 是问道页里不随玩家变化的规则表。它单独编码一次，作为版本内容的哈希来源，
// 这样命中 If-None-Match 时无需读取存档、账户或再次序列化规则。
func wendaoStaticRules() gin.H {
	return gin.H{
		"abyss": gin.H{
			"catalog": gin.H{
				"talents":         doufa.Talents(),
				"floor_steps":     doufa.FloorSteps,
				"retreats":        doufa.BaseRetreats,
				"items_per_run":   doufa.ItemsPerRun,
				"max_item_stack":  doufa.MaxItemStack,
				"max_tribulation": doufa.MaxTribulation,
			},
		},
		"sect": gin.H{
			"tournament": gin.H{
				"rounds":            wendao.TournamentRounds,
				"team_size":         wendao.TeamSize,
				"pouch_pills":       wendao.PouchPills,
				"turns":             wendao.DuelTurns,
				"daily_reward_runs": wendao.DailyRewardRuns,
			},
			"offline_cap":    wendao.OfflineCap,
			"max_item_stack": wendao.MaxItemStack,
			"officers":       wendao.OfficerRulesOf(),
			"grand_array":    wendao.GrandArrayRulesOf(),
			"manuals":        wendao.ManualRulesOf(),
			"charms":         wendao.CharmRulesOf(),
			"expedition":     wendao.ExpeditionRulesOf(),
			"path": gin.H{
				"sects":        wendao.NpcSects,
				"rank_merit":   wendao.RankMerit,
				"rank_realm":   wendao.RankRealm,
				"rank_stipend": wendao.RankStipend,
				"found_realm":  wendao.FoundRealm,
				"found_cost":   wendao.FoundCost,
				"rejoin_wait":  wendao.PathRejoinWait,
				"daily_merit":  wendao.PathDailyMerit,
				"donate_rate":  wendao.DonateRate,
				"perks":        wendao.PerkValues,
			},
		},
		"journey": journeyInfo(),
		"world":   duelWorldInfo(),
	}
}

func wendaoRulesETag() string {
	wendaoRulesCache.Do(func() {
		rules := wendaoStaticRules()
		body, err := common.Marshal(rules)
		if err != nil {
			common.SysError(fmt.Sprintf("failed to encode wendao rules cache: %v", err))
			return
		}
		wendaoRulesCache.body = body
		wendaoRulesCache.sections = make(map[string][]byte, len(rules))
		for _, key := range []string{"abyss", "sect", "journey", "world"} {
			section, err := common.Marshal(rules[key])
			if err != nil {
				common.SysError(fmt.Sprintf("failed to encode wendao %s rules cache: %v", key, err))
				return
			}
			wendaoRulesCache.sections[key] = section
		}
		sum := sha256.Sum256(body)
		wendaoRulesCache.etag = `"` + hex.EncodeToString(sum[:8]) + `"`
	})
	return wendaoRulesCache.etag
}

var wendaoStaticSectionKeys = map[string]map[string]struct{}{
	"abyss": {
		"catalog": {},
	},
	"sect": {
		"tournament": {}, "offline_cap": {}, "max_item_stack": {}, "officers": {},
		"grand_array": {}, "manuals": {}, "charms": {}, "expedition": {}, "path": {},
	},
	"journey": {},
	"world":   {},
}

// wendaoInfoJSON 把只读规则表直接取自一次编码的缓存，只为玩家进度与账户字段编码小的动态尾部。
func wendaoInfoJSON(info gin.H) ([]byte, error) {
	if wendaoRulesETag() == "" {
		return nil, errors.New("wendao rules cache is empty")
	}
	dynamic := gin.H{}
	sections := make(map[string][]byte, len(wendaoStaticSectionKeys))
	for key, value := range info {
		staticKeys, isSection := wendaoStaticSectionKeys[key]
		if !isSection {
			dynamic[key] = value
			continue
		}
		section, ok := value.(gin.H)
		if !ok {
			return nil, fmt.Errorf("wendao %s rules have unexpected type", key)
		}
		cachedSection := wendaoRulesCache.sections[key]
		if len(cachedSection) < 2 {
			return nil, errors.New("wendao rules cache is empty")
		}
		extra := gin.H{}
		for field, fieldValue := range section {
			if _, isStatic := staticKeys[field]; !isStatic {
				extra[field] = fieldValue
			}
		}
		extraBody, err := common.Marshal(extra)
		if err != nil {
			return nil, err
		}
		merged := make([]byte, 0, len(cachedSection)+len(extraBody)-1)
		merged = append(merged, cachedSection[:len(cachedSection)-1]...)
		if len(extraBody) > 2 {
			merged = append(merged, ',')
			merged = append(merged, extraBody[1:len(extraBody)-1]...)
		}
		merged = append(merged, '}')
		sections[key] = merged
	}
	for _, key := range []string{"abyss", "sect", "journey", "world"} {
		if _, ok := info[key]; !ok {
			continue
		}
		if _, ok := sections[key]; !ok {
			return nil, fmt.Errorf("wendao %s rules are missing from cache", key)
		}
	}
	dynamicBody, err := common.Marshal(dynamic)
	if err != nil {
		return nil, err
	}
	body := []byte{'{'}
	first := true
	for _, key := range []string{"abyss", "sect", "journey", "world"} {
		section, ok := sections[key]
		if !ok {
			continue
		}
		if !first {
			body = append(body, ',')
		}
		first = false
		body = append(body, `"`...)
		body = append(body, key...)
		body = append(body, `":`...)
		body = append(body, section...)
	}
	if len(dynamicBody) > 2 {
		if !first {
			body = append(body, ',')
		}
		body = append(body, dynamicBody[1:len(dynamicBody)-1]...)
	}
	body = append(body, '}')
	return body, nil
}

// 问道在存档锁内取一次时间，按同一时刻结算、记收据和判断日周限额。
var wendaoNow = time.Now

// rollWendaoDaily 把存档里宗门的每日功课换到今天(还没有宗门时什么都不做)。改写问道存档、可能记功课的地方都先调用它。
func rollWendaoDaily(save *wendao.Save) {
	rollWendaoDailyAt(save, common.GetTimestamp())
}

func rollWendaoDailyAt(save *wendao.Save, timestamp int64) bool {
	now := time.Unix(timestamp, 0)
	return save.RollSaveDaily(model.GameCenterDay(now), model.GameCenterDay(now.AddDate(0, 0, -1)))
}

// 心跳、宗门与主角的结算时间可能不同。即使同日也不能用较早的时刻切换活动或结算。
func advanceWendaoActivityClock(save *wendao.Save, now int64) error {
	if save.ActivityClockAhead(now) {
		return wendao.ErrStaleState
	}
	if !rollWendaoDailyAt(save, now) {
		return wendao.ErrStaleState
	}
	return nil
}

// wendaoPartGate 是问道里一个发游戏币的玩法(九幽秘境、宗门大比)自己的开关与开局人机验证，页面按它显示开局按钮。
func wendaoPartGate(ctx *gameContext, info gin.H, game string) {
	info["enabled"] = ctx.Setting.GameEnabled(game)
	info["play_turnstile"] = gin.H{
		"required": ctx.Setting.PlayTurnstileRequired(game),
		"site_key": common.TurnstileSiteKey,
	}
}

func init() {
	registerGame(&gameDefinition{Key: wendaoGame, Kind: operation_setting.GameKindSkill,
		Info: func(ctx *gameContext) (gin.H, error) {
			abyss, err := riftInfo(ctx)
			if err != nil {
				if message := wendaoSaveErrorMessage(err); message != "" {
					return nil, errors.New(i18n.T(ctx.Context, message))
				}
				return nil, err
			}
			sect, err := sectInfo(ctx)
			if err != nil {
				return nil, err
			}
			return gin.H{"abyss": abyss, "sect": sect, "journey": journeyInfo(), "world": duelWorldInfo()}, nil
		},
		Summarize: summarizeWendao,
		Routes: func(group *gin.RouterGroup) {
			group.GET("/agenda", middleware.GamePollRateLimit("wendao-agenda"), getWendaoAgenda)
			group.GET("/rankings", middleware.GamePollRateLimit("wendao-rankings"), getWendaoRankings)
			group.GET("/dao-card", middleware.GamePollRateLimit("wendao-dao-card"), getWendaoDaoCard)
			group.GET("/digest", middleware.GamePollRateLimit("wendao-digest"), getWendaoWeeklyDigest)
			group.GET("/memoir", middleware.GamePollRateLimit("wendao-memoir"), getWendaoJourneyMemoir)
			group.POST("/agenda/sync", middleware.GameActionRateLimit("wendao-resume"), syncWendaoAgenda)
			group.POST("/agenda/ack", middleware.GameActionRateLimit("wendao-return-ack"), acknowledgeWendaoReturn)
			group.POST("/world/star-observatory", middleware.GameActionRateLimit("wendao-star-observatory"), observeStar)
			group.GET("/arena-drill", middleware.GamePollRateLimit("wendao-arena-drill"), getArenaDrill)
			group.POST("/arena-drill/probe", middleware.GameActionRateLimit("wendao-arena-drill-probe"), actArenaDrill(false))
			group.POST("/arena-drill/settle", middleware.GameActionRateLimit("wendao-arena-drill-settle"), actArenaDrill(true))
			group.GET("/vein-breath", middleware.GamePollRateLimit("wendao-vein-breath-view"), getVeinBreath)
			group.POST("/vein-breath/settle", middleware.GameActionRateLimit("wendao-vein-breath"), settleVeinBreath)
			group.GET("/beast-lure", middleware.GamePollRateLimit("wendao-beast-lure-view"), getBeastLure)
			group.POST("/beast-lure/probe", middleware.GameActionRateLimit("wendao-beast-lure"), actBeastLure(false))
			group.POST("/beast-lure/settle", middleware.GameActionRateLimit("wendao-beast-lure"), actBeastLure(true))
			group.GET("/tribulation-ward", middleware.GamePollRateLimit("wendao-tribulation-ward-view"), getTribulationWard)
			group.POST("/tribulation-ward/settle", middleware.GameActionRateLimit("wendao-tribulation-ward"), settleTribulationWard)
			group.GET("/tower-seal", middleware.GamePollRateLimit("wendao-tower-seal-view"), getTowerSeal)
			group.POST("/tower-seal/settle", middleware.GameActionRateLimit("wendao-tower-seal"), settleTowerSeal)
			group.GET("/array-align", middleware.GamePollRateLimit("wendao-array-align-view"), getArrayAlign)
			alignLimit := middleware.GameActionRateLimit("wendao-array-align")
			group.POST("/array-align", alignLimit, solveArrayAlign)
			group.POST("/array-align/solve", alignLimit, solveArrayAlign)
			group.GET("/bell-chime", middleware.GamePollRateLimit("wendao-bell-chime-view"), getBellChime)
			chimeLimit := middleware.GameActionRateLimit("wendao-bell-chime")
			group.POST("/bell-chime", chimeLimit, solveBellChime)
			group.POST("/bell-chime/solve", chimeLimit, solveBellChime)
			group.GET("/sword-stance", middleware.GamePollRateLimit("wendao-sword-stance-view"), getSwordStance)
			stanceLimit := middleware.GameActionRateLimit("wendao-sword-stance")
			group.POST("/sword-stance", stanceLimit, solveSwordStance)
			group.POST("/sword-stance/solve", stanceLimit, solveSwordStance)
			group.GET("/four-palace", middleware.GamePollRateLimit("wendao-four-palace-view"), getFourPalace)
			palaceLimit := middleware.GameActionRateLimit("wendao-four-palace")
			group.POST("/four-palace", palaceLimit, solveFourPalace)
			group.POST("/four-palace/solve", palaceLimit, solveFourPalace)
			group.GET("/yin-yang-flip", middleware.GamePollRateLimit("wendao-yin-yang-flip-view"), getYinYangFlip)
			flipLimit := middleware.GameActionRateLimit("wendao-yin-yang-flip")
			group.POST("/yin-yang-flip", flipLimit, solveYinYangFlip)
			group.POST("/yin-yang-flip/solve", flipLimit, solveYinYangFlip)
			group.GET("/jade-sort", middleware.GamePollRateLimit("wendao-jade-sort-view"), getJadeSort)
			jadeLimit := middleware.GameActionRateLimit("wendao-jade-sort")
			group.POST("/jade-sort", jadeLimit, solveJadeSort)
			group.POST("/jade-sort/solve", jadeLimit, solveJadeSort)
			group.GET("/qi-slide", middleware.GamePollRateLimit("wendao-qi-slide-view"), getQiSlide)
			qiSlideLimit := middleware.GameActionRateLimit("wendao-qi-slide")
			group.POST("/qi-slide", qiSlideLimit, solveQiSlide)
			group.POST("/qi-slide/solve", qiSlideLimit, solveQiSlide)
			group.GET("/rune-nonogram", middleware.GamePollRateLimit("wendao-rune-nonogram-view"), getRuneNonogram)
			runeNonogramLimit := middleware.GameActionRateLimit("wendao-rune-nonogram")
			group.POST("/rune-nonogram", runeNonogramLimit, solveRuneNonogram)
			group.POST("/rune-nonogram/solve", runeNonogramLimit, solveRuneNonogram)
			group.GET("/lantern-hall", middleware.GamePollRateLimit("wendao-lantern-hall-view"), getLanternHall)
			lanternHallLimit := middleware.GameActionRateLimit("wendao-lantern-hall")
			group.POST("/lantern-hall", lanternHallLimit, solveLanternHall)
			group.POST("/lantern-hall/solve", lanternHallLimit, solveLanternHall)
			group.GET("/lotus-balance", middleware.GamePollRateLimit("wendao-lotus-balance-view"), getLotusBalance)
			lotusBalanceLimit := middleware.GameActionRateLimit("wendao-lotus-balance")
			group.POST("/lotus-balance", lotusBalanceLimit, solveLotusBalance)
			group.POST("/lotus-balance/solve", lotusBalanceLimit, solveLotusBalance)
			group.GET("/rune-sum", middleware.GamePollRateLimit("wendao-rune-sum-view"), getRuneSum)
			runeSumLimit := middleware.GameActionRateLimit("wendao-rune-sum")
			group.POST("/rune-sum", runeSumLimit, solveRuneSum)
			group.POST("/rune-sum/solve", runeSumLimit, solveRuneSum)
			group.GET("/peak-sight", middleware.GamePollRateLimit("wendao-peak-sight-view"), getPeakSight)
			peakSightLimit := middleware.GameActionRateLimit("wendao-peak-sight")
			group.POST("/peak-sight", peakSightLimit, solvePeakSight)
			group.POST("/peak-sight/solve", peakSightLimit, solvePeakSight)
			group.GET("/heart-lamp", middleware.GamePollRateLimit("wendao-heart-lamp-view"), getHeartLamp)
			group.POST("/heart-lamp/probe", middleware.GameActionRateLimit("wendao-heart-lamp-probe"), actHeartLamp("probe"))
			group.POST("/heart-lamp/settle", middleware.GameActionRateLimit("wendao-heart-lamp-settle"), actHeartLamp("settle"))
			group.GET("/spirit-graft", middleware.GamePollRateLimit("wendao-spirit-graft-view"), getSpiritGraft)
			group.POST("/spirit-graft/settle", middleware.GameActionRateLimit("wendao-spirit-graft"), settleSpiritGraft)
			group.GET("/relic-dig", middleware.GamePollRateLimit("wendao-relic-dig-view"), getRelicDig)
			group.POST("/relic-dig/probe", middleware.GameActionRateLimit("wendao-relic-dig"), actRelicDig("cell"))
			group.POST("/relic-dig/settle", middleware.GameActionRateLimit("wendao-relic-dig"), actRelicDig("target"))
			group.GET("/meridian-flow", middleware.GamePollRateLimit("wendao-meridian-flow"), getMeridianFlow)
			group.POST("/meridian-flow/settle", middleware.GameActionRateLimit("wendao-meridian-flow-settle"), settleMeridianFlow)
			group.GET("/talisman-seal", middleware.GamePollRateLimit("wendao-talisman-seal"), getTalismanSeal)
			group.POST("/talisman-seal/settle", middleware.GameActionRateLimit("wendao-talisman-seal-settle"), settleTalismanSeal)
			registerHeroRoutes(group.Group("/hero"))
			group.POST("/cave/forge/temper", middleware.GameActionRateLimit("wendao-forge-temper"), actForgeTemper)
			group.GET("/pill-balance", middleware.GamePollRateLimit("wendao-pill-balance-view"), getPillBalance)
			group.POST("/pill-balance/probe", middleware.GameActionRateLimit("wendao-pill-balance-probe"), actPillBalance(false))
			group.POST("/pill-balance/settle", middleware.GameActionRateLimit("wendao-pill-balance-settle"), actPillBalance(true))
			group.GET("/pill-refine", middleware.GamePollRateLimit("wendao-pill-refine"), getPillRefine)
			group.POST("/pill-refine/probe", middleware.GameActionRateLimit("wendao-pill-refine-probe"), func(c *gin.Context) { actPillRefine(c, "probe") })
			group.POST("/pill-refine/settle", middleware.GameActionRateLimit("wendao-pill-refine-settle"), func(c *gin.Context) { actPillRefine(c, "settle") })
			registerRiftRoutes(group.Group("/rift"))
			registerDuelRoutes(group.Group("/duel"))
			registerTravelRoutes(group.Group("/travel"))
			registerMeditationRoutes(group.Group("/meditation"))
			registerSectRoutes(group.Group("/sect"))
			group.POST("/alliance/action", middleware.GameActionRateLimit("sect-alliance-mentor"), actSectAllianceMentor)
		},
	})
}

// getWendaoDaoCard 返回轻量公开道牒。本人的请求才会读取并解析 GameSave，查看他人只读 WendaoRank。
func getWendaoDaoCard(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	viewerID := c.GetInt("id")
	targetID := viewerID
	if raw := c.Query("user_id"); raw != "" {
		id, err := strconv.Atoi(raw)
		if err != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		targetID = id
	}
	week, _ := wendao.WeekOf(gameCenterDay())
	if targetID != viewerID {
		rank, err := model.GetWendaoDaoCardRank(targetID)
		if err != nil {
			common.ApiErrorI18n(c, i18n.MsgDatabaseError)
			return
		}
		if rank == nil {
			common.ApiErrorI18n(c, i18n.MsgNotFound)
			return
		}
		common.ApiSuccess(c, wendao.DaoCardViewFromRank(*rank, week))
		return
	}
	save, err := loadWendaoSave(viewerID)
	if err != nil {
		if errors.Is(err, wendao.ErrNewerSave) {
			respondSectError(c, err)
			return
		}
		common.ApiErrorI18n(c, i18n.MsgDatabaseError)
		return
	}
	alliance, member, err := model.GetSectAllianceOf(viewerID)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgDatabaseError)
		return
	}
	allianceName, contribution := "", int64(0)
	if alliance != nil {
		allianceName = alliance.Name
		if member != nil {
			contribution = member.Contribution
		}
	}
	common.ApiSuccess(c, wendao.DaoCardViewFromSave(save, week, allianceName, contribution))
}

// wendaoRewardTodos 是两个发游戏币的玩法(九幽秘境、宗门大比)今天的奖励还没领满时的待办。玩法关着、不发奖励时不提。
var wendaoRewardTodos = []struct {
	game string
	todo wendao.Todo
}{
	{riftGame, wendao.Todo{Key: "abyss_reward", Part: wendao.PartAbyss}},
	{sectTournamentGame, wendao.Todo{Key: "tournament_reward", Part: wendao.PartSect, Tab: "tournament"}},
}

// getWendaoAgenda 是问道页顶上的当前目标与待办：按现在的存档结算出来给页面看，只读不写，下一次操作时再记进存档。
func getWendaoAgenda(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	ctx := newGameContext(c)
	data, err := model.GetGameSave(ctx.UserId, wendao.SaveKey)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	save, err := wendao.ParseSave(data)
	if err != nil {
		respondSectError(c, err)
		return
	}
	previewWendaoAgenda(c, save)
}

// GET 和已读提交后的响应只在内存里换日、预览收益，不推进存档中的心跳和结算时间。
func previewWendaoAgenda(c *gin.Context, save *wendao.Save) {
	now := wendaoNow().Unix()
	rollWendaoDailyAt(save, now)
	if save.Sect != nil {
		save.Sect.Tick(now)
	}
	save.TickHero(now)
	respondWendaoAgenda(c, save, now)
}

// syncWendaoAgenda 是可见页面的进入与心跳：实际保存自然产出、修为和稳定的回流报告，子页面在第一次同步后再挂载。
func syncWendaoAgenda(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var now int64
	var current *wendao.Save
	err := model.UpdateWendaoActivity(c.GetInt("id"), "", 0, func(data string, allianceLevel int) (string, error) {
		now = wendaoNow().Unix()
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := advanceWendaoActivityClock(save, now); err != nil {
				return err
			}
			if save.Sect != nil {
				save.Sect.AllianceLevel = allianceLevel
			}
			save.Resume(now)
			current = save
			return nil
		})
	})
	if err != nil {
		respondSectError(c, err)
		return
	}
	respondWendaoAgenda(c, current, now)
}

// acknowledgeWendaoReturn 只关闭当前 id 对应的报告；旧页面延迟到达的确认不能关闭后来的一次回流。
func acknowledgeWendaoReturn(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Id string `json:"id"`
	}
	if decodeGameRequest(c, &req) != nil || req.Id == "" || len(req.Id) > wendao.RequestIdMaxLen {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var current *wendao.Save
	_, err := model.UpdateGameSave(c.GetInt("id"), wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.AcknowledgeReturn(req.Id)
			current = save
			return nil
		})
	})
	if err != nil {
		respondSectError(c, err)
		return
	}
	previewWendaoAgenda(c, current)
}

// respondWendaoAgenda 将规则待办、仙盟首领待办与当天可领奖次数合在一起，读取、心跳、确认都使用同一回应形状。
func respondWendaoAgenda(c *gin.Context, save *wendao.Save, now int64) {
	ctx := newGameContext(c)
	day := model.GameCenterDay(time.Unix(now, 0))
	agenda := save.Agenda(now, day)
	if save.Sect != nil && save.Sect.IsFounded() {
		alliance, member, err := model.GetSectAllianceOf(ctx.UserId)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		if alliance != nil && member != nil {
			if member.PendingStone > 0 || member.PendingRep > 0 || member.PendingPills > 0 {
				agenda.Todos = append(agenda.Todos, wendao.Todo{Key: "alliance_reward", Part: wendao.PartSect, Tab: "alliance", N: 1})
			}
			week, _ := wendao.WeekOf(day)
			bossAlive := alliance.Week != week || alliance.BossHp > 0
			attackedToday := member.AttackDay == day || (save.Sect.AllianceBoss != nil && save.Sect.AllianceBoss.AttackDay == day)
			if bossAlive && !attackedToday {
				agenda.Todos = append(agenda.Todos, wendao.Todo{Key: "alliance_boss", Part: wendao.PartSect, Tab: "alliance", N: 1})
			}
		}
	}
	for _, reward := range wendaoRewardTodos {
		rule, _ := ctx.Setting.SkillRuleOf(reward.game)
		if !ctx.Setting.GameEnabled(reward.game) || rule.DailyRewards <= 0 || rule.MaxReward() <= 0 ||
			(reward.todo.Part == wendao.PartSect && (save.Sect == nil || !save.Sect.IsFounded())) {
			continue
		}
		progress, err := model.GetGameRewardProgress(ctx.UserId, ctx.Ip, reward.game, day)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		todo := reward.todo
		todo.N = rule.DailyRewards - max(progress.Rewards, progress.IpRewards)
		if todo.N > 0 {
			agenda.Todos = append(agenda.Todos, todo)
		}
	}
	common.ApiSuccess(c, agenda)
}

// wendaoRequestSum 给收据摘要加上接口类别，防止同一个 request_id 跨接口碰撞。
func wendaoRequestSum(kind string, body any) (string, error) {
	// 旧版 HeroAction 对未传的 choice 也按 0 计算摘要。只有灵光必须区分未传与显式 0。
	if a, ok := body.(wendao.HeroAction); ok && a.Type != "claim_spark" && a.Choice == nil {
		a.Choice = new(int)
		body = a
	}
	return wendao.RequestSum(struct {
		Kind string `json:"kind"`
		Body any    `json:"body"`
	}{Kind: kind, Body: body})
}

const wendaoRankingLimit = 20

// summarizeWendao 给 GET /api/game/self 里的问道项补上境界、身份、活动、待办与今日剩余领奖次数。
func summarizeWendao(ctx *gameContext, summary gin.H, counts gameDayCounts) {
	data, err := model.GetGameSave(ctx.UserId, wendao.SaveKey)
	if err != nil {
		return
	}
	save, err := wendao.ParseSave(data)
	if err != nil {
		return
	}
	now := common.GetTimestamp()
	rollWendaoDaily(save)
	if save.Sect != nil {
		save.Sect.Tick(now)
	}
	save.TickHero(now)
	agenda := save.Agenda(now, ctx.Day)

	playing, _ := model.GetPlayingGameSession(ctx.UserId, riftGame)
	riftActive := playing != nil && now-playing.CreatedAt <= riftRunTTL

	activity, activityRegion := "idle", 0
	switch {
	case riftActive:
		activity = "rift"
	case save.Hero != nil && save.Hero.Battle != nil:
		activity = "battle"
	case save.Duels != nil && save.Duels.Active != nil:
		activity = "duel"
		activityRegion = agenda.Goal.Region
	case save.Hero != nil && save.Hero.Travel != nil:
		activity, activityRegion = "travel", save.Hero.Travel.Region
	case save.Hero != nil && save.Hero.Meditation != nil:
		activity, activityRegion = "meditation", save.Hero.Meditation.Region
	}

	riftLeft := 0
	if ctx.Setting.GameEnabled(riftGame) {
		if rule, ok := ctx.Setting.SkillRuleOf(riftGame); ok && rule.DailyRewards > 0 && rule.MaxReward() > 0 {
			used := max(counts.user[riftGame].FreePlays, counts.ip[riftGame].FreePlays)
			riftLeft = max(rule.DailyRewards-used, 0)
		}
	}
	sectFounded := save.Sect != nil && save.Sect.IsFounded()
	tournamentLeft := 0
	if sectFounded && ctx.Setting.GameEnabled(sectTournamentGame) {
		if rule, ok := ctx.Setting.SkillRuleOf(sectTournamentGame); ok && rule.DailyRewards > 0 && rule.MaxReward() > 0 {
			used := max(counts.user[sectTournamentGame].FreePlays, counts.ip[sectTournamentGame].FreePlays)
			tournamentLeft = max(rule.DailyRewards-used, 0)
		}
	}
	todos := len(agenda.Todos)
	if riftLeft > 0 {
		todos++
	}
	if tournamentLeft > 0 {
		todos++
	}

	class, npcSect := "", ""
	realm, layer, steps, sectHall := 0, 0, 0, 0
	bottleneck, canBreak := false, false
	if save.Hero != nil {
		class = save.Hero.Class
		realm = save.Hero.Realm
		layer = save.Hero.Layer
		steps = save.Hero.Steps
		bottleneck = save.Hero.Bottleneck()
		canBreak = bottleneck && realm < wendao.MaxRealm && save.Hero.Keys[wendao.BreakKeys[realm]] > 0
		if save.Hero.Path != nil {
			npcSect = save.Hero.Path.Sect
		}
	}
	if save.Sect != nil {
		sectHall = save.Sect.Buildings[wendao.BuildingHall]
	}
	summary["wendao"] = gin.H{
		"created":                 save.Hero != nil,
		"identity":                save.Identity(),
		"class":                   class,
		"realm":                   realm,
		"layer":                   layer,
		"bottleneck":              bottleneck,
		"can_break":               canBreak,
		"steps":                   steps,
		"sect_founded":            sectFounded,
		"sect_hall":               sectHall,
		"npc_sect":                npcSect,
		"activity":                activity,
		"activity_region":         activityRegion,
		"todos":                   todos,
		"goal_key":                agenda.Goal.Key,
		"goal_part":               agenda.Goal.Part,
		"rift_rewards_left":       riftLeft,
		"tournament_rewards_left": tournamentLeft,
	}
}

// 不指定 board 时保留全榜、个人名次和旧存档的懒补建。单榜只读已有投影。
func getWendaoRankings(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	boards := []string{"realm", "gear", "tower", "rift", "tribulation", "arena", "alliance"}
	// URL.Query 会静默丢弃转义错误的值。只校验 board，继续忽略旧客户端的无关参数。
	var requested, board string
	for param := range strings.SplitSeq(c.Request.URL.RawQuery, "&") {
		rawKey, rawValue, _ := strings.Cut(param, "=")
		key, _ := url.QueryUnescape(rawKey)
		if key != "board" {
			continue
		}
		value, err := url.QueryUnescape(rawValue)
		if err != nil || requested != "" || (value != "sect" && !slices.Contains(boards, value)) {
			c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgInvalidParams)})
			return
		}
		requested, board = value, value
		if board == "sect" {
			board = "arena"
		}
	}
	if board != "" {
		boards = []string{board}
	}

	userId := c.GetInt("id")
	week, _ := wendao.WeekOf(gameCenterDay())
	if board == "" {
		if err := model.SyncWendaoRankForUser(userId, week); err != nil {
			common.ApiError(c, err)
			return
		}
	}

	// 全榜与单榜共用各榜的排序及行格式，最后一次批量取玩家（仙盟榜取盟主）的展示名。
	var realmRows, gearRows, towerRows, riftRows, tribRows []model.WendaoRank
	var arenaRows []model.SectArena
	var allianceRows []model.SectAlliance
	for _, key := range boards {
		var err error
		switch key {
		case "realm":
			realmRows, err = model.ListWendaoRealmTop(wendaoRankingLimit)
		case "gear":
			gearRows, err = model.ListWendaoGearTop(wendaoRankingLimit)
		case "tower":
			towerRows, err = model.ListWendaoTowerTop(wendaoRankingLimit, week)
		case "rift":
			riftRows, err = model.ListWendaoRiftTop(wendaoRankingLimit)
		case "tribulation":
			tribRows, err = model.ListWendaoTribulationTop(wendaoRankingLimit)
		case "arena":
			arenaRows, err = model.ListSectArenaTop(wendaoRankingLimit)
		case "alliance":
			allianceRows, err = model.ListSectAlliances(wendaoRankingLimit)
		}
		if err != nil {
			common.ApiError(c, err)
			return
		}
	}

	userIds := make([]int, 0, len(realmRows)+len(gearRows)+len(towerRows)+len(riftRows)+len(tribRows)+len(arenaRows)+len(allianceRows))
	for _, r := range realmRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range gearRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range towerRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range riftRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range tribRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range arenaRows {
		userIds = append(userIds, r.UserId)
	}
	for _, r := range allianceRows {
		userIds = append(userIds, r.LeaderId)
	}
	var names map[int]string
	var me model.WendaoBoardMe
	var err error
	if board == "" {
		names, err = model.GetGameDisplayNames(userIds)
	} else {
		names, me, err = model.GetWendaoBoardPlayers(board, week, userId, userIds, wendaoRankingLimit)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}

	realmList := make([]gin.H, 0, len(realmRows))
	for i, r := range realmRows {
		realmList = append(realmList, gin.H{
			"rank":       i + 1,
			"user_id":    r.UserId,
			"name":       names[r.UserId],
			"class":      r.HeroClass,
			"identity":   r.Identity,
			"realm":      r.Realm,
			"layer":      r.Layer,
			"steps":      r.Steps,
			"sect_power": r.SectPower,
		})
	}
	gearList := make([]gin.H, 0, len(gearRows))
	for i, r := range gearRows {
		gearList = append(gearList, gin.H{
			"rank":        i + 1,
			"user_id":     r.UserId,
			"name":        names[r.UserId],
			"class":       r.HeroClass,
			"realm":       r.Realm,
			"layer":       r.Layer,
			"score":       r.GearScore,
			"set_element": r.GearSetElement,
			"set_pieces":  r.GearSetPieces,
			"title":       r.HeroTitle,
		})
	}
	towerList := make([]gin.H, 0, len(towerRows))
	for i, r := range towerRows {
		towerList = append(towerList, gin.H{
			"rank":       i + 1,
			"user_id":    r.UserId,
			"name":       names[r.UserId],
			"class":      r.HeroClass,
			"realm":      r.Realm,
			"layer":      r.Layer,
			"title":      r.HeroTitle,
			"best_floor": r.TowerBestFloor,
			"week_floor": r.TowerWeekFloor,
			"week":       r.TowerWeek,
		})
	}
	riftList := make([]gin.H, 0, len(riftRows))
	for i, r := range riftRows {
		cls := r.RiftClass
		if cls == "" {
			cls = r.HeroClass
		}
		riftList = append(riftList, gin.H{
			"rank":    i + 1,
			"user_id": r.UserId,
			"name":    names[r.UserId],
			"class":   cls,
			"floors":  r.RiftFloors,
			"score":   r.RiftScore,
		})
	}
	tribList := make([]gin.H, 0, len(tribRows))
	for i, r := range tribRows {
		tribList = append(tribList, gin.H{
			"rank":             i + 1,
			"user_id":          r.UserId,
			"name":             names[r.UserId],
			"class":            r.HeroClass,
			"rift_class":       r.RiftClass,
			"best_tribulation": r.BestTribulation,
			"best_floors":      r.RiftFloors,
			"runs":             r.RiftRuns,
			"earned":           r.RiftEarned,
		})
	}
	arenaList := make([]gin.H, 0, len(arenaRows))
	for i, r := range arenaRows {
		arenaList = append(arenaList, gin.H{
			"rank":    i + 1,
			"user_id": r.UserId,
			"name":    names[r.UserId],
			"rating":  r.Rating,
			"power":   r.Power,
			"wins":    r.Wins,
			"losses":  r.Losses,
		})
	}
	allianceList := make([]gin.H, 0, len(allianceRows))
	for i, r := range allianceRows {
		if me.AllianceId == r.Id {
			me.Rank = i + 1
		}
		allianceList = append(allianceList, gin.H{
			"rank":        i + 1,
			"id":          r.Id,
			"name":        r.Name,
			"leader_id":   r.LeaderId,
			"leader_name": names[r.LeaderId],
			"level":       r.Level,
			"members":     r.Members,
			"cap":         wendao.AllianceCap(r.Level),
			"boss_level":  r.BossLevel,
			"boss_kills":  r.BossKills,
		})
	}
	lists := gin.H{
		"realm": realmList, "gear": gearList, "tower": towerList, "rift": riftList,
		"tribulation": tribList, "arena": arenaList, "alliance": allianceList,
	}
	if board != "" {
		common.ApiSuccess(c, gin.H{"board": requested, requested: lists[board], "me": me})
		return
	}

	myRanks, err := model.GetWendaoMyRanks(userId, week)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	myAlliance, _, err := model.GetSectAllianceOf(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	myAllianceId := 0
	if myAlliance != nil {
		myAllianceId = myAlliance.Id
	}

	lists["self"] = userId
	lists["my_ranks"] = gin.H{
		"realm": myRanks.Realm, "gear": myRanks.Gear, "tower": myRanks.Tower,
		"rift": myRanks.Rift, "tribulation": myRanks.Tribulation, "arena": myRanks.Arena,
		"alliance_id": myAllianceId,
	}
	common.ApiSuccess(c, lists)
}
