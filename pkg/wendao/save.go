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

// Package wendao 是问道的规则包：宗门经营、主角历练与世界共用的存档。秘境与历练的即时斗法规则在 pkg/doufa；
// pkg/dungeon 只用于兼容历史功法、法宝与旧存档。
// 世界设定、名词对照与发游戏币的规则见同目录的 world.md。
package wendao

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unsafe"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
)

// SaveKey 是问道在 model.GameSave 里的存档标识。宗门、主角与秘境共用这一份存档：灵石、丹药这些资源只有一份，
// 一个板块的产出另一个板块马上能用，跨板块的改动在同一次改写里完成。
const SaveKey = "wendao"

// SaveSchema 是问道存档的格式版本。往存档里加了旧程序不认识的字段(旧程序读的时候会忽略，写回去就把它丢了)，或者改了
// 已有字段的含义，就把它加一，并在 ParseSave 里写好从上一版迁移过来的做法。
//
// 程序读到比自己新的存档时拒绝(ErrNewerSave)：退回旧版本时宁可报错，也不把新版本的进度写丢。v2.16.23 及以前的程序
// 还不认识这个字段，它们写的存档没有 schema(读出来是 0)，缺的字段由 normalize 补成空的。
//
// 各版本：1 是加上 schema 本身；2 是历练节点的通过记录多了支线剧情的抉择(NodeRecord.Pick)；3 是宗门记下离开很久
// 以后回来的那一次结算(Sect.Back)，以及同一版里还没发布时加上的功法拆解次数(Hero.Salvaged)与请求收据(Receipts)；4 是
// 主角的宗门身份(Hero.Path)，以及散修、宗门弟子没有主殿的储物处(Sect 的主殿为 0 级)；5 是秘境换成斗法以后的局外成长
// (Rift：道韵、天赋、战绩与道具背包)，旧版卡牌秘境的 Abyss 在读出时并进去；6 是斗法契约(Duels：悬赏、宗门任务、入门试炼
// 与进行中的一场)；7 是藏经阁法宝、法术与出战配置(Hero.Arms)；8 是历练改斗法(HeroBattle.Fight)，旧卡牌战斗退还未用丹符后结束；
// 9 是主角游历(Hero.Travel)，旧存档默认没有行程，闭关与已有进度照旧；10 是地域灵脉打坐(Hero.Meditation)，旧存档默认未入座；
// 11 是可见页面心跳(Seen)与持久化的分项回流说明(Back)，旧存档从最近一次结算起算；12 是异地下院与弟子驻守，旧存档默认没有下院；
// 13 是弟子师承与自然授业，历史弟子默认一代，没有师长；14 是仙盟周首领的掌门个人周期资格记录(Sect.AllianceBoss)，防止跨盟
// 重复讨伐或重复领取阶段、击杀与个人目标奖励，旧存档读出默认为空；15 是下院升级等级(Outpost.Level，旧存档 0 按 1 级算)
// 以及历练斗法/游历收据结果缓存；16 是本命法器与器魂(Hero.GearBag/Equip/NextGear/Essence)、宗门执事与山门纪事
// (Sect.Officers/PendingStory/Chronicles)、归墟海先行篇(guixu_sea)与仙途图鉴称号(Hero.Achieves/Title)，旧存档读出默认
// 为空，已有进度零丢失；17 是问道二期：本命法器注灵强化与锁定洗练(Gear.Enhance)、出战灵兽主动技与五行共鸣、炼虚境
// (MaxRealm=5)与归墟海地域/深海章节(Region 5)、论剑赛季里程碑与镜影切磋、仙盟同门灵气互助；旧存档(0..16)零丢失迁移，
// 若在二期前已击败守阵古尊(gx_warden)但尚未突破炼虚境，自动补发一枚归墟星核(guixu_core)；18 是问道三期：洞府奇经八脉
// (Hero.Meridians)、沧澜天地灵潮与每日山河奇遇(Hero.TideDay/TideDone/TideCount)、九幽秘境劫数挑战与神秘祭坛
// (Rift.BestTribulation)、仙盟藏宝库跨盟周限兑(Sect.AllianceBoss.VaultWeek/VaultBought)与 32 项仙途图鉴；旧存档
// (0..17)零丢失平滑升级，新字段默认为空；19 是问道四期：万灵图鉴与灵兽羁绊(Hero.BeastDex)、3 套战斗配装方案
// (Hero.BuildPresets)、宗门五行护山大阵(Sect.GrandArray)、问道多维排行榜拓展(法器榜/渡劫榜)与 36 项仙途图鉴；
// 旧存档(0..18)零丢失平滑升级，已有灵兽自动回填图鉴，新字段默认为空；20 是问道五期：星渊无尽塔(Hero.Tower)、本命法器
// 灵纹附魔(Gear.Enchant)与灵韵继承、万宝阁器魂交易、赤霞原/北冥寒渊/万妖林三大地域山河奇遇、洞府灵脉聚宝盆
// (Hero.BasinAt)、星渊榜与 40 项仙途图鉴；21 是问道六期：双神兵(日月双轮/降魔禅杖)与双绝学(万剑归宗/归墟星爆)
// 参悟、归墟深海专属首领沧溟古鲲(leviathan)、洞府仙府洞天 5 主题(Hero.CaveTheme/CaveThemes)与批处理收丹喂兽、
// 宗门苍穹远征(Sect.Expedition/ExpeditionClears)与弟子佩印(Disciple.Charm)、10 档免费月度通行证「问道路引」
// (Hero.Road)与 44 项仙途图鉴；22 是问道七期：合体新境(MaxRealm=6)与洞府 14 级上限、本命法器灵宝蜕仙
// (Hero.AscendedGears)、归墟星宫第二幕(界外星门/太初星君)与天外星玉(star_jade)、宗门藏经楼自创秘卷
// (Sect.Manuals)与 48 项仙途图鉴；旧存档(0..21)零丢失平滑升级，若在七期前已通关天外星宫(gx_throne)但尚未突破合体境，
// 自动补发一枚天外星玉(star_jade)；23 是问道八期：灵兽化形觉醒(Beast.Awaken)、50 项仙途图鉴与派遣/丹炉秘卷快照。
const SaveSchema = 23

// ErrNewerSave 表示存档是更新版本的程序写的，这个程序不认识其中的一部分，不能读也不能改写。
var ErrNewerSave = errors.New("wendao: the save was written by a newer version")

// ErrInvalidSave 标记解码或校验失败，保留内部诊断供排查，不能直接返回给玩家。
var ErrInvalidSave = errors.New("wendao: invalid save")

// Save 是玩家在问道里的全部局外进度。Sect 在开宗立派之前为 nil；Hero 是历练的主角，创建之前为 nil；Rift 是秘境斗法的
// 局外成长(道韵、天赋、战绩、道具背包)。
type Save struct {
	// Schema 是写这份存档的程序的 SaveSchema。
	Schema int   `json:"schema"`
	Sect   *Sect `json:"sect,omitempty"`
	Hero   *Hero `json:"hero,omitempty"`
	// Abyss 是旧版卡牌秘境的局外成长，只在读旧存档时用一次(见 riftFromAbyss)，读出以后就置空，不再写回。
	Abyss *dungeon.Meta `json:"abyss,omitempty"`
	Rift  *doufa.Meta   `json:"rift"`
	// RiftHistory 是可选的只读战报，23 版旧档缺省为空，不参与成长与奖励计算。
	RiftHistory []RiftRecord `json:"rift_history,omitempty"`
	// Duels 是主角手上的斗法契约(悬赏、宗门任务、入门试炼)，见 duel.go。
	Duels *DuelBook `json:"duels,omitempty"`
	// AbyssLoot 记今天九幽秘境无尽模式已经往宗门带回几次材料。
	AbyssLoot LootDay `json:"abyss_loot"`
	// Receipts 是最近做过的几次操作的请求收据，重发同一次请求时不做第二遍，见 Admit。
	Receipts []Receipt `json:"receipts,omitempty"`
	// 演武金人仅在首次试招或结算时落盘，旧版 23 存档缺省为空。
	ArenaDrill *ArenaDrillState `json:"arena_drill,omitempty"`
	// 通用窗口淘汰的每日玩法收据保留至次日 UTC 结束，每种玩法每天最多四张。
	ArenaDrillArchive []Receipt `json:"arena_drill_archive,omitempty"`
	// 周天引气的永久道印和最近一次结算凭证。23 版旧档不需要迁移。
	VeinBreath        *VeinBreathState `json:"vein_breath,omitempty"`
	VeinBreathArchive []Receipt        `json:"vein_breath_archive,omitempty"`
	// 御兽引契的进度与过期前的试投、定契收据，无行动的旧档保持缺省。
	BeastLure        *BeastLureState `json:"beast_lure,omitempty"`
	BeastLureArchive []Receipt       `json:"beast_lure_archive,omitempty"`
	// 灵树接枝仅在首次成功接通后写入。
	SpiritGraft        *SpiritGraftState `json:"spirit_graft,omitempty"`
	SpiritGraftArchive []Receipt         `json:"spirit_graft_archive,omitempty"`
	// 心灯只保存已签名的永久进度，照影和破障收据共用次日归档。
	HeartLamp        *HeartLampState `json:"heart_lamp,omitempty"`
	HeartLampArchive []Receipt       `json:"heart_lamp_archive,omitempty"`
	// 四象护阵首次定阵后才写入，旧版 23 存档缺省为空。
	TribulationWard        *TribulationWardState `json:"tribulation_ward,omitempty"`
	TribulationWardArchive []Receipt             `json:"tribulation_ward_archive,omitempty"`
	// 九宫封印首次定印后才写入，道印在收据过期后保留。
	TowerSeal        *TowerSealState `json:"tower_seal,omitempty"`
	TowerSealArchive []Receipt       `json:"tower_seal_archive,omitempty"`
	// 八卦轮转首次定阵后才写入，道印在收据过期后保留。
	ArrayAlign        *ArrayAlignState `json:"array_align,omitempty"`
	ArrayAlignArchive []Receipt        `json:"array_align_archive,omitempty"`
	// 晨钟首次调谐后才写入，旧版 23 存档缺省为空。
	BellChime        *BellChimeState `json:"bell_chime,omitempty"`
	BellChimeArchive []Receipt       `json:"bell_chime_archive,omitempty"`
	// 剑意辨势五轮全中后才写入，旧版 23 存档缺省为空。
	SwordStance        *SwordStanceState `json:"sword_stance,omitempty"`
	SwordStanceArchive []Receipt         `json:"sword_stance_archive,omitempty"`
	// 四宫道阵首次解阵后才写入，旧版 23 存档缺省为空。
	FourPalace        *FourPalaceState `json:"four_palace,omitempty"`
	FourPalaceArchive []Receipt        `json:"four_palace_archive,omitempty"`
	// 阴阳斜翻首次全阳后才写入，兼容旧版 23 存档。
	YinYangFlip        *YinYangFlipState `json:"yin_yang_flip,omitempty"`
	YinYangFlipArchive []Receipt         `json:"yin_yang_flip_archive,omitempty"`
	// 五玉归序仅在最短步数通关后写入，兼容旧版 23 存档。
	JadeSort        *JadeSortState `json:"jade_sort,omitempty"`
	JadeSortArchive []Receipt      `json:"jade_sort_archive,omitempty"`
	// 玉盘归位首次通关后才写入，道印在收据过期后保留。
	QiSlide        *QiSlideState `json:"qi_slide,omitempty"`
	QiSlideArchive []Receipt     `json:"qi_slide_archive,omitempty"`
	// 丹秤仅保留签名进度，称量与揭晓共用两日收据。
	PillBalance        *PillBalanceState `json:"pill_balance,omitempty"`
	PillBalanceArchive []Receipt         `json:"pill_balance_archive,omitempty"`
	// 灵符数织首次通关后才写入，旧版 23 存档缺省为空。
	RuneNonogram        *RuneNonogramState `json:"rune_nonogram,omitempty"`
	RuneNonogramArchive []Receipt          `json:"rune_nonogram_archive,omitempty"`
	// 灵灯照殿首次通关后才写入，旧版 23 存档缺省为空。
	LanternHall        *LanternHallState `json:"lantern_hall,omitempty"`
	LanternHallArchive []Receipt         `json:"lantern_hall_archive,omitempty"`
	// 灵畦阴阳首次通关后才写入，旧版 23 存档缺省为空。
	LotusBalance        *LotusBalanceState `json:"lotus_balance,omitempty"`
	LotusBalanceArchive []Receipt          `json:"lotus_balance_archive,omitempty"`
	// 玉算归元只在首次结算时写入。
	RuneSum        *RuneSumState `json:"rune_sum,omitempty"`
	RuneSumArchive []Receipt     `json:"rune_sum_archive,omitempty"`
	// 群峰观澜首次通关后才写入，旧版 23 存档缺省为空。
	PeakSight        *PeakSightState `json:"peak_sight,omitempty"`
	PeakSightArchive []Receipt       `json:"peak_sight_archive,omitempty"`
	// 遗府只在首次行动时固定当日种子，旧版 23 存档缺省为空。
	RelicDig *RelicDigState `json:"relic_dig,omitempty"`
	// 通用窗口淘汰的古碑、观星、罗盘、遗府与淬锋收据保留至次日 UTC 结束，每种玩法每天最多四张。
	RelicDigArchive []Receipt `json:"relic_dig_archive,omitempty"`
	// 灵符连印只存最后一次结算及累计天工次数，旧版 23 存档缺省为空。
	TalismanSeal *TalismanSealState `json:"talisman_seal,omitempty"`
	// 周天贯脉只存最近一次结算与累计通玄次数。旧版 23 存档缺省为空。
	MeridianFlow *MeridianFlowState `json:"meridian_flow,omitempty"`
	// 通用窗口淘汰的每日小游戏收据保留至次日 UTC 结束，每种玩法每天最多四张。
	MeridianFlowArchive    []Receipt `json:"meridian_flow_archive,omitempty"`
	TalismanSealArchive    []Receipt `json:"talisman_seal_archive,omitempty"`
	StarObservatoryArchive []Receipt `json:"star_observatory_archive,omitempty"`
	ForgeTemperArchive     []Receipt `json:"forge_temper_archive,omitempty"`
	RealmCompassArchive    []Receipt `json:"realm_compass_archive,omitempty"`
	SteleCipherArchive     []Receipt `json:"stele_cipher_archive,omitempty"`
	GardenBrewArchive      []Receipt `json:"garden_brew_archive,omitempty"`
	MarketAppraiseArchive  []Receipt `json:"market_appraise_archive,omitempty"`
	PillRefineArchive      []Receipt `json:"pill_refine_archive,omitempty"`
	// Seen 是最近一次可见页面心跳；Back 是这一次长时间离开后回来的结算说明，见 Resume。
	Seen int64         `json:"seen,omitempty"`
	Back *ReturnReport `json:"back,omitempty"`
}

// LootDay 是某一天已经领了几次。
type LootDay struct {
	Day  string `json:"day"`
	Runs int    `json:"runs"`
}

// AbyssLootRuns 是每天前几轮无尽秘境(倒下或放弃都算)会往宗门库房带回材料。
const AbyssLootRuns = 3

// RiftLootOf 是一轮秘境斗法带回宗门的材料：按打通的房间与重数，开启劫数挑战时每级额外提高 20% 宗门带回材料（0 劫不变，
// 不影响秘境自己的游戏币奖励，宗门的强弱也带不进秘境）。
func RiftLootOf(r *doufa.Run) Cost {
	stone := 12*r.Cleared + 150*r.Floors()
	herb := 5*r.Cleared + 50*r.Floors()
	ore := 3*r.Cleared + 60*r.Floors()
	trib := min(max(r.Tribulation, 0), doufa.MaxTribulation)
	if trib == 0 {
		return Cost{Stone: stone, Herb: herb, Ore: ore}
	}
	scale := 100 + 20*trib
	return Cost{
		Stone: stone * scale / 100,
		Herb:  herb * scale / 100,
		Ore:   ore * scale / 100,
	}
}

// GrantRiftLoot 把一轮秘境斗法带回的材料放进宗门库房，返回放进去的数量：还没有宗门，或者今天已经带回 AbyssLootRuns 次
// 时什么都不给。
func (s *Save) GrantRiftLoot(r *doufa.Run, day string) Cost {
	if s.Sect == nil {
		return Cost{}
	}
	if s.AbyssLoot.Day != day {
		s.AbyssLoot = LootDay{Day: day}
	}
	loot := RiftLootOf(r)
	if s.AbyssLoot.Runs >= AbyssLootRuns || loot == (Cost{}) {
		return Cost{}
	}
	s.AbyssLoot.Runs++
	s.Sect.gain(loot)
	return loot
}

// ParseSave 读出存档，空字符串是一份新存档；更新版本的程序写的存档返回 ErrNewerSave。
func ParseSave(data string) (*Save, error) {
	save, err := parseSave(data)
	if err == nil || errors.Is(err, ErrNewerSave) || errors.Is(err, ErrStaleState) {
		return save, err
	}
	return nil, fmt.Errorf("%w: %w", ErrInvalidSave, err)
}

func parseSave(data string) (*Save, error) {
	save := &Save{}
	if strings.TrimSpace(data) != "" {
		if err := common.UnmarshalJsonStr(data, save); err != nil {
			// 数值越界时解码器会把原值和字段路径带进错误，不能把私有盘面回传给客户端。
			if strings.Contains(data, "tribulation_ward") || hasTowerSealKey(data) || hasArrayAlignKey(data) ||
				hasDailySealKey(data, "bell_chime") || hasDailySealKey(data, "sword_stance") || hasDailySealKey(data, "four_palace") || hasDailySealKey(data, "yin_yang_flip") || hasDailySealKey(data, "jade_sort") || hasDailySealKey(data, "qi_slide") || hasDailySealKey(data, "pill_balance") ||
				hasDailySealKey(data, "rune_nonogram") || hasDailySealKey(data, "lantern_hall") || hasDailySealKey(data, "lotus_balance") || hasDailySealKey(data, "rune_sum") || hasPeakSightKey(data) {
				return nil, ErrStaleState
			}
			var fieldErr *json.UnmarshalTypeError
			if errors.As(err, &fieldErr) && (strings.Contains(fieldErr.Field, "realm_compass") ||
				strings.Contains(fieldErr.Field, "tribulation_ward") ||
				strings.Contains(fieldErr.Field, "tower_seal") ||
				strings.Contains(fieldErr.Field, "forge_temper") ||
				strings.Contains(fieldErr.Field, "arena_drill") ||
				strings.Contains(fieldErr.Field, "relic_dig") ||
				strings.Contains(fieldErr.Field, "vein_breath") ||
				(strings.Contains(fieldErr.Field, "receipts.") && (strings.Contains(data, "vein_breath") || strings.Contains(data, "spirit_graft"))) ||
				strings.Contains(fieldErr.Field, "star_observatory") ||
				strings.Contains(fieldErr.Field, "talisman_seal") ||
				strings.Contains(fieldErr.Field, "meridian_flow") ||
				strings.Contains(fieldErr.Field, "spirit_graft") ||
				strings.Contains(fieldErr.Field, "beast_lure") ||
				(strings.HasPrefix(fieldErr.Field, "receipts.") && strings.Contains(data, "beast_lure")) ||
				strings.Contains(fieldErr.Field, "heart_lamp") ||
				(strings.Contains(fieldErr.Field, "receipts.") && strings.Contains(data, "heart_lamp")) ||
				(strings.HasPrefix(fieldErr.Field, "receipts.") && strings.Contains(data, "meridian_flow")) ||
				strings.Contains(fieldErr.Field, "market_appraise") ||
				strings.Contains(fieldErr.Field, "array_align") ||
				strings.Contains(fieldErr.Field, "bell_chime") ||
				strings.Contains(fieldErr.Field, "sword_stance") ||
				strings.Contains(fieldErr.Field, "four_palace") ||
				strings.Contains(fieldErr.Field, "yin_yang_flip") ||
				strings.Contains(fieldErr.Field, "jade_sort") ||
				strings.Contains(fieldErr.Field, "qi_slide") ||
				strings.Contains(fieldErr.Field, "rune_nonogram") ||
				strings.Contains(fieldErr.Field, "pill_refine")) {
				return nil, ErrStaleState
			}
			return nil, err
		}
	}
	if save.Schema > SaveSchema {
		return nil, ErrNewerSave
	}
	if (save.VeinBreath != nil || strings.Contains(data, "vein_breath")) && !save.validVeinBreathEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.MeridianFlow != nil || save.MeridianFlowArchive != nil || strings.Contains(data, "meridian_flow")) &&
		!save.validMeridianFlowEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.SpiritGraft != nil || save.SpiritGraftArchive != nil || strings.Contains(data, "spirit_graft")) && !save.validSpiritGraftEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.BeastLure != nil || save.BeastLureArchive != nil || strings.Contains(data, "beast_lure")) && !save.validBeastLureEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.HeartLamp != nil || save.HeartLampArchive != nil || strings.Contains(data, "heart_lamp")) && !save.validHeartLampEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.TribulationWard != nil || save.TribulationWardArchive != nil || strings.Contains(data, "tribulation_ward")) && !save.validWardEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.TowerSeal != nil || save.TowerSealArchive != nil || hasTowerSealKey(data)) && !save.validTowerSealEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.ArrayAlign != nil || save.ArrayAlignArchive != nil || hasArrayAlignKey(data)) && !save.validArrayAlignEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.BellChime != nil || save.BellChimeArchive != nil || hasDailySealKey(data, "bell_chime")) && !save.validBellChimeEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.SwordStance != nil || save.SwordStanceArchive != nil || hasDailySealKey(data, "sword_stance")) && !save.swordStanceLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.FourPalace != nil || save.FourPalaceArchive != nil || hasDailySealKey(data, "four_palace")) && !save.fourPalaceLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.YinYangFlip != nil || save.YinYangFlipArchive != nil || hasDailySealKey(data, "yin_yang_flip")) && !save.yinYangFlipLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.JadeSort != nil || save.JadeSortArchive != nil || hasDailySealKey(data, "jade_sort")) && !save.jadeSortLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.QiSlide != nil || save.QiSlideArchive != nil || hasDailySealKey(data, "qi_slide")) && !save.qiSlideLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.PillBalance != nil || save.PillBalanceArchive != nil || hasDailySealKey(data, "pill_balance")) && !save.validPillBalanceEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.RuneNonogram != nil || save.RuneNonogramArchive != nil || hasDailySealKey(data, "rune_nonogram")) && !save.runeNonogramLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.LanternHall != nil || save.LanternHallArchive != nil || hasDailySealKey(data, "lantern_hall")) && !save.lanternHallLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.LotusBalance != nil || save.LotusBalanceArchive != nil || hasDailySealKey(data, "lotus_balance")) && !save.lotusBalanceLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.RuneSum != nil || save.RuneSumArchive != nil || hasDailySealKey(data, "rune_sum")) && !save.runeSumLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	if (save.PeakSight != nil || save.PeakSightArchive != nil || hasPeakSightKey(data)) && !save.peakSightLedger().validEnvelope(data) {
		return nil, ErrStaleState
	}
	oldSchema := save.Schema
	// 第 0 版(还没有 schema 的存档)到第 1 版只多了这个字段；第 1 版到第 2 版多的抉择只出现在新加的支线节点上，旧存档
	// 还没走过支线；第 2 版到第 3 版多的回来记录在下一次离开很久以后才有。都没有要迁移的内容。
	save.Schema = SaveSchema
	if save.Sect != nil {
		if err := save.Sect.normalize(); err != nil {
			return nil, err
		}
		save.normalizeMarketAppraiseReceipt()
	}
	if save.Hero != nil {
		if save.Hero.Last < 0 {
			return nil, errors.New("hero: negative settlement time")
		}
		if err := save.Hero.validateBeasts(); err != nil {
			return nil, err
		}
		if err := save.Hero.validateBeastPatrols(); err != nil {
			return nil, err
		}
		save.Hero.normalize()
		// 在 Admit 清理早期游历收据之前，保留老档已经走过的风物线索。
		save.restoreTravelAtlas()
		// 本周的卡牌强度不能直接用于斗法；保留本周的敌人、天象、报酬和已完成记录，只重算强度。
		if oldSchema < 8 && save.Hero.Weekly != nil {
			for i := range save.Hero.Weekly.Trials {
				trial := &save.Hero.Weekly.Trials[i]
				if node := JourneyNodeOf(trial.Node); node != nil {
					hp, dmg := EnemyScale(node)
					sign := weeklySign(trial.Sign)
					trial.HP = min(max(hp*sign.HP/100, 50), 1000)
					trial.Dmg = min(max(dmg*sign.Dmg/100, 50), 1000)
				}
			}
		}
		// 第 17 版为守阵古尊补发归墟星核：老存档在二期前已通关 gx_warden 且尚未突破至炼虚境时，自动补发一枚。
		if oldSchema < 17 && save.Hero.Realm < 5 && save.Hero.cleared("gx_warden") > 0 && save.Hero.Keys[BreakKeys[4]] == 0 {
			save.Hero.Keys[BreakKeys[4]] = 1
		}
		// 第 22 版为天外星宫补发天外星玉：老存档在七期前已通关 gx_throne 且尚未突破至合体境时，自动补发一枚。
		if oldSchema < 22 && save.Hero.Realm < MaxRealm && save.Hero.cleared("gx_throne") > 0 && save.Hero.Keys[BreakKeys[5]] == 0 {
			save.Hero.Keys[BreakKeys[5]] = 1
		}
		// 第八版把历练换成斗法：旧战斗不能接着出牌，退还尚未使用的丹符，保留全部已取得的进度与养成。
		if battle := save.Hero.Battle; battle != nil && battle.Fight == nil {
			if battle.Run != nil {
				for _, potion := range battle.Run.Potions {
					save.Hero.Potions[potion] = min(save.Hero.Potions[potion]+1, MaxPotionStack)
				}
			}
			save.Hero.Battle = nil
		}
	}
	// 旧版结算时才读取秘卷。迁移时按已解锁的秘卷回填一次，之后即使快照为零也不再重算。
	if oldSchema < 23 && save.Sect != nil {
		bonuses := save.Sect.ManualBonuses()
		for _, m := range save.Sect.Missions {
			m.snapshotManuals(bonuses)
		}
		if save.Hero != nil {
			for _, b := range save.Hero.Furnaces {
				if b != nil {
					b.ManualQuality = bonuses.AlchemyScore
				}
			}
		}
	}
	if save.Rift == nil {
		save.Rift = riftFromAbyss(save.Abyss)
	}
	save.Abyss = nil
	save.Rift.Normalize()
	save.normalizeRiftHistory()
	save.book()
	save.refreshDailyEligibility()
	if save.Sect != nil {
		save.Sect.examContext = save.weeklyExamContext()
	}
	// 旧契约没有场次令牌；在写回之前也保持相同身份，让刷新后的页面可以安全放弃所见的那一场。
	if active := save.Duels.Active; active != nil && active.Token == "" {
		token, err := RequestSum(active)
		if err != nil {
			return nil, err
		}
		active.Token = token
	}
	return save, nil
}

// riftFromAbyss 把旧版卡牌秘境的局外成长并进秘境斗法：道韵连同已经花在旧天赋与解锁流派上的一起原数退回，累计与轮数照旧，
// 商店道具里续命丹、护命符、福缘匣(原法宝匣)接着用，丹符补给与灵珠袋在斗法里没有用处，折成续命丹。
func riftFromAbyss(old *dungeon.Meta) *doufa.Meta {
	meta := &doufa.Meta{}
	if old == nil {
		return meta
	}
	meta.Crystals, meta.Earned, meta.Runs = old.Crystals, old.Earned, old.Runs
	for _, talent := range dungeon.Talents {
		for level := range min(old.Talents[talent.Id], len(talent.Costs)) {
			meta.Crystals += talent.Costs[level]
		}
	}
	for _, class := range old.Classes {
		meta.Crystals += dungeon.ClassCosts[class]
	}
	meta.Items = map[string]int{}
	for id, count := range old.Items {
		switch id {
		case dungeon.ItemElixir, dungeon.ItemPotion, dungeon.ItemGold:
			meta.Items[doufa.ItemElixir] += count
		case dungeon.ItemRelic:
			meta.Items[doufa.ItemFortune] += count
		case dungeon.ItemWard:
			meta.Items[doufa.ItemWard] += count
		}
	}
	for id, count := range meta.Items {
		meta.Items[id] = min(count, doufa.MaxItemStack)
	}
	return meta
}

// UpdateSave 读出存档、交给 edit 改写，再写回 JSON。edit 返回错误时不写回。
func UpdateSave(data string, edit func(save *Save) error) (string, error) {
	save, err := ParseSave(data)
	if err != nil {
		return "", err
	}
	if err := edit(save); err != nil {
		return "", err
	}
	return save.Encode()
}

// TickHero 结算主角到 now 为止的闭关修为，并孵出到时间的灵兽蛋。宗门的操作也调用它，主角不会因为一直只经营宗门而
// 少算离线修为。
func (s *Save) TickHero(now int64) {
	if s.Hero != nil && s.Sect != nil {
		s.Hero.tick(s.Sect, now)
		s.Hero.hatchBeasts(now)
	}
}

// Encode 把存档写成 JSON，记上这个程序的格式版本。
func (s *Save) Encode() (string, error) {
	s.Schema = SaveSchema
	if s.Sect != nil {
		s.Sect.MentorRecords = normalizeMentorRecords(s.Sect.MentorRecords)
		s.Sect.examContext = s.weeklyExamContext()
	}
	s.normalizeRiftHistory()
	data, err := common.Marshal(s)
	if err != nil {
		return "", err
	}
	// Marshal 返回独占的字节切片。这里移交给只读字符串，不再修改或复用底层数组，
	// 避免每次写回都再复制一份完整存档。
	return unsafe.String(unsafe.SliceData(data), len(data)), nil
}
