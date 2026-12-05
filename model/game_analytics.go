package model

import (
	"cmp"
	"context"
	"math"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

const (
	gameAnalyticsDefaultDays        = 7
	gameAnalyticsMaxDays            = 90
	gameDiagnosticsSaveBatchSize    = 200
	gameDiagnosticsMaxWendaoSaves   = 10000
	gameDiagnosticsOversizedSaveLen = 64 * 1024
)

type GameAnalyticsFlow struct {
	Type    string    `json:"type"`
	Count   int64     `json:"count"`
	Inflow  GameCoins `json:"inflow"`
	Outflow GameCoins `json:"outflow"`
	Net     GameCoins `json:"net"`
	Quota   int64     `json:"quota"`
}

type GameAnalyticsEconomy struct {
	Accounts          int64               `json:"accounts"`
	TotalBalance      GameCoins           `json:"total_balance"`
	TotalWithdrawable GameCoins           `json:"total_withdrawable"`
	TotalLockedWager  GameCoins           `json:"total_locked_wager"`
	TotalEarned       GameCoins           `json:"total_earned"`
	TotalConverted    GameCoins           `json:"total_converted"`
	TotalWithdrawn    GameCoins           `json:"total_withdrawn"`
	TotalWagered      GameCoins           `json:"total_wagered"`
	TotalWagerNet     GameCoins           `json:"total_wager_net"`
	WindowFlows       []GameAnalyticsFlow `json:"window_flows" gorm:"-"`
}

type GameAnalyticsGame struct {
	Game            string    `json:"game"`
	Sessions        int64     `json:"sessions"`
	Players         int64     `json:"players"`
	TotalBet        GameCoins `json:"total_bet"`
	TotalReward     GameCoins `json:"total_reward"`
	HouseNet        GameCoins `json:"house_net"`
	ObservedRtp     *float64  `json:"observed_rtp"`
	LimitedSessions int64     `json:"limited_sessions"`
}

type GameAnalyticsPvp struct {
	Game       string    `json:"game"`
	Rooms      int64     `json:"rooms"`
	TotalStake GameCoins `json:"total_stake"`
	TotalRake  GameCoins `json:"total_rake"`
}

type GameAnalyticsJackpot struct {
	Rounds      int64     `json:"rounds"`
	TotalPot    GameCoins `json:"total_pot"`
	TotalPayout GameCoins `json:"total_payout"`
	TotalRake   GameCoins `json:"total_rake"`
}

type GameAnalyticsReport struct {
	Days        int                  `json:"days"`
	Since       int64                `json:"since"`
	GeneratedAt int64                `json:"generated_at"`
	Economy     GameAnalyticsEconomy `json:"economy"`
	Games       []GameAnalyticsGame  `json:"games"`
	Pvp         []GameAnalyticsPvp   `json:"pvp"`
	Jackpot     GameAnalyticsJackpot `json:"jackpot"`
}

type GameDiagnosticsAccounts struct {
	NegativeBalance     int64 `json:"negative_balance"`
	InvalidWithdrawable int64 `json:"invalid_withdrawable"`
	NegativeLockedWager int64 `json:"negative_locked_wager"`
}

type GameDiagnosticsRooms struct {
	WaitingRooms        int64 `json:"waiting_rooms"`
	PlayingRooms        int64 `json:"playing_rooms"`
	StaleWaitingRooms   int64 `json:"stale_waiting_rooms"`
	OverduePlayingRooms int64 `json:"overdue_playing_rooms"`
}

type GameDiagnosticsWithdrawals struct {
	Pending         int64 `json:"pending"`
	Signed          int64 `json:"signed"`
	Sent            int64 `json:"sent"`
	StaleUnfinished int64 `json:"stale_unfinished"`
}

type GameDiagnosticsWendaoSaves struct {
	TotalSaves     int64       `json:"total_saves"`
	CorruptSaves   int64       `json:"corrupt_saves"`
	OversizedSaves int64       `json:"oversized_saves"`
	TotalBytes     int64       `json:"total_bytes"`
	AvgBytes       int64       `json:"avg_bytes"`
	MaxBytes       int         `json:"max_bytes"`
	SchemaCounts   map[int]int `json:"schema_counts"`
	Truncated      bool        `json:"truncated"`
}

type GameDiagnosticsReport struct {
	GeneratedAt       int64                      `json:"generated_at"`
	Healthy           bool                       `json:"healthy"`
	AccountChecks     GameDiagnosticsAccounts    `json:"account_checks"`
	StaleSessions     int64                      `json:"stale_sessions"`
	RoomChecks        GameDiagnosticsRooms       `json:"room_checks"`
	WithdrawalChecks  GameDiagnosticsWithdrawals `json:"withdrawal_checks"`
	StaleOpenJackpots int64                      `json:"stale_open_jackpots"`
	LimitHits24h      map[string]int64           `json:"limit_hits_24h"`
	WendaoSaves       GameDiagnosticsWendaoSaves `json:"wendao_saves"`
}

// GetGameAnalytics 汇总最近 days 天(默认 7、上限 90)游戏中心的整体经济、流水、单机/下注派彩与抽水，纯只读。
func GetGameAnalytics(days int) (*GameAnalyticsReport, error) {
	if days <= 0 {
		days = gameAnalyticsDefaultDays
	}
	if days > gameAnalyticsMaxDays {
		days = gameAnalyticsMaxDays
	}
	now := common.GetTimestamp()
	since := now - int64(days)*86400

	report := &GameAnalyticsReport{
		Days:        days,
		Since:       since,
		GeneratedAt: now,
		Economy: GameAnalyticsEconomy{
			WindowFlows: make([]GameAnalyticsFlow, 0),
		},
		Games: make([]GameAnalyticsGame, 0),
		Pvp:   make([]GameAnalyticsPvp, 0),
	}

	if err := DB.Model(&GameCoinAccount{}).
		Select(
			"COUNT(*) AS accounts, " +
				"COALESCE(SUM(balance), 0) AS total_balance, " +
				"COALESCE(SUM(withdrawable_balance), 0) AS total_withdrawable, " +
				"COALESCE(SUM(locked_wager), 0) AS total_locked_wager, " +
				"COALESCE(SUM(total_earned), 0) AS total_earned, " +
				"COALESCE(SUM(total_converted), 0) AS total_converted, " +
				"COALESCE(SUM(total_withdrawn), 0) AS total_withdrawn, " +
				"COALESCE(SUM(total_wagered), 0) AS total_wagered, " +
				"COALESCE(SUM(total_wager_net), 0) AS total_wager_net",
		).
		Scan(&report.Economy).Error; err != nil {
		return nil, err
	}

	flows := make([]GameAnalyticsFlow, 0)
	if err := DB.Model(&GameCoinLog{}).
		Select(
			"type, "+
				"COUNT(*) AS count, "+
				"COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS inflow, "+
				"COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) AS outflow, "+
				"COALESCE(SUM(amount), 0) AS net, "+
				"COALESCE(SUM(quota), 0) AS quota",
		).
		Where("created_at >= ?", since).
		Group("type").
		Scan(&flows).Error; err != nil {
		return nil, err
	}
	slices.SortFunc(flows, func(a, b GameAnalyticsFlow) int {
		return strings.Compare(a.Type, b.Type)
	})
	report.Economy.WindowFlows = flows

	var gameRows []struct {
		Game            string
		Sessions        int64
		Players         int64
		TotalBet        GameCoins
		TotalReward     GameCoins
		LimitedSessions int64
	}
	if err := DB.Model(&GameSession{}).
		Select(
			"game, "+
				"COUNT(*) AS sessions, "+
				"COUNT(DISTINCT user_id) AS players, "+
				"COALESCE(SUM(bet), 0) AS total_bet, "+
				"COALESCE(SUM(reward), 0) AS total_reward, "+
				"COALESCE(SUM(CASE WHEN limited_by <> '' THEN 1 ELSE 0 END), 0) AS limited_sessions",
		).
		Where("status = ? AND created_at >= ?", GameSessionStatusFinished, since).
		Group("game").
		Scan(&gameRows).Error; err != nil {
		return nil, err
	}
	games := make([]GameAnalyticsGame, 0, len(gameRows))
	for _, row := range gameRows {
		var observedRtp *float64
		if row.TotalBet > 0 {
			rtp := math.Round(float64(row.TotalReward)*10000/float64(row.TotalBet)) / 100
			observedRtp = &rtp
		}
		games = append(games, GameAnalyticsGame{
			Game:            row.Game,
			Sessions:        row.Sessions,
			Players:         row.Players,
			TotalBet:        row.TotalBet,
			TotalReward:     row.TotalReward,
			HouseNet:        row.TotalBet - row.TotalReward,
			ObservedRtp:     observedRtp,
			LimitedSessions: row.LimitedSessions,
		})
	}
	slices.SortFunc(games, func(a, b GameAnalyticsGame) int {
		if a.Sessions != b.Sessions {
			return cmp.Compare(b.Sessions, a.Sessions)
		}
		return strings.Compare(a.Game, b.Game)
	})
	report.Games = games

	pvp := make([]GameAnalyticsPvp, 0)
	if err := DB.Model(&GameRoom{}).
		Select(
			"game, "+
				"COUNT(*) AS rooms, "+
				"COALESCE(SUM(stake), 0) AS total_stake, "+
				"COALESCE(SUM(rake), 0) AS total_rake",
		).
		Where("status = ? AND finished_at >= ?", GameRoomStatusFinished, since).
		Group("game").
		Scan(&pvp).Error; err != nil {
		return nil, err
	}
	slices.SortFunc(pvp, func(a, b GameAnalyticsPvp) int {
		if a.Rooms != b.Rooms {
			return cmp.Compare(b.Rooms, a.Rooms)
		}
		return strings.Compare(a.Game, b.Game)
	})
	report.Pvp = pvp

	if err := DB.Model(&GameJackpotRound{}).
		Select(
			"COUNT(*) AS rounds, "+
				"COALESCE(SUM(pot), 0) AS total_pot, "+
				"COALESCE(SUM(payout), 0) AS total_payout, "+
				"COALESCE(SUM(rake), 0) AS total_rake",
		).
		Where("status = ? AND drawn_at >= ?", GameJackpotStatusDrawn, since).
		Scan(&report.Jackpot).Error; err != nil {
		return nil, err
	}

	return report, nil
}

// GetGameDiagnostics 检查账本不变量、超时积压、近 24 小时防刷触发与问道存档健康度，严格只读且分批扫描。
func GetGameDiagnostics(ctx context.Context) (*GameDiagnosticsReport, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	now := common.GetTimestamp()
	report := &GameDiagnosticsReport{
		GeneratedAt:  now,
		LimitHits24h: make(map[string]int64),
		WendaoSaves: GameDiagnosticsWendaoSaves{
			SchemaCounts: make(map[int]int),
		},
	}

	if err := DB.WithContext(ctx).Model(&GameCoinAccount{}).
		Select(
			"COALESCE(SUM(CASE WHEN balance < 0 THEN 1 ELSE 0 END), 0) AS negative_balance, " +
				"COALESCE(SUM(CASE WHEN withdrawable_balance > balance OR withdrawable_balance < 0 THEN 1 ELSE 0 END), 0) AS invalid_withdrawable, " +
				"COALESCE(SUM(CASE WHEN locked_wager < 0 THEN 1 ELSE 0 END), 0) AS negative_locked_wager",
		).
		Scan(&report.AccountChecks).Error; err != nil {
		return nil, err
	}

	if err := DB.WithContext(ctx).Model(&GameSession{}).
		Where("status = ? AND ((game = ? AND created_at < ?) OR (game <> ? AND created_at < ?))",
			GameSessionStatusPlaying, "wendao", now-7*86400, "wendao", now-86400).
		Count(&report.StaleSessions).Error; err != nil {
		return nil, err
	}

	if err := DB.WithContext(ctx).Model(&GameRoom{}).
		Select(
			"COALESCE(SUM(CASE WHEN status = ? THEN 1 ELSE 0 END), 0) AS waiting_rooms, "+
				"COALESCE(SUM(CASE WHEN status = ? THEN 1 ELSE 0 END), 0) AS playing_rooms, "+
				"COALESCE(SUM(CASE WHEN status = ? AND created_at < ? THEN 1 ELSE 0 END), 0) AS stale_waiting_rooms, "+
				"COALESCE(SUM(CASE WHEN status = ? AND deadline > 0 AND deadline < ? THEN 1 ELSE 0 END), 0) AS overdue_playing_rooms",
			GameRoomStatusWaiting,
			GameRoomStatusPlaying,
			GameRoomStatusWaiting, now-3600,
			GameRoomStatusPlaying, now-60,
		).
		Where("status IN ?", []string{GameRoomStatusWaiting, GameRoomStatusPlaying}).
		Scan(&report.RoomChecks).Error; err != nil {
		return nil, err
	}

	if err := DB.WithContext(ctx).Model(&GameCoinWithdrawal{}).
		Select(
			"COALESCE(SUM(CASE WHEN status = ? THEN 1 ELSE 0 END), 0) AS pending, "+
				"COALESCE(SUM(CASE WHEN status = ? THEN 1 ELSE 0 END), 0) AS signed, "+
				"COALESCE(SUM(CASE WHEN status = ? THEN 1 ELSE 0 END), 0) AS sent, "+
				"COALESCE(SUM(CASE WHEN created_at < ? THEN 1 ELSE 0 END), 0) AS stale_unfinished",
			GameCoinWithdrawalStatusPending,
			GameCoinWithdrawalStatusSigned,
			GameCoinWithdrawalStatusSent,
			now-3600,
		).
		Where("status IN ?", unfinishedGameCoinWithdrawalStatuses).
		Scan(&report.WithdrawalChecks).Error; err != nil {
		return nil, err
	}

	if err := DB.WithContext(ctx).Model(&GameJackpotRound{}).
		Where("status = ? AND deadline > 0 AND deadline < ?", GameJackpotStatusOpen, now-60).
		Count(&report.StaleOpenJackpots).Error; err != nil {
		return nil, err
	}

	var limitRows []struct {
		LimitedBy string
		Count     int64
	}
	if err := DB.WithContext(ctx).Model(&GameSession{}).
		Select("limited_by, COUNT(*) AS count").
		Where("status = ? AND created_at >= ? AND limited_by <> ''", GameSessionStatusFinished, now-86400).
		Group("limited_by").
		Scan(&limitRows).Error; err != nil {
		return nil, err
	}
	for _, row := range limitRows {
		report.LimitHits24h[row.LimitedBy] = row.Count
	}

	if err := scanWendaoSaveDiagnostics(ctx, &report.WendaoSaves); err != nil {
		return nil, err
	}

	report.Healthy = report.AccountChecks.NegativeBalance == 0 &&
		report.AccountChecks.InvalidWithdrawable == 0 &&
		report.AccountChecks.NegativeLockedWager == 0 &&
		report.RoomChecks.OverduePlayingRooms == 0 &&
		report.WithdrawalChecks.StaleUnfinished == 0 &&
		report.StaleOpenJackpots == 0 &&
		report.WendaoSaves.CorruptSaves == 0

	return report, nil
}

func scanWendaoSaveDiagnostics(ctx context.Context, out *GameDiagnosticsWendaoSaves) error {
	lastUserId := 0
	for {
		if err := ctx.Err(); err != nil {
			out.Truncated = true
			return err
		}
		remaining := gameDiagnosticsMaxWendaoSaves - out.TotalSaves
		if remaining <= 0 {
			var extra []int
			if err := DB.WithContext(ctx).Model(&GameSave{}).
				Select("user_id").
				Where("game = ? AND user_id > ?", "wendao", lastUserId).
				Order("user_id ASC").
				Limit(1).
				Scan(&extra).Error; err != nil {
				return err
			}
			if len(extra) > 0 {
				out.Truncated = true
			}
			break
		}
		limit := min(int(remaining), gameDiagnosticsSaveBatchSize)
		var rows []struct {
			UserId int
			Data   string
		}
		if err := DB.WithContext(ctx).Model(&GameSave{}).
			Select("user_id, data").
			Where("game = ? AND user_id > ?", "wendao", lastUserId).
			Order("user_id ASC").
			Limit(limit).
			Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) == 0 {
			break
		}
		for _, row := range rows {
			out.TotalSaves++
			size := len(row.Data)
			out.TotalBytes += int64(size)
			if size > out.MaxBytes {
				out.MaxBytes = size
			}
			if size > gameDiagnosticsOversizedSaveLen {
				out.OversizedSaves++
			}
			if strings.TrimSpace(row.Data) == "" {
				out.SchemaCounts[0]++
				continue
			}
			var envelope struct {
				Schema int `json:"schema"`
			}
			if err := common.UnmarshalJsonStr(row.Data, &envelope); err != nil {
				out.CorruptSaves++
				continue
			}
			out.SchemaCounts[envelope.Schema]++
		}
		lastUserId = rows[len(rows)-1].UserId
		if len(rows) < limit {
			break
		}
	}
	if out.TotalSaves > 0 {
		out.AvgBytes = out.TotalBytes / out.TotalSaves
	}
	return nil
}
