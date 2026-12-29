/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

// 问道的万宝阁：掌门之间用灵石买卖宗门的货物。挂单时货物从卖家宗门里取出来押着，成交时在同一个事务里扣买家灵石、给买家
// 货物、给卖家灵石(扣掉抽成)；撤单或过期取回时货物放回卖家宗门。规则在 pkg/wendao/market.go，挂单表在 model/wendao_market.go。
// 万宝阁只流通宗门的东西，不发也不收游戏币。

const (
	// wendaoMarketPage 是一页列出几单，wendaoMarketTrades 是成交记录列几条。
	wendaoMarketPage   = 30
	wendaoMarketTrades = 20
)

func registerSectMarketRoutes(group *gin.RouterGroup) {
	group.GET("", middleware.GamePollRateLimit("sect-market"), getSectMarket)
	group.POST("/appraise", middleware.GameActionRateLimit("sect-market-appraise"), actSectMarketAppraise)
	group.POST("/list", middleware.GamePlayRateLimit("sect-market"), listSectMarket)
	group.POST("/cancel", middleware.GamePlayRateLimit("sect-market"), cancelSectMarket)
	group.POST("/buy", middleware.GamePlayRateLimit("sect-market"), buySectMarket)
}

func respondMarketError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrWendaoListingTooMany):
		common.ApiErrorI18n(c, i18n.MsgGameMarketTooMany)
	case errors.Is(err, model.ErrWendaoListingGone):
		common.ApiErrorI18n(c, i18n.MsgGameMarketGone)
	case errors.Is(err, model.ErrWendaoListingOwn):
		common.ApiErrorI18n(c, i18n.MsgGameMarketOwn)
	case errors.Is(err, wendao.ErrMarketHall):
		common.ApiErrorI18n(c, i18n.MsgGameMarketHall)
	default:
		respondSectError(c, err)
	}
}

// sectMarketView 是万宝阁页：公开的单(goods 不为空时只列这种货物，page 从 0 起)、指名给自己的单、自己挂着的单与最近的成交，
// 附上这些单里出现的掌门名字。
func sectMarketView(userId int, goods string, page int, includeSect bool) (gin.H, error) {
	listings, err := model.ListWendaoListings(userId, goods, false, page*wendaoMarketPage, wendaoMarketPage+1)
	if err != nil {
		return nil, err
	}
	more := len(listings) > wendaoMarketPage
	if more {
		listings = listings[:wendaoMarketPage]
	}
	offers, err := model.ListWendaoListings(userId, "", true, 0, wendaoMarketPage)
	if err != nil {
		return nil, err
	}
	mine, err := model.ListWendaoOwnListings(userId)
	if err != nil {
		return nil, err
	}
	trades, err := model.ListWendaoTrades(userId, wendaoMarketTrades)
	if err != nil {
		return nil, err
	}
	var ids []int
	for _, group := range [][]model.WendaoListing{listings, offers, mine, trades} {
		for _, row := range group {
			ids = append(ids, row.SellerId, row.BuyerId, row.TargetId)
		}
	}
	names, err := model.GetGameDisplayNames(ids)
	if err != nil {
		return nil, err
	}
	save, err := loadWendaoSave(userId)
	if err != nil {
		return nil, err
	}
	heroEssence := 0
	if save.Hero != nil {
		heroEssence = save.Hero.Essence
	}
	rules := gin.H{
		"min_hall":     wendao.MarketMinHall,
		"max_listings": wendao.MarketMaxListings,
		"tax_pct":      wendao.MarketTaxPct,
		"ttl":          wendao.MarketListingSeconds,
		"max_price":    wendao.MarketMaxPrice,
		"goods":        wendao.MarketGoods,
	}
	now := common.GetTimestamp()
	view := gin.H{"rules": rules, "self": userId, "now": now, "page": page, "more": more,
		"has_hero": save.Hero != nil, "hero_essence": heroEssence,
		"listings": listings, "offers": offers, "mine": mine, "trades": trades, "names": names}
	if includeSect && save.Sect != nil {
		view["sect"] = save.Sect.ViewForUser(userId, now)
	}
	return view, nil
}

func getSectMarket(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var query struct {
		Goods string `form:"goods"`
		Page  int    `form:"page"`
	}
	if err := c.ShouldBindQuery(&query); err != nil || query.Page < 0 || query.Page > 1000 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, ok := wendao.MarketGoodOf(query.Goods); query.Goods != "" && !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	view, err := sectMarketView(c.GetInt("id"), query.Goods, query.Page, false)
	if err != nil {
		respondMarketError(c, err)
		return
	}
	common.ApiSuccess(c, view)
}

// respondSectMarket 只对已提交或锁内核实收据的重放回读视图。此时回读失败，页面只需重新查询。
func respondSectMarket(c *gin.Context, action string, listingId int, requestId string, txErr error) {
	replayed := errors.Is(txErr, wendao.ErrReplayed)
	if txErr != nil && !replayed {
		respondMarketError(c, txErr)
		return
	}
	view, err := sectMarketView(c.GetInt("id"), "", 0, true)
	if err != nil {
		view = gin.H{"refresh_required": true, "action": action}
		if listingId > 0 {
			view["listing_id"] = listingId
		}
		if requestId != "" {
			view["request_id"] = requestId
		}
	}
	if replayed {
		view["replayed"] = true
	}
	common.ApiSuccess(c, view)
}

// tradingSect 读出存档里的宗门，先把产出与主角修为结算到 now(卖的、付的都是现在库房里的)，主殿不够时不能买卖。
func tradingSect(save *wendao.Save, now int64, allianceLevel int) (*wendao.Sect, error) {
	s := save.Sect
	if s == nil {
		return nil, wendao.ErrUnavailable
	}
	s.AllianceLevel = allianceLevel
	save.TickHero(now)
	s.Tick(now)
	return s, s.CanTrade()
}

// listSectMarket 挂一单：货物从宗门里取出来押在万宝阁。target 不为 0 时只卖给这位掌门，可以标 0 灵石赠送。
func listSectMarket(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Goods     string `json:"goods"`
		Count     int    `json:"count"`
		Price     int64  `json:"price"`
		Target    int    `json:"target"`
		RequestId string `json:"request_id,omitempty"`
	}
	userId := c.GetInt("id")
	if decodeGameRequest(c, &req) != nil || req.Target < 0 || req.Target == userId ||
		!wendao.ValidListing(req.Goods, req.Count, req.Price, req.Target > 0) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	sum, err := wendaoRequestSum("market_list", req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if req.Target > 0 {
		names, err := model.GetGameDisplayNames([]int{req.Target})
		if err != nil {
			common.ApiError(c, err)
			return
		}
		if _, ok := names[req.Target]; !ok {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	listing := &model.WendaoListing{SellerId: userId, TargetId: req.Target, Goods: req.Goods, Count: req.Count, Price: req.Price,
		UnitPrice: req.Price * 1000 / int64(req.Count)}
	// 收据与挂单在同一个事务里：网络断了重发同一单时不会再押一份货、多挂一单。
	err = model.CreateWendaoListing(listing, wendao.MarketMaxListings, func(data string, allianceLevel int, at int64) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(requestId, sum, at); err != nil {
				return err
			}
			if _, err := tradingSect(save, at, allianceLevel); err != nil {
				return err
			}
			return save.TakeMarketGoods(req.Goods, req.Count)
		})
	})
	respondSectMarket(c, "list", listing.Id, requestId, err)
}

// 购买和撤单的收据绑定操作和订单号，未带编号的旧客户端仍按订单状态判断。
func readSectMarketOrder(c *gin.Context, action string) (int, wendao.Receipt, error) {
	var req struct {
		Id        int    `json:"id"`
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || req.Id <= 0 {
		return 0, wendao.Receipt{}, wendao.ErrAction
	}
	sum, err := wendaoRequestSum("market_"+action, req.Id)
	return req.Id, wendao.Receipt{Id: req.RequestId, Sum: sum}, err
}

// cancelSectMarket 撤下自己的一单，过期的单也这样取回；货物放回宗门。
func cancelSectMarket(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	id, receipt, err := readSectMarketOrder(c, "cancel")
	if err != nil {
		respondMarketError(c, err)
		return
	}
	_, err = model.CancelWendaoListing(id, c.GetInt("id"), receipt, func(data string, listing *model.WendaoListing, at int64) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(receipt.Id, receipt.Sum, at); err != nil {
				return err
			}
			return save.PutMarketGoods(listing.Goods, listing.Count)
		})
	})
	respondSectMarket(c, "cancel", id, receipt.Id, err)
}

// buySectMarket 买下一单：买家付灵石拿货，卖家收灵石(扣掉抽成)，两边的大事记都记一笔。
func buySectMarket(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	id, receipt, err := readSectMarketOrder(c, "buy")
	if err != nil {
		respondMarketError(c, err)
		return
	}
	_, err = model.BuyWendaoListing(id, c.GetInt("id"), receipt, func(sellerData string, buyerData string, listing *model.WendaoListing, buyerAllianceLevel int, at int64) (string, string, int64, error) {
		sellerSave, err := wendao.ParseSave(sellerData)
		if err != nil {
			return "", "", 0, err
		}
		buyerSave, err := wendao.ParseSave(buyerData)
		if err != nil {
			return "", "", 0, err
		}
		if err := buyerSave.Admit(receipt.Id, receipt.Sum, at); err != nil {
			return "", "", 0, err
		}
		if _, err := tradingSect(buyerSave, at, buyerAllianceLevel); err != nil {
			return "", "", 0, err
		}
		if sellerSave.Sect == nil {
			return "", "", 0, wendao.ErrUnavailable
		}
		tax, err := wendao.SettleMarketTrade(sellerSave, buyerSave, listing.Goods, listing.Count, listing.Price, at)
		if err != nil {
			return "", "", 0, err
		}
		for _, sv := range []*wendao.Save{sellerSave, buyerSave} {
			rollWendaoDailyAt(sv, at)
			sv.Sect.Progress(wendao.TaskTrade, 1)
		}
		sellerEncoded, err := sellerSave.Encode()
		if err != nil {
			return "", "", 0, err
		}
		buyerEncoded, err := buyerSave.Encode()
		return sellerEncoded, buyerEncoded, tax, err
	})
	respondSectMarket(c, "buy", id, receipt.Id, err)
}
