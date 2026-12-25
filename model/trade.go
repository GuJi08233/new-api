package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 模拟盘账户按 Binance 现货的实时盘口买卖，以额度单位记账(1 美元 = common.QuotaPerUnit)，数量按 10^-8 记成整数
// (见 pkg/tradesim)。账户里的钱来自用户转入的额度或游戏币，也能转回这两种钱包，所以每一笔资金变动都在一个事务里完成，并且先锁住
// 账户行：同一用户的转入转出、下单、成交与撤单依次进行，持仓与委托不再单独加锁。
//
// 转出规则：可用资金都能转出，持仓要先卖出；超过转入额度的部分算盈利，每人每天转出的盈利有上限。

const (
	TradeSideBuy  = "buy"
	TradeSideSell = "sell"

	TradeOrderTypeMarket = "market"
	TradeOrderTypeLimit  = "limit"

	TradeOrderStatusOpen     = "open"     // 限价单挂着，可能已部分成交
	TradeOrderStatusFilled   = "filled"   // 全部成交
	TradeOrderStatusCanceled = "canceled" // 没成交完就结束了，FilledQty 可能大于 0

	// 委托没成交完就结束的原因。
	TradeCancelByUser    = "user"    // 用户撤单
	TradeCancelByDepth   = "depth"   // 市价单吃完可接受的盘口还没成交完，剩余部分撤销
	TradeCancelBySymbol  = "symbol"  // 交易对已下架
	TradeCancelByBalance = "balance" // 限价买单冻结的资金不够付这次成交，剩余部分撤销
)

// 模拟盘账单的类型。
const (
	TradeLedgerQuotaIn  = "quota_in"
	TradeLedgerQuotaOut = "quota_out"
	TradeLedgerCoinIn   = "coin_in"
	TradeLedgerCoinOut  = "coin_out"
	TradeLedgerBuy      = "buy"
	TradeLedgerSell     = "sell"
)

// TradeMaxOpenOrders 是每人同时挂着的限价委托上限，撮合每次盘口变化都要检查挂单，不能无限增长。
const TradeMaxOpenOrders = 50

// 亏损抵扣顺序(TradeAccount.LossOrder)。
const (
	TradeLossCoinFirst  = "coin_first"  // 先扣游戏币，再扣平台额度
	TradeLossQuotaFirst = "quota_first" // 先扣平台额度，再扣游戏币
)

// ValidTradeLossOrder 表示 order 是一种抵扣顺序。
func ValidTradeLossOrder(order string) bool {
	return order == TradeLossCoinFirst || order == TradeLossQuotaFirst
}

// CoinFirst 表示亏损先扣游戏币。
func (a *TradeAccount) CoinFirst() bool {
	return a.LossOrder != TradeLossQuotaFirst
}

// TradeEquity 是转账之前按当前行情算出的账户总资产(额度单位)，按抵扣顺序结算游戏币本金时用。Account 是估值时读到的账户：加锁之后
// 账户的资产版本已经变了(估值之后又有别的转账、成交、借款或预测结算)时这份估值作废，返回 ErrTradeValuationStale，由调用方重新估值。Known 为假表示估值
// 不可用，账户里有游戏币本金时转账会被拒绝(ErrTradeMarkUnavailable)。账户里没有游戏币本金时用不到它。
type TradeEquity struct {
	Value   int
	Known   bool
	Account TradeAccount
}

var (
	ErrTradeAmountInvalid        = errors.New("trade amount is out of range")
	ErrTradeCashInsufficient     = errors.New("trade cash is insufficient")
	ErrTradeQuotaInsufficient    = errors.New("user quota is insufficient for the transfer")
	ErrTradeWithdrawExceeded     = errors.New("trade withdrawal exceeds the withdrawable amount")
	ErrTradeProfitOutLimit       = errors.New("trade daily profit withdrawal limit reached")
	ErrTradeCoinPrincipal        = errors.New("trade game coin withdrawal exceeds the coins transferred in")
	ErrTradeValuationStale       = errors.New("trade account changed after it was valued")
	ErrTradePositionInsufficient = errors.New("trade position is insufficient")
	ErrTradePositionLimit        = errors.New("trade position limit reached")
	ErrTradeOpenOrderLimit       = errors.New("too many open trade orders")
	ErrTradeOrderNotOpen         = errors.New("trade order is not open")
	ErrTradeNoFill               = errors.New("trade order has nothing to fill")
)

// TradeAccount 是模拟盘账户，以 user_id 为主键，第一次转入时创建。
type TradeAccount struct {
	UserId int `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	// Cash 是可用资金，Frozen 是挂着的限价买单冻结的资金，单位都是额度。
	Cash   int `json:"cash" gorm:"type:bigint;not null;default:0"`
	Frozen int `json:"frozen" gorm:"type:bigint;not null;default:0"`
	// QuotaPrincipal 是两种钱包转入后还没转回的本金(额度单位)。转出超过它的部分是交易盈利，共用每天的盈利转出上限。
	QuotaPrincipal int `json:"quota_principal" gorm:"type:bigint;not null;default:0"`
	// CoinPrincipal 是本金里从游戏币转入、按抵扣顺序承担过亏损之后还剩的游戏币，只有这么多能转回游戏币：额度不能换成游戏币，盈利只能
	// 转出成额度。每次转账之前按账户总资产结算一次(见 settleTradeCoinPrincipal)，本金被转出后剩下的不够时随之减少(见
	// withdrawTradeCashTx)，始终不超过 QuotaPrincipal。
	CoinPrincipal GameCoins `json:"coin_principal" gorm:"type:bigint;not null;default:0"`
	// BonusPrincipal 是当前未回收的模拟盘体验金本金(额度单位)，永远不可转出；发生任意出金时立即回收清零。
	BonusPrincipal int `json:"bonus_principal" gorm:"type:bigint;not null;default:0"`
	// BonusMode 标记当前体验金类型(first 新手首次体验金，match 转入 1:1 加赠体验金，空表示无体验金)。
	BonusMode string `json:"bonus_mode" gorm:"type:varchar(16)"`
	// LossOrder 是亏损先扣哪一种本金、穿仓的亏空先从哪个钱包补：TradeLossCoinFirst 先扣游戏币，TradeLossQuotaFirst 先扣平台额度，
	// 空值按先扣游戏币。由用户自己选。
	LossOrder string `json:"loss_order" gorm:"type:varchar(16)"`
	// AssetVersion 在账户锁内随资金、持仓和借款变动递增。零派彩结算也会使旧估值失效，不能只比较余额。
	AssetVersion int64 `json:"-" gorm:"type:bigint;not null;default:0"`
	// TotalIn、TotalOut 是累计转入、转出的资金，总资产减去两者之差就是累计盈亏。
	TotalIn   int   `json:"total_in" gorm:"type:bigint;not null;default:0"`
	TotalOut  int   `json:"total_out" gorm:"type:bigint;not null;default:0"`
	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

// TradePosition 是一个交易对的持仓。只能做多：数量不会小于 0，卖出不能超过可用数量。
type TradePosition struct {
	UserId int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Symbol string `json:"symbol" gorm:"type:varchar(20);primaryKey"`
	// Qty 是持有数量(10^-8)，含 FrozenQty；FrozenQty 是挂着的限价卖单冻结的数量。
	Qty       int64 `json:"qty" gorm:"bigint;not null;default:0"`
	FrozenQty int64 `json:"frozen_qty" gorm:"bigint;not null;default:0"`
	// Cost 是持仓成本(额度单位)，含买入手续费；卖出时按数量比例结转，卖完归零。
	Cost      int   `json:"cost" gorm:"type:bigint;not null;default:0"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

// TradeLedger 是模拟盘账单，资金每变动一次记一条：转入、转出、每一次成交。冻结与解冻不改变账户的资金合计，不记账单。
type TradeLedger struct {
	Id      int    `json:"id" gorm:"index:idx_trade_ledger_user,priority:2"`
	UserId  int    `json:"user_id" gorm:"index:idx_trade_ledger_user,priority:1"`
	Type    string `json:"type" gorm:"type:varchar(16);index"`
	Symbol  string `json:"symbol" gorm:"type:varchar(20)"`
	OrderId int    `json:"order_id" gorm:"index"`
	// PositionId 是合约账单所属的那一段仓位(见 TradeFuturesPosition.PositionId)，其他账单为 0。
	PositionId int `json:"position_id" gorm:"index"`
	// Qty 与 Price 是这次成交的数量(10^-8)与均价，转入转出时为空；合约资金费的账单里 Price 是资金费率。
	Qty   int64  `json:"qty" gorm:"bigint"`
	Price string `json:"price" gorm:"type:varchar(40)"`
	// Amount 是资金变动(额度单位)，入账为正；买入是成交金额加手续费，卖出是成交金额减手续费。
	Amount int `json:"amount" gorm:"type:bigint"`
	Fee    int `json:"fee" gorm:"type:bigint"`
	// Pnl 是合约平仓与强平的毛盈亏或资金费的收付(额度单位)，其他账单为 0。
	Pnl int `json:"pnl" gorm:"type:bigint"`
	// FundingTime 是合约资金费所属的官方期次(毫秒)，延迟结算时与入账时间不同；其他账单为 0。
	FundingTime int64 `json:"funding_time,omitempty" gorm:"type:bigint"`
	// Balance 是变动后的资金合计(可用 + 冻结)。
	Balance   int   `json:"balance" gorm:"type:bigint"`
	CreatedAt int64 `json:"created_at" gorm:"bigint;index"`
}

// TradeProfitOutDay 记录每人每天已经转出的盈利(额度单位)。
type TradeProfitOutDay struct {
	UserId int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Day    string `json:"day" gorm:"type:varchar(10);primaryKey"`
	Used   int    `json:"used" gorm:"type:bigint;not null;default:0"`
}

// TradeFill 是一次成交：数量(10^-8)、成交价值(成交价 × 数量之和，USDT)、成交金额与手续费(额度单位)和成交均价。
type TradeFill struct {
	Qty    int64
	Value  decimal.Decimal
	Amount int
	Fee    int
	Price  string
}

// TradeQuotaPerUsd 是 1 USDT 折成的额度单位：1 USDT = 1 美元额度。
func TradeQuotaPerUsd() (int, error) {
	if common.QuotaPerUnit <= 0 {
		return 0, errors.New("QuotaPerUnit must be positive")
	}
	return common.QuotaFromDecimalStrict(decimal.NewFromFloat(common.QuotaPerUnit))
}

// GetTradeAccount 读出用户的模拟盘账户，还没有账户时返回空账户。
func GetTradeAccount(userId int) (TradeAccount, error) {
	var accounts []TradeAccount
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&accounts).Error; err != nil {
		return TradeAccount{}, err
	}
	if len(accounts) == 0 {
		return TradeAccount{UserId: userId}, nil
	}
	return accounts[0], nil
}

// GetTradePositions 返回用户还持有的仓位。
func GetTradePositions(userId int) ([]TradePosition, error) {
	var positions []TradePosition
	err := DB.Where("user_id = ? AND qty > 0", userId).Order("symbol").Find(&positions).Error
	return positions, err
}

// GetTradeProfitOutUsed 返回用户这一天已经转出的盈利。
func GetTradeProfitOutUsed(userId int, day string) (int, error) {
	var rows []TradeProfitOutDay
	if err := DB.Where("user_id = ? AND day = ?", userId, day).Limit(1).Find(&rows).Error; err != nil {
		return 0, err
	}
	if len(rows) == 0 {
		return 0, nil
	}
	return rows[0].Used, nil
}

// lockTradeAccountTx 锁住用户的模拟盘账户并读出来。账户还不存在时先建一个空的：不存在的行锁不住，新用户同时发来的
// 两个请求会各自通过检查。SQLite 没有 FOR UPDATE，建行的 INSERT 已经拿到了整库的写锁。
func lockTradeAccountTx(tx *gorm.DB, userId int) (*TradeAccount, error) {
	now := common.GetTimestamp()
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&TradeAccount{UserId: userId, CreatedAt: now, UpdatedAt: now}).Error; err != nil {
		return nil, err
	}
	var account TradeAccount
	if err := lockForUpdate(tx).Where("user_id = ?", userId).First(&account).Error; err != nil {
		return nil, err
	}
	return &account, nil
}

// saveTradeAccountTx 写回锁住后改过的账户。金额都必须在 [0, 2^53) 里，越界说明上游算错了，整笔事务回滚，不写出夹过的数字。
// 资金例外：合约亏损可以让它暂时是负的(有全仓仓位撑着、体验金账户尚有资产待释放，或在事务内补回之前)，
// 其他地方花钱之前都先检查资金够不够。
func saveTradeAccountTx(tx *gorm.DB, account *TradeAccount) error {
	if account.Cash <= -common.MaxQuota || account.Cash >= common.MaxQuota {
		return ErrTradeAmountInvalid
	}
	for _, value := range []int{account.Frozen, account.QuotaPrincipal, int(account.CoinPrincipal), account.BonusPrincipal, account.TotalIn, account.TotalOut} {
		if value < 0 || value >= common.MaxQuota {
			return ErrTradeAmountInvalid
		}
	}
	if int(account.CoinPrincipal) > account.QuotaPrincipal {
		return ErrTradeAmountInvalid
	}
	if account.AssetVersion < 0 || account.AssetVersion >= common.MaxQuota-1 {
		return ErrTradeAmountInvalid
	}
	// 先写回仓位和委托再判断是否耗尽。保留负现金，撤单、卖出或平仓回款会自然先抵亏。
	exhausted := false
	deficit := 0
	if account.BonusPrincipal > 0 && account.Cash <= 0 {
		open, err := hasTradeOpenExposureTx(tx, account)
		if err != nil {
			return err
		}
		if !open {
			exhausted = true
			deficit = -account.Cash
			account.Cash = 0
			account.BonusPrincipal = 0
			account.BonusMode = ""
			account.QuotaPrincipal = 0
			account.CoinPrincipal = 0
		}
	}
	account.AssetVersion++
	account.UpdatedAt = common.GetTimestamp()
	err := tx.Model(&TradeAccount{}).Where("user_id = ?", account.UserId).Updates(map[string]interface{}{
		"cash":            account.Cash,
		"frozen":          account.Frozen,
		"quota_principal": account.QuotaPrincipal,
		"coin_principal":  account.CoinPrincipal,
		"bonus_principal": account.BonusPrincipal,
		"bonus_mode":      account.BonusMode,
		"loss_order":      account.LossOrder,
		"asset_version":   account.AssetVersion,
		"total_in":        account.TotalIn,
		"total_out":       account.TotalOut,
		"updated_at":      account.UpdatedAt,
	}).Error
	if err != nil || !exhausted {
		return err
	}
	if deficit > 0 {
		if err := tradeLedgerTx(tx, account, &TradeLedger{Type: TradeLedgerBonusZero, Amount: deficit}); err != nil {
			return err
		}
	}
	return resetGameCoinLockedWagerIfEmptyTx(tx, account.UserId)
}

// tradeLedgerTx 写一条账单，Balance 取账户当前的资金合计。
func tradeLedgerTx(tx *gorm.DB, account *TradeAccount, entry *TradeLedger) error {
	entry.UserId = account.UserId
	entry.Balance = account.Cash + account.Frozen
	entry.CreatedAt = common.GetTimestamp()
	return tx.Create(entry).Error
}

// TradeStats 是全站模拟盘的汇总，给管理员看：资金、持仓成本与合约保证金都是额度单位。
type TradeStats struct {
	Accounts     int64 `json:"accounts"`
	Cash         int   `json:"cash"`
	Frozen       int   `json:"frozen"`
	PositionCost int   `json:"position_cost"`
	NetIn        int   `json:"net_in"`
	OpenOrders   int64 `json:"open_orders"`
	// FuturesPositions 是持有中的合约仓位数，FuturesMargin 是逐仓仓位的保证金合计，FuturesCrossUsed 是全仓仓位占用的保证金合计，
	// FuturesOpenOrders 是挂着的合约委托数。
	FuturesPositions  int64 `json:"futures_positions"`
	FuturesMargin     int   `json:"futures_margin"`
	FuturesCrossUsed  int   `json:"futures_cross_used"`
	FuturesOpenOrders int64 `json:"futures_open_orders"`
	// SpotDebt 是现货借 USDT 的本金加已收未还的利息合计，SpotCoinLoans 是借币卖出还没还清的笔数(每人每个交易对一笔)，
	// PredictionCost 是还没结算的 BTC 预测持仓成本合计。
	SpotDebt       int   `json:"spot_debt"`
	SpotCoinLoans  int64 `json:"spot_coin_loans"`
	PredictionCost int   `json:"prediction_cost"`
}

// GetTradeStats 汇总全站的模拟盘账户、资金、持仓成本与挂单。
func GetTradeStats() (TradeStats, error) {
	var stats TradeStats
	if err := DB.Model(&TradeAccount{}).Count(&stats.Accounts).Error; err != nil {
		return stats, err
	}
	var sums struct {
		Cash   int
		Frozen int
		NetIn  int
	}
	if err := DB.Model(&TradeAccount{}).
		Select("COALESCE(SUM(cash), 0) AS cash, COALESCE(SUM(frozen), 0) AS frozen, COALESCE(SUM(total_in - total_out), 0) AS net_in").
		Scan(&sums).Error; err != nil {
		return stats, err
	}
	stats.Cash, stats.Frozen, stats.NetIn = sums.Cash, sums.Frozen, sums.NetIn
	if err := DB.Model(&TradePosition{}).Select("COALESCE(SUM(cost), 0)").Scan(&stats.PositionCost).Error; err != nil {
		return stats, err
	}
	if err := DB.Model(&TradeOrder{}).Where("status = ?", TradeOrderStatusOpen).Count(&stats.OpenOrders).Error; err != nil {
		return stats, err
	}
	var futures []struct {
		MarginMode string
		Positions  int64
		Margin     int
	}
	if err := DB.Model(&TradeFuturesPosition{}).Where("qty > 0").
		Select("margin_mode, COUNT(*) AS positions, COALESCE(SUM(margin), 0) AS margin").Group("margin_mode").Scan(&futures).Error; err != nil {
		return stats, err
	}
	for _, row := range futures {
		stats.FuturesPositions += row.Positions
		if row.MarginMode == TradeFuturesCross {
			stats.FuturesCrossUsed += row.Margin
		} else {
			stats.FuturesMargin += row.Margin
		}
	}
	if err := DB.Model(&TradeFuturesOrder{}).Where("status = ?", TradeOrderStatusOpen).Count(&stats.FuturesOpenOrders).Error; err != nil {
		return stats, err
	}
	if err := DB.Model(&TradeSpotMargin{}).Select("COALESCE(SUM(principal + interest), 0)").Scan(&stats.SpotDebt).Error; err != nil {
		return stats, err
	}
	if err := DB.Model(&TradeSpotAssetLoan{}).Where("principal > 0 OR interest > 0").Count(&stats.SpotCoinLoans).Error; err != nil {
		return stats, err
	}
	err := DB.Model(&TradePredictionPosition{}).Where("status = ?", TradePredictionActive).Select("COALESCE(SUM(cost), 0)").Scan(&stats.PredictionCost).Error
	return stats, err
}
