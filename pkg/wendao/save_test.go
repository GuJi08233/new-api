package wendao

import (
	"fmt"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// v2.16.23 及以前写的存档没有格式版本：照常读出、缺的表补成空的，写回去时记上现在的版本，宗门与主角的进度都不变。
func TestOldSaveWithoutSchemaIsUpgraded(t *testing.T) {
	old := `{"sect":{"version":1,"buildings":{"hall":3},"res":{"stone":120,"herb":0,"ore":0,"rep":0},"disciples":[]},` +
		`"hero":{"class":"mage","realm":1,"layer":4,"cards":[{"id":"m_bolt"}],"deck":[0],"steps":7},` +
		`"abyss":{"crystals":30},"abyss_loot":{"day":"2026-10-31","runs":2}}`
	save, err := ParseSave(old)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 3, save.Sect.Buildings[BuildingHall])
	assert.Equal(t, 120, save.Sect.Res.Stone)
	assert.NotNil(t, save.Hero.Cave, "missing tables are filled in")
	assert.Equal(t, 7, save.Hero.Steps)
	assert.Equal(t, 2, save.AbyssLoot.Runs)

	data, err := save.Encode()
	require.NoError(t, err)
	var raw map[string]any
	require.NoError(t, common.UnmarshalJsonStr(data, &raw))
	assert.Equal(t, float64(SaveSchema), raw["schema"])
	again, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, save.Hero.Steps, again.Hero.Steps)
	assert.Equal(t, save.Sect.Res, again.Sect.Res)
}

func TestInvalidSettlementSaveIsNeverEdited(t *testing.T) {
	for _, tc := range []struct{ name, raw string }{
		{"sect clock", `{"sect":{"last":-9223372036854775808}}`},
		{"hero clock", `{"hero":{"last":-1}}`},
		{"injury", `{"sect":{"disciples":[{"id":1,"injured":-1}]}}`},
		{"zero id", `{"sect":{"disciples":[{"id":0}]}}`},
		{"duplicate", `{"sect":{"disciples":[{"id":1},{"id":1}]}}`},
		{"self", `{"sect":{"disciples":[{"id":1,"teacher_id":1}]}}`},
		{"cycle", `{"sect":{"disciples":[{"id":1,"teacher_id":2},{"id":2,"teacher_id":1}]}}`},
		{"missing disciple", `{"schema":12,"sect":{"disciples":[null]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data, err := UpdateSave(tc.raw, func(*Save) error {
				t.Fatal("invalid save reached edit callback")
				return nil
			})
			require.Error(t, err)
			assert.Empty(t, data)
			if tc.name == "missing disciple" {
				assert.ErrorContains(t, err, "disciples[0]")
			}
		})
	}
}

func TestBeastSaveValidationRejectsCorruptEntries(t *testing.T) {
	for _, tc := range []struct{ name, beasts, field string }{
		{"null", `[null]`, "beasts[0]"},
		{"unknown kind", `[{"id":1,"kind":"unknown","aptitude":3,"level":1}]`, "beasts[0].kind"},
		{"zero id", `[{"id":0,"kind":"lu","aptitude":3,"level":1}]`, "beasts[0].id"},
		{"negative id", `[{"id":-1,"kind":"lu","aptitude":3,"level":1}]`, "beasts[0].id"},
		{"duplicate id", `[{"id":1,"kind":"lu","aptitude":3,"level":1},{"id":1,"kind":"hu","aptitude":5,"hatch":99}]`, "beasts[1].id"},
		{"negative stage", `[{"id":1,"kind":"lu","aptitude":3,"level":1,"stage":-1}]`, "beasts[0].stage"},
		{"high stage", `[{"id":1,"kind":"hu","aptitude":5,"level":20,"stage":3}]`, "beasts[0].stage"},
		{"negative awaken", `[{"id":1,"kind":"lu","aptitude":3,"stage":2,"awaken":-1}]`, "beasts[0].awaken"},
		{"high awaken", `[{"id":1,"kind":"lu","aptitude":3,"stage":2,"awaken":4}]`, "beasts[0].awaken"},
		{"awaken before sage", `[{"id":1,"kind":"lu","aptitude":3,"stage":1,"awaken":1}]`, "beasts[0].awaken"},
		{"awaken egg", `[{"id":1,"kind":"lu","aptitude":3,"stage":2,"awaken":1,"hatch":99}]`, "beasts[0].awaken"},
		{"zero aptitude", `[{"id":1,"kind":"lu","aptitude":0,"level":1}]`, "beasts[0].aptitude"},
		{"high aptitude", `[{"id":1,"kind":"lu","aptitude":6,"level":1}]`, "beasts[0].aptitude"},
		{"invalid egg", `[{"id":1,"kind":"hu","aptitude":6,"level":0,"hatch":99}]`, "beasts[0].aptitude"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := `{"sect":{},"hero":{"class":"mage","layer":1,"beasts":` + tc.beasts + `}}`
			save, err := ParseSave(raw)
			require.ErrorContains(t, err, tc.field)
			assert.Nil(t, save)

			data, err := UpdateSave(raw, func(*Save) error {
				t.Fatal("corrupt beasts reached edit callback")
				return nil
			})
			require.Error(t, err)
			assert.Empty(t, data)
		})
	}
}

func TestBeastSaveLegacyEggHatchesOnTick(t *testing.T) {
	save, err := ParseSave(`{"schema":18,"sect":{},"hero":{"class":"mage","layer":1,"beasts":[
		{"id":1,"kind":"lu","aptitude":5,"level":20,"stage":2},
		{"id":2,"kind":"hu","aptitude":1,"level":0,"stage":0,"hatch":99}
	]}}`)
	require.NoError(t, err)
	h := save.Hero
	assert.Equal(t, map[string]int{BeastDeer: 3}, h.BeastDex)
	view := h.View(save.Sect, 98, "d1")
	require.Len(t, view.Beasts, 2)
	assert.Zero(t, view.Beasts[1].Level)

	save.TickHero(99)
	view = h.View(save.Sect, 99, "d1")
	require.Len(t, view.Beasts, 2)
	assert.Equal(t, 1, view.Beasts[1].Level)
	assert.Equal(t, map[string]int{BeastDeer: 3, BeastFox: 1}, view.BeastDex)
}

// 更新版本的程序写的存档(退回旧版本时会遇到)读不了也改不了：UpdateSave 不调用 edit，也不返回要写回的内容。
func TestNewerSaveIsRefused(t *testing.T) {
	newer := fmt.Sprintf(`{"schema":%d,"sect":{"res":{"stone":5}},"future_field":{"x":1}}`, SaveSchema+1)
	_, err := ParseSave(newer)
	assert.ErrorIs(t, err, ErrNewerSave)

	called := false
	data, err := UpdateSave(newer, func(save *Save) error {
		called = true
		return nil
	})
	assert.ErrorIs(t, err, ErrNewerSave)
	assert.False(t, called)
	assert.Empty(t, data)

	current, err := ParseSave(fmt.Sprintf(`{"schema":%d}`, SaveSchema))
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, current.Schema)
}

// 旧版卡牌秘境的局外成长并进秘境斗法：道韵连同花在旧天赋与解锁流派上的一起退回，丹符补给与灵珠袋折成续命丹，其余道具接着用；
// 读出以后旧的 abyss 不再写回，再读一遍不会重复退还。
func TestOldAbyssBecomesTheRift(t *testing.T) {
	old := `{"schema":4,"abyss":{"crystals":30,"earned":200,"runs":9,"classes":["warrior","mage"],` +
		`"talents":{"vitality":2,"relic":1,"purse":1},` +
		`"items":{"elixir":2,"potion_crate":3,"gold_pouch":1,"relic_box":4,"ward":1}}}`
	save, err := ParseSave(old)
	require.NoError(t, err)
	assert.Nil(t, save.Abyss)
	spent := 20 + 40 + 80 + 15 + 40 // 筑体两级、福缘、储物袋，加上解锁法师
	assert.Equal(t, 30+spent, save.Rift.Crystals)
	assert.Equal(t, 200, save.Rift.Earned)
	assert.Equal(t, 9, save.Rift.Runs)
	assert.Empty(t, save.Rift.Talents, "the old talents are gone; the crystals went back")
	assert.Equal(t, map[string]int{"elixir": 2 + 3 + 1, "relic_box": 4, "ward": 1}, save.Rift.Items)

	data, err := save.Encode()
	require.NoError(t, err)
	var raw map[string]any
	require.NoError(t, common.UnmarshalJsonStr(data, &raw))
	assert.NotContains(t, raw, "abyss")
	again, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, save.Rift, again.Rift, "reading it again does not refund twice")

	capped, err := ParseSave(`{"abyss":{"items":{"elixir":99,"gold_pouch":99}}}`)
	require.NoError(t, err)
	assert.Equal(t, 99, capped.Rift.Items["elixir"], "folded items stay within the bag limit")
}

// schema 0..15 的历史存档升级到 schema 16 零数据丢失，新字段默认补空，写回后可再次无损读取。
func TestSaveSchema15To16Migration(t *testing.T) {
	v15 := `{"schema":15,` +
		`"sect":{"version":1,"buildings":{"hall":5,"field":3,"array":4},"res":{"stone":8800,"herb":3200,"ore":1900,"rep":420},` +
		`"pills":{"qi":6,"break":2},"rare":{"zhuguo":3},"disciples":[],"outposts":[{"region":1,"level":2}]},` +
		`"hero":{"class":"ranger","realm":4,"layer":9,"exp":1200,"cards":[{"id":"r_shoot","up":true}],"deck":[0],` +
		`"relics":["jade"],"worn":["jade"],"nodes":{"c5_epilogue":{"clears":1,"last":1700000000}},"steps":25,` +
		`"cave":{"quiet":6,"forge":5},"stats":{"wins":42,"losses":3,"breakthroughs":4}},` +
		`"rift":{"crystals":150,"earned":600,"runs":12,"records":{"ranger":{"runs":12,"best":18}}}}`

	save, err := ParseSave(v15)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	require.NotNil(t, save.Sect)
	require.NotNil(t, save.Hero)
	require.NotNil(t, save.Rift)

	// 既有进度与资源完整保留
	assert.Equal(t, 8800, save.Sect.Res.Stone)
	assert.Equal(t, 420, save.Sect.Res.Rep)
	assert.Equal(t, 6, save.Sect.Pills[PillQi])
	assert.Equal(t, 3, save.Sect.Rare[RareFruit])
	require.Len(t, save.Sect.Outposts, 1)
	assert.Equal(t, 2, save.Sect.Outposts[0].Level)
	assert.Equal(t, 4, save.Hero.Realm)
	assert.Equal(t, 25, save.Hero.Steps)
	assert.Equal(t, 1, save.Hero.Nodes["c5_epilogue"].Clears)
	assert.Equal(t, 18, save.Rift.Records["ranger"].Best)
	assert.NotNil(t, save.Hero.Achieves, "schema 16 initializes achieves map")
	assert.Empty(t, save.Hero.Title)

	save.Hero.Achieves["j_reseal"] = 1700001000
	save.Hero.Title = "seal_forger"

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, save.Sect.Res, reloaded.Sect.Res)
	assert.Equal(t, save.Hero.Steps, reloaded.Hero.Steps)
	assert.Equal(t, save.Rift.Records["ranger"].Best, reloaded.Rift.Records["ranger"].Best)
	assert.Equal(t, int64(1700001000), reloaded.Hero.Achieves["j_reseal"])
	assert.Equal(t, "seal_forger", reloaded.Hero.Title)
}

// schema 16 的历史存档升级到 schema 17 零数据丢失；若此前已击败守阵古尊(gx_warden)但尚未突破炼虚，自动补发归墟星核。
func TestSaveSchema16To17MigrationAndGuixuCoreGrant(t *testing.T) {
	v16 := `{"schema":16,` +
		`"sect":{"version":1,"buildings":{"hall":7,"array":6},"res":{"stone":15000,"herb":4000,"ore":3000,"rep":800},"disciples":[]},` +
		`"hero":{"class":"warrior","realm":4,"layer":9,"exp":30000,"keys":{},"nodes":{"c5_epilogue":{"clears":1,"last":1700000000},"gx_warden":{"clears":1,"last":1700000100}},"achieves":{"j_guixu_stele":1700000200},"title":"guixu_pioneer"},` +
		`"rift":{"crystals":90,"earned":300,"runs":5}}`

	save, err := ParseSave(v16)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 4, save.Hero.Realm)
	assert.Equal(t, 1, save.Hero.Keys[BreakKeys[4]], "pre-R2 save that already cleared gx_warden receives guixu_core")
	assert.Equal(t, "guixu_pioneer", save.Hero.Title)
	assert.Equal(t, 15000, save.Sect.Res.Stone)

	// 写回 schema 17 后再次读出，即使之后消耗了归墟星核或已突破炼虚，也不会重复补发。
	encoded, err := save.Encode()
	require.NoError(t, err)
	save.Hero.Realm = 5
	delete(save.Hero.Keys, BreakKeys[4])
	encodedMax, err := save.Encode()
	require.NoError(t, err)

	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, 1, reloaded.Hero.Keys[BreakKeys[4]])

	reloadedMax, err := ParseSave(encodedMax)
	require.NoError(t, err)
	assert.Equal(t, 5, reloadedMax.Hero.Realm)
	assert.Zero(t, reloadedMax.Hero.Keys[BreakKeys[4]])
}

// schema 17 的存档升级到 schema 18 零数据丢失，Round 3 新字段（奇经八脉、天地灵潮奇遇、天劫记录、仙盟藏宝库周限兑）
// 读写无损，且秘境带回宗门材料按天劫等级平滑加成（0 劫不变）。
func TestSaveSchema17To18MigrationAndTribulationLoot(t *testing.T) {
	v17 := `{"schema":17,` +
		`"sect":{"version":1,"buildings":{"hall":6},"res":{"stone":22000,"herb":5000,"ore":3600,"rep":900},"disciples":[],"alliance_boss":{"week":"2026-W52","attacks":2}},` +
		`"hero":{"class":"ranger","realm":5,"layer":2,"exp":45000,"essence":320,"title":"void_ascender","achieves":{"void_ascend":1700000500}},` +
		`"rift":{"crystals":120,"earned":500,"runs":9}}`

	save, err := ParseSave(v17)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 22000, save.Sect.Res.Stone)
	assert.Equal(t, 320, save.Hero.Essence)
	assert.Equal(t, "void_ascender", save.Hero.Title)
	assert.Zero(t, save.Hero.MeridianTotalLevels())
	assert.Zero(t, save.Hero.TideCount)
	assert.Zero(t, save.Rift.BestTribulation)
	assert.Empty(t, save.Sect.AllianceVaultBought("2026-W52"))

	// 写入 Round 3 字段并验证编码/重读无损。
	save.Hero.Meridians[MeridianRen] = 3
	save.Hero.Meridians[MeridianDu] = 2
	save.Hero.TideDay = "2026-12-25"
	save.Hero.TideDone = true
	save.Hero.TideCount = 4
	save.Rift.BestTribulation = 2
	save.Sect.AllianceBoss.VaultWeek = "2026-W52"
	save.Sect.AllianceBoss.VaultBought = map[string]int{"vault_essence": 2}

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, 5, reloaded.Hero.MeridianTotalLevels())
	assert.Equal(t, "2026-12-25", reloaded.Hero.TideDay)
	assert.True(t, reloaded.Hero.TideDone)
	assert.Equal(t, 4, reloaded.Hero.TideCount)
	assert.Equal(t, 2, reloaded.Rift.BestTribulation)
	assert.Equal(t, map[string]int{"vault_essence": 2}, reloaded.Sect.AllianceVaultBought("2026-W52"))

	// 高于当前版本的 schema 必须被拒绝。
	_, err = ParseSave(fmt.Sprintf(`{"schema":%d,"sect":{"res":{"stone":10}}}`, SaveSchema+1))
	assert.ErrorIs(t, err, ErrNewerSave)

	// 秘境带回材料：0 劫与历史公式完全一致，1..3 劫每级 +20%。
	baseRun := &doufa.Run{Floor: 2, Cleared: 7, Tribulation: 0}
	baseLoot := RiftLootOf(baseRun)
	assert.Equal(t, Cost{Stone: 12*7 + 150, Herb: 5*7 + 50, Ore: 3*7 + 60}, baseLoot)
	trib2Run := &doufa.Run{Floor: 2, Cleared: 7, Tribulation: 2}
	trib2Loot := RiftLootOf(trib2Run)
	assert.Equal(t, Cost{
		Stone: baseLoot.Stone * 140 / 100,
		Herb:  baseLoot.Herb * 140 / 100,
		Ore:   baseLoot.Ore * 140 / 100,
	}, trib2Loot)
}

// schema 18 的存档升级到 schema 19 零数据丢失，已有灵兽自动回填万灵图鉴，Round 4 新字段（万灵图鉴、战斗配装方案、
// 护山大阵）编码与重读无损。
func TestSaveSchema18To19Migration(t *testing.T) {
	v18 := `{"schema":18,` +
		`"sect":{"version":1,"buildings":{"hall":5,"array":4},"res":{"stone":18000,"herb":4200,"ore":2800,"rep":700},"disciples":[]},` +
		`"hero":{"class":"warrior","realm":4,"layer":6,"exp":16000,"essence":240,"meridians":{"ren":2},"tide_count":3,` +
		`"beasts":[{"id":1,"kind":"baihu","stage":1,"level":15,"aptitude":3},{"id":2,"kind":"hu","stage":0,"level":5,"aptitude":4}],` +
		`"achieves":{"meridian_open":1700000800},"title":"meridian_initiate"},` +
		`"rift":{"crystals":80,"earned":400,"runs":6,"best_tribulation":2}}`

	save, err := ParseSave(v18)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 18000, save.Sect.Res.Stone)
	assert.Equal(t, 240, save.Hero.Essence)
	assert.Equal(t, 2, save.Hero.MeridianTotalLevels())
	assert.Equal(t, 3, save.Hero.TideCount)
	assert.Equal(t, 2, save.Rift.BestTribulation)
	assert.Equal(t, "meridian_initiate", save.Hero.Title)

	// 已有灵兽在 normalize() 时自动回填万灵图鉴，新字段默认为空。
	assert.Equal(t, 2, save.Hero.BeastDex[BeastTiger])
	assert.Equal(t, 1, save.Hero.BeastDex[BeastFox])
	assert.Zero(t, save.Hero.SavedBuildPresetCount())
	assert.Nil(t, save.Sect.GrandArray)

	// 写入 Round 4 新字段并验证编码/重读无损。
	save.Hero.BeastDex[BeastDeer] = 3
	save.Hero.BuildPresets = []*BuildPreset{
		{Name: "剑阵爆发", Equip: map[string]int{EquipWeaponCharm: 1}, Weapons: []string{"flying_sword"}, Skill: "blades", Beast: 1},
	}
	save.Sect.GrandArray = &GrandArray{Level: 2, Element: 3, SwitchAt: 1700003600}

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, 3, reloaded.Hero.BeastDex[BeastDeer])
	assert.Equal(t, 2, reloaded.Hero.BeastDex[BeastTiger])
	assert.Equal(t, 1, reloaded.Hero.SavedBuildPresetCount())
	require.NotNil(t, reloaded.Hero.BuildPresets[0])
	assert.Equal(t, "剑阵爆发", reloaded.Hero.BuildPresets[0].Name)
	require.NotNil(t, reloaded.Sect.GrandArray)
	assert.Equal(t, 2, reloaded.Sect.GrandArray.Level)
	assert.Equal(t, 3, reloaded.Sect.GrandArray.Element)
	assert.Equal(t, int64(1700003600), reloaded.Sect.GrandArray.SwitchAt)
}

// schema 19 的存档升级到 schema 20 零数据丢失，Round 5 新字段（星渊无尽塔、本命法器灵纹附魔、洞府灵脉聚宝盆、
// 三大地域奇遇节点）编码与重读无损。
func TestSaveSchema19To20Migration(t *testing.T) {
	v19 := `{"schema":19,` +
		`"sect":{"version":1,"buildings":{"hall":6,"array":5},"res":{"stone":24000,"herb":6000,"ore":4500,"rep":1100},` +
		`"disciples":[],"grand_array":{"level":3,"element":2,"switch_at":1700003600}},` +
		`"hero":{"class":"ranger","realm":5,"layer":3,"exp":28000,"essence":360,"cave":{"quiet":2,"spring":2,"forge":2},` +
		`"gear_bag":[{"id":1,"slot":"weapon_charm","quality":4,"element":0,"realm":5,"enhance":5,"base":{"stat":"damage","val":18}}],` +
		`"equip":{"weapon_charm":1},"achieves":{"grand_array":1700004000},"title":"array_grandmaster"},` +
		`"rift":{"crystals":140,"earned":700,"runs":10,"best_tribulation":3}}`

	save, err := ParseSave(v19)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 24000, save.Sect.Res.Stone)
	assert.Equal(t, 3, save.Sect.GrandArray.Level)
	assert.Equal(t, 360, save.Hero.Essence)
	assert.Equal(t, "array_grandmaster", save.Hero.Title)
	assert.True(t, save.Hero.BasinUnlocked())
	assert.Zero(t, save.Hero.BasinAt)
	assert.Nil(t, save.Hero.Tower)
	assert.False(t, save.Hero.HasEnchantedGear())

	// 写入 Round 5 新字段并验证编码/重读无损。
	save.Hero.BasinAt = 1700005000
	save.Hero.Tower = &StarTower{Week: "2026-W52", Floor: 12, BestFloor: 16, BestWeek: "2026-W51", TotalClear: 28}
	save.Hero.GearBag[0].Enchant = GearEnchants[0].Key
	save.Hero.Nodes["cx_legacy"] = &NodeRecord{Clears: 1, Last: 1700005100}

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, int64(1700005000), reloaded.Hero.BasinAt)
	require.NotNil(t, reloaded.Hero.Tower)
	assert.Equal(t, 16, reloaded.Hero.TowerBestFloor())
	assert.Equal(t, 12, reloaded.Hero.TowerWeekFloor("2026-W52"))
	assert.True(t, reloaded.Hero.HasEnchantedGear())
	assert.Equal(t, 1, reloaded.Hero.cleared("cx_legacy"))
}

// schema 20 的存档升级到 schema 21 零数据丢失，Round 6 新字段（洞天主题、问道路引、苍穹远征与弟子佩印）
// 编码与重读无损。
func TestSaveSchema20To21Migration(t *testing.T) {
	v20 := `{"schema":20,` +
		`"sect":{"version":1,"buildings":{"hall":6,"array":5},"res":{"stone":30000,"herb":8000,"ore":6000,"rep":1500},` +
		`"disciples":[{"id":1,"name":[1,2,3],"element":0,"realm":2,"layer":3,"aptitude":3}]},` +
		`"hero":{"class":"ranger","realm":5,"layer":5,"exp":42000,"essence":480,"cave":{"quiet":3,"spring":3,"forge":3},` +
		`"basin_at":1700005000,"tower":{"week":"2026-W52","floor":15,"best_floor":18},` +
		`"achieves":{"tower_floor_15":1700006000},"title":"spire_warden"},` +
		`"rift":{"crystals":200,"earned":900,"runs":14,"best_tribulation":3}}`

	save, err := ParseSave(v20)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 30000, save.Sect.Res.Stone)
	assert.Equal(t, 480, save.Hero.Essence)
	assert.Equal(t, "spire_warden", save.Hero.Title)
	assert.Equal(t, 18, save.Hero.TowerBestFloor())
	assert.Equal(t, 1, save.Hero.UnlockedCaveThemeCount())
	assert.Nil(t, save.Hero.Road)
	assert.Nil(t, save.Sect.Expedition)
	assert.Zero(t, save.Sect.ExpeditionClears)
	require.Len(t, save.Sect.Disciples, 1)
	assert.Zero(t, save.Sect.Disciples[0].Charm)

	// 写入 Round 6 新字段并验证编码/重读无损。
	save.Hero.CaveTheme = "beiming"
	save.Hero.CaveThemes = []string{"chixia", "beiming"}
	save.Hero.Road = &DaoRoad{Month: "2026-12", Points: 560, Claimed: 0b11111, BestTier: 5}
	save.Sect.Disciples[0].Charm = 2
	save.Sect.ExpeditionClears = 3
	save.Sect.Expedition = &Expedition{
		Site:    "ember_ruin",
		Team:    []int{1},
		Stage:   2,
		Loot:    Cost{Stone: 500, Herb: 200},
		Essence: 40,
		Started: 1700007000,
	}

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, "beiming", reloaded.Hero.CaveTheme)
	assert.Equal(t, 3, reloaded.Hero.UnlockedCaveThemeCount())
	require.NotNil(t, reloaded.Hero.Road)
	assert.Equal(t, "2026-12", reloaded.Hero.Road.Month)
	assert.Equal(t, 560, reloaded.Hero.Road.Points)
	assert.Equal(t, 0b11111, reloaded.Hero.Road.Claimed)
	assert.Equal(t, 5, reloaded.Hero.RoadBestTier())
	assert.Equal(t, 2, reloaded.Sect.Disciples[0].Charm)
	assert.Equal(t, 3, reloaded.Sect.ExpeditionClears)
	require.NotNil(t, reloaded.Sect.Expedition)
	assert.Equal(t, "ember_ruin", reloaded.Sect.Expedition.Site)
	assert.Equal(t, 2, reloaded.Sect.Expedition.Stage)
}

// schema 21 的存档升级到 schema 22 零数据丢失；若在七期前已通关天外星宫(gx_throne)但尚未突破合体境，自动补发一枚天外星玉，
// Round 7 新字段(Hero.AscendedGears、合体境)读写无损。
func TestSaveSchema21To22MigrationAndStarJadeGrant(t *testing.T) {
	v21 := `{"schema":21,` +
		`"sect":{"version":1,"buildings":{"hall":8,"array":7},"res":{"stone":50000,"herb":12000,"ore":9000,"rep":2400},"disciples":[]},` +
		`"hero":{"class":"ranger","realm":5,"layer":9,"exp":120000,"essence":640,"keys":{},` +
		`"nodes":{"c5_epilogue":{"clears":1,"last":1700000000},"gx_throne":{"clears":1,"last":1700008000}},` +
		`"cave":{"quiet":12,"spring":12,"furnace":10,"forge":10,"den":6},` +
		`"achieves":{"gx_throne":1700008100},"title":"star_walker"},` +
		`"rift":{"crystals":260,"earned":1200,"runs":18,"best_tribulation":3}}`

	save, err := ParseSave(v21)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, save.Schema)
	assert.Equal(t, 50000, save.Sect.Res.Stone)
	assert.Equal(t, 5, save.Hero.Realm)
	assert.Equal(t, 1, save.Hero.Keys[BreakKeys[5]], "pre-R7 save that cleared gx_throne at realm < 6 receives star_jade")
	assert.Zero(t, save.Hero.AscendedGears)
	assert.Equal(t, "star_walker", save.Hero.Title)

	// 写入 Round 7 字段并验证编码/重读无损，且突破至合体境消耗天外星玉后不会重复补发。
	save.Hero.Realm = MaxRealm
	delete(save.Hero.Keys, BreakKeys[5])
	save.Hero.AscendedGears = 2
	save.Hero.Cave[RoomQuiet] = MaxRoomLevel

	encoded, err := save.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, SaveSchema, reloaded.Schema)
	assert.Equal(t, MaxRealm, reloaded.Hero.Realm)
	assert.Zero(t, reloaded.Hero.Keys[BreakKeys[5]])
	assert.Equal(t, 2, reloaded.Hero.AscendedGears)
	assert.Equal(t, MaxRoomLevel, reloaded.Hero.Cave[RoomQuiet])
}

func TestSaveSchema22To23ManualSnapshots(t *testing.T) {
	const v22 = `{"schema":22,"sect":{"buildings":{"hall":%d},
		"manuals":[{"id":1,"school":"spirit","level":2},{"id":2,"school":"body","level":3},{"id":3,"school":"alchemy","level":4}],
		"missions":[{"id":4,"key":"patrol","end":1800},{"id":5,"key":"herbs","end":3600}]},
		"hero":{"class":"warrior","layer":1,"beasts":[{"id":1,"kind":"lu","stage":2,"aptitude":3,"level":20}],
		"furnaces":[{"recipe":"cuiti","fire":"steady","end":3600,"array_score":6},{"recipe":"jingang","fire":"steady","end":7200}]}}`
	for _, tc := range []struct {
		name                                string
		hall, cult, chance, injury, quality int
	}{
		{"active", 4, 10, 9, 24, 8},
		{"locked", 3, 0, 0, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save, err := ParseSave(fmt.Sprintf(v22, tc.hall))
			require.NoError(t, err)
			assert.Equal(t, 23, save.Schema)
			require.Len(t, save.Hero.Beasts, 1)
			assert.Zero(t, save.Hero.Beasts[0].Awaken)

			// 在首次写回之前解锁或升级秘卷，重读时也必须保留迁移时的快照。
			save.Sect.Buildings[BuildingHall] = 4
			for _, m := range save.Sect.Manuals {
				m.Level = 5
			}
			raw, err := save.Encode()
			require.NoError(t, err)
			loaded, err := ParseSave(raw)
			require.NoError(t, err)
			assert.Equal(t, 23, loaded.Schema)
			assert.Equal(t, 10, loaded.Sect.ManualAlchemyQuality())
			require.Len(t, loaded.Sect.Missions, 2)
			for _, m := range loaded.Sect.Missions {
				assert.Equal(t, tc.cult, m.ManualCultPct)
				assert.Equal(t, tc.chance, m.ManualMissionPct)
				assert.Equal(t, tc.injury, m.ManualInjuryPct)
			}
			require.Len(t, loaded.Hero.Furnaces, 2)
			assert.Equal(t, 6, loaded.Hero.Furnaces[0].ArrayScore)
			for _, b := range loaded.Hero.Furnaces {
				assert.Equal(t, tc.quality, b.ManualQuality)
			}
		})
	}
}

// 上次返回的存档可能仍在等待入库，后续改写和编码不能改变它。
func TestEncodedSaveRemainsSnapshot(t *testing.T) {
	save := &Save{Sect: NewSect(7, 100)}
	save.Sect.Res.Stone = 123
	first, err := save.Encode()
	require.NoError(t, err)
	save.Sect.Res.Stone = 456
	second, err := save.Encode()
	require.NoError(t, err)
	original, err := ParseSave(first)
	require.NoError(t, err)
	require.NotNil(t, original.Sect)
	assert.Equal(t, 123, original.Sect.Res.Stone)
	assert.NotEqual(t, first, second)
}

// 30 种玩法都有通用收据和独立归档，早期玩法另有主角、宗门或分散的进度字段。
func TestDailySealSaveKeys(t *testing.T) {
	for _, name := range []string{
		"arena_drill", "relic_dig", "talisman_seal", "pill_refine",
		"vein_breath", "stele_cipher", "realm_compass", "garden_brew",
		"forge_temper", "star_observatory", "market_appraise", "meridian_flow",
		"spirit_graft", "heart_lamp", "beast_lure", "tribulation_ward",
		"tower_seal", "array_align", "bell_chime", "sword_stance", "four_palace",
		"yin_yang_flip", "jade_sort", "qi_slide", "pill_balance", "rune_nonogram",
		"lantern_hall", "lotus_balance", "rune_sum", "peak_sight",
	} {
		t.Run(name, func(t *testing.T) {
			alias := strings.NewReplacer("K", "K", "S", "ſ").Replace(strings.ToUpper(name))
			progress := `{"schema":23,"%s":null}`
			switch name {
			case "pill_refine", "forge_temper", "star_observatory":
				progress = `{"schema":23,"hero":{"%s":null}}`
			case "stele_cipher", "realm_compass":
				progress = `{"schema":23,"hero":{"%s_seed":null}}`
			case "garden_brew":
				progress = `{"schema":23,"sect":{"%s_day":null}}`
			case "market_appraise":
				progress = `{"schema":23,"sect":{"%s":null}}`
			}
			for _, format := range []string{
				progress,
				`{"schema":23,"%s_ARCHIVE":null}`,
				`{"schema":23,"receipts":[{"%s":null}]}`,
				`{"schema":23,"receipts":[{"%s":1e999}]}`,
				`{"schema":23,"garden_brew_archive":[{"%s":null}]}`,
			} {
				raw := fmt.Sprintf(format, alias)
				save, err := ParseSave(raw)
				assert.ErrorIs(t, err, ErrStaleState, raw)
				assert.Nil(t, save, raw)
			}
			// 转义下划线后仍是规范键名，显式 null 不能当作未写入的进度或收据。
			escaped := strings.ReplaceAll(name, "_", `\u005f`)
			for _, format := range []string{
				progress,
				`{"schema":23,"%s_archive":null}`,
				`{"schema":23,"receipts":[{"%s":null}]}`,
				`{"schema":23,"garden_brew_archive":[{"%s":null}]}`,
			} {
				raw := fmt.Sprintf(format, escaped)
				save, err := ParseSave(raw)
				assert.ErrorIs(t, err, ErrStaleState, raw)
				assert.Nil(t, save, raw)
			}
		})
	}
}

func TestDailySealEscapedAndUnrelatedKeys(t *testing.T) {
	for _, raw := range []string{
		`{"schema":23,"sect":{"mar\u212aet_apprai\u017fe":null}}`,
		`{"schema":23,"receipts":[{"\u017fpirit_graft_mac":null}]}`,
		`{"schema":23,"hero":{"ſtele_cipher_ſeed":1e999}}`,
		`{"schema":23,"receipts":[{"market_appraise":null,"marKet_appraise":null}]}`,
		`{"schema":23,"vein_breath_archive":null}`,
		`{"schema":23,"hero":{"stele_cipher_solves":2,"stele_cipher_solves":null}}`,
		`{"schema":23,"receipts":[{"arena_drill_digest":null}]}`,
		`{"schema":23,"receipts":[{"meridian_flow_events":null}]}`,
		`{"schema":23,"receipts":[{"vein_breath_mac":null}]}`,
	} {
		save, err := ParseSave(raw)
		require.ErrorIs(t, err, ErrStaleState, raw)
		assert.Nil(t, save)
	}
	save, err := ParseSave(`{"schema":23,"receipts":[{"id":"peaK_ſight","sum":"mar\u212aet_appraise","at":1}],"extra":{"tower_ſeal":null}}`)
	require.NoError(t, err)
	require.Len(t, save.Receipts, 1)
	assert.Equal(t, "peaK_ſight", save.Receipts[0].Id)
	assert.Equal(t, "marKet_appraise", save.Receipts[0].Sum)
}
