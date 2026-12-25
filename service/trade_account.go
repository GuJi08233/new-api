package service

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/tradesim"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/shopspring/decimal"
)

// TradeHolding 是一个持仓按当前行情的估值。
type TradeHolding struct {
	Symbol    string `json:"symbol"`
	Kind      string `json:"kind"`
	Qty       string `json:"qty"`
	FrozenQty string `json:"frozen_qty"`
	// Cost 是持仓成本(额度单位，含买入手续费)，AvgPrice 是按它算出的持仓均价。
	Cost     int    `json:"cost"`
	AvgPrice string `json:"avg_price"`
	// Price 是估值用的最新价，没有行情时为空，Value 这时按成本计。
	Price string `json:"price"`
	Value int    `json:"value"`
}

// TradeShort 是借币卖出(做空)借着的一种币按当前行情的估值：欠的币(本金加利息)按最新价算出的价值，记成负的现货市值。
type TradeShort struct {
	Symbol    string `json:"symbol"`
	Ticker    string `json:"ticker"`
	Kind      string `json:"kind"`
	Qty       string `json:"qty"`
	Principal string `json:"principal"`
	Interest  string `json:"interest"`
	DailyRate string `json:"daily_rate"`
	// Proceeds 是借着的本金当初卖出到账的钱(额度单位)，AvgPrice 是按它算出的开空均价。
	Proceeds int    `json:"proceeds"`
	AvgPrice string `json:"avg_price"`
	// Price 是估值用的最新价，没有行情时为空，Value 这时按到账的钱计。
	Price string `json:"price"`
	Value int    `json:"value"`
}

// TradeValuation 是模拟盘账户按当前行情的估值，金额都是额度单位。
type TradeValuation struct {
	// Cash 是资金，有全仓合约仓位时可以暂时是负的。
	Cash        int `json:"cash"`
	Frozen      int `json:"frozen"`
	CryptoValue int `json:"crypto_value"`
	StockValue  int `json:"stock_value"`
	// CryptoShort 与 StockShort 是借币卖出欠着的币的价值(正数)，从总资产里减掉；Shorts 是每种币的明细。
	CryptoShort int          `json:"crypto_short"`
	StockShort  int          `json:"stock_short"`
	Shorts      []TradeShort `json:"shorts"`
	// FuturesValue 是合约仓位算进总资产的价值合计：逐仓是保证金加按标记价格的浮动盈亏(最少为 0)，全仓只有浮动盈亏。
	FuturesValue int `json:"futures_value"`
	// PredictionValue 是涨跌预测持仓按能卖出的价格的估值。
	PredictionValue int `json:"prediction_value"`
	// ShortEventValue 是尚未结算的短线事件(PK/极速涨跌/区间/触碰)在途投入总额。
	ShortEventValue int `json:"short_event_value"`
	// SpotDebt 是现货借款的本金加利息(算上到期还没收的)，SpotMargin 是借款本身，SpotRisk 与 SpotLevel 是借款的风险与风险率
	// (见 model.TradeSpotRisk)。SpotPricesFresh 为假时现货盘口不新鲜，风险率算不出来。
	SpotDebt        int                   `json:"spot_debt"`
	SpotMargin      model.TradeSpotMargin `json:"spot_margin"`
	SpotRisk        model.TradeSpotRisk   `json:"spot_risk"`
	SpotLevel       string                `json:"spot_level"`
	SpotPricesFresh bool                  `json:"spot_prices_fresh"`
	// Equity 是总资产，最少为 0。
	Equity   int               `json:"equity"`
	Cross    TradeCrossSummary `json:"cross"`
	Holdings []TradeHolding    `json:"holdings"`
}

// ValueTradeAccount 按当前行情给账户估值。现货市值按最新价乘数量向下取整，没有行情的交易对按成本计，不让估值凭空涨跌；
// 合约仓位按标记价格估值(见 ValueTradeFutures，crossPending 是挂着的全仓开仓委托冻结的钱)。估值只用于展示和快照，转出看资金与
// 全仓占用，不看它。
func ValueTradeAccount(account model.TradeAccount, crossPending int, positions []model.TradePosition, futures []model.TradeFuturesPosition) (TradeValuation, error) {
	return valueTradeAccount(account, crossPending, positions, futures, false, nil)
}

func valueTradeAccount(account model.TradeAccount, crossPending int, positions []model.TradePosition, futures []model.TradeFuturesPosition, accounting bool, prices *sprintPrices) (TradeValuation, error) {
	valuation := TradeValuation{Cash: account.Cash, Frozen: account.Frozen, Holdings: []TradeHolding{}, Shorts: []TradeShort{}}
	perUsd, err := model.TradeQuotaPerUsd()
	if err != nil {
		return valuation, err
	}
	pricing := tradesim.Pricing{QuotaPerUsd: decimal.NewFromInt(int64(perUsd))}
	for _, position := range positions {
		qty := tradesim.QtyFromUnits(position.Qty)
		info, _ := operation_setting.TradeSymbolOf(position.Symbol)
		holding := TradeHolding{
			Symbol:    position.Symbol,
			Kind:      info.Kind,
			Qty:       qty.String(),
			FrozenQty: tradesim.QtyFromUnits(position.FrozenQty).String(),
			Cost:      position.Cost,
			Value:     position.Cost,
		}
		if qty.IsPositive() {
			holding.AvgPrice = decimal.NewFromInt(int64(position.Cost)).Div(pricing.QuotaPerUsd).Div(qty).Round(tradesim.QtyDecimals).String()
		}
		price, ok := tradeMarket.LastPrice(position.Symbol)
		if accounting {
			if prices != nil {
				price, ok = prices.bids[position.Symbol]
			} else {
				price, ok = freshSpotTop(position.Symbol, false)
			}
			if !ok {
				return valuation, model.ErrTradeMarkUnavailable
			}
		}
		if ok {
			value, err := pricing.CreditQuota(price.Mul(qty))
			if err != nil {
				return valuation, err
			}
			holding.Price, holding.Value = price.String(), value
		}
		if info.Kind == operation_setting.TradeKindStock {
			valuation.StockValue += holding.Value
		} else {
			valuation.CryptoValue += holding.Value
		}
		valuation.Holdings = append(valuation.Holdings, holding)
	}
	if _, valuation.FuturesValue, valuation.Cross, err = valueTradeFutures(account.Cash, crossPending, futures, accounting, prices); err != nil {
		return valuation, err
	}
	valuation.Equity = max(0, valuation.Cash+valuation.Frozen+valuation.CryptoValue+valuation.StockValue+valuation.FuturesValue)
	return valuation, nil
}

// ValueTradeUser 读出用户的账户、现货持仓与合约仓位，按当前行情估值。
func ValueTradeUser(userId int) (model.TradeAccount, TradeValuation, error) {
	return valueTradeUser(context.Background(), userId, false)
}

// ValueTradeUserForTransfer 只接受新鲜行情与已确认的预测兑付额，不把展示用的历史成本当作可用于本金结算的资产。
// 返回账户的资产版本供划转事务校验，读取期间发生的持仓或借款变动同样会使估值失效。
func ValueTradeUserForTransfer(ctx context.Context, userId int) (model.TradeAccount, TradeValuation, error) {
	return valueTradeUser(ctx, userId, true)
}

func valueTradeUser(ctx context.Context, userId int, accounting bool) (model.TradeAccount, TradeValuation, error) {
	account, err := model.GetTradeAccount(userId)
	if err != nil {
		return account, TradeValuation{}, err
	}
	positions, err := model.GetTradePositions(userId)
	if err != nil {
		return account, TradeValuation{}, err
	}
	loans, err := model.GetTradeSpotAssetLoans([]int{userId})
	if err != nil {
		return account, TradeValuation{}, err
	}
	if accounting && (len(positions) > 0 || len(loans) > 0) {
		// 从节点平时不确认盘口；有现货资产需要记账估值时，在本次请求内确认连接上的旧推送已经收齐。
		staleMs := operation_setting.GetTradeSetting().StaleMs
		if staleMs <= 0 {
			staleMs = 3000
		}
		tradeMarket.mu.RLock()
		synced, connected := tradeMarket.bookSyncedAt, tradeMarket.connected
		tradeMarket.mu.RUnlock()
		if !connected || time.Since(synced) >= time.Duration(staleMs)*time.Millisecond/2 {
			if err := tradeMarket.awaitFreshBook(ctx, time.Now(), staleMs); err != nil {
				return account, TradeValuation{}, model.ErrTradeMarkUnavailable
			}
		}
	}
	futures, err := model.GetTradeFuturesPositions(userId)
	if err != nil {
		return account, TradeValuation{}, err
	}
	pending, err := model.ListTradeFuturesCrossPending([]int{userId})
	if err != nil {
		return account, TradeValuation{}, err
	}
	valuation, err := valueTradeAccount(account, pending[userId], positions, futures, accounting, nil)
	if err != nil {
		return account, valuation, err
	}
	loan, err := model.GetTradeSpotMargin(userId)
	if err != nil {
		return account, valuation, err
	}
	predictions, err := model.ListTradePredictionPositionsOf([]int{userId})
	if err != nil {
		return account, valuation, err
	}
	seriesPredictions, err := model.ListTradePredictionSeriesPositionsOf([]int{userId})
	if err != nil {
		return account, valuation, err
	}
	shortOrders, err := model.ListActiveTradeShortOrdersOf([]int{userId})
	if err != nil {
		return account, valuation, err
	}
	err = valueTradeFinancing(&valuation, loan, loans, positions, predictions, seriesPredictions, shortOrders, accounting, nil)
	return account, valuation, err
}

// valueTradeFinancing 把预测持仓、短线事件在途单、现货借款与借币卖出欠着的币算进总资产，算出借款的风险率。有借款时把钱转出去(转回额度、给
// 合约或预测用)之后风险率不能低于 2，要留下的资金从全仓可用与可转出里扣掉；现货盘口不新鲜、风险率算不出来时这两项按 0 算。
// 预测与短线事件持仓不能作抵押。
func valueTradeFinancing(valuation *TradeValuation, loan model.TradeSpotMargin, loans []model.TradeSpotAssetLoan, spots []model.TradePosition, predictions []model.TradePredictionPosition, seriesPredictions []model.TradePredictionSeriesPosition, shortOrders []model.TradeShortOrder, accounting bool, prices *sprintPrices) error {
	now := common.GetTimestamp()
	if prices != nil {
		now = prices.at
		if !prices.joining {
			// 未到期按投入额计，已到期尚未定价的注单不能当成保本。
			for _, order := range shortOrders {
				if order.ExpiresAt <= now {
					return model.ErrTradeMarkUnavailable
				}
			}
		}
	}
	loan, err := model.AccruedTradeSpotMargin(loan, now)
	if err != nil {
		return err
	}
	if loans, err = model.AccruedTradeSpotAssetLoans(loans, now); err != nil {
		return err
	}
	valuation.SpotMargin, valuation.SpotDebt = loan, loan.Principal+loan.Interest
	btcPredValue, err := valueTradePredictions(predictions, accounting)
	if err != nil {
		return err
	}
	seriesPredValue, err := valueTradeSeriesPredictions(seriesPredictions, accounting)
	if err != nil {
		return err
	}
	if btcPredValue >= common.MaxQuota-seriesPredValue {
		return model.ErrTradeAmountInvalid
	}
	valuation.PredictionValue = btcPredValue + seriesPredValue
	valuation.ShortEventValue, err = valueTradeShortOrders(shortOrders, accounting && (prices == nil || prices.joining))
	if err != nil {
		return err
	}
	if err = valueTradeShorts(valuation, loans, accounting, prices); err != nil {
		return err
	}
	valuation.Equity = max(0, valuation.Cash+valuation.Frozen+valuation.CryptoValue+valuation.StockValue+valuation.FuturesValue+valuation.PredictionValue+valuation.ShortEventValue-
		valuation.SpotDebt-valuation.CryptoShort-valuation.StockShort)
	valuation.SpotPricesFresh = true
	if prices != nil || (valuation.SpotDebt == 0 && len(valuation.Shorts) == 0) {
		return nil
	}
	risk, err := model.TradeSpotRiskOf(loan, loans, valuation.Cross.Withdrawable, spots, tradeFuturesMarks{market: futuresMarket})
	if errors.Is(err, model.ErrTradeMarkUnavailable) {
		valuation.SpotPricesFresh = false
		valuation.Cross.Available = min(valuation.Cross.Available, 0)
		valuation.Cross.Withdrawable = 0
		return nil
	}
	if err != nil {
		return err
	}
	valuation.SpotRisk, valuation.SpotLevel = risk, risk.Level().StringFixed(4)
	reserve := risk.Reserve(model.TradeSpotTransferLevel)
	valuation.Cross.Available -= reserve
	valuation.Cross.Withdrawable = max(0, valuation.Cross.Withdrawable-reserve)
	return nil
}

// valueTradeShorts 按最新价给借币卖出欠着的币估值(向上取整，欠的按多算)，没有行情的按当初卖出到账的钱计。
func valueTradeShorts(valuation *TradeValuation, loans []model.TradeSpotAssetLoan, accounting bool, prices *sprintPrices) error {
	perUsd, err := model.TradeQuotaPerUsd()
	if err != nil {
		return err
	}
	pricing := tradesim.Pricing{QuotaPerUsd: decimal.NewFromInt(int64(perUsd))}
	for _, loan := range loans {
		if loan.Debt() <= 0 {
			continue
		}
		qty := tradesim.QtyFromUnits(loan.Debt())
		info, _ := operation_setting.TradeSymbolOf(loan.Symbol)
		short := TradeShort{
			Symbol:    loan.Symbol,
			Ticker:    info.Ticker,
			Kind:      info.Kind,
			Qty:       qty.String(),
			Principal: tradesim.QtyFromUnits(loan.Principal).String(),
			Interest:  tradesim.QtyFromUnits(loan.Interest).String(),
			DailyRate: loan.DailyRate,
			Proceeds:  loan.Proceeds,
			Value:     loan.Proceeds,
		}
		if loan.Principal > 0 {
			short.AvgPrice = decimal.NewFromInt(int64(loan.Proceeds)).Div(pricing.QuotaPerUsd).Div(tradesim.QtyFromUnits(loan.Principal)).Round(tradesim.QtyDecimals).String()
		}
		price, ok := tradeMarket.LastPrice(loan.Symbol)
		if accounting {
			if prices != nil {
				price, ok = prices.asks[loan.Symbol]
			} else {
				price, ok = freshSpotTop(loan.Symbol, true)
			}
			if !ok {
				return model.ErrTradeMarkUnavailable
			}
		}
		if ok {
			value, err := pricing.DebitQuota(price.Mul(qty))
			if err != nil {
				return err
			}
			short.Price, short.Value = price.String(), value
		}
		if info.Kind == operation_setting.TradeKindStock {
			valuation.StockShort += short.Value
		} else {
			valuation.CryptoShort += short.Value
		}
		valuation.Shorts = append(valuation.Shorts, short)
	}
	return nil
}

// 报名、实时榜及终榜对同一批用户共用一份买一、卖一和合约标记价格。
type sprintPrices struct {
	at                int64
	joining           bool
	bids, asks, marks map[string]decimal.Decimal
}

func valueSprintEquity(ctx context.Context, ids []int, joining bool) (map[int]model.TradeEquity, int64, error) {
	var accounts []model.TradeAccount
	if err := model.DB.Where("user_id IN ?", ids).Order("user_id").Find(&accounts).Error; err != nil {
		return nil, 0, err
	}
	if len(accounts) != len(ids) {
		return nil, 0, model.ErrTradeValuationStale
	}
	prices := &sprintPrices{joining: joining, bids: map[string]decimal.Decimal{}, asks: map[string]decimal.Decimal{}, marks: map[string]decimal.Decimal{}}
	vals, err := valueTradeAccountsWithPrices(ctx, accounts, prices)
	if err != nil {
		return nil, 0, err
	}
	var current []model.TradeAccount
	if err := model.DB.Where("user_id IN ?", ids).Order("user_id").Find(&current).Error; err != nil {
		return nil, 0, err
	}
	if !slices.Equal(accounts, current) {
		return nil, 0, model.ErrTradeValuationStale
	}
	result := make(map[int]model.TradeEquity, len(accounts))
	for i, account := range accounts {
		result[account.UserId] = model.TradeEquity{Value: vals[i].Equity, Known: true, Account: account}
	}
	return result, prices.at, nil
}

func (prices *sprintPrices) capture(ctx context.Context, needSpot bool) error {
	staleMs := operation_setting.GetTradeSetting().StaleMs
	if staleMs <= 0 {
		staleMs = 3000
	}
	maxAge := time.Duration(staleMs) * time.Millisecond
	if needSpot {
		tradeMarket.mu.RLock()
		fresh := tradeMarket.connected && time.Since(tradeMarket.bookSyncedAt) < maxAge/2
		tradeMarket.mu.RUnlock()
		if !fresh && tradeMarket.awaitFreshBook(ctx, time.Now(), staleMs) != nil {
			return model.ErrTradeMarkUnavailable
		}
	}
	tradeMarket.mu.RLock()
	defer tradeMarket.mu.RUnlock()
	futuresMarket.mu.RLock()
	defer futuresMarket.mu.RUnlock()
	now := time.Now()
	prices.at = now.Unix()
	if needSpot {
		if !tradeMarket.connected || now.Sub(tradeMarket.bookSyncedAt) > maxAge {
			return model.ErrTradeMarkUnavailable
		}
		for symbol, book := range tradeMarket.books {
			if len(book.bids) > 0 && book.bids[0].Price.IsPositive() {
				prices.bids[symbol] = book.bids[0].Price
			}
			if len(book.asks) > 0 && book.asks[0].Price.IsPositive() {
				prices.asks[symbol] = book.asks[0].Price
			}
		}
	}
	if futuresMarket.dataConnected {
		for symbol, mark := range futuresMarket.marks {
			if now.Sub(mark.received) <= maxAge && mark.Mark.IsPositive() {
				prices.marks[symbol] = mark.Mark
			}
		}
	}
	return nil
}

// valueTradeAccounts 读出一批账户的现货持仓、合约仓位与全仓开仓委托冻结的钱，按当前行情逐个估值，顺序与 accounts 相同。
func valueTradeAccounts(accounts []model.TradeAccount) ([]TradeValuation, error) {
	return valueTradeAccountsWithPrices(context.Background(), accounts, nil)
}

func valueTradeAccountsWithPrices(ctx context.Context, accounts []model.TradeAccount, prices *sprintPrices) ([]TradeValuation, error) {
	userIds := make([]int, len(accounts))
	for i, account := range accounts {
		userIds[i] = account.UserId
	}
	positions, err := model.ListTradePositionsOf(userIds)
	if err != nil {
		return nil, err
	}
	futures, err := model.ListTradeFuturesPositionsOf(userIds)
	if err != nil {
		return nil, err
	}
	pending, err := model.ListTradeFuturesCrossPending(userIds)
	if err != nil {
		return nil, err
	}
	loans, err := model.ListTradeSpotMarginsOf(userIds)
	if err != nil {
		return nil, err
	}
	assetLoans, err := model.GetTradeSpotAssetLoans(userIds)
	if err != nil {
		return nil, err
	}
	assetLoansByUser := map[int][]model.TradeSpotAssetLoan{}
	for _, loan := range assetLoans {
		assetLoansByUser[loan.UserId] = append(assetLoansByUser[loan.UserId], loan)
	}
	predictions, err := model.ListTradePredictionPositionsOf(userIds)
	if err != nil {
		return nil, err
	}
	seriesPredictions, err := model.ListTradePredictionSeriesPositionsOf(userIds)
	if err != nil {
		return nil, err
	}
	shortOrders, err := model.ListActiveTradeShortOrdersOf(userIds)
	if err != nil {
		return nil, err
	}
	loansByUser := make(map[int]model.TradeSpotMargin, len(loans))
	for _, loan := range loans {
		loansByUser[loan.UserId] = loan
	}
	predictionsByUser := make(map[int][]model.TradePredictionPosition)
	for _, position := range predictions {
		predictionsByUser[position.UserId] = append(predictionsByUser[position.UserId], position)
	}
	seriesByUser := make(map[int][]model.TradePredictionSeriesPosition)
	for _, position := range seriesPredictions {
		seriesByUser[position.UserId] = append(seriesByUser[position.UserId], position)
	}
	shortByUser := make(map[int][]model.TradeShortOrder)
	for _, ord := range shortOrders {
		shortByUser[ord.UserId] = append(shortByUser[ord.UserId], ord)
	}
	positionsByUser := map[int][]model.TradePosition{}
	for _, position := range positions {
		positionsByUser[position.UserId] = append(positionsByUser[position.UserId], position)
	}
	futuresByUser := map[int][]model.TradeFuturesPosition{}
	for _, position := range futures {
		futuresByUser[position.UserId] = append(futuresByUser[position.UserId], position)
	}
	if prices != nil {
		if err := prices.capture(ctx, len(positions) > 0 || len(assetLoans) > 0); err != nil {
			return nil, err
		}
	}
	valuations := make([]TradeValuation, len(accounts))
	for i, account := range accounts {
		valuations[i], err = valueTradeAccount(account, pending[account.UserId], positionsByUser[account.UserId], futuresByUser[account.UserId], prices != nil, prices)
		if err != nil {
			return nil, err
		}
		if err = valueTradeFinancing(&valuations[i], loansByUser[account.UserId], assetLoansByUser[account.UserId], positionsByUser[account.UserId],
			predictionsByUser[account.UserId], seriesByUser[account.UserId], shortByUser[account.UserId], prices != nil, prices); err != nil {
			return nil, err
		}
	}
	return valuations, nil
}

// tradeSnapshotOf 按估值与这一天的资金流拼出一份快照：现货的资金流按交易对的种类分到加密货币与美股代币，借币卖出欠着的币按负的
// 市值记进对应的种类，借币卖出到账与买回还币的资金流也在那一类里，分类盈亏加起来仍等于总资产的变化。
func tradeSnapshotOf(account model.TradeAccount, valuation TradeValuation, day string, flows []model.TradeSymbolFlow, futuresFlow int) model.TradeSnapshot {
	snapshot := model.TradeSnapshot{
		UserId:          account.UserId,
		Day:             day,
		Equity:          valuation.Equity,
		Cash:            valuation.Cash + valuation.Frozen,
		CryptoValue:     valuation.CryptoValue - valuation.CryptoShort,
		StockValue:      valuation.StockValue - valuation.StockShort,
		FuturesValue:    valuation.FuturesValue,
		FuturesFlow:     futuresFlow,
		PredictionValue: valuation.PredictionValue,
		SpotDebt:        valuation.SpotDebt,
		NetIn:           account.TotalIn - account.TotalOut + account.BonusPrincipal,
		CreatedAt:       common.GetTimestamp(),
	}
	for _, flow := range flows {
		if info, _ := operation_setting.TradeSymbolOf(flow.Symbol); info.Kind == operation_setting.TradeKindStock {
			snapshot.StockFlow += flow.Amount
		} else {
			snapshot.CryptoFlow += flow.Amount
		}
	}
	return snapshot
}

// LiveTradeSnapshot 按此刻的估值和今天到现在的资金流算出今天的"快照"，不落库。
func LiveTradeSnapshot(userId int, day string, dayStart int64, now int64) (model.TradeSnapshot, error) {
	account, valuation, err := ValueTradeUser(userId)
	if err != nil {
		return model.TradeSnapshot{}, err
	}
	flows, err := model.ListTradeSymbolFlows([]int{userId}, dayStart, now+1)
	if err != nil {
		return model.TradeSnapshot{}, err
	}
	futuresFlows, err := model.ListTradeFuturesFlows([]int{userId}, dayStart, now+1)
	if err != nil {
		return model.TradeSnapshot{}, err
	}
	futuresFlow := 0
	for _, flow := range futuresFlows {
		futuresFlow += flow.Amount
	}
	snapshot := tradeSnapshotOf(account, valuation, day, flows, futuresFlow)
	financialFlows, err := model.ListTradeFinancialFlows([]int{userId}, dayStart, now+1)
	if err != nil {
		return model.TradeSnapshot{}, err
	}
	for _, flow := range financialFlows {
		if flow.Type == model.TradeLedgerSpotLoan || flow.Type == model.TradeLedgerSpotRepay {
			snapshot.SpotFinanceFlow += flow.Amount
		} else {
			snapshot.PredictionFlow += flow.Amount
		}
	}
	return snapshot, nil
}

// tradeSnapshotBatch 是拍快照时每批处理的账户数。
const tradeSnapshotBatch = 200

// TakeTradeSnapshots 给所有模拟盘账户拍一份 day 结束时的快照，[start, end) 是这一天的时间范围，持仓按当前行情估值。
// 拍完记下这一天，返回拍了多少个账户。中途失败时已经写入的快照保留，下次重拍会覆盖。
func TakeTradeSnapshots(ctx context.Context, day string, start int64, end int64) (int, error) {
	total, after := 0, 0
	for {
		if err := ctx.Err(); err != nil {
			return total, err
		}
		accounts, err := model.ListTradeAccounts(after, tradeSnapshotBatch)
		if err != nil {
			return total, err
		}
		if len(accounts) == 0 {
			break
		}
		valuations, err := valueTradeAccounts(accounts)
		if err != nil {
			return total, err
		}
		userIds := make([]int, len(accounts))
		for i, account := range accounts {
			userIds[i] = account.UserId
		}
		flows, err := model.ListTradeSymbolFlows(userIds, start, end)
		if err != nil {
			return total, err
		}
		futuresFlows, err := model.ListTradeFuturesFlows(userIds, start, end)
		if err != nil {
			return total, err
		}
		flowsByUser := map[int][]model.TradeSymbolFlow{}
		for _, flow := range flows {
			flowsByUser[flow.UserId] = append(flowsByUser[flow.UserId], flow)
		}
		futuresFlowByUser := map[int]int{}
		for _, flow := range futuresFlows {
			futuresFlowByUser[flow.UserId] += flow.Amount
		}
		financialFlows, err := model.ListTradeFinancialFlows(userIds, start, end)
		if err != nil {
			return total, err
		}
		predictionFlowByUser, financingFlowByUser := map[int]int{}, map[int]int{}
		for _, flow := range financialFlows {
			if flow.Type == model.TradeLedgerSpotLoan || flow.Type == model.TradeLedgerSpotRepay {
				financingFlowByUser[flow.UserId] += flow.Amount
			} else {
				predictionFlowByUser[flow.UserId] += flow.Amount
			}
		}
		snapshots := make([]model.TradeSnapshot, 0, len(accounts))
		for i, account := range accounts {
			snapshot := tradeSnapshotOf(account, valuations[i], day, flowsByUser[account.UserId], futuresFlowByUser[account.UserId])
			snapshot.PredictionFlow, snapshot.SpotFinanceFlow = predictionFlowByUser[account.UserId], financingFlowByUser[account.UserId]
			snapshots = append(snapshots, snapshot)
		}
		if err := model.SaveTradeSnapshots(snapshots); err != nil {
			return total, err
		}
		total += len(accounts)
		after = accounts[len(accounts)-1].UserId
	}
	return total, model.MarkTradeSnapshotDay(day, total)
}
