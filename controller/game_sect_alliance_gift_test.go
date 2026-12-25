package controller

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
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
	giftAlliancePath = "/api/game/wendao/sect/alliance"
	giftSendPath     = giftAlliancePath + "/gift/send"
	giftClaimPath    = giftAlliancePath + "/gift/claim"
	giftDay          = "2027-01-05"
)

func giftRequest(id string) map[string]any {
	return map[string]any{"expected_day": giftDay, "request_id": id}
}

func newGiftAlliance(t *testing.T) (*gameTestEnv, *gamePlayer, *gamePlayer, int) {
	t.Helper()
	env, leader, member := newSectAlliancePair(t)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2027, 1, 4, 19, 1, 0, 0, time.FixedZone("UTC-5", -5*3600)) }
	t.Cleanup(func() { wendaoNow = previous })
	created := leader.ok(http.MethodPost, giftAlliancePath+"/create", map[string]any{"name": "灵礼盟"})
	id := int(created["alliance"].(map[string]any)["id"].(float64))
	member.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
	return env, leader, member, id
}

func TestSectAllianceGiftPreservesAllianceAndMemberColumns(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).Updates(map[string]any{
		"level": 3, "notice": "赠礼不改盟务", "funds": 12345, "boss_hp": 456, "boss_max_hp": 987,
		"boss_level": 4, "boss_kills": 3, "boss_stage_mask": 1, "boss_log": `{"strokes":3}`,
		"boss_stages": `{"2027-W01":{"attackers":2,"mask":1}}`, "bounty_state": `{"progress":[1,2,1]}`,
		"banquet_state": `{"day":"2027-01-05","count":2}`, "wish_state": `{"day":"2027-01-05","wishes":[]}`,
		"astrolabe_week": "2027-W01", "astrolabe_points": 13, "updated_at": 123456,
	}).Error)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("alliance_id = ?", id).Updates(map[string]any{
		"contribution": 31, "week_damage": 101, "week_attacks": 2, "week_stage_mask": 1, "week_personal_mask": 1,
		"attack_day": giftDay, "pending_stone": 122, "pending_rep": 13, "pending_pills": 3,
	}).Error)
	var before model.SectAlliance
	var members []model.SectAllianceMember
	require.NoError(t, env.db.First(&before, id).Error)
	require.NoError(t, env.db.Where("alliance_id = ?", id).Order("user_id").Find(&members).Error)
	require.Len(t, members, 2)
	require.Equal(t, leader.user.Id, members[0].UserId)
	members[0].Contribution += 2
	for _, step := range []struct {
		player    *gamePlayer
		path      string
		remaining float64
	}{{leader, giftSendPath, 1}, {member, giftClaimPath, 0}} {
		data := step.player.ok(http.MethodPost, step.path, giftRequest("once"))
		assert.Equal(t, step.remaining, data["gift"].(map[string]any)["remaining"])
		var after model.SectAlliance
		var afterMembers []model.SectAllianceMember
		require.NoError(t, env.db.First(&after, id).Error)
		require.NoError(t, env.db.Where("alliance_id = ?", id).Order("user_id").Find(&afterMembers).Error)
		assert.NotEqual(t, before.GiftState, after.GiftState)
		before.GiftState = after.GiftState
		assert.Equal(t, before, after, step.path)
		assert.Equal(t, members, afterMembers, step.path)
	}
}

func TestSectAllianceGiftRewardsReplayAndIsolation(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	before := make(map[int]*wendao.Save)
	for _, player := range []*gamePlayer{leader, member} {
		_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				save.Sect.Res = wendao.Cost{}
				save.Rift.Crystals, save.Rift.Earned, save.Rift.Runs = 11, 44, 3
				save.AbyssLoot = wendao.LootDay{Day: giftDay, Runs: 3}
				return nil
			})
		})
		require.NoError(t, err)
		before[player.user.Id], err = loadWendaoSave(player.user.Id)
		require.NoError(t, err)
	}
	request := giftRequest("send")
	sent := leader.ok(http.MethodPost, giftSendPath, request)
	assert.Equal(t, float64(id), sent["alliance_id"])
	assert.Equal(t, 2.0, sent["member_contribution"])
	assert.Empty(t, sent["events"])
	assert.NotContains(t, sent, "members")
	own := sent["gift"].(map[string]any)
	assert.Equal(t, true, own["sent"])
	assert.Equal(t, false, own["claimable"])
	assert.Equal(t, giftDay, own["day"])
	sentRow := wendaoSaveRow(t, leader)
	leader.fails(http.MethodPost, giftClaimPath, giftRequest("self"))
	leader.fails(http.MethodPost, giftSendPath, giftRequest("again"))
	assert.Equal(t, true, leader.ok(http.MethodPost, giftSendPath, request)["replayed"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), leader.fails(http.MethodPost, giftClaimPath, request))
	page := member.ok(http.MethodGet, giftAlliancePath, nil)
	assert.NotContains(t, page["alliance"], "gift_state")
	gift := page["gift"].(map[string]any)
	assert.Equal(t, true, gift["claimable"])
	assert.Equal(t, []any{float64(leader.user.Id)}, gift["recent"])
	claim := giftRequest("claim")
	got := member.ok(http.MethodPost, giftClaimPath, claim)
	assert.Equal(t, 1.0, got["gift"].(map[string]any)["claimed"])
	assert.Len(t, got["events"], 2)
	assert.Zero(t, got["member_contribution"])
	claimedRow := wendaoSaveRow(t, member)
	replay := member.ok(http.MethodPost, giftClaimPath, claim)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	member.fails(http.MethodPost, giftClaimPath, giftRequest("empty"))
	assert.Equal(t, claimedRow, wendaoSaveRow(t, member))
	assert.Equal(t, sentRow, wendaoSaveRow(t, leader))
	for _, player := range []*gamePlayer{leader, member} {
		old := before[player.user.Id]
		got, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		want := wendao.Cost{}
		if player == member {
			want = wendao.Cost{Stone: 20, Herb: 5}
		}
		assert.Equal(t, want, got.Sect.Res)
		assert.Equal(t, old.Sect.Last, got.Sect.Last)
		assert.Equal(t, old.Rift, got.Rift)
		assert.Equal(t, old.AbyssLoot, got.AbyssLoot)
		assert.Equal(t, old.RiftHistory, got.RiftHistory)
		assert.Zero(t, player.balance())
	}
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestSectAllianceGiftCrossAllianceLimitAndUTC(t *testing.T) {
	env, leader, member, _ := newGiftAlliance(t)
	send, claim := giftRequest("send"), giftRequest("one")
	leader.ok(http.MethodPost, giftSendPath, send)
	member.ok(http.MethodPost, giftSendPath, send)
	member.ok(http.MethodPost, giftClaimPath, claim)
	_, err := model.UpdateGameSave(member.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			// 正常插入满一轮通用收据，验证个人灵礼收据仍能识别重试。
			for i := range wendao.ReceiptKeep {
				if err := save.Admit(fmt.Sprintf("other-%d", i), "other", wendaoNow().Unix()); err != nil {
					return err
				}
			}
			return nil
		})
	})
	require.NoError(t, err)
	evicted, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	require.Nil(t, evicted.Receipt("send"))
	require.Nil(t, evicted.Receipt("one"))
	member.ok(http.MethodPost, giftAlliancePath+"/leave", nil)
	member.fails(http.MethodPost, giftSendPath, send)
	member.fails(http.MethodPost, giftClaimPath, claim)
	leader.ok(http.MethodPost, giftClaimPath, claim)
	page := member.ok(http.MethodPost, giftAlliancePath+"/create", map[string]any{"name": "第二盟"})
	id := page["alliance"].(map[string]any)["id"]
	view := page["gift"].(map[string]any)
	assert.Equal(t, true, view["sent"])
	assert.Equal(t, 1.0, view["claimed"])
	for i := range 3 {
		player := env.player(0, fmt.Sprintf("192.0.2.%d", 10+i))
		foundTestSect(t, player)
		player.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
		player.ok(http.MethodPost, giftSendPath, send)
	}
	before := wendaoSaveRow(t, member)
	member.fails(http.MethodPost, giftSendPath, giftRequest("switch"))
	assert.Equal(t, true, member.ok(http.MethodPost, giftSendPath, send)["replayed"])
	assert.Equal(t, true, member.ok(http.MethodPost, giftClaimPath, claim)["replayed"])
	member.fails(http.MethodPost, giftClaimPath, send)
	assert.Equal(t, before, wendaoSaveRow(t, member))
	member.ok(http.MethodPost, giftClaimPath, giftRequest("two"))
	third := member.ok(http.MethodPost, giftClaimPath, giftRequest("three"))["gift"].(map[string]any)
	assert.Equal(t, 3.0, third["claimed"])
	assert.Equal(t, 1.0, third["remaining"])
	assert.Equal(t, false, third["claimable"])
	member.fails(http.MethodPost, giftClaimPath, giftRequest("four"))

	wendaoNow = func() time.Time { return time.Date(2027, 1, 6, 0, 0, 0, 0, time.UTC) }
	fresh := member.ok(http.MethodGet, giftAlliancePath, nil)["gift"].(map[string]any)
	assert.Equal(t, "2027-01-06", fresh["day"])
	assert.Equal(t, false, fresh["sent"])
	assert.Zero(t, fresh["remaining"])
	assert.Zero(t, fresh["claimed"])
	assert.Empty(t, fresh["recent"])
	// 刚跨日时收据仍在 24 小时窗口内，重试返回今日空池，不重新入账。
	replay := member.ok(http.MethodPost, giftClaimPath, giftRequest("three"))
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, fresh, replay["gift"])
	for _, path := range []string{giftSendPath, giftClaimPath} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), member.fails(http.MethodPost, path, giftRequest("old")))
	}
	// 通用收据过期后，昨日编号连同昨日日期必须被拒，今日新操作可正常使用该编号。
	wendaoNow = func() time.Time { return time.Date(2027, 1, 6, 0, 1, 0, 0, time.UTC) }
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), member.fails(http.MethodPost, giftSendPath, send))
	member.ok(http.MethodPost, giftSendPath, map[string]any{"expected_day": "2027-01-06", "request_id": "send"})
}

func TestSectAllianceGiftRollbackAndFullStockRetry(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	for _, path := range []string{giftSendPath, giftClaimPath} {
		for _, bad := range []map[string]any{giftRequest(" "), giftRequest(strings.Repeat("a", 65)), {"request_id": "dayless"}, {"expected_day": giftDay}} {
			leader.fails(http.MethodPost, path, bad)
		}
	}
	send, claim := giftRequest("retry-send"), giftRequest("retry-claim")
	before := wendaoSaveRow(t, leader)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", leader.user.Id).Update("contribution", int64(common.MaxQuota-2)).Error)
	leader.fails(http.MethodPost, giftSendPath, send)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", leader.user.Id).Update("contribution", 0).Error)
	const callback = "gift-save-failure"
	failSave := func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok {
			tx.AddError(errors.New("save unavailable"))
		}
	}
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, failSave))
	assert.Equal(t, "save unavailable", leader.fails(http.MethodPost, giftSendPath, send))
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	assert.Equal(t, before, wendaoSaveRow(t, leader))
	alliance, self, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, alliance)
	assert.Empty(t, alliance.GiftState)
	assert.Zero(t, self.Contribution)
	assert.Equal(t, false, leader.ok(http.MethodPost, giftSendPath, send)["replayed"])

	editSect(t, member, func(s *wendao.Sect) { s.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt} })
	before = wendaoSaveRow(t, member)
	member.fails(http.MethodPost, giftClaimPath, claim)
	assert.Equal(t, before, wendaoSaveRow(t, member))
	editSect(t, member, func(s *wendao.Sect) { s.Res.Stone-- })
	before = wendaoSaveRow(t, member)
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, failSave))
	assert.Equal(t, "save unavailable", member.fails(http.MethodPost, giftClaimPath, claim))
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	assert.Equal(t, before, wendaoSaveRow(t, member))
	require.NoError(t, env.db.First(alliance, id).Error)
	assert.Equal(t, []int{leader.user.Id}, wendao.ReadAllianceGift(alliance.GiftState, giftDay).Pending)

	// 操作只读本人存档及单行仙盟和成员记录，返回时不依赖成员列表。
	var reads []int
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		switch tx.Statement.Table {
		case "game_saves":
			reads = append(reads, tx.Statement.Dest.(*model.GameSave).UserId)
		case "sect_alliances", "sect_alliance_members":
			if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); !inTx || tx.RowsAffected > 1 {
				tx.AddError(errors.New("unexpected alliance list query"))
			}
		}
	}))
	got := member.ok(http.MethodPost, giftClaimPath, claim)
	require.NoError(t, env.db.Callback().Query().Remove(callback))
	assert.Equal(t, []int{member.user.Id}, reads)
	assert.Equal(t, false, got["replayed"])
	assert.Equal(t, true, got["gift"].(map[string]any)["stock_full"])
	saved, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt}, saved.Sect.Res)
	assert.Equal(t, true, member.ok(http.MethodPost, giftClaimPath, claim)["replayed"])
}

type giftPost struct {
	player *gamePlayer
	id     string
}

func concurrentGiftPosts(t *testing.T, env *gameTestEnv, path string, posts ...giftPost) []map[string]any {
	t.Helper()
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(2)
	// 文件型 SQLite 为两条连接分别设置等待时间，其他数据库使用自己的行锁。
	if env.db.Dialector.Name() == "sqlite" {
		first, err := db.Conn(t.Context())
		require.NoError(t, err)
		second, err := db.Conn(t.Context())
		require.NoError(t, err)
		_, err = first.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
		require.NoError(t, err)
		_, err = second.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
		require.NoError(t, err)
		require.NoError(t, first.Close())
		require.NoError(t, second.Close())
	}
	recorders := make([]*httptest.ResponseRecorder, len(posts))
	start := make(chan struct{})
	var batch sync.WaitGroup
	for i, post := range posts {
		batch.Go(func() {
			<-start
			recorders[i] = post.player.send(http.MethodPost, path, giftRequest(post.id))
		})
	}
	close(start)
	batch.Wait()
	responses := make([]map[string]any, len(posts))
	for i, rec := range recorders {
		require.NotNil(t, rec)
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &responses[i]))
	}
	return responses
}

func TestSectAllianceGiftConcurrentLastGift(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	other := env.player(0, "192.0.2.88")
	foundTestSect(t, other)
	other.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
	leader.ok(http.MethodPost, giftSendPath, giftRequest("send"))
	for _, p := range []*gamePlayer{member, other} {
		editSect(t, p, func(s *wendao.Sect) { s.Res = wendao.Cost{} })
	}
	responses := concurrentGiftPosts(t, env, giftClaimPath,
		giftPost{member, "race"}, giftPost{other, "race"},
		giftPost{member, "race"}, giftPost{other, "race"})
	var accepted, replayed, rejected int
	for _, response := range responses {
		if response["success"] != true {
			rejected++
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), response["message"])
		} else if response["data"].(map[string]any)["replayed"] == true {
			replayed++
		} else {
			accepted++
		}
	}
	assert.Equal(t, 1, accepted)
	assert.Equal(t, 1, replayed)
	assert.Equal(t, 2, rejected)
	a, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	b, err := loadWendaoSave(other.user.Id)
	require.NoError(t, err)
	assert.ElementsMatch(t, []wendao.Cost{{Stone: 20, Herb: 5}, {}}, []wendao.Cost{a.Sect.Res, b.Sect.Res})
	assert.Zero(t, leader.ok(http.MethodGet, giftAlliancePath, nil)["gift"].(map[string]any)["remaining"])
}

func TestSectAllianceGiftConcurrentDailyLimits(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	other := env.player(0, "192.0.2.77")
	foundTestSect(t, other)
	other.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
	editSect(t, member, func(s *wendao.Sect) {
		s.Res = wendao.Cost{}
		s.AllianceGift = &wendao.AllianceGiftRecord{Day: giftDay, ClaimIDs: []string{"first", "second"}}
	})
	// 不同盟员的并发投赠不能互相覆盖。同一人换请求号也只能成功一次。
	sends := concurrentGiftPosts(t, env, giftSendPath,
		giftPost{leader, "send-a"}, giftPost{leader, "send-b"}, giftPost{other, "send-c"})
	assert.ElementsMatch(t, []any{true, false}, []any{sends[0]["success"], sends[1]["success"]})
	require.Equal(t, true, sends[2]["success"])
	alliance, sender, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, sender)
	assert.Equal(t, int64(2), sender.Contribution)
	assert.ElementsMatch(t, []int{leader.user.Id, other.user.Id}, wendao.ReadAllianceGift(alliance.GiftState, giftDay).Pending)
	// 匣中仍有两份，瓶颈仅是最后一个个人名额。
	claims := concurrentGiftPosts(t, env, giftClaimPath, giftPost{member, "a"}, giftPost{member, "b"})
	assert.ElementsMatch(t, []any{true, false}, []any{claims[0]["success"], claims[1]["success"]})
	saved, err := loadWendaoSave(member.user.Id)
	require.NoError(t, err)
	require.Len(t, saved.Sect.AllianceGift.ClaimIDs, 3)
	assert.Equal(t, wendao.Cost{Stone: 20, Herb: 5}, saved.Sect.Res)
	page := member.ok(http.MethodGet, giftAlliancePath, nil)["gift"].(map[string]any)
	assert.Equal(t, 1.0, page["remaining"])
	assert.Equal(t, false, page["claimable"])
}

func TestSectAllianceGiftStaleAllianceAndClock(t *testing.T) {
	env, leader, member, oldID := newGiftAlliance(t)
	leader.ok(http.MethodPost, giftSendPath, giftRequest("old-pool"))
	member.ok(http.MethodPost, giftAlliancePath+"/leave", nil)
	page := member.ok(http.MethodPost, giftAlliancePath+"/create", map[string]any{"name": "云海盟"})
	newID := page["alliance"].(map[string]any)["id"]
	other := env.player(0, "192.0.2.99")
	foundTestSect(t, other)
	other.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": newID})
	other.ok(http.MethodPost, giftSendPath, giftRequest("new-pool"))
	before := wendaoSaveRow(t, member)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, path := range []string{giftSendPath, giftClaimPath} {
		body := giftRequest("stale")
		body["expected_alliance_id"] = oldID
		assert.Equal(t, stale, member.fails(http.MethodPost, path, body))
	}
	assert.Equal(t, before, wendaoSaveRow(t, member))
	assert.Equal(t, 1.0, member.ok(http.MethodGet, giftAlliancePath, nil)["gift"].(map[string]any)["remaining"])

	// 新盟写入下一日后时钟回拨，未操作的盟友也不能动未来的礼池。
	original := wendaoNow
	wendaoNow = func() time.Time { return original().Add(24 * time.Hour) }
	member.ok(http.MethodPost, giftSendPath, map[string]any{"expected_day": "2027-01-06", "request_id": "next", "expected_alliance_id": newID})
	wendaoNow = original
	locked := other.ok(http.MethodGet, giftAlliancePath, nil)["gift"].(map[string]any)
	assert.Equal(t, giftDay, locked["day"])
	assert.Empty(t, locked["recent"])
	assert.Equal(t, false, locked["claimable"])
	assert.Equal(t, false, locked["sendable"])
	assert.Equal(t, stale, other.fails(http.MethodPost, giftClaimPath, giftRequest("rollback")))
	// 回到昨日的旧盟，个人收据也不能倒退。
	member.ok(http.MethodPost, giftAlliancePath+"/leave", nil)
	joined := member.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": oldID})
	locked = joined["gift"].(map[string]any)
	assert.Equal(t, false, locked["claimable"])
	assert.Equal(t, false, locked["sendable"])
	for _, path := range []string{giftSendPath, giftClaimPath} {
		assert.Equal(t, stale, member.fails(http.MethodPost, path, giftRequest("rollback")))
	}
	wendaoNow = func() time.Time { return original().Add(24 * time.Hour) }
	recovered := other.ok(http.MethodPost, giftClaimPath, map[string]any{"expected_day": "2027-01-06", "request_id": "rollback"})
	assert.Equal(t, 1.0, recovered["gift"].(map[string]any)["claimed"])
}

func TestSectAllianceGiftZeroRowSaveRollsBack(t *testing.T) {
	env, leader, member, _ := newGiftAlliance(t)
	leader.ok(http.MethodPost, giftSendPath, giftRequest("send"))
	before := wendaoSaveRow(t, member)
	const callback = "gift-missing-save"
	// 模拟 UPDATE 没有匹配存档行且数据库未报错。
	require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.GameSave); ok {
			tx.Where("1 = 0")
		}
	}))
	body := giftRequest("claim")
	response := member.call(http.MethodPost, giftClaimPath, body)
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	require.Equal(t, false, response["success"])
	assert.Equal(t, before, wendaoSaveRow(t, member))
	retry := member.ok(http.MethodPost, giftClaimPath, body)
	assert.Equal(t, false, retry["replayed"])
	assert.Equal(t, 1.0, retry["gift"].(map[string]any)["claimed"])
}

func TestSectAllianceGiftSurvivesOtherAllianceActions(t *testing.T) {
	env, leader, member, id := newGiftAlliance(t)
	// 保留原始 JSON，而非仅比较本版本认识的字段。读出再序列化就会丢掉扩展字段。
	const stages = `{"2027-W01":{"attackers":0,"extension":7}}`
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).UpdateColumn("boss_stages", stages).Error)
	leader.ok(http.MethodPost, giftSendPath, giftRequest("send"))
	var before model.SectAlliance
	require.NoError(t, env.db.First(&before, id).Error)
	leader.ok(http.MethodPost, giftAlliancePath+"/notice", map[string]any{"notice": "同门互助"})
	leader.ok(http.MethodPost, giftAlliancePath+"/donate", map[string]any{"stone": 10, "request_id": "donate"})
	leader.ok(http.MethodPost, giftAlliancePath+"/wish/publish", map[string]any{"kind": "herb", "expected_day": giftDay, "request_id": "wish"})
	leader.ok(http.MethodPost, giftAlliancePath+"/astrolabe/infuse", map[string]any{"expected_day": giftDay, "expected_week": "2027-W01", "request_id": "star"})
	var raw struct {
		BossStages string
		GiftState  string
	}
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Select("boss_stages", "gift_state").Where("id = ?", id).Take(&raw).Error)
	assert.Equal(t, stages, raw.BossStages)
	assert.Equal(t, before.GiftState, raw.GiftState)
	member.ok(http.MethodPost, giftClaimPath, giftRequest("claim"))
	alliance, sender, err := model.GetSectAllianceOf(leader.user.Id)
	require.NoError(t, err)
	require.NotNil(t, alliance)
	require.NotNil(t, sender)
	assert.Equal(t, "同门互助", alliance.Notice)
	assert.Equal(t, int64(10), alliance.Funds)
	assert.Equal(t, 1, alliance.AstrolabePoints)
	assert.NotEmpty(t, alliance.WishState)
	assert.Equal(t, int64(18), sender.Contribution)
}
