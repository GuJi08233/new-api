package model

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestWendaoRankSyncAndOrdering(t *testing.T) {
	truncateTables(t)
	nowWeek := currentWendaoWeek(common.GetTimestamp())

	saveUser := func(userId int, class string, realm, layer, steps, riftBest int) {
		t.Helper()
		_, err := UpdateGameSave(userId, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(sv *wendao.Save) error {
				sv.Sect = wendao.NewStorehouse(uint64(userId+1), 100)
				hero, err := wendao.NewHero(class, 100)
				if err != nil {
					return err
				}
				hero.Realm, hero.Layer, hero.Steps = realm, layer, steps
				sv.Hero = hero
				if riftBest > 0 {
					sv.Rift.Records[class] = &doufa.Record{Runs: 1, Best: riftBest}
				}
				return nil
			})
		})
		require.NoError(t, err)
	}

	saveUser(101, dungeon.ClassWarrior, 1, 5, 0, 10)
	saveUser(102, dungeon.ClassMage, 2, 1, 4, 23)
	saveUser(103, dungeon.ClassRanger, 2, 1, 9, 7)

	realmTop, err := ListWendaoRealmTop(10)
	require.NoError(t, err)
	require.Len(t, realmTop, 3)
	assert.Equal(t, []int{103, 102, 101}, []int{realmTop[0].UserId, realmTop[1].UserId, realmTop[2].UserId})

	riftTop, err := ListWendaoRiftTop(10)
	require.NoError(t, err)
	require.Len(t, riftTop, 3)
	assert.Equal(t, []int{102, 101, 103}, []int{riftTop[0].UserId, riftTop[1].UserId, riftTop[2].UserId})
	assert.Equal(t, 23/doufa.FloorSteps, riftTop[0].RiftFloors)

	myRanks, err := GetWendaoMyRanks(102, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 2, myRanks.Realm)
	assert.Equal(t, 1, myRanks.Rift)
	assert.Zero(t, myRanks.Arena)

	// Lazy backfill rebuilds a user's missing WendaoRank row from GameSave.
	require.NoError(t, DB.Where("user_id = ?", 101).Delete(&WendaoRank{}).Error)
	require.NoError(t, SyncWendaoRankForUser(101, nowWeek))
	r101, err := GetWendaoMyRanks(101, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 3, r101.Realm)
}

func TestWendaoGearAndTribulationRankings(t *testing.T) {
	truncateTables(t)
	nowWeek := currentWendaoWeek(common.GetTimestamp())

	equipPieces := func(h *wendao.Hero, quality, element, pieces int) {
		for i := 0; i < pieces; i++ {
			id := i + 1
			slot := wendao.EquipSlots[i]
			h.GearBag = append(h.GearBag, &wendao.Gear{
				Id:      id,
				Slot:    slot,
				Quality: quality,
				Element: element,
				Realm:   h.Realm,
				Base:    wendao.GearAffix{Stat: "damage", Val: 10 + quality*5},
			})
			h.Equipped[slot] = id
		}
	}

	savePlayer := func(userId int, class string, realm, layer int, title string, quality, element, pieces int, bestTrib, riftBest, runs, earned int) {
		t.Helper()
		_, err := UpdateGameSave(userId, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(sv *wendao.Save) error {
				sv.Sect = wendao.NewStorehouse(uint64(userId+1), 100)
				hero, err := wendao.NewHero(class, 100)
				if err != nil {
					return err
				}
				hero.Realm, hero.Layer, hero.Title = realm, layer, title
				if pieces > 0 {
					equipPieces(hero, quality, element, pieces)
				}
				sv.Hero = hero
				sv.Rift.BestTribulation = bestTrib
				sv.Rift.Runs = runs
				sv.Rift.Earned = earned
				if riftBest > 0 {
					sv.Rift.Records[class] = &doufa.Record{Runs: max(runs, 1), Best: riftBest}
				}
				return nil
			})
		})
		require.NoError(t, err)
	}

	// 201: 4pc immortal metal set (highest gear), 1 tribulation / 2 floors
	savePlayer(201, dungeon.ClassRanger, 4, 5, "immortal_smith", 4, 0, 4, 1, 14, 5, 400)
	// 202: 2pc spirit fire set, 3 tribulation / 2 floors (highest tribulation)
	savePlayer(202, dungeon.ClassMage, 5, 1, "tribulation_walker", 3, 3, 2, 3, 15, 8, 900)
	// 203: no gear (excluded from gear board), 1 tribulation / 3 floors (beats 201 on floors)
	savePlayer(203, dungeon.ClassWarrior, 3, 2, "", 0, 0, 0, 1, 21, 3, 250)
	// 204: no gear, no rift activity (excluded from both gear and tribulation boards)
	savePlayer(204, dungeon.ClassWarrior, 1, 1, "", 0, 0, 0, 0, 0, 0, 0)

	gearTop, err := ListWendaoGearTop(10)
	require.NoError(t, err)
	require.Len(t, gearTop, 2)
	assert.Equal(t, []int{201, 202}, []int{gearTop[0].UserId, gearTop[1].UserId})
	assert.Equal(t, 0, gearTop[0].GearSetElement)
	assert.Equal(t, 4, gearTop[0].GearSetPieces)
	assert.Equal(t, "immortal_smith", gearTop[0].HeroTitle)
	assert.Equal(t, 3, gearTop[1].GearSetElement)
	assert.Equal(t, 2, gearTop[1].GearSetPieces)

	tribTop, err := ListWendaoTribulationTop(10)
	require.NoError(t, err)
	require.Len(t, tribTop, 3)
	assert.Equal(t, []int{202, 203, 201}, []int{tribTop[0].UserId, tribTop[1].UserId, tribTop[2].UserId})
	assert.Equal(t, 3, tribTop[0].BestTribulation)
	assert.Equal(t, 8, tribTop[0].RiftRuns)
	assert.Equal(t, 900, tribTop[0].RiftEarned)

	r201, err := GetWendaoMyRanks(201, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 1, r201.Gear)
	assert.Equal(t, 3, r201.Tribulation)

	r203, err := GetWendaoMyRanks(203, nowWeek)
	require.NoError(t, err)
	assert.Zero(t, r203.Gear)
	assert.Equal(t, 2, r203.Tribulation)

	// Lazy backfill restores newly projected fields for an existing pre-R4 row.
	require.NoError(t, DB.Model(&WendaoRank{}).Where("user_id = ?", 201).Updates(map[string]any{
		"gear_score": 0, "gear_set_pieces": 0, "hero_title": "", "best_tribulation": 0, "rift_runs": 0, "rift_earned": 0,
	}).Error)
	require.NoError(t, SyncWendaoRankForUser(201, nowWeek))
	r201After, err := GetWendaoMyRanks(201, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 1, r201After.Gear)
	assert.Equal(t, 3, r201After.Tribulation)
}

func TestWendaoTowerRankSyncOrderingAndBackfill(t *testing.T) {
	truncateTables(t)
	nowWeek := currentWendaoWeek(common.GetTimestamp())

	saveTower := func(userId int, class string, realm, layer int, title string, tower *wendao.StarTower) {
		t.Helper()
		_, err := UpdateGameSave(userId, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(sv *wendao.Save) error {
				sv.Sect = wendao.NewStorehouse(uint64(userId+1), 100)
				hero, err := wendao.NewHero(class, 100)
				if err != nil {
					return err
				}
				hero.Realm, hero.Layer, hero.Title = realm, layer, title
				hero.Tower = tower
				sv.Hero = hero
				return nil
			})
		})
		require.NoError(t, err)
	}

	// 301: best 15, this week 12, realm 4 -> rank 2
	saveTower(301, dungeon.ClassWarrior, 4, 5, "spire_warden", &wendao.StarTower{Week: nowWeek, Floor: 12, BestFloor: 15})
	// 302: best 15, this week 15, realm 3 -> rank 1 (beats 301 on week_floor)
	saveTower(302, dungeon.ClassMage, 3, 9, "spire_warden", &wendao.StarTower{Week: nowWeek, Floor: 15, BestFloor: 15})
	// 303: best 15, old week (0 this week), realm 5 -> rank 3 (ties best 15, week_floor 0)
	saveTower(303, dungeon.ClassRanger, 5, 2, "", &wendao.StarTower{Week: "2024-W01", Floor: 10, BestFloor: 15})
	// 304: best 8, this week 8, realm 5 -> rank 4
	saveTower(304, dungeon.ClassRanger, 5, 1, "", &wendao.StarTower{Week: nowWeek, Floor: 8, BestFloor: 8})
	// 305: no tower progress -> excluded
	saveTower(305, dungeon.ClassWarrior, 5, 9, "", nil)

	top, err := ListWendaoTowerTop(10, nowWeek)
	require.NoError(t, err)
	require.Len(t, top, 4)
	assert.Equal(t, []int{302, 301, 303, 304}, []int{top[0].UserId, top[1].UserId, top[2].UserId, top[3].UserId})
	assert.Equal(t, 15, top[0].TowerBestFloor)
	assert.Equal(t, 15, top[0].TowerWeekFloor)
	assert.Equal(t, nowWeek, top[0].TowerWeek)
	assert.Equal(t, 0, top[2].TowerWeekFloor, "stale tower week projects 0 for current week floor")

	r301, err := GetWendaoMyRanks(301, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 2, r301.Tower)
	r305, err := GetWendaoMyRanks(305, nowWeek)
	require.NoError(t, err)
	assert.Zero(t, r305.Tower)

	// Lazy backfill restores tower columns for a pre-R5 row with empty tower_week.
	require.NoError(t, DB.Model(&WendaoRank{}).Where("user_id = ?", 301).Updates(map[string]any{
		"tower_best_floor": 0, "tower_week_floor": 0, "tower_week": "",
	}).Error)
	require.NoError(t, SyncWendaoRankForUser(301, nowWeek))
	r301After, err := GetWendaoMyRanks(301, nowWeek)
	require.NoError(t, err)
	assert.Equal(t, 2, r301After.Tower)
}

func TestWendaoTowerRanksIgnoreStaleProjection(t *testing.T) {
	truncateTables(t)
	const week = "2026-W46"
	// 直接写入离线玩家的上周投影，绕过存档同步时的归零。
	rows := []WendaoRank{
		{UserId: 1, HeroClass: dungeon.ClassMage, TowerBestFloor: 15, TowerWeek: "2026-W45", TowerWeekFloor: 15, Realm: 4, UpdatedAt: 100},
		{UserId: 2, HeroClass: dungeon.ClassMage, TowerBestFloor: 15, TowerWeek: week, TowerWeekFloor: 3, Realm: 4, UpdatedAt: 100},
	}
	require.NoError(t, DB.Create(&rows).Error)
	top, err := ListWendaoTowerTop(20, week)
	require.NoError(t, err)
	require.Len(t, top, 2)
	assert.Equal(t, 2, top[0].UserId)
	assert.Equal(t, 3, top[0].TowerWeekFloor)
	assert.Equal(t, 1, top[1].UserId)
	assert.Zero(t, top[1].TowerWeekFloor)
	for i, id := range []int{2, 1} {
		ranks, err := GetWendaoMyRanks(id, week)
		require.NoError(t, err)
		assert.Equal(t, i+1, ranks.Tower)
	}

	var leaders []WendaoRank
	for id := 3; id <= 21; id++ {
		leaders = append(leaders, WendaoRank{UserId: id, HeroClass: dungeon.ClassMage, TowerBestFloor: 16})
	}
	require.NoError(t, DB.Create(&leaders).Error)
	top, err = ListWendaoTowerTop(20, week)
	require.NoError(t, err)
	require.Len(t, top, 20)
	assert.Equal(t, 2, top[19].UserId)
	for _, row := range top {
		assert.NotEqual(t, 1, row.UserId)
	}
	for i, id := range []int{2, 1} {
		ranks, err := GetWendaoMyRanks(id, week)
		require.NoError(t, err)
		assert.Equal(t, 20+i, ranks.Tower)
	}

	// 本周均为零层时，依次比较境界、更新时间与用户 ID。
	ties := []WendaoRank{
		{UserId: 22, HeroClass: dungeon.ClassMage, TowerBestFloor: 15, TowerWeek: week, Realm: 4, UpdatedAt: 100},
		{UserId: 23, HeroClass: dungeon.ClassMage, TowerBestFloor: 15, TowerWeek: week, Realm: 4, UpdatedAt: 90},
		{UserId: 24, HeroClass: dungeon.ClassMage, TowerBestFloor: 15, TowerWeek: week, Realm: 5, UpdatedAt: 110},
	}
	require.NoError(t, DB.Create(&ties).Error)
	top, err = ListWendaoTowerTop(24, week)
	require.NoError(t, err)
	require.Len(t, top, 24)
	for i, id := range []int{2, 24, 23, 1, 22} {
		assert.Equal(t, id, top[19+i].UserId)
		ranks, err := GetWendaoMyRanks(id, week)
		require.NoError(t, err)
		assert.Equal(t, 20+i, ranks.Tower, "user %d", id)
	}
}

func TestWendaoDiagnosticsRiftTTLAndListingCleanup(t *testing.T) {
	truncateTables(t)
	now := common.GetTimestamp()

	// Active 2-day-old wendao Rift session is within its 7-day TTL and must not be flagged stale;
	// an 8-day-old wendao session and a 2-day-old non-wendao session must be flagged stale.
	sessions := []GameSession{
		{UserId: 1, Game: "wendao", Status: GameSessionStatusPlaying, CreatedAt: now - 2*86400},
		{UserId: 2, Game: "wendao", Status: GameSessionStatusPlaying, CreatedAt: now - 8*86400},
		{UserId: 3, Game: "tetris", Status: GameSessionStatusPlaying, CreatedAt: now - 2*86400},
	}
	require.NoError(t, DB.Create(&sessions).Error)
	report, err := GetGameDiagnostics(context.Background())
	require.NoError(t, err)
	assert.EqualValues(t, 2, report.StaleSessions)

	// PruneGameRecords prunes old closed WendaoListings while keeping open and recent ones.
	old := now - 40*86400
	recent := now - 2*86400
	listings := []WendaoListing{
		{SellerId: 1, Goods: "pill_heal", Count: 1, Price: 100, Status: WendaoListingSold, CreatedAt: old, ExpiresAt: old + 86400, ClosedAt: old + 100},
		{SellerId: 1, Goods: "pill_heal", Count: 1, Price: 100, Status: WendaoListingCancelled, CreatedAt: old, ExpiresAt: old + 86400, ClosedAt: old + 100},
		{SellerId: 1, Goods: "pill_heal", Count: 1, Price: 100, Status: WendaoListingOpen, CreatedAt: old, ExpiresAt: now + 86400},
		{SellerId: 1, Goods: "pill_heal", Count: 1, Price: 100, Status: WendaoListingSold, CreatedAt: recent, ExpiresAt: recent + 86400, ClosedAt: recent + 100},
	}
	require.NoError(t, DB.Create(&listings).Error)
	res, err := PruneGameRecords(context.Background(), time.Unix(now-30*86400, 0))
	require.NoError(t, err)
	assert.Equal(t, 2, res.Listings)
	var remaining int64
	require.NoError(t, DB.Model(&WendaoListing{}).Count(&remaining).Error)
	assert.EqualValues(t, 2, remaining)
}

func TestArenaAttackerPreLockAndAllianceDuplicateName(t *testing.T) {
	truncateTables(t)
	_, err := SetSectArenaDefense(202, "[1]", 100)
	require.NoError(t, err)
	battle, err := RecordSectArenaBattle(9001, 201, 202, true, 3)
	require.NoError(t, err)
	assert.Positive(t, battle.AttackerDelta)
	attacker, err := GetSectArena(201)
	require.NoError(t, err)
	require.NotNil(t, attacker)
	assert.Equal(t, 1, attacker.Wins)

	boss := SectAllianceBoss{Hp: func(int, int) int64 { return 100 }}
	_, err = CreateSectAlliance(301, "青霄盟", "2026-W49", boss,
		func(data string) (string, SectAllianceCarry, error) { return data, SectAllianceCarry{}, nil })
	require.NoError(t, err)
	_, err = CreateSectAlliance(302, "青霄盟", "2026-W49", boss,
		func(data string) (string, SectAllianceCarry, error) { return data, SectAllianceCarry{}, nil })
	assert.ErrorIs(t, err, ErrSectAllianceName)
}

func TestWendaoRankDaoCardBackfill(t *testing.T) {
	truncateTables(t)
	const userID = 484
	week := currentWendaoWeek(common.GetTimestamp())
	saveWendaoTowerFloor(t, userID, week, 7)
	// 模拟本周已有成绩、道牒新增列尚未补齐的旧行。
	require.NoError(t, DB.Model(&WendaoRank{UserId: userID}).UpdateColumns(map[string]any{
		"spirit_tree_level": 0, "updated_at": int64(123),
	}).Error)
	require.NoError(t, SyncWendaoRankForUser(userID, week))
	var row WendaoRank
	require.NoError(t, DB.First(&row, userID).Error)
	assert.Equal(t, 1, row.SpiritTreeLevel)
	assert.Equal(t, 7, row.TowerWeekFloor)
	assert.Equal(t, int64(123), row.UpdatedAt)
}

func TestWendaoRankBackfillPreservesConcurrentScores(t *testing.T) {
	truncateTables(t)
	week := currentWendaoWeek(common.GetTimestamp())
	for _, scenario := range []string{"missing", "previous week"} {
		t.Run(scenario, func(t *testing.T) {
			const userID = 481
			saveScore := func(realm, best, floor int) error {
				_, err := UpdateGameSave(userID, wendao.SaveKey, func(data string) (string, error) {
					return wendao.UpdateSave(data, func(sv *wendao.Save) error {
						hero, err := wendao.NewHero(dungeon.ClassMage, 100)
						if err != nil {
							return err
						}
						hero.Realm = realm
						hero.Tower = &wendao.StarTower{Week: week, Floor: floor, BestFloor: floor}
						sv.Hero = hero
						sv.Rift.Records[hero.Class] = &doufa.Record{Best: best}
						return nil
					})
				})
				return err
			}
			require.NoError(t, saveScore(1, 7, 2))
			if scenario == "missing" {
				require.NoError(t, DB.Delete(&WendaoRank{UserId: userID}).Error)
			} else {
				require.NoError(t, DB.Model(&WendaoRank{UserId: userID}).UpdateColumn("tower_week", "2024-W01").Error)
			}

			// 懒补建刚读到旧存档时，插入一次正常写档，精确复现读旧写新的交错。
			written := false
			const hook = "test:concurrent_wendao_save"
			require.NoError(t, DB.Callback().Query().After("gorm:query").Register(hook, func(tx *gorm.DB) {
				if written || tx.Statement.Schema == nil || tx.Statement.Schema.Name != "GameSave" {
					return
				}
				written = true
				tx.AddError(saveScore(4, 31, 9))
			}))
			t.Cleanup(func() { require.NoError(t, DB.Callback().Query().Remove(hook)) })
			require.NoError(t, SyncWendaoRankForUser(userID, week))
			require.True(t, written)
			var row WendaoRank
			require.NoError(t, DB.First(&row, userID).Error)
			assert.Equal(t, 4, row.Realm)
			assert.Equal(t, 31, row.RiftScore)
			assert.Equal(t, week, row.TowerWeek)
			assert.Equal(t, 9, row.TowerWeekFloor)
		})
	}
}

func saveWendaoTowerFloor(t *testing.T, userID int, week string, floor int) {
	t.Helper()
	hero, err := wendao.NewHero(dungeon.ClassMage, 100)
	require.NoError(t, err)
	hero.Tower = &wendao.StarTower{Week: week, Floor: floor, BestFloor: floor}
	_, err = UpdateGameSave(userID, wendao.SaveKey, func(string) (string, error) {
		return (&wendao.Save{Hero: hero}).Encode()
	})
	require.NoError(t, err)
}

func TestWendaoRankBackfillAcrossWeek(t *testing.T) {
	truncateTables(t)
	synctest.Test(t, func(t *testing.T) {
		const userID = 482
		oldWeek := currentWendaoWeek(common.GetTimestamp())
		rollover := wendao.WeekEnd(GameCenterDay(time.Now()))
		newWeek := currentWendaoWeek(rollover)
		saveWendaoTowerFloor(t, userID, oldWeek, 2)
		require.NoError(t, DB.Model(&WendaoRank{UserId: userID}).UpdateColumn("tower_week", "").Error)

		// 锁外读档后将虚拟时钟推进到下周一，正常写档先于旧请求拿到存档锁。
		written := false
		const hook = "test:wendao_week_rollover"
		require.NoError(t, DB.Callback().Query().After("gorm:query").Register(hook, func(tx *gorm.DB) {
			if written || tx.Statement.Schema == nil || tx.Statement.Schema.Name != "GameSave" {
				return
			}
			written = true
			time.Sleep(time.Until(time.Unix(rollover, 0)))
			saveWendaoTowerFloor(t, userID, newWeek, 9)
			time.Sleep(time.Second) // 让补写时间与新成绩的达成时间不同。
		}))
		t.Cleanup(func() { require.NoError(t, DB.Callback().Query().Remove(hook)) })

		require.NoError(t, SyncWendaoRankForUser(userID, oldWeek))
		require.True(t, written)
		var row WendaoRank
		require.NoError(t, DB.First(&row, userID).Error)
		assert.Equal(t, newWeek, row.TowerWeek)
		assert.Equal(t, 9, row.TowerWeekFloor)
		assert.Equal(t, rollover, row.UpdatedAt)
	})
}

func TestWendaoExpiredWeekDoesNotFillMissingRow(t *testing.T) {
	truncateTables(t)
	const userID = 483
	now := time.Now()
	week := currentWendaoWeek(now.Unix())
	oldWeek := currentWendaoWeek(now.AddDate(0, 0, -7).Unix())
	saveWendaoTowerFloor(t, userID, week, 9)
	require.NoError(t, DB.Delete(&WendaoRank{UserId: userID}).Error)

	require.NoError(t, SyncWendaoRankForUser(userID, oldWeek))
	var count int64
	require.NoError(t, DB.Model(&WendaoRank{}).Where("user_id = ?", userID).Count(&count).Error)
	assert.Zero(t, count)

	require.NoError(t, SyncWendaoRankForUser(userID, week))
	var row WendaoRank
	require.NoError(t, DB.First(&row, userID).Error)
	assert.Equal(t, week, row.TowerWeek)
	assert.Equal(t, 9, row.TowerWeekFloor)
}
