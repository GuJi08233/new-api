package model

import (
	"errors"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 游戏币是与主钱包 quota 相互独立的余额：由游戏发放或管理员调整获得，可以单向兑换成
// 主额度(1 币 = 1 美元额度)，也可以提现成链上 ERC-20 代币。余额、流水和提现单都在主库，
// 兑换时扣币与 quota 入账在同一个事务里；日志库只做事后审计，不参与记账。金额都按额度单位记账(见 GameCoins)，可以有小数。

// GameCoinConvertDailyLimit 是每人每天可兑换的整币数，1 币 = 1 美元额度。转入模拟盘的币可以再转出成额度，也占用这份额度。
const GameCoinConvertDailyLimit = 15

// GameWithdrawRebindLockSeconds 是换绑提现地址之后不能提现的秒数：账号被盗时本人有时间发现，盗号的人也不能马上把币提到
// 自己的地址。第一次绑定不用等。
const GameWithdrawRebindLockSeconds = 24 * 60 * 60

const (
	GameCoinLogTypeAdminAdjust    = "admin_adjust"
	GameCoinLogTypeQuotaIn        = "quota_in"
	GameCoinLogTypeConvert        = "convert"
	GameCoinLogTypeSubscription   = "subscription"
	GameCoinLogTypeWithdraw       = "withdraw"
	GameCoinLogTypeWithdrawRefund = "withdraw_refund"
	GameCoinLogTypeGameReward     = "game_reward"
	// GameCoinLogTypeGameWager 是下注游戏与奖池的输赢。当场决定结果的一局记一条，Amount 为净输赢(派彩减去下注)；
	// 分几步完成的一局(例如 21 点)扣注与派彩各记一条，奖池的投入与开奖各记一条。
	GameCoinLogTypeGameWager = "game_wager"
	// GameCoinLogTypeGamePvp 是对战的押注、赢得的奖池与平局或取消时的退回。
	GameCoinLogTypeGamePvp = "game_pvp"
)

// 提现单状态。pending 到 signed 之间还没有任何链上动作；一旦 signed，签好的交易就已落库，
// 之后只能重发同一笔交易，直到链上给出结论，绝不能因为广播报错就退款——节点可能已经收下了它。
const (
	GameCoinWithdrawalStatusPending   = "pending"   // 已扣币并占用当日额度，等待签名
	GameCoinWithdrawalStatusSigned    = "signed"    // 交易已签名落库，节点尚未确认接收
	GameCoinWithdrawalStatusSent      = "sent"      // 节点已接收，等待上链与确认数
	GameCoinWithdrawalStatusConfirmed = "confirmed" // 已上链并达到确认数
	GameCoinWithdrawalStatusFailed    = "failed"    // 未能转出，游戏币已退回、当日额度已释放
)

var (
	ErrGameCoinAmountInvalid           = errors.New("game coin amount is out of range")
	ErrGameCoinInsufficient            = errors.New("game coin balance is insufficient")
	ErrGameCoinQuotaInsufficient       = errors.New("user quota is insufficient for game coin deposit")
	ErrGameCoinDepositDisabled         = errors.New("game coin deposit is disabled")
	ErrGameCoinConvertDisabled         = errors.New("game coin conversion is disabled")
	ErrGameCoinLockedWager             = errors.New("game coin wager requirement not met")
	ErrGameCoinWithdrawableInsufficient = errors.New("game coin withdrawable balance is insufficient")
	ErrGameCoinDailyLimit              = errors.New("game coin daily withdrawal limit reached")
	ErrGameCoinConvertDailyLimit       = errors.New("game coin daily conversion limit reached")
	ErrGameCoinUserNotFound            = errors.New("user not found")
	// ErrGameWithdrawAddressUnbound 表示还没有绑定提现地址，ErrGameWithdrawAddressChanged 表示提现单的地址已经不是绑定的地址
	// (页面打开之后换绑过)，ErrGameWithdrawAddressLocked 表示换绑之后的等待时间还没过。
	ErrGameWithdrawAddressUnbound = errors.New("game coin withdrawal address is not bound")
	ErrGameWithdrawAddressChanged = errors.New("game coin withdrawal address has changed")
	ErrGameWithdrawAddressLocked  = errors.New("game coin withdrawal is locked after rebinding the address")
)

var unfinishedGameCoinWithdrawalStatuses = []string{
	GameCoinWithdrawalStatusPending,
	GameCoinWithdrawalStatusSigned,
	GameCoinWithdrawalStatusSent,
}

// GameCoinAccount 以 user_id 为主键，首次入账或绑定提现地址时创建。
type GameCoinAccount struct {
	UserId         int       `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Balance        GameCoins `json:"balance" gorm:"type:bigint;not null;default:0"`
	// LockedWager 是兑换平台额度或购买订阅前还需完成的有效流水(游戏下注、PVP、奖池与模拟盘成交均计入)。
	LockedWager GameCoins `json:"locked_wager" gorm:"type:bigint;not null;default:0"`
	// WithdrawableBalance 是可提现到链上的游戏币上限：免费游戏奖励、管理员发放以及下注/奖池/对战获胜的游戏产出都会增加它，
	// 平台余额直接充入与模拟盘转回不增加它；扣币时优先消耗不可提现部分。
	WithdrawableBalance GameCoins `json:"withdrawable_balance" gorm:"type:bigint;not null;default:0"`
	TotalEarned         GameCoins `json:"total_earned" gorm:"type:bigint;not null;default:0"`
	TotalConverted      GameCoins `json:"total_converted" gorm:"type:bigint;not null;default:0"`
	TotalWithdrawn      GameCoins `json:"total_withdrawn" gorm:"type:bigint;not null;default:0"`
	// TotalWagerNet 是下注游戏(例如老虎机)的累计净输赢(派彩减去下注)，输多了为负。下注游戏的输赢不计入
	// TotalEarned，单独累计后，页面上能看出余额里有多少来自下注游戏。
	TotalWagerNet GameCoins `json:"total_wager_net" gorm:"type:bigint;not null;default:0"`
	// TotalWagered 是下注游戏、对战与奖池的累计下注。
	TotalWagered GameCoins `json:"total_wagered" gorm:"type:bigint;not null;default:0"`
	// WithdrawAddress 是绑定的提现地址，链上提现只发往这里；WithdrawUnlockAt 是换绑之后恢复提现的时间，第一次绑定时就是绑定的时间。
	WithdrawAddress  string `json:"withdraw_address" gorm:"type:varchar(42)"`
	WithdrawUnlockAt int64  `json:"withdraw_unlock_at" gorm:"bigint"`
	CreatedAt        int64  `json:"created_at" gorm:"bigint"`
	UpdatedAt        int64  `json:"updated_at" gorm:"bigint"`
}

// GameCoinLog 是游戏币流水，每次余额变动一条。
type GameCoinLog struct {
	// (user_id, type, id) 索引用于按类型筛选的流水分页，以及统计当天兑换了多少：下注游戏每局都记流水，只靠 user_id 索引
	// 要把玩家的全部流水读一遍。
	Id        int       `json:"id" gorm:"index:idx_game_coin_log_user_type,priority:3"`
	UserId    int       `json:"user_id" gorm:"index;index:idx_game_coin_log_user_type,priority:1"`
	Type      string    `json:"type" gorm:"type:varchar(32);index:idx_game_coin_log_user_type,priority:2;index:idx_game_coin_log_type_created,priority:1"`
	Amount    GameCoins `json:"amount" gorm:"type:bigint"`  // 入账为正，出账为负
	Balance   GameCoins `json:"balance" gorm:"type:bigint"` // 本次变动后的余额
	Quota     int       `json:"quota" gorm:"type:bigint"`   // 兑换、模拟盘划转与亏空抵扣对应的额度
	RefId     string    `json:"ref_id" gorm:"type:varchar(64);index"`
	Remark    string    `json:"remark" gorm:"type:varchar(255)"`
	CreatedAt int64     `json:"created_at" gorm:"bigint;index;index:idx_game_coin_log_type_created,priority:2"`
}

// GameCoinWithdrawal 是一笔链上提现。申请时记下链、合约和精度，只按申请时的代币发放；签名时记下发送地址：
// 之后即使管理员换了配置或热钱包，对账仍按这笔交易当时的上下文进行。
type GameCoinWithdrawal struct {
	Id        int    `json:"id"`
	TradeNo   string `json:"trade_no" gorm:"type:varchar(64);uniqueIndex"`
	UserId    int    `json:"user_id" gorm:"index"`
	ToAddress string `json:"to_address" gorm:"type:varchar(42)"`
	// Amount 是链上发放的整币数，Units 是申请时扣下的游戏币：退回时按它原样退，之后改了 QuotaPerUnit 也不会多退少退。
	Amount        int       `json:"amount" gorm:"type:bigint"`
	Units         GameCoins `json:"-" gorm:"type:bigint;not null;default:0"`
	Day           string    `json:"day" gorm:"type:varchar(10);index"`
	Status        string    `json:"status" gorm:"type:varchar(16);index;index:idx_game_coin_withdrawal_status_created,priority:1"`
	ChainId       int64     `json:"chain_id" gorm:"bigint"`
	TokenAddress  string    `json:"token_address" gorm:"type:varchar(42)"`
	TokenDecimals int       `json:"token_decimals" gorm:"not null;default:0"`
	FromAddress   string    `json:"from_address" gorm:"type:varchar(42);index"`
	Nonce         int64     `json:"nonce" gorm:"bigint"`
	TxHash        string    `json:"tx_hash" gorm:"type:varchar(66);index"`
	RawTx         string    `json:"-" gorm:"type:text"`
	// GasLimit 与两项费用(wei，十进制)是当前这笔签名交易的参数：基础费涨过费用上限时，要用同一个 nonce、同样的 gas 加价重签。
	GasLimit          int64  `json:"-" gorm:"bigint"`
	MaxFeePerGas      string `json:"-" gorm:"type:varchar(80)"`
	PriorityFeePerGas string `json:"-" gorm:"type:varchar(80)"`
	// ReplacedTxHashes 是被加价重签替换掉的旧交易哈希(JSON 数组)。同一个 nonce 只会有一笔上链，但不知道是哪一笔，
	// 对账时每个哈希都要查。
	ReplacedTxHashes string `json:"-" gorm:"type:text"`
	FailReason       string `json:"fail_reason" gorm:"type:varchar(255)"`
	// Error 是最近一次链上操作的原始错误，可能带有 RPC 地址，只给管理员看。
	Error       string `json:"-" gorm:"type:varchar(512)"`
	CreatedAt   int64  `json:"created_at" gorm:"bigint;index;index:idx_game_coin_withdrawal_status_created,priority:2"`
	UpdatedAt   int64  `json:"updated_at" gorm:"bigint"`
	BroadcastAt int64  `json:"broadcast_at" gorm:"bigint"`
	// NonceUsedAt 是这一轮"nonce 已被推进、却查不到这笔交易任何一个哈希的回执"开始的时间，NonceCheckedAt 是最近一次看到
	// 这种状态的时间，0 表示没有这种情况。定时任务交接连续观察状态，正常排队不重置计时；worker/RPC 长停、这笔自身查询失败
	// 或查到回执时重新观察。没有共享观察状态的单次调用仍按这笔的检查间隔保守判断。
	NonceUsedAt    int64 `json:"-" gorm:"bigint"`
	NonceCheckedAt int64 `json:"-" gorm:"bigint"`
	CompletedAt    int64 `json:"completed_at" gorm:"bigint"`
}

// TxHashes 返回这笔提现签出过的所有交易哈希，当前的排在最前。
func (w *GameCoinWithdrawal) TxHashes() ([]string, error) {
	hashes := []string{w.TxHash}
	if w.ReplacedTxHashes == "" {
		return hashes, nil
	}
	var replaced []string
	if err := common.UnmarshalJsonStr(w.ReplacedTxHashes, &replaced); err != nil {
		return nil, fmt.Errorf("withdrawal %s has malformed replaced tx hashes: %w", w.TradeNo, err)
	}
	return append(hashes, replaced...), nil
}

// GameCoinSignedTx 是一笔签好、还没广播的提现交易。
type GameCoinSignedTx struct {
	FromAddress       string
	Nonce             int64
	TxHash            string
	RawTx             string
	GasLimit          int64
	MaxFeePerGas      string
	PriorityFeePerGas string
}

// GameCoinWithdrawDay 记录全站每天已占用的提现额度。额度用条件更新扣减，
// 多实例并发提现也不会越过上限；失败退回时同步释放。
type GameCoinWithdrawDay struct {
	Day  string `json:"day" gorm:"type:varchar(10);primaryKey"`
	Used int    `json:"used" gorm:"type:bigint;not null;default:0"`
}

// GameCoinConvertDay 记录每个用户每天已兑换的游戏币，与全站提现额度独立。
type GameCoinConvertDay struct {
	UserId int       `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Day    string    `json:"day" gorm:"type:varchar(10);primaryKey;index"`
	Used   GameCoins `json:"used" gorm:"type:bigint;not null;default:0"`
}

func GetGameCoinAccount(userId int) (GameCoinAccount, error) {
	if userId <= 0 {
		return GameCoinAccount{}, ErrGameCoinUserNotFound
	}
	var accounts []GameCoinAccount
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&accounts).Error; err != nil {
		return GameCoinAccount{}, err
	}
	if len(accounts) == 0 {
		return GameCoinAccount{UserId: userId}, nil
	}
	return accounts[0], nil
}

// lockGameCoinAccountTx 锁住用户的游戏币账户，同一用户的几个请求依次进行。账户还不存在时先建一个余额为 0 的：不存在的行
// 锁不住，从没得过游戏币的新用户同时发两个不花币的请求(例如开两个友谊赛房间)就会各自通过检查。建账户不会发币。
// 用户是否存在在加锁之后才查：MySQL 默认的可重复读事务在第一次普通读取时建立快照，先查用户的话快照早于这把锁，调用方锁后
// 读到的房间、计数可能是旧的。用户不存在时返回 ErrGameCoinUserNotFound，调用方回滚事务，刚建的空账户随之撤销。
// 涉及模拟盘的划转必须先锁模拟盘账户，再锁游戏币账户，所有路径遵循同一顺序。
func lockGameCoinAccountTx(tx *gorm.DB, userId int) (*GameCoinAccount, error) {
	if userId <= 0 {
		return nil, ErrGameCoinUserNotFound
	}
	now := common.GetTimestamp()
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GameCoinAccount{UserId: userId, CreatedAt: now, UpdatedAt: now}).Error; err != nil {
		return nil, err
	}
	var account GameCoinAccount
	if err := lockForUpdate(tx).Where("user_id = ?", userId).First(&account).Error; err != nil {
		return nil, err
	}
	var users int64
	if err := tx.Model(&User{}).Where("id = ?", userId).Count(&users).Error; err != nil {
		return nil, err
	}
	if users == 0 {
		return nil, ErrGameCoinUserNotFound
	}
	return &account, nil
}

// creditGameCoinsTx 给账户加币，账户不存在时先建出来。余额和 quota 一样受 2^53 边界约束，
// 越界时返回错误让整笔事务回滚，而不是写出前端无法精确表示的数字。
func creditGameCoinsTx(tx *gorm.DB, userId int, amount GameCoins, fields map[string]interface{}) (GameCoins, error) {
	if amount < 1 || amount >= common.MaxQuota {
		return 0, ErrGameCoinAmountInvalid
	}
	now := common.GetTimestamp()
	account := &GameCoinAccount{UserId: userId, CreatedAt: now, UpdatedAt: now}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(account).Error; err != nil {
		return 0, err
	}
	updates := map[string]interface{}{
		"balance":    gorm.Expr("balance + ?", amount),
		"updated_at": now,
	}
	for key, value := range fields {
		updates[key] = value
	}
	result := tx.Model(&GameCoinAccount{}).Where("user_id = ? AND balance <= ?", userId, common.MaxQuota-1-amount).Updates(updates)
	if result.Error != nil {
		return 0, result.Error
	}
	if result.RowsAffected != 1 {
		return 0, ErrGameCoinAmountInvalid
	}
	return readGameCoinBalanceTx(tx, userId)
}

// debitGameCoinsTx 用一条条件更新检查并扣减余额，并发扣减不会透支。
func debitGameCoinsTx(tx *gorm.DB, userId int, amount GameCoins, fields map[string]interface{}) (GameCoins, error) {
	if amount < 1 || amount >= common.MaxQuota {
		return 0, ErrGameCoinAmountInvalid
	}
	updates := map[string]interface{}{
		"balance":    gorm.Expr("balance - ?", amount),
		"updated_at": common.GetTimestamp(),
	}
	for key, value := range fields {
		updates[key] = value
	}
	result := tx.Model(&GameCoinAccount{}).Where("user_id = ? AND balance >= ?", userId, amount).Updates(updates)
	if result.Error != nil {
		return 0, result.Error
	}
	if result.RowsAffected != 1 {
		return 0, ErrGameCoinInsufficient
	}
	if err := tx.Model(&GameCoinAccount{}).
		Where("user_id = ? AND withdrawable_balance > balance", userId).
		Update("withdrawable_balance", gorm.Expr("balance")).Error; err != nil {
		return 0, err
	}
	return readGameCoinBalanceTx(tx, userId)
}

// escrowGameCoinsTx 在锁定的账户上扣押，记录余额下降时实际扣掉的可提现份额。
func escrowGameCoinsTx(tx *gorm.DB, account *GameCoinAccount, amount GameCoins) (balance, withdrawable GameCoins, err error) {
	balance, err = debitGameCoinsTx(tx, account.UserId, amount, map[string]interface{}{
		"total_wagered": gorm.Expr("total_wagered + ?", amount),
	})
	if err != nil {
		return 0, 0, err
	}
	return balance, min(amount, max(0, account.WithdrawableBalance-balance)), nil
}

// refundGameCoinEscrowTx 仅恢复原押注中可提现的部分，不改变退款前其他入账的属性。
func refundGameCoinEscrowTx(tx *gorm.DB, userId int, amount, withdrawable GameCoins) (GameCoins, error) {
	if withdrawable < 0 || withdrawable > amount {
		return 0, ErrGameCoinAmountInvalid
	}
	return creditGameCoinsTx(tx, userId, amount, map[string]interface{}{
		"total_wagered":        gorm.Expr("total_wagered - ?", amount),
		"withdrawable_balance": gorm.Expr("withdrawable_balance + ?", withdrawable),
	})
}

func readGameCoinBalanceTx(tx *gorm.DB, userId int) (GameCoins, error) {
	var balance GameCoins
	err := tx.Model(&GameCoinAccount{}).Where("user_id = ?", userId).Select("balance").Scan(&balance).Error
	return balance, err
}

// addGameCoinLockedWagerTx 按倍数增加待完成的有效解锁流水，饱和到 2^53-1，避免溢出。
func addGameCoinLockedWagerTx(tx *gorm.DB, userId int, amount GameCoins, multiplier int) error {
	if amount <= 0 || multiplier <= 0 {
		return nil
	}
	maxCap := GameCoins(common.MaxQuota - 1)
	var added GameCoins
	if amount > maxCap/GameCoins(multiplier) {
		added = maxCap
	} else {
		added = amount * GameCoins(multiplier)
	}
	return tx.Model(&GameCoinAccount{}).
		Where("user_id = ?", userId).
		Update("locked_wager", gorm.Expr("CASE WHEN locked_wager + ? > ? THEN ? ELSE locked_wager + ? END", added, maxCap, maxCap, added)).Error
}

// consumeGameCoinLockedWagerTx 用有效下注或模拟盘成交额扣减待解锁流水，最低扣到 0。
func consumeGameCoinLockedWagerTx(tx *gorm.DB, userId int, wagered GameCoins) error {
	if wagered <= 0 {
		return nil
	}
	return tx.Model(&GameCoinAccount{}).
		Where("user_id = ? AND locked_wager > 0", userId).
		Update("locked_wager", gorm.Expr("CASE WHEN locked_wager > ? THEN locked_wager - ? ELSE 0 END", wagered, wagered)).Error
}

// resetGameCoinLockedWagerIfEmptyTx 在玩家游戏币余额已归零且没有任何在途游戏押注、提现或模拟盘游戏币本金时，
// 自动清空剩余的流水解锁要求，避免输光后背负历史流水债。
func resetGameCoinLockedWagerIfEmptyTx(tx *gorm.DB, userId int) error {
	var accounts []GameCoinAccount
	if err := lockForUpdate(tx).Where("user_id = ?", userId).Limit(1).Find(&accounts).Error; err != nil || len(accounts) == 0 {
		return err
	}
	if accounts[0].Balance > 0 || accounts[0].LockedWager <= 0 {
		return nil
	}
	if tx.Migrator().HasTable(&GameRoomCredit{}) {
		var pending int64
		if err := tx.Model(&GameRoomCredit{}).Where("user_id = ? AND status = ?", userId, GameRoomCreditPending).Count(&pending).Error; err != nil {
			return err
		}
		if pending > 0 {
			return nil
		}
	}
	if tx.Migrator().HasTable(&TradeAccount{}) {
		var coinPrincipal GameCoins
		if err := tx.Model(&TradeAccount{}).Where("user_id = ?", userId).Select("COALESCE(coin_principal, 0)").Scan(&coinPrincipal).Error; err != nil {
			return err
		}
		if coinPrincipal > 0 {
			return nil
		}
	}
	if tx.Migrator().HasTable(&GameCoinWithdrawal{}) {
		var pendingWithdrawals int64
		if err := tx.Model(&GameCoinWithdrawal{}).Where("user_id = ? AND status IN ?", userId, unfinishedGameCoinWithdrawalStatuses).Count(&pendingWithdrawals).Error; err != nil {
			return err
		}
		if pendingWithdrawals > 0 {
			return nil
		}
	}
	if tx.Migrator().HasTable(&GameSession{}) {
		var openSessions int64
		if err := tx.Model(&GameSession{}).Where("user_id = ? AND status = ? AND bet > 0", userId, GameSessionStatusPlaying).Count(&openSessions).Error; err != nil {
			return err
		}
		if openSessions > 0 {
			return nil
		}
	}
	if tx.Migrator().HasTable(&GameRoom{}) && tx.Migrator().HasTable(&GameRoomSeat{}) {
		var openRooms int64
		if err := tx.Table("game_rooms").
			Joins("JOIN game_room_seats ON game_room_seats.room_id = game_rooms.id").
			Where("game_room_seats.user_id = ? AND game_rooms.status IN ? AND game_rooms.escrow > 0", userId, []string{GameRoomStatusWaiting, GameRoomStatusPlaying}).
			Count(&openRooms).Error; err != nil {
			return err
		}
		if openRooms > 0 {
			return nil
		}
	}
	if tx.Migrator().HasTable(&GameJackpotRound{}) && tx.Migrator().HasTable(&GameJackpotEntry{}) {
		var openJackpots int64
		if err := tx.Table("game_jackpot_entries").
			Joins("JOIN game_jackpot_rounds ON game_jackpot_rounds.id = game_jackpot_entries.round_id").
			Where("game_jackpot_entries.user_id = ? AND game_jackpot_rounds.slot = ?", userId, gameJackpotOpenSlot).
			Count(&openJackpots).Error; err != nil {
			return err
		}
		if openJackpots > 0 {
			return nil
		}
	}
	return tx.Model(&GameCoinAccount{}).Where("user_id = ? AND balance = 0", userId).Update("locked_wager", 0).Error
}

// GetGameWagerVolumeSince 统计玩家自 since(Unix 秒)起在游戏中心下注游戏、非平局 PVP 对战与已开奖多人奖池的累计有效下注额。
func GetGameWagerVolumeSince(userId int, since int64) (GameCoins, error) {
	return getGameWagerVolumeSinceTx(DB, userId, since)
}

func getGameWagerVolumeSinceTx(tx *gorm.DB, userId int, since int64) (GameCoins, error) {
	var total GameCoins
	if tx.Migrator().HasTable(&GameSession{}) {
		var betSum GameCoins
		if err := tx.Model(&GameSession{}).
			Where("user_id = ? AND status = ? AND bet > 0 AND finished_at >= ?", userId, GameSessionStatusFinished, since).
			Select("COALESCE(SUM(bet), 0)").Scan(&betSum).Error; err != nil {
			return 0, err
		}
		total += betSum
	}
	if tx.Migrator().HasTable(&GameRoom{}) && tx.Migrator().HasTable(&GameRoomSeat{}) {
		var pvpSum GameCoins
		if err := tx.Table("game_rooms").
			Joins("JOIN game_room_seats ON game_room_seats.room_id = game_rooms.id").
			Where("game_room_seats.user_id = ? AND game_rooms.status = ? AND game_rooms.escrow > 0 AND game_rooms.winner_id > 0 AND game_rooms.finished_at >= ?",
				userId, GameRoomStatusFinished, since).
			Select("COALESCE(SUM(game_rooms.escrow), 0)").Scan(&pvpSum).Error; err != nil {
			return 0, err
		}
		total += pvpSum
	}
	if tx.Migrator().HasTable(&GameJackpotRound{}) && tx.Migrator().HasTable(&GameJackpotEntry{}) {
		var jackpotSum GameCoins
		if err := tx.Table("game_jackpot_entries").
			Joins("JOIN game_jackpot_rounds ON game_jackpot_rounds.id = game_jackpot_entries.round_id").
			Where("game_jackpot_entries.user_id = ? AND game_jackpot_rounds.status = ? AND game_jackpot_rounds.drawn_at >= ?",
				userId, GameJackpotStatusDrawn, since).
			Select("COALESCE(SUM(game_jackpot_entries.amount), 0)").Scan(&jackpotSum).Error; err != nil {
			return 0, err
		}
		total += jackpotSum
	}
	return total, nil
}

// GameCoinConvertDailyCap 返回当前配置下每人每天可兑换为主额度的上限(0 表示不限制)。
func GameCoinConvertDailyCap() (GameCoins, error) {
	limit := operation_setting.GetGameSetting().ConvertDailyLimit
	if limit <= 0 {
		return 0, nil
	}
	return WholeGameCoins(limit)
}

// GameCenterDay 返回 t 所在的游戏中心记账日：每日游戏奖励、个人兑换限额与全站提现额度都按它切换，与签到一样按服务器本地时间
// 0 点切换。多个节点必须用同一个时区(TZ)，否则日切前后的一段时间里各节点对"今天"的看法不同，这段时间按两天计数。
func GameCenterDay(t time.Time) string {
	return t.Format("2006-01-02")
}

// DepositQuotaToGameCoins 将平台主余额单向充入游戏币钱包(1 美元 = 1 币，支持小数)。充入的币不直接增加链上可提现额度(需参与游戏产出后方可提现)，
// 并按配置的 DepositWagerMultiplier 计入待完成有效流水。
func DepositQuotaToGameCoins(userId int, amount GameCoins) (balance GameCoins, lockedWager GameCoins, err error) {
	setting := operation_setting.GetGameSetting()
	if !setting.DepositEnabled {
		return 0, 0, ErrGameCoinDepositDisabled
	}
	if amount < 1 || amount >= common.MaxQuota {
		return 0, 0, ErrGameCoinAmountInvalid
	}
	quota := int(amount)
	now := common.GetTimestamp()
	err = DB.Transaction(func(tx *gorm.DB) error {
		// 统一先锁 User 再锁 GameCoinAccount，与购买订阅和兑换保持一致，防止 AB-BA 死锁。
		var users []User
		if txErr := lockForUpdate(tx).Select("id").Where("id = ?", userId).Limit(1).Find(&users).Error; txErr != nil {
			return txErr
		}
		if _, txErr := lockGameCoinAccountTx(tx, userId); txErr != nil {
			return txErr
		}
		result := tx.Model(&User{}).Where("id = ? AND quota >= ?", userId, quota).Update("quota", gorm.Expr("quota - ?", quota))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrGameCoinQuotaInsufficient
		}
		var txErr error
		if balance, txErr = creditGameCoinsTx(tx, userId, amount, nil); txErr != nil {
			return txErr
		}
		if txErr = addGameCoinLockedWagerTx(tx, userId, amount, setting.DepositWagerMultiplier); txErr != nil {
			return txErr
		}
		if txErr = tx.Create(&GameCoinLog{
			UserId:    userId,
			Type:      GameCoinLogTypeQuotaIn,
			Amount:    amount,
			Balance:   balance,
			Quota:     quota,
			CreatedAt: now,
		}).Error; txErr != nil {
			return txErr
		}
		return tx.Model(&GameCoinAccount{}).Where("user_id = ?", userId).Select("locked_wager").Scan(&lockedWager).Error
	})
	if err != nil {
		return 0, 0, err
	}
	syncCreditUserQuotaCache(userId, -quota, "game coin deposit")
	return balance, lockedWager, nil
}

// ConvertGameCoinsToQuota 把已完成有效流水解锁的游戏币兑换为主额度，受后台配置的每人每日上限约束(0 表示不限制)。
// 游戏币按额度单位记账，兑换多少个单位就入账多少额度，可以有小数。锁账户、校验流水锁、日额度、扣币、流水和 quota 入账在同一个事务里。
func ConvertGameCoinsToQuota(userId int, amount GameCoins) (quota int, balance GameCoins, err error) {
	setting := operation_setting.GetGameSetting()
	if !setting.ConvertEnabled {
		return 0, 0, ErrGameCoinConvertDisabled
	}
	if amount < 1 || amount >= common.MaxQuota {
		return 0, 0, ErrGameCoinAmountInvalid
	}
	limit, err := GameCoinConvertDailyCap()
	if err != nil {
		return 0, 0, err
	}
	if limit > 0 && amount > limit {
		return 0, 0, ErrGameCoinConvertDailyLimit
	}
	quota = int(amount)
	now := time.Now()
	day := GameCenterDay(now)
	err = DB.Transaction(func(tx *gorm.DB) error {
		// 统一先锁 User 再锁 GameCoinAccount，避免与其它先锁 User 的事务形成环路。
		var users []User
		if txErr := lockForUpdate(tx).Select("id").Where("id = ?", userId).Limit(1).Find(&users).Error; txErr != nil {
			return txErr
		}
		account, txErr := lockGameCoinAccountTx(tx, userId)
		if txErr != nil {
			return txErr
		}
		if account.LockedWager > 0 {
			if txErr = resetGameCoinLockedWagerIfEmptyTx(tx, userId); txErr != nil {
				return txErr
			}
			var locked GameCoins
			if txErr = tx.Model(&GameCoinAccount{}).Where("user_id = ?", userId).Select("locked_wager").Scan(&locked).Error; txErr != nil {
				return txErr
			}
			if locked > 0 {
				return ErrGameCoinLockedWager
			}
		}
		balance, txErr = debitGameCoinsTx(tx, userId, amount, map[string]interface{}{
			"total_converted": gorm.Expr("total_converted + ?", amount),
		})
		if txErr != nil {
			return txErr
		}
		if limit > 0 {
			if txErr = consumeGameCoinConvertDayTx(tx, userId, day, amount, limit); txErr != nil {
				return txErr
			}
		}
		if txErr = tx.Create(&GameCoinLog{
			UserId:    userId,
			Type:      GameCoinLogTypeConvert,
			Amount:    -amount,
			Balance:   balance,
			Quota:     quota,
			CreatedAt: now.Unix(),
		}).Error; txErr != nil {
			return txErr
		}
		return creditTopUpQuota(tx, userId, quota, nil)
	})
	if err != nil {
		return 0, 0, err
	}
	syncCreditUserQuotaCache(userId, quota, "game coin convert")
	return quota, balance, nil
}

// consumeGameCoinConvertDayTx 占用用户当天的兑换额度，超过 limit 时返回 ErrGameCoinConvertDailyLimit。
// 调用方要先锁住用户的游戏币账户，同一用户的占用依次进行。
func consumeGameCoinConvertDayTx(tx *gorm.DB, userId int, day string, amount GameCoins, limit GameCoins) error {
	used, err := gameCoinConvertDayUsed(tx, userId, day)
	if err != nil {
		return err
	}
	if err = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GameCoinConvertDay{UserId: userId, Day: day, Used: used}).Error; err != nil {
		return err
	}
	result := tx.Model(&GameCoinConvertDay{}).
		Where("user_id = ? AND day = ? AND used <= ?", userId, day, limit-amount).
		Update("used", gorm.Expr("used + ?", amount))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrGameCoinConvertDailyLimit
	}
	return nil
}

// GetGameCoinConvertDayUsed 返回用户在服务器本地记账日已经兑换为主额度的游戏币。
func GetGameCoinConvertDayUsed(userId int, day string) (GameCoins, error) {
	return gameCoinConvertDayUsed(DB, userId, day)
}

// gameCoinConvertDayUsed 查询当日已兑换额度；查询本身不创建或改变计数。
func gameCoinConvertDayUsed(tx *gorm.DB, userId int, day string) (GameCoins, error) {
	var rows []GameCoinConvertDay
	if err := tx.Where("user_id = ? AND day = ?", userId, day).Limit(1).Find(&rows).Error; err != nil {
		return 0, err
	}
	if len(rows) > 0 {
		return rows[0].Used, nil
	}
	start, err := time.ParseInLocation("2006-01-02", day, time.Local)
	if err != nil {
		return 0, err
	}
	var used GameCoins
	err = tx.Model(&GameCoinLog{}).
		Where("user_id = ? AND type = ? AND amount < 0 AND created_at >= ? AND created_at < ?",
			userId, GameCoinLogTypeConvert, start.Unix(), start.AddDate(0, 0, 1).Unix()).
		Select("COALESCE(SUM(-amount), 0)").Scan(&used).Error
	return used, err
}

// AdjustGameCoins 是管理员给用户加减游戏币，delta 为正加币(同步增加链上可提现额度，不加流水锁)、为负扣币，扣币不会透支。
func AdjustGameCoins(userId int, delta GameCoins, remark string) (GameCoins, error) {
	if delta == 0 || delta <= -common.MaxQuota || delta >= common.MaxQuota {
		return 0, ErrGameCoinAmountInvalid
	}
	var balance GameCoins
	err := DB.Transaction(func(tx *gorm.DB) error {
		var users int64
		if err := tx.Model(&User{}).Where("id = ?", userId).Count(&users).Error; err != nil {
			return err
		}
		if users == 0 {
			return ErrGameCoinUserNotFound
		}
		var err error
		if delta > 0 {
			balance, err = creditGameCoinsTx(tx, userId, delta, map[string]interface{}{
				"total_earned":         gorm.Expr("total_earned + ?", delta),
				"withdrawable_balance": gorm.Expr("withdrawable_balance + ?", delta),
			})
		} else {
			balance, err = debitGameCoinsTx(tx, userId, -delta, nil)
			if err == nil && balance == 0 {
				err = resetGameCoinLockedWagerIfEmptyTx(tx, userId)
			}
		}
		if err != nil {
			return err
		}
		return tx.Create(&GameCoinLog{
			UserId:    userId,
			Type:      GameCoinLogTypeAdminAdjust,
			Amount:    delta,
			Balance:   balance,
			Remark:    remark,
			CreatedAt: common.GetTimestamp(),
		}).Error
	})
	return balance, err
}

// BindGameWithdrawAddress 绑定或更换用户的提现地址，address 由调用方校验并规范成 EIP-55 格式。第一次绑定立即可以提现；换成另一个地址后
// GameWithdrawRebindLockSeconds 秒内不能提现，重复绑定同一个地址不改变等待时间。返回绑定之后的账户。
func BindGameWithdrawAddress(userId int, address string) (*GameCoinAccount, error) {
	var account *GameCoinAccount
	err := DB.Transaction(func(tx *gorm.DB) error {
		var err error
		if account, err = lockGameCoinAccountTx(tx, userId); err != nil {
			return err
		}
		if account.WithdrawAddress == address {
			return nil
		}
		now := common.GetTimestamp()
		unlockAt := now
		if account.WithdrawAddress != "" {
			unlockAt = now + GameWithdrawRebindLockSeconds
		}
		account.WithdrawAddress, account.WithdrawUnlockAt, account.UpdatedAt = address, unlockAt, now
		return tx.Model(&GameCoinAccount{}).Where("user_id = ?", userId).Updates(map[string]interface{}{
			"withdraw_address":   address,
			"withdraw_unlock_at": unlockAt,
			"updated_at":         now,
		}).Error
	})
	if err != nil {
		return nil, err
	}
	return account, nil
}

// CreateGameCoinWithdrawal 在一个事务里扣币、占用当日全站额度并生成待发送的提现单。withdrawal 由调用方填好用户、
// 收款地址(必须是绑定的提现地址)、整币数、记账日与要发放的代币(链、合约、精度)，单号、状态、扣下的游戏币与时间在这里生成。
// 换绑之后的等待时间还没过时返回 ErrGameWithdrawAddressLocked。它必须先于任何链上动作成功，之后每条失败路径都由
// FailGameCoinWithdrawal 原路退回。
func CreateGameCoinWithdrawal(withdrawal *GameCoinWithdrawal, dailyLimit int) (GameCoins, error) {
	amount := withdrawal.Amount
	units, err := WholeGameCoins(amount)
	if err != nil || amount < 1 {
		return 0, ErrGameCoinAmountInvalid
	}
	now := common.GetTimestamp()
	withdrawal.TradeNo = fmt.Sprintf("GW%d%s%s", withdrawal.UserId, strconv.FormatInt(time.Now().UnixMilli(), 36), common.GetRandomString(6))
	withdrawal.Status = GameCoinWithdrawalStatusPending
	withdrawal.Units = units
	withdrawal.CreatedAt = now
	withdrawal.UpdatedAt = now
	var balance GameCoins
	err = DB.Transaction(func(tx *gorm.DB) error {
		account, err := lockGameCoinAccountTx(tx, withdrawal.UserId)
		if err != nil {
			return err
		}
		switch {
		case account.WithdrawAddress == "":
			return ErrGameWithdrawAddressUnbound
		case account.WithdrawAddress != withdrawal.ToAddress:
			return ErrGameWithdrawAddressChanged
		case account.WithdrawUnlockAt > now:
			return ErrGameWithdrawAddressLocked
		case account.Balance < units:
			return ErrGameCoinInsufficient
		case account.WithdrawableBalance < units:
			return ErrGameCoinWithdrawableInsufficient
		}
		balance, err = debitGameCoinsTx(tx, withdrawal.UserId, units, map[string]interface{}{
			"withdrawable_balance": gorm.Expr("withdrawable_balance - ?", units),
		})
		if err != nil {
			return err
		}
		if err = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GameCoinWithdrawDay{Day: withdrawal.Day}).Error; err != nil {
			return err
		}
		result := tx.Model(&GameCoinWithdrawDay{}).Where("day = ? AND used <= ?", withdrawal.Day, dailyLimit-amount).
			Update("used", gorm.Expr("used + ?", amount))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrGameCoinDailyLimit
		}
		if err = tx.Create(withdrawal).Error; err != nil {
			return err
		}
		return tx.Create(&GameCoinLog{
			UserId:    withdrawal.UserId,
			Type:      GameCoinLogTypeWithdraw,
			Amount:    -units,
			Balance:   balance,
			RefId:     withdrawal.TradeNo,
			CreatedAt: now,
		}).Error
	})
	if err != nil {
		return 0, err
	}
	return balance, nil
}

// gameCoinWithdrawalUnits 是一笔提现扣下的游戏币。按额度单位记账之前的提现单由迁移补上；没补上的按整币数折算。
func gameCoinWithdrawalUnits(withdrawal *GameCoinWithdrawal) (GameCoins, error) {
	if withdrawal.Units > 0 {
		return withdrawal.Units, nil
	}
	return WholeGameCoins(withdrawal.Amount)
}

// GetGameCoinWithdrawDayUsed 返回某天全站已占用的提现额度。
func GetGameCoinWithdrawDayUsed(day string) (int, error) {
	var used int
	err := DB.Model(&GameCoinWithdrawDay{}).Where("day = ?", day).Select("used").Scan(&used).Error
	return used, err
}

// HasGameCoinWithdrawalWork 判断提现 worker 能不能推进某笔提现：当前链上有已签名、已广播的交易要跟进，
// 或者 canSign 为真(热钱包可用)且有待签名的提现。留在别的链上的交易要等切回那条链，不算在内。
func HasGameCoinWithdrawalWork(chainId int64, canSign bool) bool {
	inFlight := []string{GameCoinWithdrawalStatusSigned, GameCoinWithdrawalStatusSent}
	query := DB.Model(&GameCoinWithdrawal{}).Where("status IN ? AND chain_id = ?", inFlight, chainId)
	if canSign {
		query = DB.Model(&GameCoinWithdrawal{}).
			Where("(status IN ? AND chain_id = ?) OR status = ?", inFlight, chainId, GameCoinWithdrawalStatusPending)
	}
	var id int
	err := query.Limit(1).Pluck("id", &id).Error
	return err == nil && id != 0
}

// CountGameCoinWithdrawalsByStatus 按状态统计提现单数量，供管理端概览。
func CountGameCoinWithdrawalsByStatus() (map[string]int64, error) {
	var rows []struct {
		Status string
		Total  int64
	}
	if err := DB.Model(&GameCoinWithdrawal{}).Select("status, COUNT(*) AS total").Group("status").Scan(&rows).Error; err != nil {
		return nil, err
	}
	counts := make(map[string]int64, len(rows))
	for _, row := range rows {
		counts[row.Status] = row.Total
	}
	return counts, nil
}

// GameCoinWithdrawalScope 限定提现 worker 这一轮处理哪些提现单。筛选要在查询里做：取出一批再在内存里跳过，
// 排在前面、这一轮处理不了的单子(例如留在旧链上的)会一直占满这一批。ChainId 为 0 时不限链；
// FromAddress 不为空时只要这个热钱包发出的，ExceptFromAddress 不为空时排除这个热钱包发出的；
// AfterId 不为 0 时只要 id 比它大的，用于分批轮流处理。
type GameCoinWithdrawalScope struct {
	ChainId           int64
	FromAddress       string
	ExceptFromAddress string
	AfterId           int
}

// ListGameCoinWithdrawalsByStatus 按创建顺序返回某个状态、某个范围的提现单。发送顺序决定 nonce 顺序，
// 所以必须按 id 升序处理。
func ListGameCoinWithdrawalsByStatus(status string, scope GameCoinWithdrawalScope, limit int) ([]*GameCoinWithdrawal, error) {
	query := DB.Where("status = ?", status)
	if scope.ChainId != 0 {
		query = query.Where("chain_id = ?", scope.ChainId)
	}
	if scope.FromAddress != "" {
		query = query.Where("from_address = ?", scope.FromAddress)
	}
	if scope.ExceptFromAddress != "" {
		query = query.Where("from_address <> ?", scope.ExceptFromAddress)
	}
	if scope.AfterId != 0 {
		query = query.Where("id > ?", scope.AfterId)
	}
	var withdrawals []*GameCoinWithdrawal
	err := query.Order("id asc").Limit(limit).Find(&withdrawals).Error
	return withdrawals, err
}

// MaxGameCoinWithdrawalNonce 返回某个热钱包在某条链上已经签出的最大 nonce。
// 签出过的 nonce 要么已上链、要么仍在内存池，新交易只能排在它们后面。
func MaxGameCoinWithdrawalNonce(fromAddress string, chainId int64) (int64, bool, error) {
	var result struct {
		MaxNonce *int64
	}
	err := DB.Model(&GameCoinWithdrawal{}).
		Select("MAX(nonce) AS max_nonce").
		Where("from_address = ? AND chain_id = ? AND tx_hash <> ?", fromAddress, chainId, "").
		Scan(&result).Error
	if err != nil || result.MaxNonce == nil {
		return 0, false, err
	}
	return *result.MaxNonce, true, nil
}

// MarkGameCoinWithdrawalSigned 在广播之前把签好的交易落库。只有这样，进程在广播前后退出时，
// 下一轮才能重发同一笔交易，而不是再签一笔新的、让用户收到两次。链与合约在申请时已经记下。
func MarkGameCoinWithdrawalSigned(id int, signed GameCoinSignedTx) (bool, error) {
	result := DB.Model(&GameCoinWithdrawal{}).
		Where("id = ? AND status = ?", id, GameCoinWithdrawalStatusPending).
		Updates(map[string]interface{}{
			"status":               GameCoinWithdrawalStatusSigned,
			"from_address":         signed.FromAddress,
			"nonce":                signed.Nonce,
			"tx_hash":              signed.TxHash,
			"raw_tx":               signed.RawTx,
			"gas_limit":            signed.GasLimit,
			"max_fee_per_gas":      signed.MaxFeePerGas,
			"priority_fee_per_gas": signed.PriorityFeePerGas,
			"error":                "",
			"updated_at":           common.GetTimestamp(),
		})
	return result.RowsAffected == 1, result.Error
}

// ReplaceGameCoinWithdrawalTx 把一笔还没上链的交易换成同一个 nonce、费用更高的新签名交易，状态回到已签名，由下一次广播
// 推进；旧哈希记进 ReplacedTxHashes，之后哪一笔上链都认。只在提现单仍是调用方读到的那笔交易时生效。
func ReplaceGameCoinWithdrawalTx(withdrawal *GameCoinWithdrawal, signed GameCoinSignedTx) (bool, error) {
	if withdrawal.Status != GameCoinWithdrawalStatusSigned && withdrawal.Status != GameCoinWithdrawalStatusSent {
		return false, nil
	}
	hashes, err := withdrawal.TxHashes()
	if err != nil {
		return false, err
	}
	replaced, err := common.Marshal(hashes)
	if err != nil {
		return false, err
	}
	result := DB.Model(&GameCoinWithdrawal{}).
		Where("id = ? AND status = ? AND tx_hash = ? AND nonce = ?", withdrawal.Id, withdrawal.Status, withdrawal.TxHash, signed.Nonce).
		Updates(map[string]interface{}{
			"status":               GameCoinWithdrawalStatusSigned,
			"tx_hash":              signed.TxHash,
			"raw_tx":               signed.RawTx,
			"max_fee_per_gas":      signed.MaxFeePerGas,
			"priority_fee_per_gas": signed.PriorityFeePerGas,
			"replaced_tx_hashes":   string(replaced),
			"nonce_used_at":        0,
			"nonce_checked_at":     0,
			"error":                "",
			"updated_at":           common.GetTimestamp(),
		})
	return result.RowsAffected == 1, result.Error
}

// MarkGameCoinWithdrawalSent 记录节点已接收这笔交易。
func MarkGameCoinWithdrawalSent(id int) (bool, error) {
	now := common.GetTimestamp()
	result := DB.Model(&GameCoinWithdrawal{}).
		Where("id = ? AND status = ?", id, GameCoinWithdrawalStatusSigned).
		Updates(map[string]interface{}{
			"status":       GameCoinWithdrawalStatusSent,
			"error":        "",
			"broadcast_at": now,
			"updated_at":   now,
		})
	return result.RowsAffected == 1, result.Error
}

// RecordGameCoinWithdrawalAttempt 记下一次没有结论的链上操作：状态不变，只更新最近错误与时间。
func RecordGameCoinWithdrawalAttempt(id int, broadcast bool, errText string) error {
	now := common.GetTimestamp()
	updates := map[string]interface{}{
		"error":      truncateRiskField(errText, 512),
		"updated_at": now,
	}
	if broadcast {
		updates["broadcast_at"] = now
	}
	return DB.Model(&GameCoinWithdrawal{}).Where("id = ?", id).Updates(updates).Error
}

// SetGameCoinWithdrawalNonceUsed 记下"nonce 已被推进却查不到回执"这一轮开始与最近一次看到的时间，都为 0 表示清除。
func SetGameCoinWithdrawalNonceUsed(id int, usedAt int64, checkedAt int64) error {
	return DB.Model(&GameCoinWithdrawal{}).Where("id = ?", id).Updates(map[string]interface{}{
		"nonce_used_at":    usedAt,
		"nonce_checked_at": checkedAt,
		"updated_at":       common.GetTimestamp(),
	}).Error
}

// ConfirmGameCoinWithdrawal 把已上链的提现单标记为完成，并计入用户的累计提现。minedTxHash 是实际上链的那笔交易：
// 加价重签过的提现，上链的可能是被替换掉的旧交易。只在提现单仍是调用方读到的那笔交易时生效。
func ConfirmGameCoinWithdrawal(observed *GameCoinWithdrawal, minedTxHash string) (bool, error) {
	confirmed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var withdrawal GameCoinWithdrawal
		if err := lockForUpdate(tx).Where("id = ?", observed.Id).First(&withdrawal).Error; err != nil {
			return err
		}
		now := common.GetTimestamp()
		result := tx.Model(&GameCoinWithdrawal{}).
			Where("id = ? AND status = ? AND tx_hash = ?", observed.Id, GameCoinWithdrawalStatusSent, observed.TxHash).
			Updates(map[string]interface{}{
				"status":       GameCoinWithdrawalStatusConfirmed,
				"tx_hash":      minedTxHash,
				"error":        "",
				"completed_at": now,
				"updated_at":   now,
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return nil
		}
		confirmed = true
		units, err := gameCoinWithdrawalUnits(&withdrawal)
		if err != nil {
			return err
		}
		return tx.Model(&GameCoinAccount{}).Where("user_id = ?", withdrawal.UserId).Updates(map[string]interface{}{
			"total_withdrawn": gorm.Expr("total_withdrawn + ?", units),
			"updated_at":      now,
		}).Error
	})
	return confirmed, err
}

// FailGameCoinWithdrawal 把尚未完成的提现单判定为失败：退回游戏币、释放当日额度、记退款流水。调用方必须已经确认
// 这笔交易不会再上链。判定依据的是调用方读到的那一刻，所以只在提现单仍是那个状态、那笔交易时生效：同时在跑的另一个
// worker 已经把它签出、重签或广播了，这次判定就作废，不能把正在上链的提现退掉。同一笔提现最多退款一次。
func FailGameCoinWithdrawal(observed *GameCoinWithdrawal, reason string, detail string) (bool, error) {
	if !slices.Contains(unfinishedGameCoinWithdrawalStatuses, observed.Status) {
		return false, nil
	}
	failed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var withdrawal GameCoinWithdrawal
		if err := lockForUpdate(tx).Where("id = ?", observed.Id).First(&withdrawal).Error; err != nil {
			return err
		}
		now := common.GetTimestamp()
		result := tx.Model(&GameCoinWithdrawal{}).
			Where("id = ? AND status = ? AND tx_hash = ?", observed.Id, observed.Status, observed.TxHash).
			Updates(map[string]interface{}{
				"status":       GameCoinWithdrawalStatusFailed,
				"fail_reason":  truncateRiskField(reason, 255),
				"error":        truncateRiskField(detail, 512),
				"completed_at": now,
				"updated_at":   now,
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return nil
		}
		failed = true
		units, err := gameCoinWithdrawalUnits(&withdrawal)
		if err != nil {
			return err
		}
		// 先入账游戏币账户再释放日额度，保持与 CreateGameCoinWithdrawal 相同的 GameCoinAccount -> GameCoinWithdrawDay 加锁顺序。
		balance, err := creditGameCoinsTx(tx, withdrawal.UserId, units, map[string]interface{}{
			"withdrawable_balance": gorm.Expr("withdrawable_balance + ?", units),
		})
		if err != nil {
			return err
		}
		if err := tx.Model(&GameCoinWithdrawDay{}).Where("day = ? AND used >= ?", withdrawal.Day, withdrawal.Amount).
			Update("used", gorm.Expr("used - ?", withdrawal.Amount)).Error; err != nil {
			return err
		}
		return tx.Create(&GameCoinLog{
			UserId:    withdrawal.UserId,
			Type:      GameCoinLogTypeWithdrawRefund,
			Amount:    units,
			Balance:   balance,
			RefId:     withdrawal.TradeNo,
			Remark:    truncateRiskField(reason, 255),
			CreatedAt: now,
		}).Error
	})
	return failed, err
}

// GetUserGameCoinLogs 按时间倒序分页返回用户的游戏币流水，logType 不为空时只看这一类。老虎机每转一次记一条，
// 不按类型筛选的话，兑换、提现记录很快会被挤到很多页以后。
func GetUserGameCoinLogs(userId int, logType string, offset int, limit int) ([]*GameCoinLog, int64, error) {
	var logs []*GameCoinLog
	var total int64
	query := DB.Model(&GameCoinLog{}).Where("user_id = ?", userId)
	if logType != "" {
		query = query.Where("type = ?", logType)
	}
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order("id desc").Offset(offset).Limit(limit).Find(&logs).Error
	return logs, total, err
}

func GetUserGameCoinWithdrawals(userId int, offset int, limit int) ([]*GameCoinWithdrawal, int64, error) {
	return queryGameCoinWithdrawals(DB.Model(&GameCoinWithdrawal{}).Where("user_id = ?", userId), offset, limit)
}

// GameCoinWithdrawalAdminView 在提现单之外带上用户名和原始错误，只用于管理端。
type GameCoinWithdrawalAdminView struct {
	GameCoinWithdrawal
	Username string `json:"username"`
	Error    string `json:"error"`
}

func GetAllGameCoinWithdrawals(status string, userId int, offset int, limit int) ([]*GameCoinWithdrawalAdminView, int64, error) {
	query := DB.Model(&GameCoinWithdrawal{})
	if status != "" {
		query = query.Where("status = ?", status)
	}
	if userId > 0 {
		query = query.Where("user_id = ?", userId)
	}
	withdrawals, total, err := queryGameCoinWithdrawals(query, offset, limit)
	if err != nil {
		return nil, 0, err
	}
	userIds := make([]int, 0, len(withdrawals))
	for _, withdrawal := range withdrawals {
		userIds = append(userIds, withdrawal.UserId)
	}
	usernames, err := usernamesByIds(userIds)
	if err != nil {
		return nil, 0, err
	}
	views := make([]*GameCoinWithdrawalAdminView, 0, len(withdrawals))
	for _, withdrawal := range withdrawals {
		views = append(views, &GameCoinWithdrawalAdminView{
			GameCoinWithdrawal: *withdrawal,
			Username:           usernames[withdrawal.UserId],
			Error:              withdrawal.Error,
		})
	}
	return views, total, nil
}

func queryGameCoinWithdrawals(query *gorm.DB, offset int, limit int) ([]*GameCoinWithdrawal, int64, error) {
	var withdrawals []*GameCoinWithdrawal
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order("id desc").Offset(offset).Limit(limit).Find(&withdrawals).Error
	return withdrawals, total, err
}

func usernamesByIds(userIds []int) (map[int]string, error) {
	usernames := make(map[int]string, len(userIds))
	if len(userIds) == 0 {
		return usernames, nil
	}
	var users []User
	if err := DB.Unscoped().Select("id", "username").Where("id IN ?", userIds).Find(&users).Error; err != nil {
		return nil, err
	}
	for _, user := range users {
		usernames[user.Id] = user.Username
	}
	return usernames, nil
}

// GameCoinAccountAdminView 在账户之外带上用户名，只用于管理端。
type GameCoinAccountAdminView struct {
	GameCoinAccount
	Username string `json:"username"`
}

// GetGameCoinAccounts 按余额从高到低列出账户，userId 大于 0 时只查这一个用户。
func GetGameCoinAccounts(userId int, offset int, limit int) ([]*GameCoinAccountAdminView, int64, error) {
	query := DB.Model(&GameCoinAccount{})
	if userId > 0 {
		query = query.Where("user_id = ?", userId)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var accounts []*GameCoinAccount
	if err := query.Order("balance desc").Order("user_id asc").Offset(offset).Limit(limit).Find(&accounts).Error; err != nil {
		return nil, 0, err
	}
	userIds := make([]int, 0, len(accounts))
	for _, account := range accounts {
		userIds = append(userIds, account.UserId)
	}
	usernames, err := usernamesByIds(userIds)
	if err != nil {
		return nil, 0, err
	}
	views := make([]*GameCoinAccountAdminView, 0, len(accounts))
	for _, account := range accounts {
		views = append(views, &GameCoinAccountAdminView{GameCoinAccount: *account, Username: usernames[account.UserId]})
	}
	return views, total, nil
}

// GetGameDisplayNames 返回用户在游戏里显示的名字，键是用户 ID：填了显示名用显示名，否则用用户名。已删除的用户同样能查到。
func GetGameDisplayNames(userIds []int) (map[int]string, error) {
	return getGameDisplayNamesTx(DB, userIds)
}

func getGameDisplayNamesTx(tx *gorm.DB, userIds []int) (map[int]string, error) {
	names := make(map[int]string, len(userIds))
	if len(userIds) == 0 {
		return names, nil
	}
	var users []User
	if err := tx.Unscoped().Select("id", "username", "display_name").Where("id IN ?", userIds).Find(&users).Error; err != nil {
		return nil, err
	}
	for _, user := range users {
		name := user.DisplayName
		if name == "" {
			name = user.Username
		}
		names[user.Id] = name
	}
	return names, nil
}
