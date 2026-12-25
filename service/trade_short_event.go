package service

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/binance"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
)

// TradePKMatchup 描述一场热门资产对决擂台。
type TradePKMatchup struct {
	Id      string `json:"id"`
	Title   string `json:"title"`
	SymbolA string `json:"symbol_a"`
	TickerA string `json:"ticker_a"`
	SymbolB string `json:"symbol_b"`
	TickerB string `json:"ticker_b"`
}

var TradePKMatchups = []TradePKMatchup{
	{Id: "ant_vs_openai", Title: "Anthropic vs OpenAI", SymbolA: "ANTUSDT", TickerA: "ANT", SymbolB: "OPENAIUSDT", TickerB: "OPENAI"},
	{Id: "nvda_vs_amd", Title: "英伟达 vs 超威半导体", SymbolA: "NVDAUSDT", TickerA: "NVDA", SymbolB: "AMDUSDT", TickerB: "AMD"},
	{Id: "nvda_vs_tsm", Title: "英伟达 vs 台积电", SymbolA: "NVDAUSDT", TickerA: "NVDA", SymbolB: "TSMUSDT", TickerB: "TSM"},
	{Id: "googl_vs_msft", Title: "谷歌 vs 微软", SymbolA: "GOOGLUSDT", TickerA: "GOOGL", SymbolB: "MSFTUSDT", TickerB: "MSFT"},
	{Id: "btc_vs_eth", Title: "比特币 vs 以太坊", SymbolA: "BTCUSDT", TickerA: "BTC", SymbolB: "ETHUSDT", TickerB: "ETH"},
	{Id: "btc_vs_xau", Title: "比特币 vs 现货黄金", SymbolA: "BTCUSDT", TickerA: "BTC", SymbolB: "XAUUSDT", TickerB: "XAU"},
	{Id: "zhipu_vs_moonshot", Title: "智谱 AI vs 月之暗面", SymbolA: "ZHIPUUSDT", TickerA: "ZHIPU", SymbolB: "MOONSHOTUSDT", TickerB: "MOONSHOT"},
	{Id: "baba_vs_tencent", Title: "阿里巴巴 vs 腾讯", SymbolA: "BABAUSDT", TickerA: "BABA", SymbolB: "TENCENTUSDT", TickerB: "TENCENT"},
}

var (
	tradeShortFlashDurations = []int64{60, 180, 300, 900, 3600}
	tradeShortPKDurations    = []int64{300, 900, 3600}
	tradeShortRangeDurations = []int64{900, 3600, 14400}
	tradeShortTouchDurations = []int64{900, 3600}

	tradeShortFeaturedSymbols = []string{"BTCUSDT", "ETHUSDT", "SOLUSDT", "NVDAUSDT", "ANTUSDT", "OPENAIUSDT", "XAUUSDT"}

	// 即时短线只允许流动性充足的盘口(买卖点差 <= 20 bps)，杜绝清淡或休市标的宽点差跳价套利。
	tradeShortMaxSpreadBps = decimal.NewFromInt(20)
	// 永续合约即时单禁止跨越 |资金费率| >= 0.03% 的资金费结算点，杜绝除息跳空套利。
	tradeShortMaxFundingRate = decimal.RequireFromString("0.0003")
)

const (
	// 短线事件结算若行情连续 15 分钟彻底不可用，超时自动退还本金，防止资金永久冻结。
	tradeShortFallbackRefundSec = int64(900)
	// 优先等候截止前采集的盘口落库，超时仅允许完整对齐的历史窗口。
	tradeShortLiveSettleGraceSec = int64(15)
	// 行情暂时缺失的单据短时退避，避免坏币种堆积在队列头部阻塞其他健康币种结算。
	tradeShortSettleBackoffSec = int64(15)
)

var (
	tradeShortBackoffMu sync.Mutex
	tradeShortBackoff   = map[int]int64{}
)

func tradeShortRangeThresholdBps(durationSec int64) int {
	switch durationSec {
	case 900:
		return 50 // ±0.5%
	case 3600:
		return 150 // ±1.5%
	default:
		return 250 // ±2.5%
	}
}

func tradeShortTouchThresholdBps(durationSec int64) int {
	if durationSec <= 900 {
		return 100 // ±1.0%
	}
	return 200 // ±2.0%
}

// TradeShortPoolRoundView 是给前端展示的共享奖池局信息(含当前各选项资金池、实时预估赔率与倒计时)。
type TradeShortPoolRoundView struct {
	model.TradeShortRound
	Pools       map[string]int     `json:"pools"`
	Multipliers map[string]float64 `json:"multipliers"`
	PriceA      string             `json:"price_a"`
	PriceB      string             `json:"price_b"`
	Locked      bool               `json:"locked"`
}

// resolveShortEventMarket 为短线品种确定唯一规范行情源(spot 或 futures)及对应 Binance 代码。
// 同名主流币优先走现货(无永续资金费除息跳空)；仅在永续开放时允许使用永续数据源；下单、盘中监控与到期结算严格同源，消除跨市场基差套利。
func resolveShortEventMarket(symbol string, setting *operation_setting.TradeSetting) (source string, market *TradeMarket, binanceSymbol string, ok bool) {
	if symbol == "" || setting == nil {
		return "", nil, "", false
	}
	if _, isSpot := operation_setting.TradeSymbolOf(symbol); isSpot && setting.SymbolEnabled(symbol) {
		return model.TradeShortSourceSpot, tradeMarket, symbol, true
	}
	if info, isFut := operation_setting.TradeFuturesSymbolOf(symbol); isFut {
		if setting.FuturesEnabled && slices.Contains(setting.FuturesSymbols, symbol) {
			return model.TradeShortSourceFutures, futuresMarket, symbol, true
		}
		if info.Symbol != "" && setting.SymbolEnabled(info.Symbol) {
			return model.TradeShortSourceSpot, tradeMarket, info.Symbol, true
		}
	}
	return "", nil, "", false
}

// shortEventMarketClient 按已记录的规范数据源返回对应的行情中心与 Binance 交易对，绝不跨市场切换。
func shortEventMarketClient(sourceMarket, symbol string) (market *TradeMarket, binanceSymbol string, ok bool) {
	switch sourceMarket {
	case model.TradeShortSourceSpot:
		if _, isSpot := operation_setting.TradeSymbolOf(symbol); isSpot {
			return tradeMarket, symbol, true
		}
		if info, isFut := operation_setting.TradeFuturesSymbolOf(symbol); isFut && info.Symbol != "" {
			return tradeMarket, info.Symbol, true
		}
		return nil, "", false
	case model.TradeShortSourceFutures:
		if _, isFut := operation_setting.TradeFuturesSymbolOf(symbol); isFut {
			return futuresMarket, symbol, true
		}
		if info, isSpot := operation_setting.TradeSymbolOf(symbol); isSpot && info.Futures != "" {
			return futuresMarket, info.Futures, true
		}
		return nil, "", false
	default:
		// 兼容升级前未写 source_market 的历史单。
		_, m, sym, found := resolveShortEventMarket(symbol, operation_setting.GetTradeSetting())
		return m, sym, found
	}
}

func tradeShortSymbolAllowed(symbol string, setting *operation_setting.TradeSetting) bool {
	_, _, _, ok := resolveShortEventMarket(symbol, setting)
	return ok
}

// shortEventLiveMidPrice 从指定规范市场读取实时盘口中间价(买一与卖一均值)，避免使用滞后的 24h miniTicker 成交价。
func shortEventLiveMidPrice(sourceMarket, symbol string) (decimal.Decimal, bool) {
	market, binanceSym, ok := shortEventMarketClient(sourceMarket, symbol)
	if !ok {
		return decimal.Zero, false
	}
	mid, _, ok := market.FreshMidPrice(binanceSym)
	return mid, ok
}

// currentAssetReferencePrice 读取品种最新参考价(仅用于前端展示，优先规范市场的实时盘口中间价)。
func currentAssetReferencePrice(symbol string) (decimal.Decimal, bool) {
	source, market, binanceSym, ok := resolveShortEventMarket(symbol, operation_setting.GetTradeSetting())
	if ok {
		if mid, _, okMid := market.FreshMidPrice(binanceSym); okMid {
			return mid, true
		}
		if p, okLast := market.LastPrice(binanceSym); okLast && p.IsPositive() {
			return p, true
		}
		if source == model.TradeShortSourceFutures {
			if mark, okMark := market.MarkPrice(binanceSym); okMark && mark.Mark.IsPositive() {
				return mark.Mark, true
			}
		}
	}
	if p, ok := tradeMarket.LastPrice(symbol); ok && p.IsPositive() {
		return p, true
	}
	if p, ok := futuresMarket.LastPrice(symbol); ok && p.IsPositive() {
		return p, true
	}
	if mark, ok := futuresMarket.MarkPrice(symbol); ok && mark.Mark.IsPositive() {
		return mark.Mark, true
	}
	return decimal.Zero, false
}

// shortQuoteLeg 是订单绑定的行情源。PK 两腿在同一读锁区间取样。
type shortQuoteLeg struct {
	market *TradeMarket
	symbol string
}

func (leg shortQuoteLeg) priceLocked(at time.Time, maxAge time.Duration, expiresAt int64) (string, error) {
	m := leg.market
	if m == nil || m.bookSyncedAt.After(at) || at.Sub(m.bookSyncedAt) > maxAge {
		return "", ErrTradeMarketStale
	}
	mid, spread, ok := m.midPriceLocked(leg.symbol)
	if !ok {
		return "", ErrTradeMarketUnavailable
	}
	if spread.GreaterThan(tradeShortMaxSpreadBps) {
		return "", model.ErrTradeShortSpreadTooWide
	}
	if expiresAt > 0 && m.futures {
		mark, ok := m.marks[leg.symbol]
		if !ok || !m.dataConnected || mark.received.Before(m.dataConnectedAt) || at.Sub(mark.received) > maxAge || mark.received.After(at) ||
			!mark.Mark.IsPositive() || mark.NextFundingTime <= at.UnixMilli() {
			return "", ErrTradeMarketStale
		}
		if mark.NextFundingTime/1000 <= expiresAt+5 && mark.FundingRate.Abs().GreaterThanOrEqual(tradeShortMaxFundingRate) {
			return "", model.ErrTradeShortFundingWindow
		}
	}
	return mid.String(), nil
}

func shortQuote(a, b shortQuoteLeg, at time.Time, maxAge time.Duration, expiresAt int64) (string, string, error) {
	tradeMarket.mu.RLock()
	defer tradeMarket.mu.RUnlock()
	futuresMarket.mu.RLock()
	defer futuresMarket.mu.RUnlock()
	if time.Now().Unix() != at.Unix() {
		return "", "", ErrTradeMarketStale
	}
	priceA, err := a.priceLocked(at, maxAge, expiresAt)
	if err != nil || b.market == nil {
		return priceA, "", err
	}
	priceB, err := b.priceLocked(at, maxAge, expiresAt)
	return priceA, priceB, err
}

// 只取完全闭合的 [start,end) 整分钟，缓存与展示查询隔离，避免复用封盘前的未完成柱。
func fetchShortEventBar(ctx context.Context, sourceMarket, symbol string, startSec, endSec int64) (openP, closeP, highP, lowP decimal.Decimal, ok bool) {
	market, binanceSym, found := shortEventMarketClient(sourceMarket, symbol)
	if !found || startSec%60 != 0 || endSec%60 != 0 || endSec <= startSec || endSec-startSec > 500*60 || common.GetTimestamp() <= endSec {
		return
	}
	bars, err := market.cachedKlines(ctx, binanceSym, "1m", int((endSec-startSec)/60), endSec*1000-1, 5*time.Second)
	if err != nil {
		return
	}
	return shortEventWindow(bars, startSec, endSec)
}

func shortEventWindow(bars []binance.Kline, startSec, endSec int64) (openP, closeP, highP, lowP decimal.Decimal, ok bool) {
	if len(bars) == 0 || startSec%60 != 0 || int64(len(bars))*60 != endSec-startSec {
		return
	}
	for i, bar := range bars {
		if bar.OpenTime != startSec*1000+int64(i)*60000 || bar.CloseTime != bar.OpenTime+59999 ||
			!bar.Low.IsPositive() || bar.Low.GreaterThan(bar.Open) || bar.Low.GreaterThan(bar.Close) ||
			bar.High.LessThan(bar.Open) || bar.High.LessThan(bar.Close) {
			return
		}
		if i == 0 {
			openP, highP, lowP = bar.Open, bar.High, bar.Low
		}
		highP = decimal.Max(highP, bar.High)
		lowP = decimal.Min(lowP, bar.Low)
		closeP = bar.Close
	}
	ok = true
	return
}

// GetTradeShortPoolRounds 自动确保下一轮可投注的共享奖池局存在(开赛瞬间即封盘，LockTime == StartTime，彻底零盘中偷跑)，
// 同时展示仍有注单正在进行中的当期局。支持 PK 擂台、区间竞猜与极速触碰三类零平台对赌奖池。
func GetTradeShortPoolRounds(kind string, durationSec int64) ([]TradeShortPoolRoundView, error) {
	setting := operation_setting.GetTradeSetting()
	now := common.GetTimestamp()
	if durationSec <= 0 {
		durationSec = 900
	}
	var rounds []*model.TradeShortRound
	appendActiveIfExists := func(roundKey string) {
		var existing model.TradeShortRound
		if err := model.DB.Where("round_key = ? AND status = ? AND total_pool > 0", roundKey, model.TradeShortRoundOpen).First(&existing).Error; err == nil {
			rounds = append(rounds, &existing)
		}
	}
	switch kind {
	case model.TradeShortKindPK:
		if durationSec != 900 && durationSec != 3600 {
			durationSec = 900
		}
		windowStart := now / durationSec * durationSec
		nextStart := windowStart + durationSec
		for _, m := range TradePKMatchups {
			srcA, _, _, okA := resolveShortEventMarket(m.SymbolA, setting)
			srcB, _, _, okB := resolveShortEventMarket(m.SymbolB, setting)
			if !okA || !okB {
				continue
			}
			appendActiveIfExists(fmt.Sprintf("pk:%s:%d:%d", m.Id, durationSec, windowStart))
			r, err := model.EnsureTradeShortRound(model.TradeShortRound{
				RoundKey:      fmt.Sprintf("pk:%s:%d:%d", m.Id, durationSec, nextStart),
				Kind:          model.TradeShortKindPK,
				Title:         m.Title,
				SymbolA:       m.SymbolA,
				SymbolB:       m.SymbolB,
				SourceMarketA: srcA,
				SourceMarketB: srcB,
				DurationSec:   durationSec,
				LockTime:      nextStart, // 开赛瞬间封盘，彻底杜绝盘中看着走势下注。
				StartTime:     nextStart,
				EndTime:       nextStart + durationSec,
				FeeBps:        setting.ShortEventFeeBps,
				Status:        model.TradeShortRoundOpen,
			})
			if err == nil {
				rounds = append(rounds, r)
			}
		}
	case model.TradeShortKindRange:
		if durationSec != 900 && durationSec != 3600 && durationSec != 14400 {
			durationSec = 3600
		}
		windowStart := now / durationSec * durationSec
		nextStart := windowStart + durationSec
		threshold := tradeShortRangeThresholdBps(durationSec)
		for _, sym := range tradeShortFeaturedSymbols {
			srcA, _, _, okA := resolveShortEventMarket(sym, setting)
			if !okA {
				continue
			}
			appendActiveIfExists(fmt.Sprintf("range:%s:%d:%d", sym, durationSec, windowStart))
			r, err := model.EnsureTradeShortRound(model.TradeShortRound{
				RoundKey:      fmt.Sprintf("range:%s:%d:%d", sym, durationSec, nextStart),
				Kind:          model.TradeShortKindRange,
				Title:         sym,
				SymbolA:       sym,
				SourceMarketA: srcA,
				DurationSec:   durationSec,
				LockTime:      nextStart,
				StartTime:     nextStart,
				EndTime:       nextStart + durationSec,
				ThresholdBps:  threshold,
				FeeBps:        setting.ShortEventFeeBps,
				Status:        model.TradeShortRoundOpen,
			})
			if err == nil {
				rounds = append(rounds, r)
			}
		}
	case model.TradeShortKindTouch:
		if durationSec != 900 && durationSec != 3600 {
			durationSec = 900
		}
		windowStart := now / durationSec * durationSec
		nextStart := windowStart + durationSec
		threshold := tradeShortTouchThresholdBps(durationSec)
		for _, sym := range tradeShortFeaturedSymbols {
			srcA, _, _, okA := resolveShortEventMarket(sym, setting)
			if !okA {
				continue
			}
			appendActiveIfExists(fmt.Sprintf("touch:%s:%d:%d", sym, durationSec, windowStart))
			r, err := model.EnsureTradeShortRound(model.TradeShortRound{
				RoundKey:      fmt.Sprintf("touch:%s:%d:%d", sym, durationSec, nextStart),
				Kind:          model.TradeShortKindTouch,
				Title:         sym,
				SymbolA:       sym,
				SourceMarketA: srcA,
				DurationSec:   durationSec,
				LockTime:      nextStart,
				StartTime:     nextStart,
				EndTime:       nextStart + durationSec,
				ThresholdBps:  threshold,
				FeeBps:        setting.ShortEventFeeBps,
				Status:        model.TradeShortRoundOpen,
			})
			if err == nil {
				rounds = append(rounds, r)
			}
		}
	}

	ids := make([]int, len(rounds))
	for i, r := range rounds {
		ids[i] = r.Id
	}
	poolsMap, err := model.GetTradeShortRoundPools(ids)
	if err != nil {
		return nil, err
	}
	views := make([]TradeShortPoolRoundView, 0, len(rounds))
	for _, r := range rounds {
		pools := poolsMap[r.Id]
		if pools == nil {
			pools = map[string]int{}
		}
		mults := map[string]float64{}
		dist := float64(r.TotalPool) * float64(10000-r.FeeBps) / 10000.0
		for choice, amt := range pools {
			if amt > 0 && dist > 0 {
				mults[choice] = dist / float64(amt)
			}
		}
		pA, _ := currentAssetReferencePrice(r.SymbolA)
		pB := decimal.Zero
		if r.SymbolB != "" {
			pB, _ = currentAssetReferencePrice(r.SymbolB)
		}
		views = append(views, TradeShortPoolRoundView{
			TradeShortRound: *r,
			Pools:           pools,
			Multipliers:     mults,
			PriceA:          pA.String(),
			PriceB:          pB.String(),
			Locked:          now >= r.LockTime || now >= r.StartTime || r.Status != model.TradeShortRoundOpen,
		})
	}
	return views, nil
}

type PlaceTradeShortRequest struct {
	Kind        string
	Mode        string
	RoundId     int
	SymbolA     string
	SymbolB     string
	Choice      string
	DurationSec int64
	AmountUsd   decimal.Decimal
}

func validChoiceForShortKind(kind, choice string) bool {
	switch kind {
	case model.TradeShortKindPK:
		return choice == "A" || choice == "B"
	case model.TradeShortKindFlash:
		return choice == "UP" || choice == "DOWN"
	case model.TradeShortKindRange:
		return choice == "B0" || choice == "B1" || choice == "B2" || choice == "B3"
	case model.TradeShortKindTouch:
		return choice == "TOUCH_UP" || choice == "TOUCH_DOWN" || choice == "NO_TOUCH"
	default:
		return false
	}
}

func payoutBpsForInstantShort(baseBps int) int {
	if baseBps < operation_setting.TradeMinShortPayoutBps {
		return 18500
	}
	return min(operation_setting.TradeMaxShortPayoutBps, baseBps)
}

func PlaceTradeShortOrder(ctx context.Context, userId int, req PlaceTradeShortRequest) (*model.TradeShortOrder, error) {
	arrived := time.Now()
	setting := operation_setting.GetTradeSetting()
	if !setting.Enabled || !setting.ShortEventsEnabled {
		return nil, model.ErrTradeShortDisabled
	}
	req.Kind = strings.ToLower(strings.TrimSpace(req.Kind))
	req.Mode = strings.ToLower(strings.TrimSpace(req.Mode))
	req.Choice = strings.ToUpper(strings.TrimSpace(req.Choice))
	req.SymbolA = strings.ToUpper(strings.TrimSpace(req.SymbolA))
	req.SymbolB = strings.ToUpper(strings.TrimSpace(req.SymbolB))

	if req.Mode == "" {
		req.Mode = model.TradeShortModeInstant
	}
	if req.AmountUsd.LessThan(decimal.NewFromInt(1)) ||
		req.AmountUsd.GreaterThan(decimal.NewFromInt(int64(setting.ShortEventMaxOrderUsd))) ||
		req.AmountUsd.Exponent() < -4 {
		return nil, model.ErrTradeShortInvalid
	}
	perUsd, err := model.TradeQuotaPerUsd()
	if err != nil {
		return nil, err
	}
	stakeQuota, err := common.QuotaFromDecimalStrict(req.AmountUsd.Mul(decimal.NewFromInt(int64(perUsd))).Floor())
	if err != nil || stakeQuota <= 0 {
		return nil, model.ErrTradeShortInvalid
	}
	maxActiveQuota, err := common.QuotaFromDecimalStrict(decimal.NewFromInt(int64(setting.ShortEventMaxActiveUsd)).Mul(decimal.NewFromInt(int64(perUsd))))
	if err != nil {
		return nil, model.ErrTradeAmountInvalid
	}
	if err := EnsureTradeSpotPricesFresh(ctx, userId); err != nil {
		return nil, err
	}

	if req.Mode == model.TradeShortModePool {
		round, err := model.GetTradeShortRound(req.RoundId)
		if err != nil {
			return nil, model.ErrTradeShortRoundClosed
		}
		if !validChoiceForShortKind(round.Kind, req.Choice) {
			return nil, model.ErrTradeShortInvalid
		}
		return model.PlaceTradeShortOrder(model.TradeShortOrderInput{
			UserId:        userId,
			RoundId:       round.Id,
			Kind:          round.Kind,
			Mode:          model.TradeShortModePool,
			SymbolA:       round.SymbolA,
			SymbolB:       round.SymbolB,
			SourceMarketA: round.SourceMarketA,
			SourceMarketB: round.SourceMarketB,
			Choice:        req.Choice,
			DurationSec:   round.DurationSec,
			ThresholdBps:  round.ThresholdBps,
			EntryPriceA:   round.StartPriceA,
			EntryPriceB:   round.StartPriceB,
			Stake:         stakeQuota,
			MaxActive:     maxActiveQuota,
			ExpiresAt:     round.EndTime,
			Market:        TradeAccountingMarket(),
		})
	}

	// 即时固定赔率合约仅限 2 选 1 对称方向单(极速涨跌 / 即时 PK)；区间与触碰因胜率高度依赖波动率状态，只开放零平台风险的共享奖池模式。
	if req.Kind != model.TradeShortKindFlash && req.Kind != model.TradeShortKindPK {
		return nil, model.ErrTradeShortModeNotAllowed
	}
	if !validChoiceForShortKind(req.Kind, req.Choice) {
		return nil, model.ErrTradeShortInvalid
	}
	if !tradeShortSymbolAllowed(req.SymbolA, setting) {
		return nil, ErrTradeSymbolClosed
	}
	switch req.Kind {
	case model.TradeShortKindFlash:
		if !slices.Contains(tradeShortFlashDurations, req.DurationSec) {
			return nil, model.ErrTradeShortInvalid
		}
	case model.TradeShortKindPK:
		if !slices.Contains(tradeShortPKDurations, req.DurationSec) || req.SymbolB == "" || req.SymbolB == req.SymbolA || !tradeShortSymbolAllowed(req.SymbolB, setting) {
			return nil, model.ErrTradeShortInvalid
		}
	}

	sourceA, marketA, symA, _ := resolveShortEventMarket(req.SymbolA, setting)
	a := shortQuoteLeg{marketA, symA}
	var b shortQuoteLeg
	var sourceB string
	if req.Kind == model.TradeShortKindPK {
		sourceB, b.market, b.symbol, _ = resolveShortEventMarket(req.SymbolB, setting)
	} else {
		req.SymbolB = ""
	}
	staleMs := setting.StaleMs
	if staleMs <= 0 {
		staleMs = 3000
	}
	if err := a.market.awaitFreshBook(ctx, arrived, staleMs); err != nil {
		return nil, err
	}
	if b.market != nil && b.market != a.market {
		if err := b.market.awaitFreshBook(ctx, arrived, staleMs); err != nil {
			return nil, err
		}
	}
	return model.PlaceTradeShortOrder(model.TradeShortOrderInput{
		UserId:        userId,
		Kind:          req.Kind,
		Mode:          model.TradeShortModeInstant,
		SymbolA:       req.SymbolA,
		SymbolB:       req.SymbolB,
		SourceMarketA: sourceA,
		SourceMarketB: sourceB,
		Choice:        req.Choice,
		DurationSec:   req.DurationSec,
		Quote: func(at time.Time, expiresAt int64) (string, string, error) {
			return shortQuote(a, b, at, time.Duration(staleMs)*time.Millisecond, expiresAt)
		},
		Stake:     stakeQuota,
		PayoutBps: payoutBpsForInstantShort(setting.ShortEventPayoutBps),
		MaxActive: maxActiveQuota,
		Market:    TradeAccountingMarket(),
	})
}

// EvaluateShortRangeBucket 按相对开盘价涨跌幅(万分比)判定所属区间档位 B0..B3；平盘(0%)一律退本，防止休市/横盘品种白给 B2 获胜。
func EvaluateShortRangeBucket(startPrice, endPrice decimal.Decimal, thresholdBps int) string {
	if !startPrice.IsPositive() || !endPrice.IsPositive() || thresholdBps <= 0 {
		return model.TradeShortOutcomeRefund
	}
	changeBps := endPrice.Sub(startPrice).Mul(decimal.NewFromInt(10000)).Div(startPrice)
	if changeBps.IsZero() {
		return model.TradeShortOutcomeRefund
	}
	th := decimal.NewFromInt(int64(thresholdBps))
	switch {
	case changeBps.LessThan(th.Neg()):
		return "B0"
	case changeBps.LessThan(decimal.Zero):
		return "B1"
	case changeBps.LessThanOrEqual(th):
		return "B2"
	default:
		return "B3"
	}
}

// EvaluateShortPKOutcome 比较 A、B 两标的在周期内的涨跌幅高低；完全相等退本。
func EvaluateShortPKOutcome(startA, endA, startB, endB decimal.Decimal) string {
	if !startA.IsPositive() || !endA.IsPositive() || !startB.IsPositive() || !endB.IsPositive() {
		return model.TradeShortOutcomeRefund
	}
	retA := endA.Sub(startA).Div(startA)
	retB := endB.Sub(startB).Div(startB)
	cmp := retA.Cmp(retB)
	if cmp > 0 {
		return "A"
	}
	if cmp < 0 {
		return "B"
	}
	return model.TradeShortOutcomeRefund
}

var tradeShortStartOnce sync.Once

// StartTradeShortEvents 启动短线事件后台结算循环(仅主节点运行，每秒轮询：负责触碰提前结算、即时单同源到期结算、共享奖池结算与崩溃补发)。
func StartTradeShortEvents() {
	if !common.IsMasterNode {
		return
	}
	tradeShortStartOnce.Do(func() {
		// 采价与串行结算、崩溃补发隔离。每次只记录下一秒到期的订单。
		go func() {
			for {
				end := time.Now().Truncate(time.Second).Add(time.Second)
				if err := captureShortClosingBooks(end); err != nil {
					common.SysError("short event close sample: " + err.Error())
				}
				time.Sleep(time.Until(end))
			}
		}()
		go func() {
			ticker := time.NewTicker(time.Second)
			defer ticker.Stop()
			for range ticker.C {
				settlePendingShortEvents(context.Background())
			}
		}()
	})
}

func settlePendingShortEvents(ctx context.Context) {
	if !model.DB.Migrator().HasTable(&model.TradeShortOrder{}) {
		return
	}
	now := common.GetTimestamp()

	// 0. 崩溃恢复：补发状态已落库但尚有 active 注单的奖池局。
	if pendingIds, err := model.ListUnsettledTradeShortPoolRoundIds(50); err == nil {
		for _, rid := range pendingIds {
			if err := model.SettleTradeShortPoolRound(rid, "", "", "", "", ""); err != nil {
				common.SysError(fmt.Sprintf("short event pool recovery %d: %v", rid, err))
			}
		}
	}

	// 1. 到期的即时单结算（跳过短时退避中的故障单与本轮已判定不可用的标的，防止队头阻塞）
	var dueOrders []model.TradeShortOrder
	if err := model.DB.Where("mode = ? AND status = ? AND expires_at <= ?",
		model.TradeShortModeInstant, model.TradeShortStatusActive, now).
		Order("expires_at ASC").Limit(500).Find(&dueOrders).Error; err == nil {
		failedMarkets := map[string]bool{}
		tradeShortBackoffMu.Lock()
		for id, until := range tradeShortBackoff {
			if until <= now {
				delete(tradeShortBackoff, id)
			}
		}
		tradeShortBackoffMu.Unlock()
		for _, ord := range dueOrders {
			now := common.GetTimestamp()
			if now-ord.ExpiresAt < tradeShortFallbackRefundSec {
				tradeShortBackoffMu.Lock()
				until := tradeShortBackoff[ord.Id]
				tradeShortBackoffMu.Unlock()
				if until > now {
					continue
				}
				keyA := ord.SourceMarketA + ":" + ord.SymbolA
				keyB := ord.SourceMarketB + ":" + ord.SymbolB
				if failedMarkets[keyA] || (ord.SymbolB != "" && failedMarkets[keyB]) {
					tradeShortBackoffMu.Lock()
					tradeShortBackoff[ord.Id] = now + tradeShortSettleBackoffSec
					tradeShortBackoffMu.Unlock()
					continue
				}
			}
			settled := settleDueInstantShortOrder(ctx, ord, now)
			if settled {
				tradeShortBackoffMu.Lock()
				delete(tradeShortBackoff, ord.Id)
				tradeShortBackoffMu.Unlock()
			} else {
				failedMarkets[ord.SourceMarketA+":"+ord.SymbolA] = true
				if ord.SymbolB != "" {
					failedMarkets[ord.SourceMarketB+":"+ord.SymbolB] = true
				}
				tradeShortBackoffMu.Lock()
				tradeShortBackoff[ord.Id] = now + tradeShortSettleBackoffSec
				tradeShortBackoffMu.Unlock()
			}
		}
	}

	// 2. 进行中与到期的共享奖池局(触碰局按已收盘的分钟线确认首触)
	var openRounds []model.TradeShortRound
	if err := model.DB.Where("status = ? AND start_time <= ?", model.TradeShortRoundOpen, now).
		Order("end_time ASC").Limit(100).Find(&openRounds).Error; err == nil {
		for _, round := range openRounds {
			now := common.GetTimestamp()
			if round.Kind == model.TradeShortKindTouch {
				bars := fetchTouchPoolBars(ctx, round, now)
				settleTouchPoolRound(round, bars, now)
				continue
			}
			if now < round.EndTime && (round.StartPriceA == "" || (round.SymbolB != "" && round.StartPriceB == "")) {
				updates := map[string]any{}
				if round.StartPriceA == "" {
					var price decimal.Decimal
					var ok bool
					if round.Kind != model.TradeShortKindTouch && now-round.StartTime <= tradeShortLiveSettleGraceSec {
						price, ok = shortEventLiveMidPrice(round.SourceMarketA, round.SymbolA)
					} else {
						price, _, _, _, ok = fetchShortEventBar(ctx, round.SourceMarketA, round.SymbolA, round.StartTime, round.StartTime+60)
					}
					if ok {
						updates["start_price_a"] = price.String()
					}
				}
				if round.SymbolB != "" && round.StartPriceB == "" {
					var price decimal.Decimal
					var ok bool
					if now-round.StartTime <= tradeShortLiveSettleGraceSec {
						price, ok = shortEventLiveMidPrice(round.SourceMarketB, round.SymbolB)
					} else {
						price, _, _, _, ok = fetchShortEventBar(ctx, round.SourceMarketB, round.SymbolB, round.StartTime, round.StartTime+60)
					}
					if ok {
						updates["start_price_b"] = price.String()
					}
				}
				if len(updates) > 0 {
					_ = model.DB.Model(&model.TradeShortRound{}).Where("id = ? AND status = ?", round.Id, model.TradeShortRoundOpen).Updates(updates).Error
				}
			}
			if round.EndTime <= now {
				settleDuePoolShortRound(ctx, round, now)
			}
		}
	}
}

// captureShortClosingBooks 仅使用 [T-1s,T) 内确认同步的盘口。两腿一次写入，
// 重启后只读订单上的原始样本，绝不用 T 之后的新盘口代替。
func captureShortClosingBooks(end time.Time) error {
	var orders []model.TradeShortOrder
	if err := model.DB.Where("mode = ? AND status = ? AND expires_at = ? AND close_at_ms = 0 AND kind IN ?",
		model.TradeShortModeInstant, model.TradeShortStatusActive, end.Unix(), []string{model.TradeShortKindFlash, model.TradeShortKindPK, model.TradeShortKindRange}).Find(&orders).Error; err != nil {
		return err
	}
	if len(orders) == 0 {
		return nil
	}
	staleMs := operation_setting.GetTradeSetting().StaleMs
	if staleMs <= 0 {
		staleMs = 3000
	}
	maxAge := time.Duration(staleMs) * time.Millisecond
	ctx, cancel := context.WithDeadline(context.Background(), end.Add(-100*time.Millisecond))
	defer cancel()
	type pair struct{ a, b shortQuoteLeg }
	pairs := make(map[int]pair)
	markets := map[*TradeMarket]bool{}
	for _, ord := range orders {
		var p pair
		var ok bool
		p.a.market, p.a.symbol, ok = shortEventMarketClient(ord.SourceMarketA, ord.SymbolA)
		if !ok {
			continue
		}
		markets[p.a.market] = true
		if ord.Kind == model.TradeShortKindPK {
			p.b.market, p.b.symbol, ok = shortEventMarketClient(ord.SourceMarketB, ord.SymbolB)
			if !ok {
				continue
			}
			markets[p.b.market] = true
		}
		pairs[ord.Id] = p
	}
	var wg sync.WaitGroup
	for market := range markets {
		wg.Go(func() { _ = market.awaitFreshBook(ctx, end.Add(-time.Second), staleMs) })
	}
	wg.Wait()
	tradeMarket.mu.RLock()
	futuresMarket.mu.RLock()
	at := time.Now()
	if at.Unix() == end.Unix()-1 {
		for i, ord := range orders {
			p, ok := pairs[ord.Id]
			if !ok || p.a.market.bookSyncedAt.Unix() != at.Unix() || (p.b.market != nil && p.b.market.bookSyncedAt.Unix() != at.Unix()) {
				continue
			}
			a, err := p.a.priceLocked(at, maxAge, 0)
			if err != nil {
				continue
			}
			var b string
			if p.b.market != nil {
				b, err = p.b.priceLocked(at, maxAge, 0)
				if err != nil {
					continue
				}
			}
			orders[i].SettlePriceA, orders[i].SettlePriceB = a, b
			orders[i].CloseAtMs = at.UnixMilli()
		}
	}
	futuresMarket.mu.RUnlock()
	tradeMarket.mu.RUnlock()
	for _, ord := range orders {
		if ord.CloseAtMs == 0 {
			continue
		}
		if err := model.DB.Model(&model.TradeShortOrder{}).Where("id = ? AND status = ? AND close_at_ms = 0", ord.Id, model.TradeShortStatusActive).
			Updates(map[string]any{"close_at_ms": ord.CloseAtMs, "close_source": "mid", "settle_price_a": ord.SettlePriceA, "settle_price_b": ord.SettlePriceB}).Error; err != nil {
			return err
		}
	}
	return nil
}

func instantClosePrices(ctx context.Context, ord model.TradeShortOrder, now int64) (a, b decimal.Decimal, ok bool) {
	if now < ord.ExpiresAt {
		return
	}
	if ord.CloseAtMs != 0 {
		if ord.CloseSource != "mid" || ord.CloseAtMs/1000 != ord.ExpiresAt-1 {
			return
		}
		var err error
		a, err = decimal.NewFromString(ord.SettlePriceA)
		if err != nil || !a.IsPositive() {
			return
		}
		if ord.Kind == model.TradeShortKindPK {
			b, err = decimal.NewFromString(ord.SettlePriceB)
			if err != nil || !b.IsPositive() {
				return
			}
		}
		return a, b, true
	}
	if now-ord.ExpiresAt <= tradeShortLiveSettleGraceSec {
		return
	}
	_, a, _, _, ok = fetchShortEventBar(ctx, ord.SourceMarketA, ord.SymbolA, ord.CreatedAt, ord.ExpiresAt)
	if ok && ord.Kind == model.TradeShortKindPK {
		_, b, _, _, ok = fetchShortEventBar(ctx, ord.SourceMarketB, ord.SymbolB, ord.CreatedAt, ord.ExpiresAt)
	}
	return
}

func shortTouchOutcome(start, high, low decimal.Decimal, thresholdBps int) string {
	if !start.IsPositive() || thresholdBps <= 0 {
		return model.TradeShortOutcomeRefund
	}
	ratio := decimal.NewFromInt(int64(thresholdBps)).Div(decimal.NewFromInt(10000))
	up := high.GreaterThanOrEqual(start.Mul(decimal.NewFromInt(1).Add(ratio)))
	down := low.LessThanOrEqual(start.Mul(decimal.NewFromInt(1).Sub(ratio)))
	switch {
	case up && down:
		return model.TradeShortOutcomeRefund
	case up:
		return "TOUCH_UP"
	case down:
		return "TOUCH_DOWN"
	default:
		return "NO_TOUCH"
	}
}

func settleDueInstantShortOrder(ctx context.Context, ord model.TradeShortOrder, now int64) bool {
	if now < ord.ExpiresAt {
		return false
	}
	outcome := model.TradeShortOutcomeRefund
	var settleA, settleB string
	entryA, err := decimal.NewFromString(ord.EntryPriceA)
	if err == nil && entryA.IsPositive() {
		var a, b, high, low decimal.Decimal
		var ok bool
		if ord.Kind == model.TradeShortKindTouch {
			_, a, high, low, ok = fetchShortEventBar(ctx, ord.SourceMarketA, ord.SymbolA, ord.CreatedAt, ord.ExpiresAt)
		} else {
			a, b, ok = instantClosePrices(ctx, ord, now)
		}
		if !ok && now-ord.ExpiresAt < tradeShortFallbackRefundSec {
			return false
		}
		if ok {
			settleA = a.String()
			switch ord.Kind {
			case model.TradeShortKindFlash:
				if a.GreaterThan(entryA) {
					outcome = "UP"
				} else if a.LessThan(entryA) {
					outcome = "DOWN"
				}
			case model.TradeShortKindPK:
				if entryB, err := decimal.NewFromString(ord.EntryPriceB); err == nil && entryB.IsPositive() {
					settleB = b.String()
					outcome = EvaluateShortPKOutcome(entryA, a, entryB, b)
				}
			case model.TradeShortKindRange:
				outcome = EvaluateShortRangeBucket(entryA, a, ord.ThresholdBps)
			case model.TradeShortKindTouch:
				outcome = shortTouchOutcome(entryA, high, low, ord.ThresholdBps)
			}
		}
	}
	if err := model.SettleTradeShortInstantOrder(ord.Id, outcome, settleA, settleB); err != nil {
		common.SysError(fmt.Sprintf("short event instant settle %d: %v", ord.Id, err))
		return false
	}
	return true
}

// 触碰局均在整分钟开赛。首分钟只取开盘价，之后按已结束的分钟请求，避免复用未收盘的缓存。
func fetchTouchPoolBars(ctx context.Context, round model.TradeShortRound, now int64) []binance.Kline {
	market, symbol, ok := shortEventMarketClient(round.SourceMarketA, round.SymbolA)
	if !ok {
		return nil
	}
	end := min(now/60*60, round.EndTime)
	if end <= round.StartTime {
		if round.StartPriceA != "" {
			return nil
		}
		bars, _ := market.Klines(ctx, symbol, "1m", 1, 0)
		return bars
	}
	// 同一分钟内所有轮询共用一份已收盘数据，缺档时下一分钟重试。
	limit := min((end-round.StartTime)/60, TradeKlineMaxLimit)
	bars, _ := market.cachedKlines(ctx, symbol, "1m", int(limit), end*1000-1, time.Minute)
	return bars
}

// 盘中和到期都只认从开赛起连续可证的首触。不能用缺档后的价格判胜，也不能提前判未触碰。
func settleTouchPoolRound(round model.TradeShortRound, bars []binance.Kline, now int64) {
	if round.StartPriceA == "" && len(bars) > 0 && bars[0].OpenTime == round.StartTime*1000 && bars[0].Open.IsPositive() {
		round.StartPriceA = bars[0].Open.String()
		result := model.DB.Model(&model.TradeShortRound{}).
			Where("id = ? AND status = ? AND (start_price_a = '' OR start_price_a IS NULL)", round.Id, model.TradeShortRoundOpen).
			Update("start_price_a", round.StartPriceA)
		if result.Error != nil {
			common.SysError(fmt.Sprintf("short event touch open %d: %v", round.Id, result.Error))
			return
		}
		if result.RowsAffected != 1 {
			return
		}
	}
	outcome, price := firstPoolTouch(round, bars, now)
	if outcome == "" {
		if now-round.EndTime < tradeShortFallbackRefundSec {
			return
		}
		outcome = model.TradeShortOutcomeRefund
	}
	if err := model.SettleTradeShortPoolRound(round.Id, outcome, round.StartPriceA, "", price, ""); err != nil {
		common.SysError(fmt.Sprintf("short event touch settle %d: %v", round.Id, err))
	}
}

func firstPoolTouch(round model.TradeShortRound, bars []binance.Kline, now int64) (outcome, price string) {
	start, err := decimal.NewFromString(round.StartPriceA)
	if err != nil || !start.IsPositive() || round.ThresholdBps <= 0 {
		return "", ""
	}
	delta := start.Mul(decimal.New(int64(round.ThresholdBps), -4))
	upper, lower := start.Add(delta), start.Sub(delta)
	next := round.StartTime * 1000
	for _, bar := range bars {
		if bar.OpenTime != next || bar.CloseTime != next+59999 || bar.CloseTime >= min(now, round.EndTime)*1000 ||
			!bar.Low.IsPositive() || bar.Open.LessThan(bar.Low) || bar.Open.GreaterThan(bar.High) ||
			bar.Close.LessThan(bar.Low) || bar.Close.GreaterThan(bar.High) {
			return "", ""
		}
		// 跳空开盘已触轨时先后明确，只有开盘在轨内且同分钟双触才无法排序。
		up, down := bar.High.GreaterThanOrEqual(upper), bar.Low.LessThanOrEqual(lower)
		switch {
		case bar.Open.GreaterThanOrEqual(upper):
			return "TOUCH_UP", bar.Open.String()
		case bar.Open.LessThanOrEqual(lower):
			return "TOUCH_DOWN", bar.Open.String()
		case up && down:
			return model.TradeShortOutcomeRefund, bar.Close.String()
		case up:
			return "TOUCH_UP", bar.High.String()
		case down:
			return "TOUCH_DOWN", bar.Low.String()
		}
		next += 60000
		if next == round.EndTime*1000 {
			return "NO_TOUCH", bar.Close.String()
		}
	}
	return "", ""
}

func settleDuePoolShortRound(ctx context.Context, round model.TradeShortRound, now int64) {
	openA, closeA, _, _, okA := fetchShortEventBar(ctx, round.SourceMarketA, round.SymbolA, round.StartTime, round.EndTime)
	if !okA {
		if now-round.EndTime >= tradeShortFallbackRefundSec {
			_ = model.SettleTradeShortPoolRound(round.Id, model.TradeShortOutcomeRefund, round.StartPriceA, round.StartPriceB, "", "")
		}
		return
	}
	startA := openA
	if parsed, err := decimal.NewFromString(round.StartPriceA); round.Kind != model.TradeShortKindTouch && err == nil && parsed.IsPositive() {
		startA = parsed
	}
	startBStr, endBStr := round.StartPriceB, ""
	outcome := model.TradeShortOutcomeRefund
	switch round.Kind {
	case model.TradeShortKindPK:
		openB, closeB, _, _, okB := fetchShortEventBar(ctx, round.SourceMarketB, round.SymbolB, round.StartTime, round.EndTime)
		if !okB {
			if now-round.EndTime >= tradeShortFallbackRefundSec {
				_ = model.SettleTradeShortPoolRound(round.Id, model.TradeShortOutcomeRefund, startA.String(), startBStr, closeA.String(), "")
			}
			return
		}
		startB := openB
		if parsed, err := decimal.NewFromString(round.StartPriceB); err == nil && parsed.IsPositive() {
			startB = parsed
		}
		startBStr = startB.String()
		endBStr = closeB.String()
		outcome = EvaluateShortPKOutcome(startA, closeA, startB, closeB)
	case model.TradeShortKindRange:
		outcome = EvaluateShortRangeBucket(startA, closeA, round.ThresholdBps)
	}
	if err := model.SettleTradeShortPoolRound(round.Id, outcome, startA.String(), startBStr, closeA.String(), endBStr); err != nil {
		common.SysError(fmt.Sprintf("short event pool settle %d: %v", round.Id, err))
	}
}

func valueTradeShortOrders(orders []model.TradeShortOrder, accounting bool) (int, error) {
	if len(orders) == 0 {
		return 0, nil
	}
	// 涉及游戏币本金结算的划转时，若有尚未结算的短线单，暂停划转待其自动结算后再估值，杜绝亏损偷转。
	if accounting {
		return 0, model.ErrTradeMarkUnavailable
	}
	total := 0
	for _, ord := range orders {
		if ord.Stake < 0 || total >= common.MaxQuota-ord.Stake {
			return 0, model.ErrTradeAmountInvalid
		}
		total += ord.Stake
	}
	return total, nil
}
