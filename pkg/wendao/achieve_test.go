package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAchieveRulesIntegrity(t *testing.T) {
	rules := AchieveRulesOf()
	assert.Len(t, rules.Specs, 50, "must define exactly 50 milestones")
	assert.Equal(t, []string{AchieveCatJourney, AchieveCatCave, AchieveCatWorld, AchieveCatSect, AchieveCatAbyss}, rules.Categories)

	seenID := map[string]bool{}
	seenTitle := map[string]bool{}
	catCounts := map[string]int{}
	for _, spec := range rules.Specs {
		assert.NotEmpty(t, spec.Id)
		assert.False(t, seenID[spec.Id], "duplicate achieve id: %s", spec.Id)
		seenID[spec.Id] = true
		catCounts[spec.Category]++
		if spec.Title != "" {
			assert.False(t, seenTitle[spec.Title], "duplicate title id: %s", spec.Title)
			seenTitle[spec.Title] = true
		}
		hasReward := spec.Reward != (Cost{}) || len(spec.Pills) > 0 || len(spec.Rare) > 0 || spec.Essence > 0
		assert.True(t, hasReward, "achieve %s must grant in-game cultivation reward", spec.Id)
	}
	for _, cat := range rules.Categories {
		assert.GreaterOrEqual(t, catCounts[cat], 3, "every tab must have at least 3 milestones: %s", cat)
	}
}

func TestAchieveClaimTitleAndIdempotency(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	now := int64(1700000100)

	// 刚建档时：开宗立派已经达成（newHeroSave 创建了完整宗门），但首战告捷与井底回灯尚未达成。
	ov := AchieveView(save)
	assert.Equal(t, 50, ov.Total)
	assert.Equal(t, 1, ov.Done)
	assert.Equal(t, 1, ov.Unclaimed)

	// 未达成时拒绝领取
	_, err := save.HeroApply(HeroAction{Type: "claim_achieve", Item: "j_first_win"}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 未知里程碑拒绝
	_, err = save.HeroApply(HeroAction{Type: "claim_achieve", Item: "unknown_id"}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrAction)

	// 未解锁称号不能佩戴
	_, err = save.HeroApply(HeroAction{Type: "set_title", Item: "sect_founder"}, now, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 领取已达成的开宗立派：发放资源并解锁称号，不可重复领取
	stoneBefore := save.Sect.Res.Stone
	repBefore := save.Sect.Res.Rep
	evs, err := save.HeroApply(HeroAction{Type: "claim_achieve", Item: "s_found_sect"}, now, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_achieve"))
	assert.Equal(t, stoneBefore+500, save.Sect.Res.Stone)
	assert.Equal(t, repBefore+50, save.Sect.Res.Rep)
	assert.Equal(t, now, save.Hero.Achieves["s_found_sect"])

	// 重复领取被拒绝，不再发放第二次奖励
	_, err = save.HeroApply(HeroAction{Type: "claim_achieve", Item: "s_found_sect"}, now+10, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, stoneBefore+500, save.Sect.Res.Stone)

	// 佩戴与卸下称号
	_, err = save.HeroApply(HeroAction{Type: "set_title", Item: "sect_founder"}, now+20, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, "sect_founder", save.Hero.Title)

	_, err = save.HeroApply(HeroAction{Type: "set_title", Item: "nonexistent_title"}, now+25, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrAction)

	_, err = save.HeroApply(HeroAction{Type: "set_title", Item: ""}, now+30, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Empty(t, save.Hero.Title)
}

func TestAchieveAll50MilestonesUnlockDeterministically(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	now := int64(1700001000)

	// 历练进度：5 章通关 + 四地山河奇遇 + 归墟界碑 + 合体境 + 沧溟古鲲 + 天外星宫 + 太初星君 + 问心登顶 + 星渊无尽塔 15 层 + 问道路引 5 档
	h.Realm = MaxRealm
	h.Steps = MaxSteps
	h.Tower = &StarTower{Week: "2026-W52", Floor: 15, BestFloor: 15}
	h.Road = &DaoRoad{Month: "2026-12", Points: 520, BestTier: 5}
	for _, id := range []string{"c1_backhill", "ql_return", "cx_legacy", "bm_oath", "wy_pact", "c2_arrive", "c3_arrive", "c4_arrive", "c5_epilogue", "gx_stele", "gx_leviathan", "gx_throne", "gx_void_gate", "gx_star_emperor"} {
		h.Nodes[id] = &NodeRecord{Clears: 1, Last: now}
	}

	// 洞府进度：4 件同五行仙器套装(含 +5 注灵强化与灵纹附魔) + 灵宝蜕仙 1 次 + 洞府总等级 50 + 上品丹 + 进化灵兽 + 奇经八脉累计 12 重 + 全 6 种万灵图鉴 + 1 套配装方案 + 3 座洞天主题
	h.CaveThemes = []string{"chixia", "beiming"}
	h.AscendedGears = 1
	for _, room := range RoomOrder {
		h.Cave[room] = 10
	}
	for i, slot := range EquipSlots {
		id := i + 1
		enh := 0
		enchant := ""
		if i == 0 {
			enh = 5
			enchant = GearEnchants[0].Key
		}
		h.GearBag = append(h.GearBag, &Gear{Id: id, Slot: slot, Quality: 4, Element: 0, Realm: 5, Enhance: enh, Enchant: enchant})
		h.Equipped[slot] = id
	}
	h.Elixirs[ElixirTemper] = [3]int{0, 0, 1}
	h.Beasts = append(h.Beasts, &Beast{Id: 1, Kind: BeastFox, Stage: 2, Level: 30, Aptitude: 5, Awaken: 3})
	h.BeastDex = map[string]int{}
	for _, kind := range BeastKinds {
		h.BeastDex[kind] = 2
	}
	h.syncBeastDex()
	h.BuildPresets = []*BuildPreset{
		{Name: "烈火法阵", Equip: map[string]int{EquipWeaponCharm: 1}, Weapons: []string{"talisman"}, Skill: "meteor"},
	}
	h.Meridians = map[string]int{
		MeridianRen:   3,
		MeridianDu:    3,
		MeridianChong: 3,
		MeridianDai:   3,
	}

	// 世界进度：周天试炼全通 + 藏经阁法宝/法术 + 每日天象奇遇
	h.Weekly = &Weekly{Week: "2026-W52", Chapter: 4, Weeks: 1, Cleared: []bool{true, true, true}}
	h.Arms = &Arms{Weapons: []string{"flying_sword"}, Skills: []string{"blades"}}
	h.TideCount = 1

	// 宗门进度：执事、纪事碑、仙盟周首领讨伐、异地下院、论剑赛季达标、护山大阵 1 级、苍穹远征凯旋 1 次
	s.Officers = map[string]int{"teaching": s.Disciples[0].Id}
	s.Chronicles = []ChronicleEntry{{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore, At: now}}
	s.AllianceBoss = &AllianceBossRecord{Week: "2026-W52", AttackDay: "2026-12-25", Attacks: 1}
	s.Outposts = []Outpost{{Region: 1, Level: 1}}
	s.Arena.SeasonPeak = 1150
	s.GrandArray = &GrandArray{Level: 1, Element: 0}
	s.ExpeditionClears = 1

	// 秘境进度：突破三重 (3 * FloorSteps = 21) + 天劫通关 1 劫
	save.Rift.Records[dungeon.ClassMage].Best = 3 * doufa.FloorSteps
	save.Rift.BestTribulation = 1

	ov := AchieveView(save)
	assert.Equal(t, 50, ov.Total)
	assert.Equal(t, 50, ov.Done, "all 50 milestones should be verified as done")
	assert.Equal(t, 50, ov.Unclaimed)
	assert.Empty(t, ov.Titles, "titles unlock once claimed")

	// 逐一领取全部 50 项，确认器魂、灵药、丹药、称号全部入账
	essenceBefore := h.Essence
	for _, item := range ov.Items {
		_, err := save.HeroApply(HeroAction{Type: "claim_achieve", Item: item.Id}, now, "2026-12-25", 0)
		require.NoError(t, err, "claim %s", item.Id)
	}
	assert.Equal(t, essenceBefore+3160, h.Essence)
	assert.GreaterOrEqual(t, s.Rare[RareLotus], 10)
	assert.GreaterOrEqual(t, s.Rare[RareLingzhi], 1)

	after := AchieveView(save)
	assert.Equal(t, 50, after.Claimed)
	assert.Zero(t, after.Unclaimed)
	assert.Equal(t, 43, len(after.Titles))
	assert.Contains(t, after.Titles, "meridian_initiate")
	assert.Contains(t, after.Titles, "meridian_master")
	assert.Contains(t, after.Titles, "tribulation_walker")
	assert.Contains(t, after.Titles, "tide_observer")
	assert.Contains(t, after.Titles, "beast_walker")
	assert.Contains(t, after.Titles, "beast_sovereign")
	assert.Contains(t, after.Titles, "beast_shaper")
	assert.Contains(t, after.Titles, "beast_ascendant")
	assert.Contains(t, after.Titles, "myriad_dao")
	assert.Contains(t, after.Titles, "array_grandmaster")
	assert.Contains(t, after.Titles, "spire_scout")
	assert.Contains(t, after.Titles, "spire_warden")
	assert.Contains(t, after.Titles, "rune_artisan")
	assert.Contains(t, after.Titles, "realm_wanderer")
	assert.Contains(t, after.Titles, "expedition_marshal")
	assert.Contains(t, after.Titles, "sanctum_lord")
	assert.Contains(t, after.Titles, "dao_devotee")
	assert.Contains(t, after.Titles, "tide_vanquisher")
	assert.Contains(t, after.Titles, "body_sovereign")
	assert.Contains(t, after.Titles, "immortal_forger")
	assert.Contains(t, after.Titles, "primordial_dao")
	assert.Contains(t, after.Titles, "sanctum_apex")
}

func TestGuixuSeaPrologueFlowAndIsolation(t *testing.T) {
	// 三种身份（散修、宗门弟子、掌门）在完成 c5_epilogue 后都可完整通关归墟海先行篇。
	for _, identity := range []string{"loose", "disciple", "master"} {
		t.Run(identity, func(t *testing.T) {
			save, err := ParseSave("")
			require.NoError(t, err)
			if identity == "master" {
				save.Sect = NewSect(11, 100)
			} else {
				save.Sect = NewStorehouse(11, 100)
			}
			_, err = save.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, 100, "2026-12-25", 0)
			require.NoError(t, err)
			if identity == "disciple" {
				save.Hero.Path = &Path{Sect: "tianjian", Rank: 1}
			}
			assert.Equal(t, identity, save.Identity())

			h := save.Hero
			h.Realm = MaxRealm
			// 未过 c5_epilogue 时不能进入老寒来信
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "gx_letter"}, 100, "2026-12-25", 0)
			assert.ErrorIs(t, err, ErrUnavailable)

			// 过完第五章尾声后开放，且不影响主线章节、问心阶、周天试炼
			h.Nodes["c5_boss"] = &NodeRecord{Clears: 1, Last: 100}
			h.Nodes["c5_epilogue"] = &NodeRecord{Clears: 1, Last: 100}
			assert.True(t, h.StepsOpen())
			assert.Equal(t, 5, Chapters)
			assert.Equal(t, "c5_epilogue", StepsUnlock)
			assert.Equal(t, 4, h.trialChapter(), "guixu_sea does not alter weekly trial chapter")

			// 1. 老寒来信
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "gx_letter"}, 110, "2026-12-25", 0)
			require.NoError(t, err)
			// 2. 退潮礁滩
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_tide"}, 120, "2026-12-25", 17)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)
			// 3. 倒悬灯塔
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_beacon"}, 130, "2026-12-25", 19)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)
			// 4. 守阵古尊 (array_warden，首通掉落归墟星核 guixu_core)
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_warden"}, 140, "2026-12-25", 23)
			require.NoError(t, err)
			require.NotNil(t, h.Battle)
			require.NotNil(t, h.Battle.Fight)
			lastWave := h.Battle.Fight.Setup.Waves[len(h.Battle.Fight.Setup.Waves)-1]
			assert.Equal(t, "array_warden", lastWave[0].Foe)
			winHeroBattle(t, save, 0)
			assert.Equal(t, 1, h.Keys[BreakKeys[4]], "gx_warden drops guixu_core")

			// 5. 第一块界碑（抉择 inscribe / preserve）
			pick := "inscribe"
			if identity == "disciple" {
				pick = "preserve"
			}
			lotusBefore := save.Sect.Rare[RareLotus]
			lingzhiBefore := save.Sect.Rare[RareLingzhi]
			marrowBefore := save.Sect.Pills[PillMarrow]
			_, err = save.HeroApply(HeroAction{Type: "visit", Node: "gx_stele", Option: pick}, 150, "2026-12-25", 0)
			require.NoError(t, err)
			assert.Equal(t, pick, h.Nodes["gx_stele"].Pick)
			assert.Equal(t, marrowBefore+1, save.Sect.Pills[PillMarrow])
			if pick == "inscribe" {
				assert.Equal(t, lotusBefore+1, save.Sect.Rare[RareLotus])
			} else {
				assert.Equal(t, lingzhiBefore+2, save.Sect.Rare[RareLingzhi])
			}

			// 6-8. 深海三节点需炼虚境(Realm >= 5)；化神境下被拒，炼虚境下可依次通关
			h.Realm = 4
			assert.False(t, h.Unlocked(JourneyNodeOf("gx_trench")))
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_trench"}, 155, "2026-12-25", 25)
			assert.ErrorIs(t, err, ErrUnavailable)

			h.Realm = MaxRealm
			assert.True(t, h.Unlocked(JourneyNodeOf("gx_trench")))
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_trench"}, 160, "2026-12-25", 29)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)

			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_leviathan"}, 170, "2026-12-25", 31)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)

			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_throne"}, 180, "2026-12-25", 37)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)
			assert.Equal(t, 1, h.Keys[BreakKeys[5]], "gx_throne drops star_jade")

			// 9-10. 星宫第二幕需合体境(Realm >= 6)；炼虚境下被拒，合体境下依次通关界外星门与太初星君
			h.Realm = 5
			assert.False(t, h.Unlocked(JourneyNodeOf("gx_void_gate")))
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_void_gate"}, 185, "2026-12-25", 41)
			assert.ErrorIs(t, err, ErrUnavailable)

			h.Realm = MaxRealm
			assert.True(t, h.Unlocked(JourneyNodeOf("gx_void_gate")))
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_void_gate"}, 190, "2026-12-25", 43)
			require.NoError(t, err)
			winHeroBattle(t, save, 0)

			essBeforeEmperor := h.Essence
			bagBeforeEmperor := len(h.GearBag)
			_, err = save.HeroApply(HeroAction{Type: "fight", Node: "gx_star_emperor"}, 200, "2026-12-25", 47)
			require.NoError(t, err)
			evsEmperor := winHeroBattle(t, save, 0)
			assert.GreaterOrEqual(t, h.Essence, essBeforeEmperor+200, "gx_star_emperor first clear grants bonus essence")
			assert.True(t, hasEv(evsEmperor, "hero_gear_drop"), "gx_star_emperor first clear guarantees high-grade gear drop")
			require.Equal(t, bagBeforeEmperor+1, len(h.GearBag))
			assert.GreaterOrEqual(t, h.GearBag[len(h.GearBag)-1].Quality, 3, "guaranteed Spirit or Immortal gear")

			// 归墟界碑、天外星宫与太初星君里程碑均随之可领
			ov := AchieveView(save)
			var steleItem, throneItem, emperorItem *AchieveItemView
			for i := range ov.Items {
				if ov.Items[i].Id == "j_guixu_stele" {
					steleItem = &ov.Items[i]
				}
				if ov.Items[i].Id == "gx_throne" {
					throneItem = &ov.Items[i]
				}
				if ov.Items[i].Id == "star_emperor" {
					emperorItem = &ov.Items[i]
				}
			}
			require.NotNil(t, steleItem)
			assert.True(t, steleItem.Done)
			assert.False(t, steleItem.Claimed)
			require.NotNil(t, throneItem)
			assert.True(t, throneItem.Done)
			assert.False(t, throneItem.Claimed)
			require.NotNil(t, emperorItem)
			assert.True(t, emperorItem.Done)
			assert.False(t, emperorItem.Claimed)
		})
	}
}

func TestStarEmperorFirstClearOneSlotAndFullBag(t *testing.T) {
	countFirstEssence := func(evs []Ev) int {
		count := 0
		for _, ev := range evs {
			if ev.K == "hero_essence" && ev.N == StarEmperorFirstEssence {
				count++
			}
		}
		return count
	}
	prepare := func(t *testing.T, bagSize int) *Save {
		t.Helper()
		save := newHeroSave(t, dungeon.ClassWarrior)
		h := save.Hero
		h.Realm = MaxRealm
		h.Nodes["gx_void_gate"] = &NodeRecord{Clears: 1}
		h.GearBag = nil
		h.Equipped = map[string]int{}
		h.NextGear = 0
		for i := 0; i < bagSize; i++ {
			h.NextGear++
			h.GearBag = append(h.GearBag, &Gear{
				Id: h.NextGear, Slot: EquipRobe, Quality: 0, Realm: 0,
				Base: GearAffix{Stat: "vigor", Val: 1},
			})
		}
		return save
	}

	t.Run("one slot remains", func(t *testing.T) {
		save := prepare(t, MaxGearBag-1)
		h := save.Hero
		essenceBefore := h.Essence
		heroAct(t, save, HeroAction{Type: "fight", Node: StarEmperorID})
		evs := winHeroBattle(t, save, 0)

		require.Len(t, h.GearBag, MaxGearBag)
		assert.Equal(t, essenceBefore+StarEmperorFirstEssence, h.Essence)
		assert.True(t, hasEv(evs, "hero_gear_drop"))
		assert.False(t, hasEv(evs, "hero_gear_overflow"))
	})

	t.Run("full bag salvages once", func(t *testing.T) {
		save := prepare(t, MaxGearBag)
		h := save.Hero
		essenceBefore := h.Essence

		heroAct(t, save, HeroAction{Type: "fight", Node: StarEmperorID})
		first := winHeroBattle(t, save, 0)
		require.Len(t, h.GearBag, MaxGearBag)
		assert.Greater(t, h.Essence, essenceBefore+StarEmperorFirstEssence)
		assert.True(t, hasEv(first, "hero_gear_overflow"))

		heroAct(t, save, HeroAction{Type: "fight", Node: StarEmperorID})
		second := winHeroBattle(t, save, 0)
		assert.Len(t, h.GearBag, MaxGearBag)
		assert.True(t, hasEv(second, "hero_gear_overflow"))
		assert.Equal(t, 1, countFirstEssence(append(first, second...)))
	})
}

func TestAchieveBeastAwakenSurvivesRelease(t *testing.T) {
	const day = "2026-12-25"
	save := newDenSave(t, MaxRoomLevel)
	h, s := save.Hero, save.Sect
	h.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Stage: 2, Level: 20, Aptitude: 3}}
	s.Res.Stone, h.Essence = 8100, 520
	s.Rare = map[string]int{RareFruit: 1, RareLingzhi: 1, RareLotus: 2}
	_, err := save.HeroApply(HeroAction{Type: "claim_achieve", Item: "beast_awaken"}, 1, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	awaken := HeroAction{Type: "awaken_beast", Beast: 1}
	beastAct(t, save, awaken, 1, day)
	beastAct(t, save, HeroAction{Type: "claim_achieve", Item: "beast_awaken"}, 1, day)
	beastAct(t, save, HeroAction{Type: "set_title", Item: "beast_shaper"}, 1, day)
	assert.Equal(t, "beast_shaper", h.Title)
	_, err = save.HeroApply(HeroAction{Type: "claim_achieve", Item: "beast_awaken_max"}, 1, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	beastAct(t, save, awaken, 2, day)
	beastAct(t, save, awaken, 3, day)
	beastAct(t, save, HeroAction{Type: "release", Beast: 1}, 4, day)

	raw, err := save.Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Empty(t, loaded.Hero.Beasts)
	assert.Equal(t, "beast_shaper", loaded.Hero.Title)
	claim := HeroAction{Type: "claim_achieve", Item: "beast_awaken_max"}
	beastAct(t, loaded, claim, 5, day)
	beastAct(t, loaded, HeroAction{Type: "set_title", Item: "beast_ascendant"}, 5, day)
	assert.Equal(t, "beast_ascendant", loaded.Hero.Title)
	_, err = loaded.HeroApply(claim, 6, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 160, loaded.Hero.Essence)
	assert.Equal(t, 2400, loaded.Sect.Res.Stone)
}

func TestWorldAchievementProgressAndAdmission(t *testing.T) {
	sv := &Save{Hero: &Hero{BeastDex: map[string]int{BeastTiger: 0, BeastFox: -1, "ghost": 1},
		Mastery: map[string]int{"ghost": math.MaxInt},
		Elixirs: map[string][3]int{"bad": {0, 0, 1}},
		Arms:    &Arms{Weapons: []string{"bad", "bad"}}}, Sect: NewSect(1, 0)}
	for _, id := range []string{"beast_dex_3", "c_elixir_high", "w_arms_collector", "j_reseal"} {
		_, err := sv.claimAchieve(id, 1)
		assert.Error(t, err, id)
	}
	assert.Nil(t, sv.Hero.Achieves)
	sv.Hero.Realm = 5
	sv.Hero.Essence = math.MaxInt
	before := sv.Sect.Res
	_, err := sv.claimAchieve("void_ascend", 1)
	assert.Error(t, err)
	assert.Equal(t, before, sv.Sect.Res)
	assert.Zero(t, sv.Sect.Pills[PillMarrow])
	assert.Nil(t, sv.Hero.Achieves)
	sv.Hero.Essence = 0
	sv.Sect.Pills[PillMarrow] = math.MaxInt
	_, err = sv.claimAchieve("void_ascend", 1)
	assert.Error(t, err)
	sv.Sect.Pills[PillMarrow] = 0
	_, err = sv.claimAchieve("void_ascend", 1)
	require.NoError(t, err)
	assert.Equal(t, 120, sv.Hero.Essence)
}
func TestWorldAchievementRewardsDoNotAliasRules(t *testing.T) {
	sv := &Save{Hero: &Hero{Realm: 2}, Sect: NewSect(1, 0)}
	for _, v := range AchieveView(sv).Items {
		if v.Id != "j_golden_core" {
			continue
		}
		original := v.Pills[PillBreak]
		defer func() { v.Pills[PillBreak] = original }()
		v.Pills[PillBreak] = 99
		_, err := sv.claimAchieve(v.Id, 1)
		require.NoError(t, err)
		assert.Equal(t, 1, sv.Sect.Pills[PillBreak])
	}
}

func TestWorldInvalidCatalogEntriesAreNotMilestones(t *testing.T) {
	h := &Hero{Layer: 1, Relics: []string{"x", "x", "x", "x", "x", "x"},
		GearBag:      []*Gear{{Quality: math.MaxInt, Enhance: math.MaxInt}},
		Beasts:       []*Beast{{Id: 1, Kind: "invalid", Stage: 2}},
		BuildPresets: []*BuildPreset{{}}}
	s := NewSect(1, 0)
	s.Officers = map[string]int{"unknown": 1}
	s.Chronicles = []ChronicleEntry{{}}
	s.Outposts = []Outpost{{}}
	sv := &Save{Hero: h, Sect: s}
	for _, item := range AchieveView(sv).Items {
		if item.Id == "s_found_sect" {
			continue
		}
		assert.False(t, item.Done, item.Id)
	}
	assert.Equal(t, 1, DaoCardRankFromSave(sv, "").CodexDone)
	assert.Equal(t, 1, WeeklyDigestFromSave(sv, "", "", 0, WeeklyDigestAlliance{}).CodexDone)
}

func TestInvalidMilestonesDoNotUnlockRewardsOrRaiseRank(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h, s := sv.Hero, sv.Sect
	h.Steps, h.Realm, h.Golden, h.BestBeastAwaken = math.MaxInt, math.MaxInt, math.MaxInt, math.MaxInt
	h.BuildPresets = []*BuildPreset{{Weapons: []string{"missing"}, Skill: "fake"}}
	s.Chronicles = []ChronicleEntry{{Key: StoryAncientSword, Choice: ChoiceHerbalRestore}}
	s.GrandArray = &GrandArray{Level: math.MaxInt}
	before := s.Res
	for _, id := range []string{"j_golden_core", "body_merge", "void_ascend", "j_steps_10", "j_steps_50", "c_elixir_high", "beast_awaken", "beast_awaken_max", "build_preset", "s_chronicle", "grand_array"} {
		_, err := sv.claimAchieve(id, 100)
		assert.ErrorIs(t, err, ErrUnavailable, id)
	}
	assert.Equal(t, before, s.Res)
	assert.Empty(t, h.Achieves)
	assert.Equal(t, 1, AchieveView(sv).Done)
	assert.Equal(t, 1, DaoCardRankFromSave(sv, "").CodexDone)
	assert.Equal(t, 1, WeeklyDigestFromSave(sv, "", "", 100, WeeklyDigestAlliance{}).CodexDone)
}

func TestDamagedGearCannotCompleteMilestones(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	sv.Hero.GearBag = []*Gear{nil, {Slot: "missing", Quality: 4, Enhance: 5}, {Id: -1, Slot: EquipRobe, Quality: 3}}
	for _, id := range []string{"c_forge_spirit", "c_forge_immortal", "gear_enhance5"} {
		_, err := sv.claimAchieve(id, 100)
		assert.ErrorIs(t, err, ErrUnavailable, id)
	}
}
