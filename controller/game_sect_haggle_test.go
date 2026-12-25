package controller

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectHaggleReceiptsAndSettlement(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(7, gameTestIpA)
		const path = "/api/game/wendao/sect/action"
		editSect(t, player, func(s *wendao.Sect) { s.Res.Stone = 0 })
		before := saveOf(t, player)
		coins := player.balance()
		preview := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
		booth := preview["sect"].(map[string]any)["haggle_booth"].(map[string]any)
		day := time.Now().UTC().Format(time.DateOnly)
		assert.Equal(t, day, booth["day"])
		assert.NotContains(t, booth, "seed")
		assert.NotContains(t, booth, "progress")
		assert.NotContains(t, booth, "receipts")
		require.Len(t, booth["items"], 3)
		assert.Equal(t, before, saveOf(t, player), "previewing a legacy save must be read-only")
		initial := player.ok(http.MethodPost, path, map[string]any{"action": "sync"})
		assert.Equal(t, booth, initial["sect"].(map[string]any)["haggle_booth"])

		bid := map[string]any{
			"action": "haggle_bid", "option": "gentle", "slot": 0, "expected_day": day, "request_id": "offer-1",
		}
		offered := player.ok(http.MethodPost, path, bid)
		items := offered["sect"].(map[string]any)["haggle_booth"].(map[string]any)["items"].([]any)
		item := items[0].(map[string]any)
		assert.Equal(t, 2.0, item["patience"])
		assert.Contains(t, []string{"room", "near"}, item["hint"])
		price := int(item["current_price"].(float64))
		assert.Less(t, price, int(item["list_price"].(float64)))
		assert.Equal(t, booth["items"].([]any)[1:], items[1:])

		snapshot := wendaoSaveRow(t, player)
		retry := player.ok(http.MethodPost, path, bid)
		assert.Equal(t, true, retry["replayed"])
		assert.Empty(t, retry["events"])
		assert.Equal(t, items, retry["sect"].(map[string]any)["haggle_booth"].(map[string]any)["items"])
		bid["slot"] = 1
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, bid))
		buy := map[string]any{
			"action": "haggle_buy", "slot": 0, "expected_day": day, "request_id": "deal-1",
			"current_price": 0, "floor_price": 1, "count": 9999,
		}
		denied := player.call(http.MethodPost, path, buy)
		assert.Equal(t, false, denied["success"])
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), denied["message"])
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		for _, response := range []map[string]any{preview, initial, offered, retry, denied} {
			body, err := common.Marshal(response)
			require.NoError(t, err)
			assert.NotContains(t, string(body), "floor_price")
		}

		// 失败的收据随扣费回滚。补足灵石后，同一张收据可以成功且只能成功一次。
		editSect(t, player, func(s *wendao.Sect) { s.Res.Stone = price })
		bought := player.ok(http.MethodPost, path, buy)
		deal := bought["sect"].(map[string]any)["haggle_booth"].(map[string]any)["items"].([]any)[0].(map[string]any)
		assert.Equal(t, "bought", deal["status"])
		assert.Equal(t, item["current_price"], deal["current_price"])
		assert.Positive(t, deal["floor_price"])
		assert.LessOrEqual(t, deal["floor_price"], deal["current_price"])
		after := saveOf(t, player)
		assert.Zero(t, after.Sect.Res.Stone)
		count := int(item["count"].(float64))
		switch goods := item["goods"].(string); goods {
		case "herb":
			assert.Equal(t, before.Sect.Res.Herb+count, after.Sect.Res.Herb)
		case "ore":
			assert.Equal(t, before.Sect.Res.Ore+count, after.Sect.Res.Ore)
		default:
			key := strings.TrimPrefix(goods, "rare_")
			assert.Equal(t, before.Sect.Rare[key]+count, after.Sect.Rare[key])
		}
		snapshot = wendaoSaveRow(t, player)
		replayed := player.ok(http.MethodPost, path, buy)
		assert.Equal(t, true, replayed["replayed"])
		assert.Empty(t, replayed["events"])
		for _, response := range []map[string]any{bought, replayed} {
			body, err := common.Marshal(response)
			require.NoError(t, err)
			assert.Equal(t, 1, strings.Count(string(body), "floor_price"))
			assert.NotContains(t, response, "balance")
			assert.NotContains(t, response, "rift")
		}
		buy["request_id"] = "deal-2"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, buy))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		assert.Equal(t, coins, player.balance())
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	})
}

func TestSectHaggleReplayAfterSharedReceiptEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		const path = "/api/game/wendao/sect/action"
		view := sectView(t, player, map[string]any{"action": "sync"})
		day := view["haggle_booth"].(map[string]any)["day"]
		bid := map[string]any{
			"action": "haggle_bid", "slot": 0, "option": "gentle", "expected_day": day, "request_id": "lost-bid",
		}
		offered := sectView(t, player, bid)["haggle_booth"].(map[string]any)
		assert.NotContains(t, offered, "receipts")

		// 其他玩法写满共享收据窗口后，断网重试仍只能消耗一格耐心。
		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "other", common.GetTimestamp()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("lost-bid"))
		snapshot := wendaoSaveRow(t, player)
		retry := player.ok(http.MethodPost, path, bid)
		assert.Equal(t, true, retry["replayed"])
		assert.Empty(t, retry["events"])
		assert.Equal(t, offered, retry["sect"].(map[string]any)["haggle_booth"])
		bid["option"] = "firm"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, bid))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
	})
}

func TestSectHaggleRejectsInvalidActionsAndWalkout(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		const path = "/api/game/wendao/sect/action"
		view := sectView(t, player, map[string]any{"action": "sync"})
		day := view["haggle_booth"].(map[string]any)["day"]
		snapshot := wendaoSaveRow(t, player)
		for _, body := range []map[string]any{
			{"action": "haggle_buy", "slot": 0, "expected_day": day},
			{"action": "haggle_bid", "option": "firm", "slot": 0, "expected_day": day, "request_id": "  "},
			{"action": "haggle_bid", "option": "free", "slot": 0, "expected_day": day, "request_id": "bad"},
			{"action": "haggle_buy", "expected_day": day, "request_id": "bad"},
			{"action": "haggle_buy", "slot": nil, "expected_day": day, "request_id": "bad"},
			{"action": "haggle_buy", "slot": -1, "expected_day": day, "request_id": "bad"},
			{"action": "haggle_buy", "slot": 3, "expected_day": day, "request_id": "bad"},
		} {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, path, body))
		}
		for _, old := range []string{"", "1999-12-31"} {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, map[string]any{
				"action": "haggle_buy", "slot": 0, "expected_day": old, "request_id": "bad",
			}))
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		for _, id := range []string{"one", "two", "three"} {
			view = sectView(t, player, map[string]any{
				"action": "haggle_bid", "slot": 2, "option": "gentle", "expected_day": day, "request_id": id,
			})
		}
		item := view["haggle_booth"].(map[string]any)["items"].([]any)[2].(map[string]any)
		assert.Equal(t, "walked", item["status"])
		assert.Zero(t, item["patience"])
		assert.NotContains(t, item, "floor_price")
		for _, response := range []map[string]any{view, player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)} {
			body, err := common.Marshal(response)
			require.NoError(t, err)
			assert.NotContains(t, string(body), "floor_price")
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, map[string]any{
			"action": "haggle_buy", "slot": 2, "expected_day": day, "request_id": "too-late",
		}))
	})
}
