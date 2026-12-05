package model

import (
	"context"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoRankSyncAndOrdering(t *testing.T) {
	truncateTables(t)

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

	realmRank, riftRank, arenaRank, err := GetWendaoMyRanks(102)
	require.NoError(t, err)
	assert.Equal(t, 2, realmRank)
	assert.Equal(t, 1, riftRank)
	assert.Zero(t, arenaRank)

	// Lazy backfill rebuilds a user's missing WendaoRank row from GameSave.
	require.NoError(t, DB.Where("user_id = ?", 101).Delete(&WendaoRank{}).Error)
	require.NoError(t, SyncWendaoRankForUser(101))
	r, _, _, err := GetWendaoMyRanks(101)
	require.NoError(t, err)
	assert.Equal(t, 3, r)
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
