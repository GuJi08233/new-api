package model

import (
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// GameRoomEntryReceipt 将一次入座意图绑定到具体席位。独立于房间和席位保留，清理旧房或离座后也不能再次扣款。
type GameRoomEntryReceipt struct {
	UserId      int    `gorm:"primaryKey;autoIncrement:false"`
	Operation   string `gorm:"type:varchar(16);primaryKey"`
	RequestId   string `gorm:"type:varchar(64);primaryKey"`
	RequestHash string `gorm:"type:varchar(64);not null"`
	RoomId      int
	SeatId      int
	CreatedAt   int64
}

// Replay 在查找可加入的房间之前恢复已提交的结果。已离座的用户不能借旧收据访问私密局面。
func (entry GameRoomEntryReceipt) Replay() (*GameRoom, GameCoins, error) {
	if entry.RequestId == "" {
		return nil, 0, nil
	}
	var saved GameRoomEntryReceipt
	result := DB.Where("user_id = ? AND operation = ? AND request_id = ?", entry.UserId, entry.Operation, entry.RequestId).Limit(1).Find(&saved)
	if result.Error != nil || result.RowsAffected == 0 {
		return nil, 0, result.Error
	}
	if saved.RequestHash != entry.RequestHash {
		return nil, 0, ErrGameRequestConflict
	}
	room, err := GetGameRoom(saved.RoomId)
	if err != nil {
		return nil, 0, err
	}
	var count int64
	if err := DB.Model(&GameRoomSeat{}).Where("id = ? AND room_id = ? AND user_id = ?", saved.SeatId, room.Id, entry.UserId).Count(&count).Error; err != nil {
		return nil, 0, err
	}
	if count == 0 {
		return nil, 0, ErrGameRoomNotFound
	}
	account, err := GetGameCoinAccount(entry.UserId)
	return room, account.Balance, err
}

var errGameRoomEntryExists = errors.New("game room entry already committed")

// transact 先占收据主键，再按原顺序锁房间和账户。若另一事务已提交，在结束本事务后重新读，避免复用旧快照。
func (entry GameRoomEntryReceipt) transact(userId int, seat *GameRoomSeat, join func(*gorm.DB) error) (*GameRoom, GameCoins, error) {
	if entry.RequestId == "" {
		return nil, 0, DB.Transaction(join)
	}
	if entry.UserId != userId || entry.Operation == "" || entry.RequestHash == "" {
		return nil, 0, ErrGameRequestConflict
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		key := GameRoomEntryReceipt{UserId: userId, Operation: entry.Operation, RequestId: entry.RequestId}
		row := key
		row.RequestHash = entry.RequestHash
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		// MySQL 开启 CLIENT_FOUND_ROWS 时重复键的空更新也可能报告影响一行。
		var reserved GameRoomEntryReceipt
		if err := lockForUpdate(tx).Where(&key).Take(&reserved).Error; err != nil {
			return err
		}
		if reserved.SeatId != 0 {
			return errGameRoomEntryExists
		}
		if err := join(tx); err != nil {
			return err
		}
		result := tx.Model(&key).Where("seat_id = 0").Updates(map[string]any{"room_id": seat.RoomId, "seat_id": seat.Id})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrGameRoomChanged
		}
		return nil
	})
	if errors.Is(err, errGameRoomEntryExists) {
		return entry.Replay()
	}
	return nil, 0, err
}
