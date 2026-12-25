package model

import (
	"errors"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GameSave 是玩家在长期游戏里的局外存档(例如深渊远征的魂晶、职业、天赋与战绩)，内容由各游戏自己定义。
// 存档不随游戏记录清理：它是玩家长期积累的进度。
type GameSave struct {
	UserId    int    `json:"user_id" gorm:"primaryKey;autoIncrement:false;index:idx_game_save_game_user,priority:2"`
	Game      string `json:"game" gorm:"type:varchar(32);primaryKey;index:idx_game_save_game_user,priority:1;index:idx_game_save_game_updated,priority:1"`
	Data      string `json:"-"` // 省略长度后 GORM 在 MySQL 上使用 LONGTEXT，SQLite / PostgreSQL 使用 TEXT。
	Version   int    `json:"version" gorm:"not null;default:0"`
	UpdatedAt int64  `json:"updated_at" gorm:"bigint;index:idx_game_save_game_updated,priority:2"`
}

const gameSaveWarnBytes = 64 * 1024

// GameSaveMetrics 统计成功提交的存档写入。双人事务计两份存档、一次耗时，耗时含等锁和提交。
type GameSaveMetrics struct {
	Transactions   int64
	Writes         int64
	TotalDuration  time.Duration
	MaxDuration    time.Duration
	MaxJSONBytes   int64
	OversizeWrites int64
}

var gameSaveMetrics struct {
	transactions   atomic.Int64
	writes         atomic.Int64
	totalNanos     atomic.Int64
	maxNanos       atomic.Int64
	maxJSONBytes   atomic.Int64
	oversizeWrites atomic.Int64
}

// GameSaveMetricsSnapshot 返回本进程启动以来的累计值，读取不阻塞写档。
func GameSaveMetricsSnapshot() GameSaveMetrics {
	return GameSaveMetrics{
		Transactions:   gameSaveMetrics.transactions.Load(),
		Writes:         gameSaveMetrics.writes.Load(),
		TotalDuration:  time.Duration(gameSaveMetrics.totalNanos.Load()),
		MaxDuration:    time.Duration(gameSaveMetrics.maxNanos.Load()),
		MaxJSONBytes:   gameSaveMetrics.maxJSONBytes.Load(),
		OversizeWrites: gameSaveMetrics.oversizeWrites.Load(),
	}
}

func recordGameSaveMax(peak *atomic.Int64, value int64) {
	for prev := peak.Load(); value > prev; prev = peak.Load() {
		if peak.CompareAndSwap(prev, value) {
			return
		}
	}
}

func recordGameSaveTransaction(elapsed time.Duration) {
	gameSaveMetrics.transactions.Add(1)
	gameSaveMetrics.totalNanos.Add(elapsed.Nanoseconds())
	recordGameSaveMax(&gameSaveMetrics.maxNanos, elapsed.Nanoseconds())
}

func recordGameSaveWrite(game string, userID, size int) {
	gameSaveMetrics.writes.Add(1)
	recordGameSaveMax(&gameSaveMetrics.maxJSONBytes, int64(size))
	if size > gameSaveWarnBytes {
		gameSaveMetrics.oversizeWrites.Add(1)
		slog.Warn("game_save_size_exceeded", "game", game, "user_id", userID, "bytes", size, "threshold_bytes", gameSaveWarnBytes)
	}
}

// GameSaveUpdate 在结算一局时一起改写存档：Update 拿到当前存档内容(没有存档时为空字符串)，返回新的内容。
type GameSaveUpdate struct {
	Game   string
	Update func(data string) (string, error)
	// Arena 非空时在存档锁内先记分，Update 可直接使用本场结算后的积分。
	Arena *SectArenaSettlement
}

// GetGameSave 返回玩家在某个游戏里的存档内容，还没有存档时返回空字符串。
func GetGameSave(userId int, game string) (string, error) {
	var save GameSave
	if err := DB.Select("data").Where("user_id = ? AND game = ?", userId, game).Limit(1).Find(&save).Error; err != nil {
		return "", err
	}
	return save.Data, nil
}

// UpdateGameSave 锁住存档、交给 update 改写并保存，返回新的内容。update 返回错误时什么都不改。
func UpdateGameSave(userId int, game string, update func(data string) (string, error)) (string, error) {
	start := time.Now()
	var data string
	err := DB.Transaction(func(tx *gorm.DB) error {
		var err error
		data, err = updateGameSaveTx(tx, userId, game, update)
		return err
	})
	if err == nil {
		recordGameSaveTransaction(time.Since(start))
		recordGameSaveWrite(game, userId, len(data))
	}
	return data, err
}

// updateGameSaveTx 在事务里改写存档：没有存档时先建一行空存档，再锁住这一行读出、改写，同一玩家同时的几次改写依次进行。
func updateGameSaveTx(tx *gorm.DB, userId int, game string, update func(data string) (string, error)) (string, error) {
	save, err := lockGameSaveTx(tx, userId, game)
	if err != nil {
		return "", err
	}
	data, err := update(save.Data)
	if err != nil {
		return "", err
	}
	return data, writeGameSaveTx(tx, save, data)
}

// lockGameSaveTx 锁住一位玩家的存档并读出来，没有存档时先建一行空存档。
func lockGameSaveTx(tx *gorm.DB, userId int, game string) (*GameSave, error) {
	now := common.GetTimestamp()
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GameSave{UserId: userId, Game: game, UpdatedAt: now}).Error; err != nil {
		return nil, err
	}
	var save GameSave
	if err := lockForUpdate(tx).Where("user_id = ? AND game = ?", userId, game).First(&save).Error; err != nil {
		return nil, err
	}
	return &save, nil
}

// writeGameSaveTx 把锁住的存档改成 data。
func writeGameSaveTx(tx *gorm.DB, save *GameSave, data string) error {
	now := common.GetTimestamp()
	if err := writeGameSaveRowTx(tx, save, data, now); err != nil {
		return err
	}
	if save.Game == sectGameKey {
		return syncWendaoRankTx(tx, save.UserId, data, now)
	}
	return nil
}

// writeGameSaveRowTx 只更新已锁住的存档行。涉及榜单数值的操作应走 writeGameSaveTx 同步投影。
func writeGameSaveRowTx(tx *gorm.DB, save *GameSave, data string, now int64) error {
	update := tx.Model(&GameSave{}).Where("user_id = ? AND game = ?", save.UserId, save.Game).
		Updates(map[string]any{"data": data, "version": save.Version + 1, "updated_at": now})
	if update.Error != nil {
		return update.Error
	}
	// version 必定递增。未写入存档就不能提交同一事务内的礼池、贡献等变更。
	if update.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

// UpdateTwoGameSaves 在一个事务里一起改写两位玩家(first 与 second 不同)的同一个游戏存档：update 拿到两份当前内容，返回
// 两份新内容。按玩家编号从小到大加锁，两位玩家互相操作对方时不会互相等待。update 返回错误时什么都不改。
func UpdateTwoGameSaves(first int, second int, game string, update func(firstData string, secondData string) (string, string, error)) error {
	start := time.Now()
	var firstSize, secondSize int
	err := DB.Transaction(func(tx *gorm.DB) error {
		return updateTwoGameSavesTx(tx, first, second, game, func(a, b string) (string, string, error) {
			nextA, nextB, err := update(a, b)
			firstSize, secondSize = len(nextA), len(nextB)
			return nextA, nextB, err
		})
	})
	if err == nil {
		recordGameSaveTransaction(time.Since(start))
		recordGameSaveWrite(game, first, firstSize)
		recordGameSaveWrite(game, second, secondSize)
	}
	return err
}

// updateTwoGameSavesTx 是 UpdateTwoGameSaves 在已有事务里的做法。
func updateTwoGameSavesTx(tx *gorm.DB, first int, second int, game string, update func(firstData string, secondData string) (string, string, error)) error {
	if first == second {
		return errors.New("game save: the two players must differ")
	}
	low, high := min(first, second), max(first, second)
	lowSave, err := lockGameSaveTx(tx, low, game)
	if err != nil {
		return err
	}
	highSave, err := lockGameSaveTx(tx, high, game)
	if err != nil {
		return err
	}
	firstSave, secondSave := lowSave, highSave
	if first != low {
		firstSave, secondSave = highSave, lowSave
	}
	firstData, secondData, err := update(firstSave.Data, secondSave.Data)
	if err != nil {
		return err
	}
	if err := writeGameSaveTx(tx, firstSave, firstData); err != nil {
		return err
	}
	return writeGameSaveTx(tx, secondSave, secondData)
}

// ListGameSaves 返回这些玩家在某个游戏里的存档，没有存档的玩家不在结果里。
func ListGameSaves(game string, userIds []int) ([]GameSave, error) {
	var saves []GameSave
	if len(userIds) == 0 {
		return saves, nil
	}
	err := DB.Where("game = ? AND user_id IN ?", game, userIds).Find(&saves).Error
	return saves, err
}

// ListRecentGameSaves 返回最近改过某个游戏存档的几位玩家的存档(不含 exclude)，按改动时间从近到远。
func ListRecentGameSaves(game string, exclude int, limit int) ([]GameSave, error) {
	var saves []GameSave
	err := DB.Where("game = ? AND user_id <> ?", game, exclude).Order("updated_at desc").Limit(limit).Find(&saves).Error
	return saves, err
}
