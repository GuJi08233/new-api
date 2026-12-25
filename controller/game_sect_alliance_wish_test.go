package controller

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const (
	wishAlliancePath = "/api/game/wendao/sect/alliance"
	wishPublishPath  = wishAlliancePath + "/wish/publish"
	wishBoostPath    = wishAlliancePath + "/wish/boost"
	wishClaimPath    = wishAlliancePath + "/wish/claim"
	wishDay          = "2027-01-05"
)

func newWishAlliance(t *testing.T) (*gameTestEnv, *gamePlayer, *gamePlayer, any) {
	t.Helper()
	env, leader, member := newSectAlliancePair(t)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2027, 1, 4, 23, 30, 0, 0, time.FixedZone("UTC-5", -5*60*60)) }
	t.Cleanup(func() { wendaoNow = previous })
	created := leader.ok(http.MethodPost, wishAlliancePath+"/create", map[string]any{"name": "同心盟"})
	id := created["alliance"].(map[string]any)["id"]
	member.ok(http.MethodPost, wishAlliancePath+"/join", map[string]any{"id": id})
	return env, leader, member, id
}

func wishPublish(kind, id string) map[string]any {
	return map[string]any{"expected_day": wishDay, "kind": kind, "request_id": id}
}

func wishBoost(target *gamePlayer, id string) map[string]any {
	return map[string]any{"expected_day": wishDay, "target_user_id": target.user.Id, "request_id": id}
}

func TestSectAllianceWishPublishBoostClaimAndReplay(t *testing.T) {
	env, leader, member, id := newWishAlliance(t)
	third := env.player(0, "192.0.2.44")
	foundTestSect(t, third)
	third.ok(http.MethodPost, wishAlliancePath+"/join", map[string]any{"id": id})
	before := make(map[int]*wendao.Save)
	players := []*gamePlayer{leader, member, third}
	for _, player := range players {
		_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				save.Rift.Crystals, save.Rift.Earned, save.Rift.Runs = 21, 42, 2
				save.AbyssLoot = wendao.LootDay{Day: wishDay, Runs: 2}
				return nil
			})
		})
		require.NoError(t, err)
		before[player.user.Id], err = loadWendaoSave(player.user.Id)
		require.NoError(t, err)
	}

	publish := wishPublish("herb", "wish-publish")
	first := leader.ok(http.MethodPost, wishPublishPath, publish)
	assert.Equal(t, id, first["alliance_id"])
	assert.NotContains(t, first, "members")
	assert.Equal(t, wishDay, first["wish"].(map[string]any)["day"])
	assert.Equal(t, "herb", first["wish"].(map[string]any)["mine"].(map[string]any)["kind"])
	published := wendaoSaveRow(t, leader)
	assert.Equal(t, true, leader.ok(http.MethodPost, wishPublishPath, publish)["replayed"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused),
		leader.fails(http.MethodPost, wishPublishPath, wishPublish("stone", "wish-publish")))
	leader.fails(http.MethodPost, wishPublishPath, wishPublish("stone", "another"))
	leader.fails(http.MethodPost, wishBoostPath, wishBoost(leader, "self"))
	claim := map[string]any{"expected_day": wishDay, "request_id": "wish-claim"}
	boost := wishBoost(leader, "wish-boost")
	gift := member.ok(http.MethodPost, wishBoostPath, boost)
	assert.Equal(t, 10.0, gift["contribution"])
	boosted := wendaoSaveRow(t, member)
	retry := member.ok(http.MethodPost, wishBoostPath, boost)
	assert.Equal(t, true, retry["replayed"])
	assert.Empty(t, retry["events"])
	member.fails(http.MethodPost, wishBoostPath, wishBoost(leader, "again"))
	assert.Equal(t, boosted, wendaoSaveRow(t, member))
	leader.fails(http.MethodPost, wishClaimPath, claim)
	second := third.ok(http.MethodPost, wishBoostPath, boost)
	card := second["wish"].(map[string]any)["wishes"].([]any)[0].(map[string]any)
	assert.Equal(t, 2.0, card["boosts"])
	assert.Equal(t, true, card["boosted"])
	assert.NotContains(t, card, "boosters")
	assert.Equal(t, published, wendaoSaveRow(t, leader))
	ready := leader.ok(http.MethodGet, wishAlliancePath, nil)
	assert.Equal(t, true, ready["wish"].(map[string]any)["claimable"])
	assert.NotContains(t, ready["alliance"], "wish_state")
	claimed := leader.ok(http.MethodPost, wishClaimPath, claim)
	assert.Equal(t, true, claimed["wish"].(map[string]any)["claimed"])
	afterClaim := wendaoSaveRow(t, leader)
	replay := leader.ok(http.MethodPost, wishClaimPath, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	leader.fails(http.MethodPost, wishClaimPath, map[string]any{"expected_day": wishDay, "request_id": "extra"})
	assert.Equal(t, afterClaim, wendaoSaveRow(t, leader))

	for _, player := range players {
		old := before[player.user.Id]
		saved, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		_, row, err := model.GetSectAllianceOf(player.user.Id)
		require.NoError(t, err)
		require.NotNil(t, row)
		want := old.Sect.Res
		if player == leader {
			want.Herb += 60
			assert.Zero(t, row.Contribution)
		} else {
			want.Stone += 20
			want.Rep += 5
			assert.Equal(t, int64(10), row.Contribution)
		}
		assert.Equal(t, want, saved.Sect.Res)
		assert.Equal(t, old.Sect.Last, saved.Sect.Last)
		assert.Equal(t, old.Rift, saved.Rift)
		assert.Equal(t, old.AbyssLoot, saved.AbyssLoot)
		assert.Equal(t, old.RiftHistory, saved.RiftHistory)
		assert.Zero(t, player.balance())
	}
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestSectAllianceWishSwitchAndUTCRollover(t *testing.T) {
	env, leader, member, _ := newWishAlliance(t)
	publish := wishPublish("stone", "wish")
	leader.ok(http.MethodPost, wishPublishPath, publish)
	member.ok(http.MethodPost, wishPublishPath, publish)
	boost := wishBoost(leader, "first")
	member.ok(http.MethodPost, wishBoostPath, boost)
	// 模拟通用收据被其他操作挤出，仍必须按原目标、原操作核对请求。
	_, err := model.UpdateGameSave(member.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			save.Receipts = nil
			return nil
		})
	})
	require.NoError(t, err)
	member.ok(http.MethodPost, wishAlliancePath+"/leave", nil)
	old := leader.ok(http.MethodGet, wishAlliancePath, nil)["wish"].(map[string]any)
	assert.Empty(t, old["wishes"])
	assert.Equal(t, 1.0, old["mine"].(map[string]any)["boosts"])
	other := env.player(0, "192.0.2.33")
	editSect(t, other, func(s *wendao.Sect) {
		s.Buildings[wendao.BuildingHall] = 2
		s.Res = wendao.Cost{Stone: 5000, Rep: 100}
	})
	b := other.ok(http.MethodPost, wishAlliancePath+"/create", map[string]any{"name": "新盟"})
	id := b["alliance"].(map[string]any)["id"]
	other.ok(http.MethodPost, wishPublishPath, publish)
	switched := member.ok(http.MethodPost, wishAlliancePath+"/join", map[string]any{"id": id})
	wish := switched["wish"].(map[string]any)
	assert.Equal(t, true, wish["published"])
	assert.NotContains(t, wish, "mine")
	assert.Equal(t, 1.0, wish["boost_used"])
	before := wendaoSaveRow(t, member)
	member.fails(http.MethodPost, wishPublishPath, wishPublish("aura", "new-wish"))
	member.fails(http.MethodPost, wishBoostPath, wishBoost(leader, "wrong-alliance"))
	assert.Equal(t, true, member.ok(http.MethodPost, wishBoostPath, boost)["replayed"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused),
		member.fails(http.MethodPost, wishBoostPath, wishBoost(other, "first")))
	assert.Equal(t, before, wendaoSaveRow(t, member))
	member.ok(http.MethodPost, wishBoostPath, wishBoost(other, "second"))
	for i := 0; i < 2; i++ {
		target := env.player(0, fmt.Sprintf("192.0.2.%d", 40+i))
		foundTestSect(t, target)
		target.ok(http.MethodPost, wishAlliancePath+"/join", map[string]any{"id": id})
		target.ok(http.MethodPost, wishPublishPath, publish)
		if i == 0 {
			third := member.ok(http.MethodPost, wishBoostPath, wishBoost(target, "third"))
			assert.Equal(t, 3.0, third["wish"].(map[string]any)["boost_used"])
			continue
		}
		member.fails(http.MethodPost, wishBoostPath, wishBoost(target, "fourth"))
	}
	const tomorrow = "2027-01-06"
	wendaoNow = func() time.Time { return time.Date(2027, 1, 6, 0, 0, 0, 0, time.UTC) }
	fresh := member.ok(http.MethodGet, wishAlliancePath, nil)["wish"].(map[string]any)
	assert.Equal(t, tomorrow, fresh["day"])
	assert.Equal(t, false, fresh["published"])
	assert.Zero(t, fresh["boost_used"])
	assert.Empty(t, fresh["wishes"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		member.fails(http.MethodPost, wishPublishPath, wishPublish("aura", "tomorrow")))
	member.ok(http.MethodPost, wishPublishPath, map[string]any{"kind": "aura", "expected_day": tomorrow, "request_id": "tomorrow"})
	wendaoNow = func() time.Time { return time.Date(2027, 1, 5, 23, 59, 59, 0, time.UTC) }
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		other.fails(http.MethodPost, wishBoostPath, wishBoost(member, "rollback")))
}

func TestSectAllianceWishQueryFailureAndAtomicRetry(t *testing.T) {
	env, leader, member, _ := newWishAlliance(t)
	for _, bad := range []map[string]any{wishPublish("gold", "x"), wishPublish("stone", " "), wishPublish("herb", strings.Repeat("x", 65))} {
		leader.fails(http.MethodPost, wishPublishPath, bad)
	}
	leader.ok(http.MethodPost, wishPublishPath, wishPublish("herb", "wish"))
	before := wendaoSaveRow(t, member)
	request := wishBoost(leader, "retry")
	const callback = "alliance-wish-member-query"
	failure := errors.New("membership unavailable")
	require.NoError(t, env.db.Callback().Query().Before("gorm:query").Register(callback, func(tx *gorm.DB) {
		if tx.Statement.Table == "sect_alliance_members" {
			tx.AddError(failure)
		}
	}))
	assert.Equal(t, failure.Error(), member.fails(http.MethodPost, wishBoostPath, request))
	require.NoError(t, env.db.Callback().Query().Remove(callback))
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok {
			tx.AddError(errors.New("save unavailable"))
		}
	}))
	member.fails(http.MethodPost, wishBoostPath, request)
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	assert.Equal(t, before, wendaoSaveRow(t, member))
	page := member.ok(http.MethodGet, wishAlliancePath, nil)
	assert.Zero(t, page["member"].(map[string]any)["contribution"])
	assert.Zero(t, page["wish"].(map[string]any)["wishes"].([]any)[0].(map[string]any)["boosts"])

	// 只准读取本人存档，操作提交后也不能再依赖整盟查询。
	var reads []int
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		switch tx.Statement.Table {
		case "game_saves":
			row, ok := tx.Statement.Dest.(*model.GameSave)
			if !ok {
				tx.AddError(errors.New("unexpected save query"))
				return
			}
			reads = append(reads, row.UserId)
		case "sect_alliance_members":
			if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); !inTx || tx.RowsAffected > 2 {
				tx.AddError(errors.New("unexpected member list query"))
			}
		}
	}))
	retry := member.ok(http.MethodPost, wishBoostPath, request)
	require.NoError(t, env.db.Callback().Query().Remove(callback))
	assert.Equal(t, []int{member.user.Id}, reads)
	assert.Equal(t, false, retry["replayed"])
	assert.Equal(t, 10.0, retry["contribution"])
	assert.Equal(t, 1.0, retry["wish"].(map[string]any)["boost_used"])
}

func TestSectAllianceWishFullBoardPreservesState(t *testing.T) {
	env, leader, _, id := newWishAlliance(t)
	state := wendao.ReadAllianceWish("", wishDay)
	for i := 1; i <= wendao.AllianceWishMaxEntries; i++ {
		require.NoError(t, state.Publish(leader.user.Id+i, "stone"))
	}
	data, err := common.Marshal(state)
	require.NoError(t, err)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).Update("wish_state", string(data)).Error)
	before := wendaoSaveRow(t, leader)
	leader.fails(http.MethodPost, wishPublishPath, wishPublish("stone", "overflow"))
	alliance, _, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, alliance)
	assert.Equal(t, string(data), alliance.WishState)
	assert.Equal(t, before, wendaoSaveRow(t, leader))
}
