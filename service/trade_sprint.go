package service

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
)

type TradeSprintStanding struct {
	Rank       int     `json:"rank"`
	UserId     int     `json:"user_id"`
	Name       string  `json:"name"`
	ReturnRate float64 `json:"return_rate"`
	Profit     int     `json:"profit"`
	Prize      int     `json:"prize"`
	Me         bool    `json:"me"`
}

type TradeSprintView struct {
	Sprint    model.TradeSprint     `json:"sprint"`
	Joined    bool                  `json:"joined"`
	CanJoin   bool                  `json:"can_join"`
	SplitBps  []int                 `json:"split_bps"`
	Standings []TradeSprintStanding `json:"standings"`
	Me        *TradeSprintStanding  `json:"me"`
}

func sprintWindowFor(kind string, now time.Time) (periodKey string, durationSec, startSec, deadlineSec, endSec int64) {
	if kind == model.TradeSprintKindDaily {
		start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		end := start.AddDate(0, 0, 1)
		return fmt.Sprintf("daily-%s", start.Format("2006-01-02")), 86400, start.Unix(), end.Unix() - 7200, end.Unix()
	}
	blockHour := (now.Hour() / 4) * 4
	start := time.Date(now.Year(), now.Month(), now.Day(), blockHour, 0, 0, 0, now.Location())
	end := start.Add(4 * time.Hour)
	return fmt.Sprintf("4h-%s-%02d", start.Format("2006-01-02"), blockHour), 14400, start.Unix(), end.Unix() - 1800, end.Unix()
}

func EnsureCurrentTradeSprint(kind string) (*model.TradeSprint, error) {
	if kind != model.TradeSprintKind4H && kind != model.TradeSprintKindDaily {
		kind = model.TradeSprintKind4H
	}
	setting := operation_setting.GetTradeSetting()
	perUsd, err := model.TradeQuotaPerUsd()
	if err != nil {
		return nil, err
	}
	entryFee, err := common.QuotaFromDecimalStrict(decimal.NewFromInt(int64(setting.SprintEntryFeeUsd)).Mul(decimal.NewFromInt(int64(perUsd))))
	if err != nil {
		return nil, err
	}
	periodKey, durationSec, startSec, deadlineSec, endSec := sprintWindowFor(kind, time.Now())
	return model.EnsureTradeSprint(model.TradeSprint{
		PeriodKey:        periodKey,
		Kind:             kind,
		DurationSec:      durationSec,
		StartTime:        startSec,
		RegisterDeadline: deadlineSec,
		EndTime:          endSec,
		EntryFee:         entryFee,
		FeeBps:           setting.SprintFeeBps,
		Status:           model.TradeSprintStatusOpen,
	})
}

func buildSprintStandings(sprint model.TradeSprint, entries []model.TradeSprintEntry, viewerId int) ([]TradeSprintStanding, *TradeSprintStanding, error) {
	if len(entries) == 0 {
		return []TradeSprintStanding{}, nil, nil
	}
	userIds := make([]int, len(entries))
	for i, e := range entries {
		userIds[i] = e.UserId
	}
	names, err := model.ListTradeUserNames(userIds)
	if err != nil {
		return nil, nil, err
	}
	entries = slices.Clone(entries)
	switch sprint.Status {
	case model.TradeSprintStatusSettled, model.TradeSprintStatusPaying:
		slices.SortFunc(entries, func(a, b model.TradeSprintEntry) int { return cmp.Compare(a.FinalRank, b.FinalRank) })
	case model.TradeSprintStatusOpen:
		if sprint.RuleVersion != model.TradeSprintRuleVersion || common.GetTimestamp() >= sprint.EndTime {
			return nil, nil, model.ErrTradeMarkUnavailable
		}
		values, _, err := valueSprintEquity(context.Background(), userIds, false)
		if err != nil {
			return nil, nil, err
		}
		minBase, err := model.TradeSprintMinQuota()
		if err != nil {
			return nil, nil, err
		}
		for i := range entries {
			e := &entries[i]
			v := values[e.UserId]
			e.EndEquity = max(0, v.Value-v.Account.BonusPrincipal)
			e.EndNetIn = v.Account.TotalIn - v.Account.TotalOut
			e.ReturnBps, _ = model.ComputeSprintReturnBps(e.StartEquity, e.StartNetIn, e.EndEquity, e.EndNetIn, minBase)
		}
		if err := model.RankTradeSprintEntries(sprint, entries); err != nil {
			return nil, nil, err
		}
	default:
		return nil, nil, model.ErrTradeMarkUnavailable
	}

	standings := make([]TradeSprintStanding, 0, len(entries))
	var me *TradeSprintStanding
	for _, e := range entries {
		name := names[e.UserId]
		if name == "" {
			name = fmt.Sprintf("Trader #%d", e.UserId)
		}
		row := TradeSprintStanding{
			Rank:       e.FinalRank,
			UserId:     e.UserId,
			Name:       name,
			ReturnRate: float64(e.ReturnBps) / 10000.0,
			Profit:     e.Profit(),
			Prize:      e.Prize,
			Me:         e.UserId == viewerId,
		}
		standings = append(standings, row)
		if row.Me {
			copyRow := row
			me = &copyRow
		}
	}
	return standings, me, nil
}

func GetTradeSprintBoard(viewerId int) ([]TradeSprintView, []model.TradeSprint, error) {
	setting := operation_setting.GetTradeSetting()
	now := common.GetTimestamp()
	active := make([]TradeSprintView, 0, 2)
	for _, kind := range []string{model.TradeSprintKind4H, model.TradeSprintKindDaily} {
		sprint, err := EnsureCurrentTradeSprint(kind)
		if err != nil {
			return nil, nil, err
		}
		entries, err := model.ListTradeSprintEntries(sprint.Id)
		if err != nil {
			return nil, nil, err
		}
		if sprint.RuleVersion != model.TradeSprintRuleVersion {
			active = append(active, TradeSprintView{Sprint: *sprint, Joined: slices.ContainsFunc(entries, func(e model.TradeSprintEntry) bool { return e.UserId == viewerId })})
			continue
		}
		standings, me, err := buildSprintStandings(*sprint, entries, viewerId)
		if err != nil {
			return nil, nil, err
		}
		joined := me != nil
		canJoin := setting.Enabled && setting.SprintEnabled && !joined && sprint.Status == model.TradeSprintStatusOpen && now < sprint.RegisterDeadline
		splitCount := len(entries)
		if splitCount < 2 {
			splitCount = 3
		}
		active = append(active, TradeSprintView{
			Sprint:    *sprint,
			Joined:    joined,
			CanJoin:   canJoin,
			SplitBps:  model.SprintPrizeSplitBps(splitCount),
			Standings: standings,
			Me:        me,
		})
	}
	recent, err := model.ListRecentTradeSprints("", 10)
	if err != nil {
		return nil, nil, err
	}
	return active, recent, nil
}

func JoinCurrentTradeSprint(ctx context.Context, userId int, kind string) (*model.TradeSprintEntry, error) {
	setting := operation_setting.GetTradeSetting()
	if !setting.Enabled || !setting.SprintEnabled {
		return nil, model.ErrTradeSprintDisabled
	}
	sprint, err := EnsureCurrentTradeSprint(kind)
	if err != nil {
		return nil, err
	}
	for range 3 {
		values, _, valErr := valueSprintEquity(ctx, []int{userId}, true)
		if errors.Is(valErr, model.ErrTradeValuationStale) {
			continue
		}
		if valErr != nil {
			return nil, valErr
		}
		entry, joinErr := model.JoinTradeSprint(sprint.Id, userId, values[userId], TradeAccountingMarket())
		if errors.Is(joinErr, model.ErrTradeValuationStale) {
			continue
		}
		return entry, joinErr
	}
	return nil, model.ErrTradeValuationStale
}

var tradeSprintStartOnce sync.Once

func StartTradeSprints() {
	if !common.IsMasterNode {
		return
	}
	tradeSprintStartOnce.Do(func() {
		// 赛段均在整分钟结束。采样独立于补发，避免慢账户占用截止窗口。
		go func() {
			for {
				end := time.Now().Truncate(time.Minute).Add(time.Minute)
				time.Sleep(time.Until(end.Add(-time.Second)))
				if err := captureSprintCutoff(end); err != nil {
					common.SysError(fmt.Sprintf("sprint cutoff %d: %v", end.Unix(), err))
				}
				time.Sleep(time.Until(end))
			}
		}()
		go func() {
			ticker := time.NewTicker(15 * time.Second)
			defer ticker.Stop()
			for range ticker.C {
				settleEndedSprints()
			}
		}()
	})
}

func captureSprintCutoff(end time.Time) error {
	var sprints []model.TradeSprint
	if err := model.DB.Where("end_time = ? AND status = ? AND rule_version = ? AND participants >= 2",
		end.Unix(), model.TradeSprintStatusOpen, model.TradeSprintRuleVersion).Find(&sprints).Error; err != nil {
		return err
	}
	users := map[int]bool{}
	for _, sprint := range sprints {
		entries, err := model.ListTradeSprintEntries(sprint.Id)
		if err != nil {
			return err
		}
		if len(entries) != sprint.Participants {
			return model.ErrTradeValuationStale
		}
		for _, e := range entries {
			users[e.UserId] = true
		}
	}
	if len(users) == 0 {
		return nil
	}
	ctx, cancel := context.WithDeadline(context.Background(), end)
	defer cancel()
	values, sampledAt, err := valueSprintEquity(ctx, slices.Collect(maps.Keys(users)), false)
	if err != nil {
		return err
	}
	// 定价和持仓读取均须在右端点之前完成。等待时不持有数据库锁。
	if !time.Now().Before(end) {
		return model.ErrTradeValuationStale
	}
	time.Sleep(time.Until(end))
	return model.FreezeTradeSprintEntries(end.Unix(), sampledAt, values)
}

func settleEndedSprints() {
	if !model.DB.Migrator().HasTable(&model.TradeSprint{}) {
		return
	}
	var ended []model.TradeSprint
	// 预留一个轮询周期给截止事务。错过采样的场次只能待核对，禁止按当前行情追算。
	if err := model.DB.Where("status = ? AND rule_version = ? AND end_time <= ?", model.TradeSprintStatusOpen, model.TradeSprintRuleVersion, common.GetTimestamp()-15).
		Order("end_time, id").Find(&ended).Error; err != nil {
		common.SysError("sprint settlement scan: " + err.Error())
		return
	}
	for _, sprint := range ended {
		if err := model.SettleTradeSprint(sprint.Id); err != nil {
			common.SysError(fmt.Sprintf("sprint settle %d: %v", sprint.Id, err))
			if errors.Is(err, model.ErrTradeMarkUnavailable) {
				// 未采集到截止行情的场次不能在后续轮询中恢复。再次检查未冻结条件，避免覆盖迟到的截止事务。
				missing := model.DB.Model(&model.TradeSprintEntry{}).Select("id").Where("sprint_id = ? AND frozen_at IS NULL", sprint.Id)
				if reviewErr := model.DB.Model(&model.TradeSprint{}).Where("id = ? AND status = ? AND EXISTS (?)", sprint.Id, model.TradeSprintStatusOpen, missing).
					Update("status", model.TradeSprintStatusReview).Error; reviewErr != nil {
					common.SysError(fmt.Sprintf("sprint review %d: %v", sprint.Id, reviewErr))
				}
			}
		}
	}
	if err := model.RecoverPendingTradeSprintEntries(50); err != nil {
		common.SysError("sprint settlement recovery: " + err.Error())
	}
}
