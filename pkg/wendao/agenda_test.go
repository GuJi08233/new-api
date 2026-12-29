package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func todoKeys(todos []Todo) []string {
	keys := make([]string, 0, len(todos))
	for _, todo := range todos {
		keys = append(keys, todo.Key)
	}
	return keys
}

// clearChapters 把前 chapters 章的节点都记成走过。
func clearChapters(h *Hero, chapters int) {
	for i := range JourneyNodes {
		if n := &JourneyNodes[i]; n.Chapter < chapters {
			h.Nodes[n.Id] = &NodeRecord{Clears: 1}
		}
	}
}

// 主目标沿着主线走：先走下一个没走过的节点，本章走完了修到圆满、带机缘突破，五章走完登问心阶，登顶为止。
func TestAgendaGoalFollowsTheJourney(t *testing.T) {
	empty, err := ParseSave("")
	require.NoError(t, err)
	assert.Equal(t, Goal{Key: "create", Part: PartJourney}, empty.Agenda(0, "d1").Goal)

	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	assert.Equal(t, Goal{Key: "node", Part: PartJourney, Tab: "map", S: "c1_oath"}, save.Agenda(0, "d1").Goal)
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	assert.Equal(t, "c1_backhill", save.Agenda(0, "d1").Goal.S)

	clearChapters(h, 1)
	h.Layer, h.Exp = 4, 0
	assert.Equal(t, Goal{Key: "cultivate", Part: PartJourney, N: 0, M: 4}, save.Agenda(0, "d1").Goal)
	h.Layer, h.Exp = MaxLayer, ExpNeed(0, MaxLayer)
	assert.Equal(t, Goal{Key: "break", Part: PartJourney, S: BreakKeys[0], N: 1}, save.Agenda(0, "d1").Goal)

	h.Realm, h.Layer, h.Exp = 1, 1, 0
	first := save.Agenda(0, "d1").Goal
	assert.Equal(t, "node", first.Key)
	assert.Equal(t, 1, first.N, "the next chapter opens after the breakthrough")

	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	assert.Equal(t, Goal{Key: "battle", Part: PartJourney, S: "c1_backhill"}, save.Agenda(0, "d1").Goal)
	heroAct(t, save, HeroAction{Type: "flee"})

	h.Realm = MaxRealm
	clearChapters(h, Chapters)
	h.Steps = 3
	assert.Equal(t, Goal{Key: "steps", Part: PartJourney, Tab: "steps", N: 4}, save.Agenda(0, "d1").Goal)
	h.Steps = MaxSteps
	assert.Equal(t, Goal{Key: "summit", Part: PartJourney, Tab: "steps"}, save.Agenda(0, "d1").Goal)
}

// 待办按急迫程度排：奇遇、出炉、回山的派遣、熟了的灵田在前，空着的丹炉与田地在后；件数照实算，做不了的(没钱、冷却、
// 正在打仗)不提。
func TestAgendaTodosListWhatCanBeDoneNow(t *testing.T) {
	const now = int64(100000)
	save := newHeroSave(t, dungeon.ClassMage)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 5000, Herb: 5000, Ore: 5000}
	s.RollDaily("d1", "d0", true)
	assert.Equal(t, []string{"garden_empty"}, todoKeys(save.Agenda(now, "d1").Todos), "a fresh sect only has empty plots")

	s.Event = &Event{Key: "vein", At: now}
	s.Missions = []*Mission{{Id: 1, Key: "patrol", End: now - 1}, {Id: 2, Key: "patrol", End: now + 60}}
	s.Garden.Plots[0] = &Plot{Crop: "qingcao", Planted: now - 7200, Ripe: now - 1}
	s.Garden.Plots[1] = &Plot{Crop: "qingcao", Planted: now, Ripe: now + 3600}
	s.Daily.Tasks[0].Have = s.Daily.Tasks[0].Need
	s.Disciples[0].Layer, s.Disciples[0].Exp = MaxLayer, ExpNeed(0, MaxLayer)
	s.Pills[PillQi] = 1
	h.Cave = map[string]int{RoomFurnace: 5, RoomDen: 1}
	h.Furnaces = []*Brew{
		{Recipe: ElixirTemper, Fire: "mid", Start: now - 3600, End: now - 1},
		{Recipe: ElixirTemper, Fire: "mid", Start: now - 1800, End: now + 1800},
	}
	h.Beasts = []*Beast{{Id: 1, Kind: "lu", Level: 1, Bond: 10}}
	h.Layer, h.Exp = MaxLayer, ExpNeed(0, MaxLayer)
	h.Keys[BreakKeys[0]] = 1

	agenda := save.Agenda(now, "d1")
	assert.Equal(t, []string{"event", "furnace_done", "missions", "garden", "hero_break", "daily", "furnace_stoke",
		"disciple_break", "beast_play"}, todoKeys(agenda.Todos))
	assert.Equal(t, Todo{Key: "furnace_done", Part: PartJourney, Tab: "cave", View: "furnace", N: 1}, agenda.Todos[1])
	assert.Equal(t, 1, agenda.Todos[2].N, "only the team that is back counts")
	assert.Equal(t, 1, agenda.Todos[3].N, "only the ripe plot counts")
	assert.NotContains(t, todoKeys(agenda.Todos), "qi", "no pill at the bottleneck")
	assert.NotContains(t, todoKeys(agenda.Todos), "lure", "the den is full")

	h.Layer, h.Exp = 5, 0
	h.Furnaces = h.Furnaces[1:]
	h.Furnaces[0].Stoked = true
	h.Beasts[0].Played = "d1"
	s.Event, s.Missions = nil, nil
	s.Garden.Plots[0] = &Plot{}
	agenda = save.Agenda(now, "d1")
	assert.Equal(t, []string{"daily", "qi", "disciple_break", "furnace_idle", "garden_empty"}, todoKeys(agenda.Todos))

	s.Res = Cost{}
	h.QiReady = now + 60
	assert.Equal(t, []string{"daily", "disciple_break"}, todoKeys(save.Agenda(now, "d1").Todos),
		"nothing to brew or plant without resources, and the pill is cooling down")

	s.Res = Cost{Stone: 5000, Herb: 5000}
	h.Furnaces = nil
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	assert.Equal(t, []string{"daily", "disciple_break", "garden_empty"}, todoKeys(save.Agenda(now, "d1").Todos),
		"the journey waits until the battle is over")
}

// 入门指引按存档里已经做到的事打勾：创建主角、打赢一场、升级建筑、派遣、种灵田、突破筑基、走完一轮秘境。
func TestGuideFollowsProgress(t *testing.T) {
	done := func(save *Save) []string {
		keys := []string{}
		for _, step := range save.Agenda(0, "d1").Guide {
			if step.Done {
				keys = append(keys, step.Key)
			}
		}
		return keys
	}
	save, err := ParseSave("")
	require.NoError(t, err)
	save.Sect = NewSect(1, 0)
	assert.Len(t, save.Agenda(0, "d1").Guide, 7)
	assert.Empty(t, done(save), "a new sect has done nothing yet")

	save = newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	assert.Equal(t, []string{"hero"}, done(save))
	h.Stats.Wins = 1
	s.Buildings[BuildingField] = 2
	require.NoError(t, s.dispatch("patrol", []int{s.Disciples[0].Id}, 0))
	s.Garden.Plots[0].Crop = Crops[0].Key
	h.Realm = 1
	save.Rift.Runs = 1
	assert.Equal(t, []string{"hero", "win", "build", "dispatch", "garden", "break", "abyss"}, done(save))
}

// 进行中的世界活动优先于主线目标；满额游历引导领取，契约中的玩家不会被催着接另一张。
func TestAgendaTracksIdleAndWorldActivities(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect = NewStorehouse(1, 0)
	h := save.Hero
	h.Realm = 2
	clearChapters(h, 3)
	save.Duels = &DuelBook{Day: "d1", Rng: 12345,
		Bounties: []*Contract{{Id: "b1", Kind: DuelBounty, Region: 2, Tier: 1, Tries: 1}},
		Tasks:    []*Contract{{Id: "t1", Kind: DuelTask, Region: 2, Tier: 1, Tries: 1}}}
	require.NoError(t, save.StartTravel(2, 0))
	agenda := save.Agenda(OfflineCap, "d1")
	assert.Equal(t, Goal{Key: "travel", Part: PartWorld, Region: 2}, agenda.Goal)
	assert.Contains(t, agenda.Todos, Todo{Key: "travel_ready", Part: PartWorld, View: "travel", N: 1, Region: 2})
	assert.NotContains(t, todoKeys(agenda.Todos), "bounties")
	assert.NotContains(t, todoKeys(agenda.Todos), "sect_tasks")
	assert.NotContains(t, todoKeys(agenda.Todos), "trial")
	_, err := save.FinishTravel(h.Travel.Token, OfflineCap)
	require.NoError(t, err)
	require.NoError(t, save.StartMeditation(2, OfflineCap))
	agenda = save.Agenda(OfflineCap, "d1")
	assert.Equal(t, Goal{Key: "meditation", Part: PartWorld, Region: 2}, agenda.Goal)
	assert.NotContains(t, todoKeys(agenda.Todos), "bounties")
	require.NoError(t, save.LeaveMeditation(h.Meditation.Token, OfflineCap))
	_, err = save.StartDuel(DuelBounty, "b1", 7, OfflineCap)
	require.NoError(t, err)
	agenda = save.Agenda(OfflineCap, "d1")
	assert.Equal(t, Goal{Key: "duel", Part: PartWorld, Region: 2}, agenda.Goal)
	assert.NotContains(t, todoKeys(agenda.Todos), "bounties")
	require.NoError(t, save.GiveUpDuel())
	h.Path = &Path{Sect: "tianjian"}
	_, err = save.StartDuel(DuelTask, "t1", 7, OfflineCap)
	require.NoError(t, err)
	assert.Equal(t, Goal{Key: "duel", Part: PartSect, Tab: "overview"}, save.Agenda(OfflineCap, "d1").Goal)
}

// 待办只计未完成、次数未用尽且地域已开放的契约，给第一张可接悬赏的地图定位。
func TestAgendaOnlyOffersAvailableContracts(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	save.Sect = NewStorehouse(1, 0)
	save.Hero.Realm = 1
	save.Hero.Path = &Path{Sect: "taixu"}
	save.Duels = &DuelBook{Day: "d1", Bounties: []*Contract{
		{Id: "done", Kind: DuelBounty, Tier: 1, Done: true, Tries: 1}, {Id: "spent", Kind: DuelBounty, Tier: 1, Tries: 0},
		{Id: "locked", Kind: DuelBounty, Tier: 1, Region: 2, Tries: 1},
		{Id: "wrongBoard", Kind: DuelTask, Tier: 1, Tries: 1}, {Id: "badTier", Kind: DuelBounty, Tier: 0, Tries: 1},
		{Id: "ready1", Kind: DuelBounty, Tier: 2, Region: 1, Tries: 1}, {Id: "ready2", Kind: DuelBounty, Tier: 1, Region: 0, Tries: 2},
	}, Tasks: []*Contract{{Id: "task1", Kind: DuelTask, Tier: 1, Tries: 1}, {Id: "task2", Kind: DuelTask, Tier: 1, Done: true, Tries: 1}}}
	agenda := save.Agenda(0, "d1")
	assert.Contains(t, agenda.Todos, Todo{Key: "bounties", Part: PartWorld, View: "bounties", Region: 1, N: 2})
	assert.Contains(t, agenda.Todos, Todo{Key: "sect_tasks", Part: PartSect, Tab: "overview", N: 1})
	save.Hero.Path = nil
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "sect_tasks", "a loose cultivator cannot take sect tasks")
}

// 宗门弟子在历练斗法中仍能读取待办；隐藏暂时不能处理的历练事务不应使俸禄提示解引用空主角。
func TestAgendaKeepsTheDiscipleStipendDuringBattle(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect = NewStorehouse(1, 0)
	save.Hero.Path = &Path{Sect: "tianjian"}
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	agenda := save.Agenda(0, "d1")
	assert.Equal(t, "battle", agenda.Goal.Key)
	assert.Contains(t, agenda.Todos, Todo{Key: "stipend", Part: PartSect, N: 1})
	assert.NotContains(t, todoKeys(agenda.Todos), "bounties")
}

// 散修达到金丹且灵石够开宗时出现开宗立派待办；入宗门、已开宗、境界或灵石不够、以及战斗中均不提示。
func TestAgendaCanFoundTodoForReadyLooseCultivator(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect = NewStorehouse(1, 0)
	h := save.Hero
	h.Realm = FoundRealm - 1
	save.Sect.Res.Stone = FoundCost
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "can_found", "realm too low")

	h.Realm = FoundRealm
	save.Sect.Res.Stone = FoundCost - 1
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "can_found", "stone too low")

	save.Sect.Res.Stone = FoundCost
	assert.Contains(t, save.Agenda(0, "d1").Todos, Todo{Key: "can_found", Part: PartSect, Tab: "overview", N: 1})

	h.Path = &Path{Sect: "tianjian"}
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "can_found", "sect disciples must leave first")
	h.Path = nil

	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "can_found", "hidden during battle")
	heroAct(t, save, HeroAction{Type: "flee"})

	_, err := save.FoundSect(0)
	require.NoError(t, err)
	assert.NotContains(t, todoKeys(save.Agenda(0, "d1").Todos), "can_found", "already founded")
}

// A2 自由择路：无角色无宗门不生成掌门任务；散修与门派弟子均不含强制 path 步骤，切换身份或离宗冷却不重置已完成步骤；
// 已开宗掌门保留七步经营指引。
func TestGuideByIdentityStates(t *testing.T) {
	guideKeys := func(steps []GuideStep) []string {
		keys := make([]string, 0, len(steps))
		for _, step := range steps {
			keys = append(keys, step.Key)
		}
		return keys
	}
	doneKeys := func(steps []GuideStep) []string {
		keys := []string{}
		for _, step := range steps {
			if step.Done {
				keys = append(keys, step.Key)
			}
		}
		return keys
	}

	t.Run("no hero and no sect never emits master tasks or path", func(t *testing.T) {
		empty, err := ParseSave("")
		require.NoError(t, err)
		guide := empty.Agenda(0, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "break", "abyss"}, guideKeys(guide))
		assert.Empty(t, doneKeys(guide))
		assert.NotContains(t, guideKeys(guide), "path")
		assert.NotContains(t, guideKeys(guide), "build")
		assert.NotContains(t, guideKeys(guide), "dispatch")
		assert.NotContains(t, guideKeys(guide), "garden")
	})

	t.Run("loose cultivator completes guide without joining any sect", func(t *testing.T) {
		save := newHeroSave(t, dungeon.ClassRanger)
		save.Sect = NewStorehouse(1, 0)
		assert.Equal(t, "loose", save.Identity())
		guide := save.Agenda(0, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "break", "abyss"}, guideKeys(guide))
		assert.Equal(t, []string{"hero"}, doneKeys(guide))

		save.Hero.Stats.Wins = 1
		save.Hero.Realm = 1
		save.Rift.Runs = 1
		guide = save.Agenda(0, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "break", "abyss"}, doneKeys(guide))
	})

	t.Run("disciple shares milestone guide and leaving sect keeps progress", func(t *testing.T) {
		save := newHeroSave(t, dungeon.ClassMage)
		save.Sect = NewStorehouse(1, 0)
		save.Hero.Path = &Path{Sect: "taixu", Joined: 100}
		save.Hero.Stats.Wins = 2
		save.Hero.Realm = 1
		assert.Equal(t, "disciple", save.Identity())
		guide := save.Agenda(200, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "break", "abyss"}, guideKeys(guide))
		assert.Equal(t, []string{"hero", "win", "break"}, doneKeys(guide))

		// 退出宗门进入冷却后，已完成的步骤不应重置。
		save.Hero.Path = &Path{Left: 200}
		assert.Equal(t, "loose", save.Identity())
		guideAfterLeave := save.Agenda(300, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "break", "abyss"}, guideKeys(guideAfterLeave))
		assert.Equal(t, []string{"hero", "win", "break"}, doneKeys(guideAfterLeave))
	})

	t.Run("founded sect master retains seven-step management guide", func(t *testing.T) {
		save, err := ParseSave("")
		require.NoError(t, err)
		save.Sect = NewSect(1, 0)
		// 既有旧档未创角但已开宗，保留原有宗门指引。
		guide := save.Agenda(0, "d1").Guide
		assert.Equal(t, []string{"hero", "win", "build", "dispatch", "garden", "break", "abyss"}, guideKeys(guide))
		assert.Empty(t, doneKeys(guide))
	})
}

func TestNewbieTrackFromCreationToSect(t *testing.T) {
	save := &Save{}
	keys := []string{"create_hero", "first_battle", "cave_awakening", "craft_or_brew", "enter_sect"}
	check := func(step int, part, view string) {
		t.Helper()
		before, err := save.Encode()
		require.NoError(t, err)
		agenda := save.Agenda(0, "d1")
		after, err := save.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
		assert.NotContains(t, after, "newbie_track")
		track := agenda.NewbieTrack
		require.NotNil(t, track)
		assert.False(t, track.Completed)
		assert.Equal(t, step, track.Step)
		assert.Equal(t, 5, track.Total)
		assert.Equal(t, step-1, track.DoneCount)
		assert.Equal(t, keys[step-1], track.CurrentKey)
		assert.Equal(t, part, track.TargetPart)
		assert.Equal(t, view, track.TargetView)
		require.Len(t, track.Steps, len(keys))
		for i, key := range keys {
			assert.Equal(t, NewbieStep{Key: key, Done: i < step-1}, track.Steps[i])
		}
		payload, err := common.Marshal(agenda)
		require.NoError(t, err)
		assert.Contains(t, string(payload), `"newbie_track":{`)
		data, err := common.Marshal(track)
		require.NoError(t, err)
		assert.Less(t, len(data), 500)
	}

	check(1, "journey", "create")
	save, err := ParseSave("")
	require.NoError(t, err)
	save.Sect = NewStorehouse(1, 0)
	heroAct(t, save, HeroAction{Type: "create", Class: dungeon.ClassWarrior})
	check(2, "journey", "map")
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	winHeroBattle(t, save, 0)
	check(3, "cave", "rooms")
	heroAct(t, save, HeroAction{Type: "shake_spirit_tree"})
	check(4, "cave", "rooms")
	save.Sect.Res = Cost{Stone: 260, Herb: 260, Ore: 40}
	heroAct(t, save, HeroAction{Type: "room", Item: RoomFurnace})
	check(4, "cave", "furnace")
	heroAct(t, save, HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady})
	check(5, "sect", "overview")
	require.NoError(t, save.JoinSect("tianjian", 1))
	agenda := save.Agenda(1, "d1")
	require.NotNil(t, agenda.NewbieTrack)
	assert.True(t, agenda.NewbieTrack.Completed)
	assert.Equal(t, 5, agenda.NewbieTrack.DoneCount)
	assert.Empty(t, agenda.NewbieTrack.CurrentKey)
	assert.Empty(t, agenda.NewbieTrack.TargetPart)
	assert.Zero(t, save.Rift.Runs)
	payload, err := common.Marshal(agenda)
	require.NoError(t, err)
	assert.NotContains(t, string(payload), "newbie_track", "完成后不增加响应体积")
}

func TestNewbieTrackAlternatePaths(t *testing.T) {
	for _, tc := range []struct {
		name string
		hero Hero
	}{
		{"炼成丹药", Hero{Mastery: map[string]int{ElixirGuard: 1}}},
		{"服丹", Hero{QiReady: 1}},
		{"淬体", Hero{Tempered: 2}},
		{"本命法器", Hero{GearBag: []*Gear{{Id: 1}}}},
		{"祭炼", Hero{Refine: map[string]int{"relic": 1}}},
		{"开脉", Hero{Meridians: map[string]int{MeridianRen: 1}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save, err := ParseSave("")
			require.NoError(t, err)
			save.Hero = &tc.hero
			save.Hero.Stats.Wins = 1
			save.Hero.Cave = map[string]int{RoomQuiet: 1}
			save.Sect = NewStorehouse(1, 0)
			save.Sect.Daily.Tasks = []DailyTask{{Key: TaskJourney, Have: 1, Need: 2}}
			track := save.Agenda(0, "d1").NewbieTrack
			require.NotNil(t, track)
			assert.Equal(t, "enter_sect", track.CurrentKey)
			save.Sect.Daily.Tasks[0].Have++
			assert.True(t, save.Agenda(0, "d1").NewbieTrack.Completed, "散修做完功课即可，无需领取")
		})
	}
}

func TestNewbieTrackCountsOutOfOrderAndVeteranProgress(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	require.NotEmpty(t, save.Sect.Disciples)
	track := save.Agenda(0, "d1").NewbieTrack
	require.NotNil(t, track)
	assert.Equal(t, 2, track.Step)
	assert.Equal(t, 2, track.DoneCount)
	assert.True(t, track.Steps[4].Done)
	save.Hero.Stats.Wins = 100
	save.Hero.Cave = map[string]int{RoomForge: 1}
	save.Hero.Refine = map[string]int{save.Hero.Relics[0]: 0}
	track = save.Agenda(0, "d1").NewbieTrack
	assert.Equal(t, 4, track.Step)
	assert.Equal(t, "forge", track.TargetView)
	save.Hero.GearBag = []*Gear{{Id: 1}}
	save.Hero.Realm = MaxRealm
	assert.Zero(t, save.Rift.Runs)
	assert.True(t, save.Agenda(0, "d1").NewbieTrack.Completed)
	save.Sect.Disciples = nil
	assert.Equal(t, "enter_sect", save.Agenda(0, "d1").NewbieTrack.CurrentKey)
}
