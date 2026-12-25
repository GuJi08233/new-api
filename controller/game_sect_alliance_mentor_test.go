package controller

import (
	"database/sql"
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

const allianceMentorActionPath = "/api/game/wendao/alliance/action"

func allianceMentorRequest(id, target, element int, requestID string) map[string]any {
	body := map[string]any{
		"action": "mentor_post", "expected_alliance_id": id, "expected_day": giftDay,
		"request_id": requestID, "element": element,
	}
	if target != 0 {
		body["action"], body["target_user_id"] = "mentor_learn", target
	}
	return body
}

// 使用灵礼测试的 UTC-5 跨日场景，固定存档时钟，避免服务器日期超过测试日期。
func newMentorAlliance(t *testing.T) (*gameTestEnv, *gamePlayer, *gamePlayer, int) {
	t.Helper()
	env, teacher, learner, id := newGiftAlliance(t)
	for _, p := range []*gamePlayer{teacher, learner} {
		editSect(t, p, func(s *wendao.Sect) { s.Last = wendaoNow().Unix() })
	}
	return env, teacher, learner, id
}

func TestAllianceMentorRewardsAndColumnIsolation(t *testing.T) {
	env, teacher, learner, id := newMentorAlliance(t)
	before := make(map[int]*wendao.Save)
	for _, p := range []*gamePlayer{teacher, learner} {
		p.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(data string) (string, error) {
			return wendao.UpdateSave(data, func(s *wendao.Save) error {
				s.Sect.Res = wendao.Cost{}
				s.Hero.Last = wendaoNow().Unix()
				s.Hero.Essence = 11
				s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 17, 42, 3
				s.AbyssLoot = wendao.LootDay{Day: giftDay, Runs: 2}
				return nil
			})
		})
		require.NoError(t, err)
		before[p.user.Id], err = loadWendaoSave(p.user.Id)
		require.NoError(t, err)
	}
	require.NoError(t, env.db.Model(&model.SectAlliance{}).Where("id = ?", id).UpdateColumns(map[string]any{
		"gift_state":    `{"day":"2027-01-05","pending":[9],"extension":1}`,
		"wish_state":    `{"day":"2027-01-05","wishes":[],"extra":7}`,
		"banquet_state": `{"day":"2027-01-04","count":3}`,
		"bounty_state":  `{"progress":[1,2,1]}`,
		"boss_log":      `{"strokes":3}`,
		"boss_hp":       456, "boss_max_hp": 987, "boss_kills": 5, "boss_stage_mask": 1,
		"astrolabe_points": 11, "astrolabe_week": "2027-W01", "funds": 123, "updated_at": 456,
	}).Error)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("alliance_id = ?", id).Updates(map[string]any{
		"contribution": 15, "week_damage": 77, "pending_stone": 99, "pending_pills": 3,
	}).Error)
	var alliance model.SectAlliance
	var members []model.SectAllianceMember
	require.NoError(t, env.db.First(&alliance, id).Error)
	require.NoError(t, env.db.Where("alliance_id = ?", id).Order("user_id").Find(&members).Error)
	require.Len(t, members, 2)
	post, learn := allianceMentorRequest(id, 0, 0, "publish"), allianceMentorRequest(id, teacher.user.Id, 2, "study")
	posted := teacher.ok(http.MethodPost, allianceMentorActionPath, post)
	assert.Empty(t, posted["events"])
	assert.Equal(t, true, posted["mentor"].(map[string]any)["posted"])
	assert.Equal(t, true, teacher.ok(http.MethodPost, allianceMentorActionPath, post)["replayed"])
	page := learner.ok(http.MethodGet, giftAlliancePath, nil)
	assert.NotContains(t, page["alliance"], "mentor_state")
	wall := page["mentor"].(map[string]any)
	assert.NotContains(t, fmt.Sprint(wall), "request_id")
	assert.Equal(t, giftDay, wall["day"])
	assert.Equal(t, true, wall["learnable"])
	assert.Equal(t, []any{map[string]any{"user_id": float64(teacher.user.Id), "element": 0.0, "learners": 0.0}}, wall["posts"])
	got := learner.ok(http.MethodPost, allianceMentorActionPath, learn)
	assert.NotContains(t, got, "members")
	assert.Equal(t, float64(id), got["alliance_id"])
	assert.Equal(t, 23.0, got["member_contribution"])
	assert.Len(t, got["events"], 4)
	view := got["mentor"].(map[string]any)
	assert.Equal(t, true, view["learned"])
	assert.Equal(t, false, view["learnable"])
	assert.Equal(t, 35.0, view["gain"].(map[string]any)["bonus_pct"])
	authorRow, learnerRow := wendaoSaveRow(t, teacher), wendaoSaveRow(t, learner)
	replayed := learner.ok(http.MethodPost, allianceMentorActionPath, learn)
	assert.Equal(t, true, replayed["replayed"])
	assert.Empty(t, replayed["events"])
	assert.Equal(t, view, replayed["mentor"])
	assert.Equal(t, 23.0, replayed["member_contribution"])
	own := teacher.ok(http.MethodGet, giftAlliancePath, nil)["mentor"].(map[string]any)
	assert.Equal(t, 1.0, own["total_taught"])
	assert.Equal(t, 1.0, own["taught_today"])
	assert.Equal(t, map[string]any{"stone": 27.0, "herb": 5.0}, own["feedback"])
	assert.Equal(t, authorRow, wendaoSaveRow(t, teacher))
	assert.Equal(t, learnerRow, wendaoSaveRow(t, learner))
	for _, p := range []*gamePlayer{teacher, learner} {
		s, err := loadWendaoSave(p.user.Id)
		require.NoError(t, err)
		old := before[p.user.Id]
		if p == teacher {
			assert.Equal(t, wendao.Cost{Stone: 27, Herb: 5}, s.Sect.Res)
		} else {
			assert.Equal(t, wendao.Cost{Stone: 108, Herb: 27, Ore: 16}, s.Sect.Res)
			old.Hero.Essence += 5
		}
		assert.Equal(t, old.Hero, s.Hero)
		assert.Equal(t, old.Sect.Last, s.Sect.Last)
		assert.Equal(t, old.Rift, s.Rift)
		assert.Equal(t, old.RiftHistory, s.RiftHistory)
		assert.Equal(t, old.AbyssLoot, s.AbyssLoot)
		assert.Zero(t, p.balance())
	}
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Count(&logs).Error)
	assert.Zero(t, logs)
	var after model.SectAlliance
	var afterMembers []model.SectAllianceMember
	require.NoError(t, env.db.First(&after, id).Error)
	require.NoError(t, env.db.Where("alliance_id = ?", id).Order("user_id").Find(&afterMembers).Error)
	assert.NotEmpty(t, after.MentorState)
	alliance.MentorState = after.MentorState
	members[1].Contribution = 23
	assert.Equal(t, alliance, after)
	assert.Equal(t, members, afterMembers)
	teacher.ok(http.MethodPost, giftSendPath, giftRequest("gift"))
	learner.ok(http.MethodPost, giftAlliancePath+"/astrolabe/infuse", map[string]any{"expected_day": giftDay, "expected_week": "2027-W01", "request_id": "star"})
	require.NoError(t, env.db.First(&after, id).Error)
	assert.Equal(t, alliance.MentorState, after.MentorState)
}

func TestAllianceMentorValidationAndSwitch(t *testing.T) {
	env, teacher, learner, id := newMentorAlliance(t)
	before := wendaoSaveRow(t, learner)
	for field, values := range map[string][]any{
		"element": {nil, -1, 5, 1.5, "0"}, "expected_alliance_id": {nil, 0, -1, id + 1},
		"request_id": {nil, " ", strings.Repeat("a", 65)}, "expected_day": {nil, "2027-01-04", "2027-1-5"},
		"action": {"post", "mentor_learn", "unknown"}, "target_user_id": {teacher.user.Id},
	} {
		body := allianceMentorRequest(id, 0, 0, "invalid")
		delete(body, field)
		if field != "target_user_id" {
			learner.fails(http.MethodPost, allianceMentorActionPath, body)
		}
		for _, value := range values {
			body[field] = value
			learner.fails(http.MethodPost, allianceMentorActionPath, body)
		}
	}
	learn := allianceMentorRequest(id, teacher.user.Id, 0, "learn")
	learner.fails(http.MethodPost, allianceMentorActionPath, learn)
	assert.Equal(t, before, wendaoSaveRow(t, learner))
	teacher.ok(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, 0, 4, "teacher"))
	teacher.fails(http.MethodPost, allianceMentorActionPath, learn)
	delete(learn, "element")
	learner.fails(http.MethodPost, allianceMentorActionPath, learn)
	learn["element"] = nil
	learner.fails(http.MethodPost, allianceMentorActionPath, learn)
	learn["element"] = 0
	assert.Equal(t, before, wendaoSaveRow(t, learner))
	post := allianceMentorRequest(id, 0, 0, "post")
	learner.ok(http.MethodPost, allianceMentorActionPath, post)
	learner.ok(http.MethodPost, allianceMentorActionPath, learn)
	_, err := model.UpdateGameSave(learner.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			for i := range wendao.ReceiptKeep {
				if err := save.Admit(fmt.Sprintf("other-%d", i), "other", wendaoNow().Unix()); err != nil {
					return err
				}
			}
			return nil
		})
	})
	require.NoError(t, err)
	teacher.ok(http.MethodPost, giftAlliancePath+"/leave", nil)
	remaining := learner.ok(http.MethodGet, giftAlliancePath, nil)["mentor"].(map[string]any)
	assert.Len(t, remaining["posts"], 1)
	for _, body := range []map[string]any{learn, post} {
		assert.Equal(t, true, learner.ok(http.MethodPost, allianceMentorActionPath, body)["replayed"])
		body["element"] = 3
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), learner.fails(http.MethodPost, allianceMentorActionPath, body))
	}
	created := teacher.ok(http.MethodPost, giftAlliancePath+"/create", map[string]any{"name": "演武盟"})
	nextID := int(created["alliance"].(map[string]any)["id"].(float64))
	other := env.player(0, "192.0.2.104")
	editSect(t, other, func(s *wendao.Sect) { s.Last = wendaoNow().Unix() })
	other.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": nextID})
	other.ok(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(nextID, 0, 1, "new"))
	teacher.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(nextID, learner.user.Id, 3, "outsider"))
	teacher.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, other.user.Id, 3, "stale"))
	learner.ok(http.MethodPost, giftAlliancePath+"/leave", nil)
	joined := learner.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": nextID})["mentor"].(map[string]any)
	assert.True(t, joined["posted"].(bool))
	assert.True(t, joined["learned"].(bool))
	before = wendaoSaveRow(t, learner)
	for _, target := range []int{0, other.user.Id} {
		learner.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(nextID, target, 3, "switch"))
	}
	assert.Equal(t, before, wendaoSaveRow(t, learner))
}

func TestAllianceMentorRemovalRevokesPostEvenAfterRejoin(t *testing.T) {
	_, leader, author, id := newMentorAlliance(t)
	post := allianceMentorRequest(id, 0, 1, "post")
	author.ok(http.MethodPost, allianceMentorActionPath, post)
	leader.ok(http.MethodPost, giftAlliancePath+"/leave", map[string]any{
		"user_id": author.user.Id, "expected_alliance_id": id,
	})
	learn := allianceMentorRequest(id, author.user.Id, 3, "learn")
	before := wendaoSaveRow(t, leader)
	leader.fails(http.MethodPost, allianceMentorActionPath, learn)
	page := author.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
	mentor := page["mentor"].(map[string]any)
	assert.Empty(t, mentor["posts"])
	assert.Equal(t, true, mentor["posted"])
	assert.Equal(t, false, mentor["postable"])
	assert.Equal(t, true, author.ok(http.MethodPost, allianceMentorActionPath, post)["replayed"])
	author.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, 0, 2, "again"))
	leader.fails(http.MethodPost, allianceMentorActionPath, learn)
	assert.Equal(t, before, wendaoSaveRow(t, leader))
}

func TestAllianceMentorUTCMidnightAndRollback(t *testing.T) {
	_, teacher, learner, id := newMentorAlliance(t)
	old := wendaoNow
	post := allianceMentorRequest(id, 0, 4, "post")
	teacher.ok(http.MethodPost, allianceMentorActionPath, post)
	wendaoNow = func() time.Time { return time.Date(2027, 1, 6, 0, 0, 0, 0, time.UTC) }
	replay := teacher.ok(http.MethodPost, allianceMentorActionPath, post)
	assert.Equal(t, true, replay["replayed"])
	fresh := replay["mentor"].(map[string]any)
	assert.Empty(t, fresh["posts"])
	assert.Equal(t, false, fresh["posted"])
	learner.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, teacher.user.Id, 0, "old"))
	post["expected_day"], post["request_id"] = "2027-01-06", "next"
	teacher.ok(http.MethodPost, allianceMentorActionPath, post)
	wendaoNow = old
	before := wendaoSaveRow(t, learner)
	locked := learner.ok(http.MethodGet, giftAlliancePath, nil)["mentor"].(map[string]any)
	assert.Equal(t, true, locked["locked"])
	assert.Empty(t, locked["posts"])
	assert.Equal(t, false, locked["postable"])
	assert.Equal(t, false, locked["learnable"])
	for _, target := range []int{0, teacher.user.Id} {
		learner.fails(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, target, 1, "rollback"))
	}
	assert.Equal(t, before, wendaoSaveRow(t, learner))
}

func TestAllianceMentorAtomicRetry(t *testing.T) {
	env, teacher, learner, id := newMentorAlliance(t)
	teacher.ok(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, 0, 0, "post"))
	body := allianceMentorRequest(id, teacher.user.Id, 3, "retry")
	teacherRow := wendaoSaveRow(t, teacher)
	editSect(t, learner, func(s *wendao.Sect) { s.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt} })
	full := wendaoSaveRow(t, learner)
	rejected := learner.call(http.MethodPost, allianceMentorActionPath, body)
	assert.Equal(t, false, rejected["success"])
	assert.Equal(t, i18n.MsgGameShopItemLimit, rejected["code"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), rejected["message"])
	assert.Equal(t, full, wendaoSaveRow(t, learner))
	assert.Equal(t, teacherRow, wendaoSaveRow(t, teacher))
	editSect(t, learner, func(s *wendao.Sect) { s.Res.Ore-- })
	learnerRow := wendaoSaveRow(t, learner)
	editSect(t, teacher, func(s *wendao.Sect) { s.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt} })
	teacherRow = wendaoSaveRow(t, teacher)
	rejected = learner.call(http.MethodPost, allianceMentorActionPath, body)
	assert.Equal(t, i18n.MsgGameShopItemLimit, rejected["code"])
	assert.Equal(t, teacherRow, wendaoSaveRow(t, teacher))
	assert.Equal(t, learnerRow, wendaoSaveRow(t, learner))
	editSect(t, teacher, func(s *wendao.Sect) { s.Res = wendao.Cost{} })
	teacherRow = wendaoSaveRow(t, teacher)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", learner.user.Id).Update("contribution", int64(common.MaxQuota-6)).Error)
	learner.fails(http.MethodPost, allianceMentorActionPath, body)
	require.NoError(t, env.db.Model(&model.SectAllianceMember{}).Where("user_id = ?", learner.user.Id).Update("contribution", 0).Error)
	for _, table := range []string{"sect_alliances", "sect_alliance_members", "game_saves"} {
		// 模拟列更新或最后一份存档更新未匹配行；先写入的回礼和贡献也必须回滚。
		const callback = "mentor-missing-row"
		require.NoError(t, env.db.Callback().Update().Before("gorm:update").Register(callback, func(tx *gorm.DB) {
			if tx.Statement.Table == table {
				if table == "game_saves" {
					tx.Where("user_id <> ?", learner.user.Id)
				} else {
					tx.Where("1 = 0")
				}
			}
		}))
		response := learner.call(http.MethodPost, allianceMentorActionPath, body)
		require.NoError(t, env.db.Callback().Update().Remove(callback))
		require.Equal(t, false, response["success"], table)
		assert.Equal(t, teacherRow, wendaoSaveRow(t, teacher))
		assert.Equal(t, learnerRow, wendaoSaveRow(t, learner))
		a, m, err := model.GetSectAllianceOf(learner.user.Id)
		require.NoError(t, err)
		assert.Zero(t, m.Contribution)
		assert.Zero(t, wendao.ReadAllianceMentor(a.MentorState, giftDay).Posts[0].Learners)
	}
	got := learner.ok(http.MethodPost, allianceMentorActionPath, body)
	assert.Equal(t, false, got["replayed"])
	assert.Equal(t, 6.0, got["member_contribution"])
	assert.Equal(t, []any{
		map[string]any{"k": "res", "s": "ore", "n": 1.0},
		map[string]any{"k": "hero_essence", "n": 4.0},
	}, got["events"])
}

func TestAllianceMentorConcurrentReciprocalAndDailyLimit(t *testing.T) {
	env, a, b, id := newMentorAlliance(t)
	c := env.player(0, "192.0.2.106")
	foundTestSect(t, c)
	c.ok(http.MethodPost, giftAlliancePath+"/join", map[string]any{"id": id})
	for _, p := range []*gamePlayer{a, b, c} {
		editSect(t, p, func(s *wendao.Sect) { s.Res, s.Last = wendao.Cost{}, wendaoNow().Unix() })
		p.ok(http.MethodPost, allianceMentorActionPath, allianceMentorRequest(id, 0, 0, "post"))
	}
	pool, err := env.db.DB()
	require.NoError(t, err)
	pool.SetMaxOpenConns(2)
	if env.db.Dialector.Name() == "sqlite" {
		var conns []*sql.Conn
		for range 2 {
			conn, err := pool.Conn(t.Context())
			require.NoError(t, err)
			_, err = conn.ExecContext(t.Context(), "PRAGMA busy_timeout = 5000")
			require.NoError(t, err)
			conns = append(conns, conn)
		}
		for _, conn := range conns {
			require.NoError(t, conn.Close())
		}
	}
	// 互相参悟、同帖多份回礼和灵礼投赠并行，同一人同号、异号均不得重复发奖。
	requests := []struct {
		player *gamePlayer
		path   string
		body   map[string]any
	}{
		{a, allianceMentorActionPath, allianceMentorRequest(id, b.user.Id, 1, "a")},
		{b, allianceMentorActionPath, allianceMentorRequest(id, a.user.Id, 1, "b")},
		{a, allianceMentorActionPath, allianceMentorRequest(id, b.user.Id, 1, "a")},
		{c, allianceMentorActionPath, allianceMentorRequest(id, a.user.Id, 1, "c1")},
		{c, allianceMentorActionPath, allianceMentorRequest(id, a.user.Id, 1, "c2")},
		{c, giftSendPath, giftRequest("gift")},
	}
	recorders := make([]*httptest.ResponseRecorder, len(requests))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, r := range requests {
		wg.Go(func() {
			<-start
			recorders[i] = r.player.send(http.MethodPost, r.path, r.body)
		})
	}
	close(start)
	wg.Wait()
	responses := make([]map[string]any, len(requests))
	for i, rec := range recorders {
		require.NotNil(t, rec)
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &responses[i]))
	}
	for _, result := range responses[:3] {
		require.Equal(t, true, result["success"], result)
	}
	assert.ElementsMatch(t, []any{true, false}, []any{responses[0]["data"].(map[string]any)["replayed"], responses[2]["data"].(map[string]any)["replayed"]})
	assert.ElementsMatch(t, []any{true, false}, []any{responses[3]["success"], responses[4]["success"]})
	require.Equal(t, true, responses[5]["success"], responses[5])
	for player, count := range map[*gamePlayer]int{a: 2, b: 1, c: 0} {
		save, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		assert.Equal(t, count, save.Sect.AllianceMentor.TotalTaught)
		assert.Equal(t, wendao.Cost{Stone: 80 + 20*count, Herb: 20 + 4*count, Ore: 12}, save.Sect.Res)
		alliance, member, err := model.GetSectAllianceOf(player.user.Id)
		require.NoError(t, err)
		require.NotNil(t, member)
		if player != c {
			assert.Equal(t, int64(6), member.Contribution)
			continue
		}
		assert.Equal(t, 6+wendao.AllianceGiftContribution, member.Contribution)
		assert.Equal(t, []int{c.user.Id}, wendao.ReadAllianceGift(alliance.GiftState, giftDay).Pending)
		require.NotNil(t, save.Sect.AllianceGift)
		assert.Equal(t, "gift", save.Sect.AllianceGift.SendID)
		posts := wendao.ReadAllianceMentor(alliance.MentorState, giftDay).Posts
		require.Len(t, posts, 3)
		assert.Equal(t, 2, posts[0].Learners)
		assert.Equal(t, 1, posts[1].Learners)
	}
}
