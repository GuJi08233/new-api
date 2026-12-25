package controller

import (
	"errors"
	"net/http"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func sectOf(t *testing.T, player *gamePlayer) *wendao.Sect {
	t.Helper()
	data, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	s, err := wendao.ParseSect(data)
	require.NoError(t, err)
	return s
}

func saveOf(t *testing.T, player *gamePlayer) *wendao.Save {
	t.Helper()
	data, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	sv, err := wendao.ParseSave(data)
	require.NoError(t, err)
	return sv
}

// 万宝阁一整轮：主殿不到 2 级不能挂单；挂单把货物押走，别人买下时买家付灵石拿货、卖家收到扣掉抽成的灵石，这一单不能再买；
// 指名的单只有那位道友能买、可以 0 灵石赠送；撤单把货物放回；过期的单买不了；同时挂的单有上限。
func TestSectMarketThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	seller := env.player(0, gameTestIpA)
	buyer := env.player(0, gameTestIpB)
	other := env.player(0, gameTestIpB)
	path := "/api/game/wendao/sect/market"
	for _, p := range []*gamePlayer{seller, buyer, other} {
		sectView(t, p, map[string]any{"action": "sync"})
	}

	message := seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 1, "price": 50})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameMarketHall), message)
	for _, p := range []*gamePlayer{seller, buyer, other} {
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res.Stone = 1000
			s.Pills[wendao.PillHeal] = 5
			s.Rare[wendao.RareLotus] = 1
		})
	}
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 6, "price": 50})
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 1, "price": 0})
	listed := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 3, "price": 300})
	mine := listed["mine"].([]any)
	require.Len(t, mine, 1)
	id := mine[0].(map[string]any)["id"]
	assert.Equal(t, float64(2), listed["sect"].(map[string]any)["pills"].(map[string]any)["heal"])

	browse := buyer.ok(http.MethodGet, path, nil)
	require.Len(t, browse["listings"], 1)
	message = seller.fails(http.MethodPost, path+"/buy", map[string]any{"id": id})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameMarketOwn), message)
	bought := buyer.ok(http.MethodPost, path+"/buy", map[string]any{"id": id})
	assert.Empty(t, bought["listings"])
	require.Len(t, bought["trades"], 1)
	assert.Equal(t, float64(15), bought["trades"].([]any)[0].(map[string]any)["tax"])
	assert.Equal(t, 8, sectOf(t, buyer).Pills[wendao.PillHeal])
	assert.GreaterOrEqual(t, sectOf(t, buyer).Res.Stone, 700)
	assert.GreaterOrEqual(t, sectOf(t, seller).Res.Stone, 1000+285)
	message = other.fails(http.MethodPost, path+"/buy", map[string]any{"id": id})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameMarketGone), message)

	gift := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": "rare_lotus", "count": 1, "price": 0, "target": buyer.user.Id})
	giftId := gift["mine"].([]any)[0].(map[string]any)["id"]
	assert.Empty(t, other.ok(http.MethodGet, path, nil)["offers"])
	assert.Empty(t, buyer.ok(http.MethodGet, path, nil)["listings"], "directed listings stay out of the public list")
	require.Len(t, buyer.ok(http.MethodGet, path, nil)["offers"], 1)
	other.fails(http.MethodPost, path+"/buy", map[string]any{"id": giftId})
	buyer.ok(http.MethodPost, path+"/buy", map[string]any{"id": giftId})
	assert.Equal(t, 2, sectOf(t, buyer).Rare[wendao.RareLotus])
	assert.Equal(t, 0, sectOf(t, seller).Rare[wendao.RareLotus])

	kept := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 2, "price": 100})
	keptId := kept["mine"].([]any)[0].(map[string]any)["id"]
	other.fails(http.MethodPost, path+"/cancel", map[string]any{"id": keptId})
	require.NoError(t, env.db.Model(&model.WendaoListing{}).Where("id = ?", int(keptId.(float64))).
		Update("expires_at", common.GetTimestamp()-1).Error)
	assert.Empty(t, other.ok(http.MethodGet, path, nil)["listings"], "expired listings are hidden")
	message = other.fails(http.MethodPost, path+"/buy", map[string]any{"id": keptId})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameMarketGone), message)
	seller.ok(http.MethodPost, path+"/cancel", map[string]any{"id": keptId})
	assert.Equal(t, 2, sectOf(t, seller).Pills[wendao.PillHeal])

	editSect(t, other, func(s *wendao.Sect) { s.Res.Herb = 10000 })
	for range wendao.MarketMaxListings {
		other.ok(http.MethodPost, path+"/list", map[string]any{"goods": "herb", "count": 10, "price": 5})
	}
	message = other.fails(http.MethodPost, path+"/list", map[string]any{"goods": "herb", "count": 10, "price": 5})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameMarketTooMany), message)
}

func TestSectMarketCommittedRefresh(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	seller := env.player(0, gameTestIpA)
	buyer := env.player(0, gameTestIpB)
	for _, p := range []*gamePlayer{seller, buyer} {
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Pills[wendao.PillHeal] = 5
			s.Res.Stone = 1000
		})
	}
	// 只破坏提交后的回读。事务内加锁读取的是单行，收据与库存照常保存。
	const callback = "market-view-fault"
	fault := "listings"
	require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
		if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); inTx {
			return
		}
		switch row := tx.Statement.Dest.(type) {
		case *[]model.WendaoListing:
			if fault == "listings" {
				tx.AddError(errors.New("listings unavailable"))
			}
		case *model.GameSave:
			if fault == "save" {
				tx.AddError(errors.New("save unavailable"))
			} else if fault == "parse" && tx.RowsAffected > 0 {
				row.Data = "{"
			}
		}
	}))
	t.Cleanup(func() { require.NoError(t, env.db.Callback().Query().Remove(callback)) })

	const path = "/api/game/wendao/sect/market"
	list := map[string]any{"goods": "pill_heal", "count": 2, "price": 100, "request_id": "list-1"}
	listed := seller.ok(http.MethodPost, path+"/list", list)
	assert.Equal(t, true, listed["refresh_required"])
	assert.Equal(t, "list", listed["action"])
	replayed := seller.ok(http.MethodPost, path+"/list", list)
	assert.Equal(t, true, replayed["refresh_required"])
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, "list-1", replayed["request_id"])
	// 真正的库存不足仍应返回失败。
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 4, "price": 100})
	fault = ""
	mine, err := model.ListWendaoOwnListings(seller.user.Id)
	require.NoError(t, err)
	require.Len(t, mine, 1)
	assert.Equal(t, float64(mine[0].Id), listed["listing_id"])
	assert.Equal(t, 3, sectOf(t, seller).Pills[wendao.PillHeal])

	fault = "save"
	buy := map[string]any{"id": mine[0].Id, "request_id": "buy-1"}
	bought := buyer.ok(http.MethodPost, path+"/buy", buy)
	assert.Equal(t, true, bought["refresh_required"])
	assert.Equal(t, "buy", bought["action"])
	assert.Equal(t, true, buyer.ok(http.MethodPost, path+"/buy", buy)["replayed"])
	buyer.fails(http.MethodPost, path+"/buy", map[string]any{"id": mine[0].Id, "request_id": "buy-new"})
	seller.fails(http.MethodPost, path+"/buy", buy)
	fault = ""
	assert.Equal(t, 7, sectOf(t, buyer).Pills[wendao.PillHeal])
	assert.Empty(t, seller.ok(http.MethodGet, path, nil)["mine"])

	list["request_id"] = "list-2"
	next := seller.ok(http.MethodPost, path+"/list", list)
	require.Len(t, next["mine"], 1)
	cancel := map[string]any{"id": next["mine"].([]any)[0].(map[string]any)["id"], "request_id": "cancel-1"}
	fault = "parse"
	cancelled := seller.ok(http.MethodPost, path+"/cancel", cancel)
	assert.Equal(t, true, cancelled["refresh_required"])
	assert.Equal(t, "cancel", cancelled["action"])
	assert.Equal(t, true, seller.ok(http.MethodPost, path+"/cancel", cancel)["replayed"])
	seller.fails(http.MethodPost, path+"/cancel", map[string]any{"id": cancel["id"], "request_id": "cancel-new"})
	buyer.fails(http.MethodPost, path+"/cancel", cancel)
	fault = ""
	assert.Equal(t, 3, sectOf(t, seller).Pills[wendao.PillHeal])
	assert.Empty(t, seller.ok(http.MethodGet, path, nil)["mine"])
}

func TestSectMarketRollbackDoesNotConfirmOrder(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	seller := env.player(0, gameTestIpA)
	buyer := env.player(0, gameTestIpB)
	for _, player := range []*gamePlayer{seller, buyer} {
		editSect(t, player, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Pills[wendao.PillHeal] = 5
			s.Res.Stone = 1000
		})
	}
	const path = "/api/game/wendao/sect/market"
	list := map[string]any{"goods": "pill_heal", "count": 2, "price": 100, "request_id": "listing"}
	seller.ok(http.MethodPost, path+"/list", list)
	mine, err := model.ListWendaoOwnListings(seller.user.Id)
	require.NoError(t, err)
	require.Len(t, mine, 1)
	order := map[string]any{"id": mine[0].Id, "request_id": "close"}
	beforeSeller, beforeBuyer := saveOf(t, seller), saveOf(t, buyer)

	// 双方存档已写入事务，最后更新挂单时才失败。内存中的终态不能用来证明操作已提交。
	const callback = "market-close-fault"
	require.NoError(t, env.db.Callback().Update().After("gorm:update").Register(callback, func(tx *gorm.DB) {
		if _, ok := tx.Statement.Model.(*model.WendaoListing); ok {
			tx.AddError(model.ErrWendaoListingGone)
		}
	}))
	buyer.fails(http.MethodPost, path+"/buy", order)
	seller.fails(http.MethodPost, path+"/cancel", order)
	require.NoError(t, env.db.Callback().Update().Remove(callback))
	assert.Equal(t, beforeSeller, saveOf(t, seller))
	assert.Equal(t, beforeBuyer, saveOf(t, buyer))
	open, err := model.ListWendaoOwnListings(seller.user.Id)
	require.NoError(t, err)
	assert.Equal(t, mine, open)

	// 回滚未占用编号，同号重试可正常成交。已使用的编号不能再买另一单。
	bought := buyer.ok(http.MethodPost, path+"/buy", order)
	assert.NotContains(t, bought, "replayed")
	list["request_id"] = "listing-2"
	next := seller.ok(http.MethodPost, path+"/list", list)
	require.Len(t, next["mine"], 1)
	order["id"] = next["mine"].([]any)[0].(map[string]any)["id"]
	buyer.fails(http.MethodPost, path+"/buy", order)
	assert.Equal(t, 7, sectOf(t, buyer).Pills[wendao.PillHeal])
}

func TestSectMarketTradeAcrossMidnight(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		now := time.Now()
		midnight := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, time.Local)
		time.Sleep(time.Until(midnight.Add(-3 * time.Second)))
		day := model.GameCenterDay(time.Now())
		seller := env.player(0, gameTestIpA)
		buyer := env.player(0, gameTestIpB)
		for _, p := range []*gamePlayer{seller, buyer} {
			editSect(t, p, func(s *wendao.Sect) {
				s.Buildings[wendao.BuildingHall] = 2
				s.Pills[wendao.PillHeal] = 5
				s.Res.Stone = 1000
				s.Daily.Day = day
				s.Daily.Tasks = []wendao.DailyTask{{Key: wendao.TaskTrade, Need: 1}}
			})
		}
		// 每拿到一把行锁，虚拟时钟前进一秒。23:59:58 挂出，23:59:59 验期，次日才拿齐存档锁。
		const callback = "market-lock-clock"
		require.NoError(t, env.db.Callback().Query().After("gorm:query").Register(callback, func(tx *gorm.DB) {
			if _, inTx := tx.Statement.ConnPool.(gorm.TxCommitter); !inTx {
				return
			}
			switch tx.Statement.Dest.(type) {
			case *model.WendaoListing, *model.GameSave:
				time.Sleep(time.Second)
			}
		}))
		const path = "/api/game/wendao/sect/market"
		list := map[string]any{"goods": "pill_heal", "count": 1, "price": 100, "request_id": "midnight"}
		listed := seller.ok(http.MethodPost, path+"/list", list)
		require.Len(t, listed["mine"], 1)
		id := listed["mine"].([]any)[0].(map[string]any)["id"]
		buyer.ok(http.MethodPost, path+"/buy", map[string]any{"id": id, "request_id": "midnight-buy"})
		require.NoError(t, env.db.Callback().Query().Remove(callback))
		require.NotEqual(t, day, model.GameCenterDay(time.Now()))

		var trade model.WendaoListing
		require.NoError(t, env.db.First(&trade, int(id.(float64))).Error)
		assert.Equal(t, midnight.Unix()-2, trade.CreatedAt)
		assert.Equal(t, trade.CreatedAt+wendao.MarketListingSeconds, trade.ExpiresAt)
		assert.Equal(t, midnight.Unix()-1, trade.ClosedAt)
		sold := saveOf(t, seller)
		require.NotNil(t, sold.Receipt("midnight"))
		assert.Equal(t, trade.CreatedAt, sold.Receipt("midnight").At)
		assert.Equal(t, trade.CreatedAt, sold.Sect.Last)
		buyerSave := saveOf(t, buyer)
		require.NotNil(t, buyerSave.Receipt("midnight-buy"))
		assert.Equal(t, trade.ClosedAt, buyerSave.Receipt("midnight-buy").At)
		bought := buyerSave.Sect
		assert.Equal(t, trade.ClosedAt, bought.Last)
		for _, s := range []*wendao.Sect{sold.Sect, bought} {
			assert.Equal(t, day, s.Daily.Day)
			assert.Contains(t, s.Daily.Tasks, wendao.DailyTask{Key: wendao.TaskTrade, Need: 1, Have: 1})
			require.NotEmpty(t, s.Log)
			assert.Equal(t, trade.ClosedAt, s.Log[len(s.Log)-1].At)
		}

		// 锁定时恰好到期，不能再成交。
		list["request_id"] = "expires"
		listed = seller.ok(http.MethodPost, path+"/list", list)
		id = listed["mine"].([]any)[0].(map[string]any)["id"]
		require.NoError(t, env.db.Model(&model.WendaoListing{}).Where("id = ?", int(id.(float64))).
			Update("expires_at", common.GetTimestamp()).Error)
		buyer.fails(http.MethodPost, path+"/buy", map[string]any{"id": id})
		assert.Equal(t, 6, sectOf(t, buyer).Pills[wendao.PillHeal])
	})
}

func TestSectMarketLevelAfterLeave(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		buyer := env.player(0, gameTestIpA)
		seller := env.player(0, gameTestIpB)
		alliance := &model.SectAlliance{Name: "青云盟", LeaderId: buyer.user.Id, Level: 5, Members: 2}
		require.NoError(t, env.db.Create(alliance).Error)
		require.NoError(t, env.db.Create(&[]model.SectAllianceMember{
			{UserId: buyer.user.Id, AllianceId: alliance.Id, Role: model.SectAllianceRoleLeader},
			{UserId: seller.user.Id, AllianceId: alliance.Id, Role: model.SectAllianceRoleMember},
		}).Error)
		for _, p := range []*gamePlayer{seller, buyer} {
			editSect(t, p, func(s *wendao.Sect) {
				s.Buildings[wendao.BuildingHall] = 2
				s.Disciples = nil
				s.Res.Stone = 0
				s.Last = common.GetTimestamp() - 7200
				s.AllianceLevel = alliance.Level
			})
		}

		// 二级主殿和一级聚灵阵两小时产出 140 灵石，沿用存档里的五级加成会多发 21。
		const path = "/api/game/wendao/sect/market"
		require.NoError(t, model.LeaveSectAlliance(seller.user.Id, seller.user.Id, 0, syncSectAllianceBossSave))
		require.Equal(t, 5, sectOf(t, seller).AllianceLevel)
		listed := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": "pill_heal", "count": 1, "price": 100})
		require.Len(t, listed["mine"], 1)
		listedSect := sectOf(t, seller)
		assert.Zero(t, listedSect.AllianceLevel)
		assert.Equal(t, 140, listedSect.Res.Stone)

		require.NoError(t, model.LeaveSectAlliance(buyer.user.Id, buyer.user.Id, 0, syncSectAllianceBossSave))
		require.Equal(t, 5, sectOf(t, buyer).AllianceLevel)
		id := listed["mine"].([]any)[0].(map[string]any)["id"]
		buyer.ok(http.MethodPost, path+"/buy", map[string]any{"id": id})
		boughtSect := sectOf(t, buyer)
		assert.Zero(t, boughtSect.AllianceLevel)
		assert.Equal(t, 140-100, boughtSect.Res.Stone)
		assert.Equal(t, 140+95, sectOf(t, seller).Res.Stone)
	})
}

// 万宝阁器魂交易：要求买卖双方均已创建主角；支持挂单押出 Hero.Essence、5% 灵石抽成原子结算、以及撤单/过期返还 Hero.Essence。
func TestSectMarketEssenceThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	seller := env.player(0, gameTestIpA)
	buyerNoHero := env.player(0, gameTestIpB)
	buyer := env.player(0, gameTestIpB)
	path := "/api/game/wendao/sect/market"

	for _, p := range []*gamePlayer{seller, buyerNoHero, buyer} {
		sectView(t, p, map[string]any{"action": "sync"})
		editSect(t, p, func(s *wendao.Sect) {
			s.Buildings[wendao.BuildingHall] = 2
			s.Res.Stone = 2000
		})
	}

	// 未创建主角时不能挂出器魂，市场接口如实返回 has_hero=false。
	browseNoHero := seller.ok(http.MethodGet, path, nil)
	assert.Equal(t, false, browseNoHero["has_hero"])
	assert.Equal(t, float64(0), browseNoHero["hero_essence"])
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": wendao.MarketGoodEssence, "count": 10, "price": 100})

	// 为 seller 和 buyer 创建主角并赋予 seller 120 器魂；buyerNoHero 保持无主角。
	seller.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "warrior"})
	buyer.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": "mage"})
	_, err := model.UpdateGameSave(seller.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(sv *wendao.Save) error {
			sv.Hero.Essence = 120
			return nil
		})
	})
	require.NoError(t, err)

	// 超出单笔上限(500)或库存不足均拒绝。
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": wendao.MarketGoodEssence, "count": 501, "price": 1000})
	seller.fails(http.MethodPost, path+"/list", map[string]any{"goods": wendao.MarketGoodEssence, "count": 121, "price": 1000})

	// 挂出 50 器魂，标价 500 灵石；卖家器魂扣为 70。
	listed := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": wendao.MarketGoodEssence, "count": 50, "price": 500})
	assert.Equal(t, true, listed["has_hero"])
	assert.Equal(t, float64(70), listed["hero_essence"])
	require.Len(t, listed["mine"], 1)
	id := listed["mine"].([]any)[0].(map[string]any)["id"]
	assert.Equal(t, 70, saveOf(t, seller).Hero.Essence)

	// 按 goods=essence 过滤可查到该单。
	filtered := buyer.ok(http.MethodGet, path+"?goods=essence", nil)
	require.Len(t, filtered["listings"], 1)

	// 无主角的买家购买器魂被拒绝，灵石不扣、挂单仍在。
	buyerNoHero.fails(http.MethodPost, path+"/buy", map[string]any{"id": id})
	assert.Equal(t, 2000, sectOf(t, buyerNoHero).Res.Stone)

	// 已创建主角的买家成交：买家扣 500 灵石得 50 器魂，卖家收 475 灵石(5% 税 = 25)。
	bought := buyer.ok(http.MethodPost, path+"/buy", map[string]any{"id": id})
	assert.Equal(t, true, bought["has_hero"])
	assert.Equal(t, float64(50), bought["hero_essence"])
	require.Len(t, bought["trades"], 1)
	assert.Equal(t, float64(25), bought["trades"].([]any)[0].(map[string]any)["tax"])
	assert.Equal(t, 50, saveOf(t, buyer).Hero.Essence)
	assert.LessOrEqual(t, sectOf(t, buyer).Res.Stone, 1500+5)
	assert.GreaterOrEqual(t, sectOf(t, seller).Res.Stone, 2000+475)

	// 再挂 40 器魂，置过期后取回，应全额返还至卖家 Hero.Essence(70 -> 30 -> 70)。
	expListed := seller.ok(http.MethodPost, path+"/list", map[string]any{"goods": wendao.MarketGoodEssence, "count": 40, "price": 400})
	expId := expListed["mine"].([]any)[0].(map[string]any)["id"]
	assert.Equal(t, 30, saveOf(t, seller).Hero.Essence)
	require.NoError(t, env.db.Model(&model.WendaoListing{}).Where("id = ?", int(expId.(float64))).
		Update("expires_at", common.GetTimestamp()-1).Error)
	cancelled := seller.ok(http.MethodPost, path+"/cancel", map[string]any{"id": expId})
	assert.Equal(t, float64(70), cancelled["hero_essence"])
	assert.Equal(t, 70, saveOf(t, seller).Hero.Essence)
}

// 灵纹附魔与灵韵继承通过 /api/game/wendao/hero/action 执行并支持 request_id 幂等重放。
func TestHeroEnchantAndInheritIdempotencyThroughTheApi(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	actionPath := "/api/game/wendao/hero/action"

	player.ok(http.MethodPost, actionPath, map[string]any{"action": "create", "class": "warrior"})
	_, err := model.UpdateGameSave(player.user.Id, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(sv *wendao.Save) error {
			sv.Sect.Res.Stone = 1000
			sv.Sect.Rare[wendao.RareFruit] = 2
			sv.Hero.Cave[wendao.RoomForge] = wendao.EnchantMinForge
			sv.Hero.Essence = 100
			sv.Hero.GearBag = []*wendao.Gear{
				{
					Id: 1, Slot: wendao.EquipWeaponCharm, Quality: 3, Element: 0, Realm: 1, Enhance: 1,
					Base: wendao.GearAffix{Stat: "damage", Val: 19},
				},
				{
					Id: 2, Slot: wendao.EquipWeaponCharm, Quality: 2, Element: 1, Realm: 1, Enhance: 4,
					Base: wendao.GearAffix{Stat: "damage", Val: 15},
				},
			}
			sv.Hero.NextGear = 2
			sv.Hero.Equipped[wendao.EquipWeaponCharm] = 1
			return nil
		})
	})
	require.NoError(t, err)

	// 灵纹附魔 + 相同 request_id 重放不重复扣资源。
	enchantBody := map[string]any{
		"action":     "enchant_gear",
		"index":      1,
		"option":     "edge",
		"request_id": "req-enchant-edge-1",
	}
	res1 := player.ok(http.MethodPost, actionPath, enchantBody)
	assert.Nil(t, res1["replayed"])
	sv := saveOf(t, player)
	assert.Equal(t, "edge", sv.Hero.GearBag[0].Enchant)
	assert.Equal(t, 100-wendao.EnchantEssenceCost, sv.Hero.Essence)
	assert.Equal(t, 1, sv.Sect.Rare[wendao.RareFruit])

	res1Replay := player.ok(http.MethodPost, actionPath, enchantBody)
	assert.Equal(t, true, res1Replay["replayed"])
	sv = saveOf(t, player)
	assert.Equal(t, 100-wendao.EnchantEssenceCost, sv.Hero.Essence)
	assert.Equal(t, 1, sv.Sect.Rare[wendao.RareFruit])

	// 灵韵继承 + 相同 request_id 重放不报错且不重复扣灵石。
	inheritBody := map[string]any{
		"action":     "inherit_gear",
		"index":      1,
		"target":     2,
		"request_id": "req-inherit-1-2",
	}
	// 旧页面只提交 ID，或漏传空灵纹时，都不能消耗供体。
	stoneBefore := sv.Sect.Res.Stone
	player.fails(http.MethodPost, actionPath, inheritBody)
	preview := map[string]any{
		"target_enhance": 1, "target_enchant": "edge",
		"donor_enhance": 4, "stone_cost": 200,
	}
	inheritBody["inherit_preview"] = preview
	player.fails(http.MethodPost, actionPath, inheritBody)
	preview["donor_enchant"] = ""
	res2 := player.ok(http.MethodPost, actionPath, inheritBody)
	assert.Nil(t, res2["replayed"])
	sv = saveOf(t, player)
	require.Len(t, sv.Hero.GearBag, 1)
	assert.Equal(t, 4, sv.Hero.GearBag[0].Enhance)
	assert.Equal(t, "edge", sv.Hero.GearBag[0].Enchant)
	stoneAfter := sv.Sect.Res.Stone
	assert.Equal(t, stoneBefore-200, stoneAfter)

	res2Replay := player.ok(http.MethodPost, actionPath, inheritBody)
	assert.Equal(t, true, res2Replay["replayed"])
	sv = saveOf(t, player)
	assert.Equal(t, stoneAfter, sv.Sect.Res.Stone)
}
