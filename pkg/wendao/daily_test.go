package wendao

import (
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 每天抽三件不重复的功课；没有主角时不抽历练，主殿不到 2 级时不抽万宝阁；同一天再换不会重抽。
func TestRollDailyPicksDistinctAvailableTasks(t *testing.T) {
	for seed := uint64(1); seed <= 50; seed++ {
		s := NewSect(seed, 0)
		s.RollDaily("2026-11-01", "2026-10-31", false)
		require.Len(t, s.Daily.Tasks, DailyTaskCount)
		seen := map[string]bool{}
		for _, task := range s.Daily.Tasks {
			assert.False(t, seen[task.Key], "duplicate task %s", task.Key)
			seen[task.Key] = true
			assert.NotEqual(t, TaskJourney, task.Key)
			assert.NotEqual(t, TaskTrade, task.Key)
		}
		before := s.Daily.Tasks
		s.RollDaily("2026-11-01", "2026-10-31", true)
		assert.Equal(t, before, s.Daily.Tasks)
	}
}

// 功课做满为止；没做完不能领，领过不能再领；三件都领了才能开宝箱，宝箱给聚气丹与一份灵药，只开一次。
func TestDailyClaimAndChest(t *testing.T) {
	s := NewSect(1, 0)
	s.RollDaily("2026-11-01", "2026-10-31", true)
	s.Daily.Tasks = []DailyTask{{Key: TaskHarvest, Need: 3}, {Key: TaskCraft, Need: 2}, {Key: TaskEvent, Need: 1}}
	s.Progress(TaskHarvest, 5)
	assert.Equal(t, 3, s.Daily.Tasks[0].Have)
	_, err := s.claimDaily(1)
	assert.ErrorIs(t, err, ErrUnavailable)

	stone := s.Res.Stone
	_, err = s.claimDaily(0)
	require.NoError(t, err)
	assert.Equal(t, stone+DailyTaskReward(1).Stone, s.Res.Stone)
	_, err = s.claimDaily(0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = s.openDailyChest()
	assert.ErrorIs(t, err, ErrUnavailable)

	s.trackDaily("craft", nil)
	s.trackDaily("craft", nil)
	s.trackDaily("event", nil)
	for i := 1; i < 3; i++ {
		_, err = s.claimDaily(i)
		require.NoError(t, err)
	}
	qi := s.Pills[PillQi]
	_, err = s.openDailyChest()
	require.NoError(t, err)
	assert.Equal(t, qi+1, s.Pills[PillQi])
	rares := 0
	for _, n := range s.Rare {
		rares += n
	}
	assert.Equal(t, 1, rares)
	assert.Equal(t, 1, s.Daily.Streak)
	_, err = s.openDailyChest()
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestDailyResetAt(t *testing.T) {
	s := NewSect(1, 0)
	assert.Zero(t, s.dailyView().ResetAt)
	s.RollDaily("2026-11-01", "2026-10-31", true)
	assert.Equal(t, time.Date(2026, 11, 2, 0, 0, 0, 0, time.Local).Unix(), s.dailyView().ResetAt)
}

func TestDailyRejectsLateRolloverBeforeRefreshingContracts(t *testing.T) {
	sv := looseSave(t)
	sv.RollSaveDaily("2027-01-01", "2026-12-31")
	sv.Sect.Daily.Streak, sv.Sect.Daily.Chest = 7, true
	_, err := sv.StartDuel(DuelBounty, "b1", 7, 1100)
	require.NoError(t, err)
	require.NotNil(t, sv.Duels.Active)
	before, err := sv.Encode()
	require.NoError(t, err)

	assert.False(t, sv.RollSaveDaily("2026-12-31", "2026-12-30"))
	sv.Sect.RollDaily("2026-12-31", "2026-12-30", true)
	sv.RollDuels("2026-12-31")
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.True(t, sv.RollSaveDaily("2027-01-01", "2026-12-31"))
	assert.Equal(t, "2027-01-01", sv.Sect.Daily.Day)
	assert.Equal(t, 7, sv.Sect.Daily.Streak)
	assert.True(t, sv.Sect.Daily.Chest)
	assert.NotNil(t, sv.Duels.Active)
}

func TestDailyBuildRequiresAnUpgradeTarget(t *testing.T) {
	for _, tc := range []struct {
		name           string
		realm          int
		building, room string
		wantBuild      bool
	}{
		{name: "maxed", realm: MaxRealm},
		{name: "current realm cap", realm: MaxRealm - 1, wantBuild: true},
		{name: "building", realm: MaxRealm, building: BuildingLibrary, wantBuild: true},
		{name: "room", realm: MaxRealm, room: RoomDen, wantBuild: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := looseSave(t)
			sv.Sect = NewSect(1, 1000)
			sv.Sect.Res = Cost{}
			sv.Hero.Realm = tc.realm
			for _, key := range BuildingOrder {
				sv.Sect.Buildings[key] = MaxBuildingLevel
			}
			for _, key := range RoomOrder {
				sv.Hero.Cave[key] = RoomCap(tc.realm)
			}
			if tc.building != "" {
				sv.Sect.Buildings[tc.building]--
			}
			if tc.room != "" {
				sv.Hero.Cave[tc.room]--
			}

			// 两个固定种子分别在初抽和换题时命中可选的升级功课，缺料不影响资格。
			sv.Sect.Rng = Rng{S: 40}
			sv.RollSaveDaily("2027-01-01", "2026-12-31")
			require.Len(t, sv.Sect.Daily.Tasks, DailyTaskCount)
			assert.Equal(t, tc.wantBuild, slices.ContainsFunc(sv.Sect.Daily.Tasks, func(task DailyTask) bool {
				return task.Key == TaskBuild
			}))
			sv.Sect.Daily.Tasks = []DailyTask{{Key: TaskHarvest, Need: 3}, {Key: TaskWater, Need: 2}, {Key: TaskCraft, Need: 2}}
			sv.Sect.Rng = Rng{S: 4}
			data, err := sv.Encode()
			require.NoError(t, err)
			loaded, err := ParseSave(data)
			require.NoError(t, err)
			require.NoError(t, loaded.Sect.rerollDaily(0))
			assert.Equal(t, tc.wantBuild, loaded.Sect.Daily.Tasks[0].Key == TaskBuild)

			if !tc.wantBuild {
				sv.Sect.Daily.Tasks[0] = DailyTask{Key: TaskBuild, Need: 1}
				sv.RollSaveDaily("2027-01-01", "2026-12-31")
				assert.NotEqual(t, TaskBuild, sv.Sect.Daily.Tasks[0].Key)
				assert.Zero(t, sv.Sect.Daily.Rerolls)
				done := DailyTask{Key: TaskBuild, Need: 1, Have: 1}
				sv.Sect.Daily.Tasks[0] = done
				sv.RollSaveDaily("2027-01-01", "2026-12-31")
				assert.Equal(t, done, sv.Sect.Daily.Tasks[0])
			}
		})
	}
}

// 连续天数：昨天开了宝箱就接着算，断一天清零；每满七天的宝箱多一颗洗髓丹。
func TestDailyStreak(t *testing.T) {
	s := NewSect(1, 0)
	for day := 1; day <= 14; day++ {
		date := time.Date(2026, 11, day, 0, 0, 0, 0, time.Local)
		s.RollDaily(date.Format(time.DateOnly), date.AddDate(0, 0, -1).Format(time.DateOnly), true)
		for i := range s.Daily.Tasks {
			s.Daily.Tasks[i].Have = s.Daily.Tasks[i].Need
			_, err := s.claimDaily(i)
			require.NoError(t, err)
		}
		_, err := s.openDailyChest()
		require.NoError(t, err)
		assert.Equal(t, day, s.Daily.Streak)
		assert.Equal(t, day/7, s.Pills[PillMarrow], "day %d", day)
	}

	s.RollDaily("2026-11-16", "2026-11-15", true)
	assert.Equal(t, 0, s.Daily.Streak, "missed 2026-11-15")
	s.Daily.Streak = 6
	s.RollDaily("2026-11-17", "2026-11-16", true)
	assert.Equal(t, 0, s.Daily.Streak, "the chest of 2026-11-16 was never opened")
}

// 每天能换掉一件没做完的功课，换来的不和别的重复；做完了的不能换。
func TestDailyReroll(t *testing.T) {
	s := NewSect(1, 0)
	s.RollDaily("2026-11-01", "2026-10-31", true)
	s.Daily.Tasks[0].Have = s.Daily.Tasks[0].Need
	assert.ErrorIs(t, s.rerollDaily(0), ErrUnavailable)
	old := s.Daily.Tasks[1].Key
	require.NoError(t, s.rerollDaily(1))
	assert.NotEqual(t, old, s.Daily.Tasks[1].Key)
	assert.NotEqual(t, s.Daily.Tasks[0].Key, s.Daily.Tasks[1].Key)
	assert.NotEqual(t, s.Daily.Tasks[2].Key, s.Daily.Tasks[1].Key)
	assert.ErrorIs(t, s.rerollDaily(2), ErrUnavailable, "one reroll a day")
}

func TestDailyRerollSkipsSpentContracts(t *testing.T) {
	for _, board := range []struct {
		kind, key string
		seed      uint64
	}{
		{DuelBounty, TaskBounty, 6},
		{DuelTask, TaskSect, 11},
	} {
		for _, outcome := range []string{"won", "lost", "one_left"} {
			t.Run(board.kind+"/"+outcome, func(t *testing.T) {
				sv := looseSave(t)
				s := NewStorehouse(board.seed, 1000)
				sv.Sect = s
				if board.kind == DuelTask {
					require.NoError(t, sv.JoinSect("jingang", 1000))
				}
				sv.RollSaveDaily("d1", "d0")
				contracts := sv.Duels.Bounties
				if board.kind == DuelTask {
					contracts = sv.Duels.Tasks
				}
				if outcome == "one_left" {
					contracts = contracts[:len(contracts)-1]
				}
				attempts, fight := 1, duelWon
				if outcome == "lost" {
					attempts, fight = ContractTries, duelLost
				}
				for _, c := range contracts {
					for range attempts {
						_, err := sv.StartDuel(board.kind, c.Id, 1, 1100)
						require.NoError(t, err)
						_, err = sv.FinishDuel(fight, 1200)
						require.NoError(t, err)
					}
				}
				if outcome == "one_left" {
					require.NoError(t, sv.StartTravel(0, 1300))
				}
				sv.RollSaveDaily("d1", "d0")
				before := s.Daily.Rerolls
				_, err := s.Apply(Action{Type: "daily_reroll", Index: 0}, 1400)
				require.NoError(t, err)
				require.Len(t, s.Daily.Tasks, DailyTaskCount)
				tasks := s.Daily.Tasks
				if outcome == "one_left" {
					assert.Equal(t, DailyTask{Key: board.key, Need: 1}, tasks[0])
				} else {
					assert.NotEqual(t, board.key, tasks[0].Key)
				}
				assert.Equal(t, before+1, s.Daily.Rerolls)
				assert.NotEqual(t, tasks[0].Key, tasks[1].Key)
				assert.NotEqual(t, tasks[0].Key, tasks[2].Key)
				assert.NotEqual(t, tasks[1].Key, tasks[2].Key)

				// 同一种子在次日重新抽取，应能换到新榜上的功课。
				s.Rng = Rng{S: board.seed}
				sv.RollSaveDaily("d2", "d1")
				_, err = s.Apply(Action{Type: "daily_reroll", Index: 0}, 1500)
				require.NoError(t, err)
				assert.Equal(t, board.key, s.Daily.Tasks[0].Key)
			})
		}
	}
}

func TestDailyContractAvailability(t *testing.T) {
	for _, fill := range []bool{false, true} {
		sv := looseSave(t)
		sv.Sect = NewStorehouse(11, 1000)
		require.NoError(t, sv.JoinSect("jingang", 1000))
		sv.RollDuels("d1")
		sv.Duels.Bounties = []*Contract{nil, {Tries: 1, Region: 1}}
		sv.Duels.Tasks = []*Contract{{Done: true, Tries: 1}, {Tries: 0}}
		if fill {
			sv.Sect.Daily = Daily{Day: "d1", Tasks: []DailyTask{{Key: TaskWater, Need: 2}, {Key: TaskAbyss, Need: 1}}}
		}
		sv.RollSaveDaily("d1", "d0")
		data, err := sv.Encode()
		require.NoError(t, err)
		loaded, err := ParseSave(data)
		require.NoError(t, err)
		s := loaded.Sect
		require.Len(t, s.Daily.Tasks, DailyTaskCount)
		assert.Equal(t, 1, s.View(1400).Daily.RerollsLeft)
		keys := []string{s.Daily.Tasks[0].Key, s.Daily.Tasks[1].Key, s.Daily.Tasks[2].Key}
		_, err = s.Apply(Action{Type: "daily_reroll", Index: 0}, 1400)
		require.NoError(t, err)
		keys = append(keys, s.Daily.Tasks[0].Key)
		assert.ElementsMatch(t, []string{TaskWater, TaskJourney, TaskAbyss, TaskTravel}, keys)
	}
}

func TestDailyRerollNoCandidates(t *testing.T) {
	sv := &Save{Sect: NewStorehouse(6, 1000)}
	s := sv.Sect
	// 没有主角的储物处只有浇灌与秘境可做，残留的宗门功课没有替代项。
	s.Daily = Daily{Day: "d1", Tasks: []DailyTask{
		{Key: TaskWater, Need: 2, Have: 1}, {Key: TaskAbyss, Need: 1}, {Key: TaskSect, Need: 1},
	}}
	sv.RollSaveDaily("d1", "d0")
	require.Equal(t, []DailyTask{{Key: TaskWater, Need: 2, Have: 1}, {Key: TaskAbyss, Need: 1}}, s.Daily.Tasks)
	before := s.Daily
	before.Tasks = slices.Clone(before.Tasks)
	assert.Zero(t, s.View(1000).Daily.RerollsLeft)
	_, err := s.Apply(Action{Type: "daily_reroll", Index: 0}, 1000)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, s.Daily)
}

// 悬赏、宗门任务与走满一小时的游历记进每日功课；宗门任务只有宗门弟子才抽得到。
func TestWorldActivitiesCountForDailyTasks(t *testing.T) {
	sv := looseSave(t)
	sv.RollSaveDaily("d1", "d0")
	isSect := func(spec DailyTaskSpec) bool { return spec.Key == TaskSect }
	assert.False(t, slices.ContainsFunc(sv.Sect.dailyPool(true, nil), isSect), "a loose cultivator has no sect tasks")
	sv.Sect.Daily.Tasks = []DailyTask{{Key: TaskBounty, Need: 1}, {Key: TaskTravel, Need: 1}, {Key: TaskSect, Need: 1}}

	bounty := sv.Duels.Bounties[0]
	bounty.Region = 0
	_, err := sv.StartDuel(DuelBounty, bounty.Id, 5, 100)
	require.NoError(t, err)
	_, err = sv.FinishDuel(duelLost, 200)
	require.NoError(t, err)
	assert.Zero(t, sv.Sect.Daily.Tasks[0].Have, "a lost bounty does not count")
	_, err = sv.StartDuel(DuelBounty, bounty.Id, 6, 300)
	require.NoError(t, err)
	_, err = sv.FinishDuel(duelWon, 400)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Sect.Daily.Tasks[0].Have)

	require.NoError(t, sv.StartTravel(0, 1000))
	_, err = sv.FinishTravel(sv.Hero.Travel.Token, 1000+DailyTravelSeconds-1)
	require.NoError(t, err)
	assert.Zero(t, sv.Sect.Daily.Tasks[1].Have, "a trip cut short does not count")
	require.NoError(t, sv.StartTravel(0, 5000))
	_, err = sv.FinishTravel(sv.Hero.Travel.Token, 5000+DailyTravelSeconds)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Sect.Daily.Tasks[1].Have)

	require.NoError(t, sv.JoinSect("jingang", 9000))
	sv.RollSaveDaily("d1", "d0")
	assert.True(t, slices.ContainsFunc(sv.Sect.dailyPool(true, nil), isSect), "a disciple can draw sect tasks")
	task := sv.Duels.Tasks[0]
	task.Region = 0
	_, err = sv.StartDuel(DuelTask, task.Id, 8, 9100)
	require.NoError(t, err)
	_, err = sv.FinishDuel(duelWon, 9200)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Sect.Daily.Tasks[2].Have)
}

func TestDailyClaimAllClaimsReadyTasksAtomically(t *testing.T) {
	sv := looseSave(t)
	sv.RollSaveDaily("d1", "d0")
	require.Len(t, sv.Sect.Daily.Tasks, DailyTaskCount)
	// Nothing completed yet.
	_, err := sv.Sect.Apply(Action{Type: "daily_claim_all"}, 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// Mark two tasks complete and leave one incomplete.
	sv.Sect.Daily.Tasks[0].Have = sv.Sect.Daily.Tasks[0].Need
	sv.Sect.Daily.Tasks[2].Have = sv.Sect.Daily.Tasks[2].Need
	stoneBefore := sv.Sect.Res.Stone
	evs, err := sv.Sect.Apply(Action{Type: "daily_claim_all"}, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, countEvs(evs, "daily"))
	assert.True(t, sv.Sect.Daily.Tasks[0].Claimed)
	assert.False(t, sv.Sect.Daily.Tasks[1].Claimed)
	assert.True(t, sv.Sect.Daily.Tasks[2].Claimed)
	assert.Equal(t, stoneBefore+2*DailyTaskReward(sv.Sect.Buildings[BuildingHall]).Stone, sv.Sect.Res.Stone)

	// Calling again with no more completed tasks fails cleanly.
	_, err = sv.Sect.Apply(Action{Type: "daily_claim_all"}, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}
