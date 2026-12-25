package model

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 短期闪电冲榜赛：4 小时赛 / 每日收益率赛。
// 报名费汇入奖池；赛段内按「扣除存取款干扰后的真实收益率」排名；结束时按人数自动分奖(不足 2 人 100% 退费)。

const (
	TradeSprintKind4H    = "4h"
	TradeSprintKindDaily = "daily"

	TradeSprintRuleVersion   = 1
	TradeSprintStatusOpen    = "open"
	TradeSprintStatusPaying  = "paying"
	TradeSprintStatusReview  = "review"
	TradeSprintStatusSettled = "settled"

	TradeSprintEntryActive    = "active"
	TradeSprintEntryPaying    = "paying"
	TradeSprintEntryRefunding = "refunding"
	TradeSprintEntrySettled   = "settled"

	TradeLedgerSprintJoin   = "sprint_join"
	TradeLedgerSprintPrize  = "sprint_prize"
	TradeLedgerSprintRefund = "sprint_refund"

	// 参赛后需留存至少 10 USDT 资产，防止 0.01 USDT 微小本金刷出虚假极高收益率。
	TradeSprintMinEquityUsd = 10
)

var (
	ErrTradeSprintDisabled        = errors.New("sprint contest is disabled")
	ErrTradeSprintAlreadyJoined   = errors.New("already joined this sprint contest")
	ErrTradeSprintClosed          = errors.New("sprint registration is closed")
	ErrTradeSprintEquityTooLow    = errors.New("insufficient equity after entry fee to join sprint")
	ErrTradeSprintBonusNotAllowed = errors.New("trade bonus cannot be used to join sprint contests")
)

type TradeSprint struct {
	Id               int    `json:"id"`
	RuleVersion      int    `json:"rule_version" gorm:"not null;default:0"`
	PeriodKey        string `json:"period_key" gorm:"type:varchar(48);uniqueIndex;not null"`
	Kind             string `json:"kind" gorm:"type:varchar(16);index;not null"`
	DurationSec      int64  `json:"duration_sec" gorm:"type:bigint;not null"`
	StartTime        int64  `json:"start_time" gorm:"type:bigint;not null"`
	RegisterDeadline int64  `json:"register_deadline" gorm:"type:bigint;not null"`
	EndTime          int64  `json:"end_time" gorm:"type:bigint;index;not null"`
	EntryFee         int    `json:"entry_fee" gorm:"type:bigint;not null;default:0"`
	PrizePool        int    `json:"prize_pool" gorm:"type:bigint;not null;default:0"`
	FeeBps           int    `json:"fee_bps" gorm:"type:int;not null;default:500"`
	Participants     int    `json:"participants" gorm:"type:int;not null;default:0"`
	Status           string `json:"status" gorm:"type:varchar(16);index;not null"`
	SettledAt        int64  `json:"settled_at" gorm:"type:bigint"`
	CreatedAt        int64  `json:"created_at" gorm:"type:bigint"`
}

type TradeSprintEntry struct {
	Id              int    `json:"id"`
	SprintId        int    `json:"sprint_id" gorm:"uniqueIndex:idx_trade_sprint_user,priority:1;not null"`
	UserId          int    `json:"user_id" gorm:"uniqueIndex:idx_trade_sprint_user,priority:2;index;not null"`
	StartEquity     int    `json:"start_equity" gorm:"type:bigint;not null"`
	StartNetIn      int    `json:"start_net_in" gorm:"type:bigint;not null"`
	EntryFee        int    `json:"entry_fee" gorm:"type:bigint;not null"`
	FrozenAt        *int64 `json:"frozen_at,omitempty" gorm:"type:bigint"`
	EndAssetVersion *int64 `json:"-" gorm:"type:bigint"`
	EndEquity       int    `json:"end_equity" gorm:"type:bigint;not null;default:0"`
	EndNetIn        int    `json:"end_net_in" gorm:"type:bigint;not null;default:0"`
	ReturnBps       int64  `json:"return_bps" gorm:"type:bigint;not null;default:0"`
	FinalRank       int    `json:"final_rank" gorm:"type:int;not null;default:0"`
	Prize           int    `json:"prize" gorm:"type:bigint;not null;default:0"`
	Status          string `json:"status" gorm:"type:varchar(16);index;not null"`
	CreatedAt       int64  `json:"created_at" gorm:"type:bigint"`
	UpdatedAt       int64  `json:"updated_at" gorm:"type:bigint"`
}

// ComputeSprintReturnBps 计算扣除存取款干扰后的真实赛段收益率(万分比，10000 = +100%)。
// 分母同时取初始本金、10 USDT 最低基数、以及初始本金加上赛段内净转入增量中的最大值，杜绝盘中大额加金刷收益率。
func ComputeSprintReturnBps(startEquity, startNetIn, curEquity, curNetIn, minBaseQuota int) (int64, int) {
	profit := (curEquity - curNetIn) - (startEquity - startNetIn)
	netDelta := curNetIn - startNetIn
	base := max(startEquity, minBaseQuota)
	if netDelta > 0 {
		base = max(base, startEquity+netDelta)
	}
	if base <= 0 {
		return 0, profit
	}
	bps := decimal.NewFromInt(int64(profit)).
		Mul(decimal.NewFromInt(10000)).
		Div(decimal.NewFromInt(int64(base))).
		Round(0).
		IntPart()
	return bps, profit
}

// SprintPrizeSplitBps 按参赛人数返回各名次瓜分可分配奖池的万分比(总和恒 <= 10000)。
func SprintPrizeSplitBps(participants int) []int {
	switch {
	case participants < 2:
		return nil
	case participants == 2:
		return []int{7000, 3000}
	case participants < 10:
		return []int{5000, 3000, 2000}
	default:
		return []int{4000, 2500, 1500, 1200, 800}
	}
}

func EnsureTradeSprint(sprint TradeSprint) (*TradeSprint, error) {
	if sprint.PeriodKey == "" || sprint.Kind == "" || sprint.DurationSec <= 0 || sprint.EndTime <= sprint.StartTime {
		return nil, ErrTradeAmountInvalid
	}
	sprint.RuleVersion = TradeSprintRuleVersion
	if sprint.Status == "" {
		sprint.Status = TradeSprintStatusOpen
	}
	if sprint.CreatedAt == 0 {
		sprint.CreatedAt = common.GetTimestamp()
	}
	if err := DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&sprint).Error; err != nil {
		return nil, err
	}
	var saved TradeSprint
	if err := DB.Where("period_key = ?", sprint.PeriodKey).First(&saved).Error; err != nil {
		return nil, err
	}
	// 尚未收取报名费、没有参赛者的旧场次可直接启用新规则。
	if saved.RuleVersion == 0 && saved.Status == TradeSprintStatusOpen && saved.Participants == 0 && saved.PrizePool == 0 {
		entries := DB.Model(&TradeSprintEntry{}).Select("id").Where("sprint_id = ?", saved.Id)
		if err := DB.Model(&saved).Where("rule_version = 0 AND participants = 0 AND prize_pool = 0 AND NOT EXISTS (?)", entries).
			Update("rule_version", TradeSprintRuleVersion).Error; err != nil {
			return nil, err
		}
		if err := DB.First(&saved, saved.Id).Error; err != nil {
			return nil, err
		}
	}
	return &saved, nil
}

func TradeSprintMinQuota() (int, error) {
	unit, err := TradeQuotaPerUsd()
	if err != nil {
		return 0, err
	}
	return common.QuotaFromDecimalStrict(decimal.NewFromInt(TradeSprintMinEquityUsd).Mul(decimal.NewFromInt(int64(unit))))
}

func JoinTradeSprint(sprintId, userId int, equity TradeEquity, market TradeFuturesMarket) (*TradeSprintEntry, error) {
	if sprintId <= 0 || userId <= 0 {
		return nil, ErrTradeAmountInvalid
	}
	minRemain, err := TradeSprintMinQuota()
	if err != nil {
		return nil, err
	}
	var entry TradeSprintEntry
	err = DB.Transaction(func(tx *gorm.DB) error {
		account, err := lockTradeAccountTx(tx, userId)
		if err != nil {
			return err
		}
		// 持有未结清体验金的账户禁止参赛，杜绝体验金洗钱进冲榜奖池或靠体验金刷假收益率。
		if account.BonusPrincipal > 0 {
			return ErrTradeSprintBonusNotAllowed
		}
		// 在账户锁内严格校验估值对应的资产版本与净转入，彻底消除并发充提 TOCTOU 竞态刷收益率漏洞。
		if err := checkTradeEquity(account, equity); err != nil {
			return err
		}
		if equity.Account.TotalIn != account.TotalIn || equity.Account.TotalOut != account.TotalOut {
			return ErrTradeValuationStale
		}
		var sprint TradeSprint
		if err := lockForUpdate(tx).Where("id = ?", sprintId).First(&sprint).Error; err != nil {
			return err
		}
		now := time.Now().Unix()
		if sprint.RuleVersion != TradeSprintRuleVersion || sprint.Status != TradeSprintStatusOpen || now >= sprint.RegisterDeadline || now >= sprint.EndTime {
			return ErrTradeSprintClosed
		}
		var existing int64
		if err := tx.Model(&TradeSprintEntry{}).Where("sprint_id = ? AND user_id = ?", sprint.Id, userId).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return ErrTradeSprintAlreadyJoined
		}
		fee := sprint.EntryFee
		if fee < 0 || fee >= common.MaxQuota || sprint.PrizePool >= common.MaxQuota-fee {
			return ErrTradeAmountInvalid
		}
		if fee > 0 {
			if err := checkTradeAffordTx(tx, account, fee, fee, market); err != nil {
				return err
			}
		}
		ownEquity := max(0, equity.Value-account.BonusPrincipal)
		postJoinEquity := ownEquity - fee
		if postJoinEquity < minRemain {
			return ErrTradeSprintEquityTooLow
		}
		account.Cash -= fee
		entry = TradeSprintEntry{
			SprintId:    sprint.Id,
			UserId:      userId,
			StartEquity: postJoinEquity,
			StartNetIn:  account.TotalIn - account.TotalOut,
			EntryFee:    fee,
			Status:      TradeSprintEntryActive,
			CreatedAt:   now,
			UpdatedAt:   now,
		}
		if err := tx.Create(&entry).Error; err != nil {
			return err
		}
		if err := tx.Model(&TradeSprint{}).Where("id = ?", sprint.Id).Updates(map[string]any{
			"prize_pool":   gorm.Expr("prize_pool + ?", fee),
			"participants": gorm.Expr("participants + ?", 1),
		}).Error; err != nil {
			return err
		}
		if err := saveTradeAccountTx(tx, account); err != nil {
			return err
		}
		if fee > 0 {
			return tx.Create(&TradeLedger{
				UserId:    userId,
				Type:      TradeLedgerSprintJoin,
				Symbol:    sprint.Kind + "-SPRINT",
				OrderId:   entry.Id,
				Amount:    -fee,
				Balance:   account.Cash + account.Frozen,
				CreatedAt: now,
			}).Error
		}
		return nil
	})
	return &entry, err
}

// FreezeTradeSprintEntries 只接受截止前最后一秒采集的估值。截止后锁内复核整个批次，
// 期间发生任何资产变动都不能拿新余额替代旧快照。所有同刻结束的计分场次一起提交。
func FreezeTradeSprintEntries(endTime, sampledAt int64, values map[int]TradeEquity) error {
	if sampledAt != endTime-1 || common.GetTimestamp() < endTime {
		return ErrTradeValuationStale
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var sprints []TradeSprint
		if err := lockForUpdate(tx).Where("end_time = ? AND status = ? AND rule_version = ? AND participants >= 2",
			endTime, TradeSprintStatusOpen, TradeSprintRuleVersion).Order("id").Find(&sprints).Error; err != nil {
			return err
		}
		var pending []TradeSprintEntry
		users := map[int]bool{}
		for _, sprint := range sprints {
			var entries []TradeSprintEntry
			if err := lockForUpdate(tx).Where("sprint_id = ?", sprint.Id).Find(&entries).Error; err != nil {
				return err
			}
			if len(entries) != sprint.Participants {
				return ErrTradeValuationStale
			}
			for _, e := range entries {
				if e.Status != TradeSprintEntryActive || (e.FrozenAt == nil) != (entries[0].FrozenAt == nil) || (e.FrozenAt == nil) != (e.EndAssetVersion == nil) {
					return ErrTradeValuationStale
				}
				if e.FrozenAt == nil {
					pending = append(pending, e)
					users[e.UserId] = true
				}
			}
		}
		if len(pending) == 0 {
			return nil
		}
		ids := make([]int, 0, len(users))
		for id := range users {
			ids = append(ids, id)
		}
		var accounts []TradeAccount
		if err := lockForUpdate(tx).Where("user_id IN ?", ids).Order("user_id").Find(&accounts).Error; err != nil {
			return err
		}
		if len(accounts) != len(ids) {
			return ErrTradeValuationStale
		}
		for _, account := range accounts {
			v, ok := values[account.UserId]
			if !ok || v.Account != account {
				return ErrTradeValuationStale
			}
			if !v.Known || v.Value < 0 || v.Value >= common.MaxQuota {
				return ErrTradeMarkUnavailable
			}
		}
		minBase, err := TradeSprintMinQuota()
		if err != nil {
			return err
		}
		for _, e := range pending {
			v := values[e.UserId]
			own := max(0, v.Value-v.Account.BonusPrincipal)
			net := v.Account.TotalIn - v.Account.TotalOut
			bps, _ := ComputeSprintReturnBps(e.StartEquity, e.StartNetIn, own, net, minBase)
			res := tx.Model(&TradeSprintEntry{}).
				Where("id = ? AND sprint_id = ? AND status = ? AND frozen_at IS NULL", e.Id, e.SprintId, TradeSprintEntryActive).
				Updates(map[string]any{"end_equity": own, "end_net_in": net, "return_bps": bps,
					"frozen_at": sampledAt, "end_asset_version": v.Account.AssetVersion})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrTradeValuationStale
			}
		}
		return nil
	})
}

// RankTradeSprintEntries 预览和终榜均从已计分的完整参赛集合推导名次及奖金。
func RankTradeSprintEntries(sprint TradeSprint, entries []TradeSprintEntry) error {
	if sprint.PrizePool < 0 || sprint.PrizePool >= common.MaxQuota || sprint.FeeBps < 0 || sprint.FeeBps > 10000 {
		return ErrTradeAmountInvalid
	}
	slices.SortFunc(entries, func(a, b TradeSprintEntry) int {
		return cmp.Or(cmp.Compare(b.ReturnBps, a.ReturnBps), cmp.Compare(b.Profit(), a.Profit()), cmp.Compare(a.UserId, b.UserId))
	})
	fee, err := common.QuotaFromDecimalStrict(decimal.NewFromInt(int64(sprint.PrizePool)).Mul(decimal.NewFromInt(int64(sprint.FeeBps))).Div(decimal.NewFromInt(10000)).Floor())
	if err != nil {
		return err
	}
	split := SprintPrizeSplitBps(len(entries))
	for i := range entries {
		entries[i].FinalRank = i + 1
		entries[i].Prize = 0
		if i < len(split) {
			prize, err := common.QuotaFromDecimalStrict(decimal.NewFromInt(int64(sprint.PrizePool - fee)).Mul(decimal.NewFromInt(int64(split[i]))).Div(decimal.NewFromInt(10000)).Floor())
			if err != nil {
				return err
			}
			entries[i].Prize = prize
		}
	}
	return nil
}

func (e TradeSprintEntry) Profit() int {
	return (e.EndEquity - e.EndNetIn) - (e.StartEquity - e.StartNetIn)
}

// SettleTradeSprint 只确定应付额。所有名次、归属与金额均由锁内记录推导，付款统一走补发流程。
func SettleTradeSprint(sprintId int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var sprint TradeSprint
		if err := lockForUpdate(tx).First(&sprint, sprintId).Error; err != nil {
			return err
		}
		if sprint.Status != TradeSprintStatusOpen {
			return nil
		}
		if common.GetTimestamp() < sprint.EndTime || sprint.RuleVersion != TradeSprintRuleVersion {
			return ErrTradeSprintClosed
		}
		var entries []TradeSprintEntry
		if err := lockForUpdate(tx).Where("sprint_id = ?", sprint.Id).Find(&entries).Error; err != nil {
			return err
		}
		if len(entries) != sprint.Participants {
			return ErrTradeValuationStale
		}
		pool := 0
		for _, e := range entries {
			if e.Status != TradeSprintEntryActive || e.EntryFee != sprint.EntryFee || e.EntryFee < 0 || pool >= common.MaxQuota-e.EntryFee {
				return ErrTradeAmountInvalid
			}
			if len(entries) > 1 && (e.FrozenAt == nil || *e.FrozenAt != sprint.EndTime-1 || e.EndAssetVersion == nil) {
				return ErrTradeMarkUnavailable
			}
			pool += e.EntryFee
		}
		if pool != sprint.PrizePool {
			return ErrTradeAmountInvalid
		}
		if err := RankTradeSprintEntries(sprint, entries); err != nil {
			return err
		}
		for _, e := range entries {
			status := TradeSprintEntryPaying
			if len(entries) == 1 {
				status = TradeSprintEntryRefunding
				e.EndEquity, e.EndNetIn, e.ReturnBps, e.Prize = e.StartEquity, e.StartNetIn, 0, e.EntryFee
			}
			if e.Prize < 0 || e.Prize > pool {
				return ErrTradeAmountInvalid
			}
			pool -= e.Prize
			res := tx.Model(&TradeSprintEntry{}).Where("id = ? AND sprint_id = ? AND user_id = ? AND status = ?", e.Id, sprint.Id, e.UserId, TradeSprintEntryActive).
				Updates(map[string]any{"end_equity": e.EndEquity, "end_net_in": e.EndNetIn, "return_bps": e.ReturnBps, "final_rank": e.FinalRank, "prize": e.Prize, "status": status})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrTradeValuationStale
			}
		}
		res := tx.Model(&TradeSprint{}).Where("id = ? AND status = ?", sprint.Id, TradeSprintStatusOpen).Update("status", TradeSprintStatusPaying)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrTradeValuationStale
		}
		return nil
	})
}

// RecoverPendingTradeSprintEntries 固定本轮上界，失败的单户留待下一轮，不阻塞后页。
// 旧版已关闭但尚未确定名次的 active 明细缺少历史计分依据，只标记待核对。
func RecoverPendingTradeSprintEntries(limit int) error {
	if limit <= 0 {
		limit = 50
	}
	legacy := DB.Model(&TradeSprintEntry{}).Select("sprint_id").Where("status = ?", TradeSprintEntryActive)
	if err := DB.Model(&TradeSprint{}).Where("rule_version = 0 AND (status = ? OR (status = ? AND end_time <= ?)) AND id IN (?)",
		TradeSprintStatusSettled, TradeSprintStatusOpen, common.GetTimestamp(), legacy).Update("status", TradeSprintStatusReview).Error; err != nil {
		return err
	}
	pending := DB.Model(&TradeSprintEntry{}).Where("status IN ?", []string{TradeSprintEntryPaying, TradeSprintEntryRefunding})
	var upper int
	if err := pending.Session(&gorm.Session{}).Select("COALESCE(MAX(id),0)").Scan(&upper).Error; err != nil {
		return err
	}
	var failures []error
	for cursor := 0; cursor < upper; {
		var page []TradeSprintEntry
		if err := pending.Session(&gorm.Session{}).Where("id > ? AND id <= ?", cursor, upper).Order("id").Limit(limit).Find(&page).Error; err != nil {
			return err
		}
		if len(page) == 0 {
			break
		}
		ids := make([]int, len(page))
		for i, e := range page {
			ids[i] = e.SprintId
		}
		var sprints []TradeSprint
		if err := DB.Where("id IN ?", ids).Find(&sprints).Error; err != nil {
			return err
		}
		kinds := map[int]string{}
		for _, s := range sprints {
			kinds[s.Id] = s.Kind
		}
		for _, e := range page {
			cursor = e.Id
			kind := kinds[e.SprintId]
			var err error
			if kind == "" {
				err = gorm.ErrRecordNotFound
			} else {
				err = settleSingleSprintEntry(kind, e.Id)
			}
			if err != nil {
				failures = append(failures, fmt.Errorf("sprint %d entry %d: %w", e.SprintId, e.Id, err))
			}
		}
	}
	unpaid := DB.Model(&TradeSprintEntry{}).Select("sprint_id").Where("status <> ?", TradeSprintEntrySettled)
	err := DB.Model(&TradeSprint{}).Where("status = ? AND id NOT IN (?)", TradeSprintStatusPaying, unpaid).
		Updates(map[string]any{"status": TradeSprintStatusSettled, "settled_at": common.GetTimestamp()}).Error
	return errors.Join(append(failures, err)...)
}

func settleSingleSprintEntry(kind string, entryId int) error {
	var identity TradeSprintEntry
	if err := DB.Where("id = ?", entryId).First(&identity).Error; err != nil {
		return err
	}
	if identity.Status != TradeSprintEntryPaying && identity.Status != TradeSprintEntryRefunding {
		return nil
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var account TradeAccount
		if err := lockForUpdate(tx).Where("user_id = ?", identity.UserId).First(&account).Error; err != nil {
			return err
		}
		var entry TradeSprintEntry
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", entryId, identity.UserId).First(&entry).Error; err != nil {
			return err
		}
		if entry.Status != TradeSprintEntryPaying && entry.Status != TradeSprintEntryRefunding {
			return nil
		}
		isRefund := entry.Status == TradeSprintEntryRefunding
		now := common.GetTimestamp()
		credit := entry.Prize
		if credit < 0 || account.Cash >= common.MaxQuota-credit {
			return ErrTradeAmountInvalid
		}
		account.Cash += credit
		entry.Status = TradeSprintEntrySettled
		entry.UpdatedAt = now
		if err := tx.Save(&entry).Error; err != nil {
			return err
		}
		if err := saveTradeAccountTx(tx, &account); err != nil {
			return err
		}
		if credit > 0 {
			ledgerType := TradeLedgerSprintPrize
			if isRefund {
				ledgerType = TradeLedgerSprintRefund
			}
			return tx.Create(&TradeLedger{
				UserId:    entry.UserId,
				Type:      ledgerType,
				Symbol:    kind + "-SPRINT",
				OrderId:   entry.Id,
				Amount:    credit,
				Pnl:       credit - entry.EntryFee,
				Balance:   account.Cash + account.Frozen,
				CreatedAt: now,
			}).Error
		}
		return nil
	})
}

func ListTradeSprintEntries(sprintId int) ([]TradeSprintEntry, error) {
	rows := []TradeSprintEntry{}
	err := DB.Where("sprint_id = ?", sprintId).Order("id ASC").Find(&rows).Error
	return rows, err
}

func ListRecentTradeSprints(kind string, limit int) ([]TradeSprint, error) {
	rows := []TradeSprint{}
	query := DB.Model(&TradeSprint{})
	if kind != "" {
		query = query.Where("kind = ?", kind)
	}
	err := query.Order("end_time DESC").Limit(limit).Find(&rows).Error
	return rows, err
}
