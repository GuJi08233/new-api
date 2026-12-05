package model

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// WendaoRank 是问道排行榜的轻量化索引投影表，随问道存档写入在同一事务里更新，避免排行榜读取时全表扫描 game_saves。
type WendaoRank struct {
	UserId     int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	HeroClass  string `json:"class" gorm:"type:varchar(24);not null;default:''"`
	Identity   string `json:"identity" gorm:"type:varchar(16);not null;default:''"`
	Realm      int    `json:"realm" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:1"`
	Layer      int    `json:"layer" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:2"`
	Steps      int    `json:"steps" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:3"`
	SectPower  int    `json:"sect_power" gorm:"not null;default:0"`
	RiftClass  string `json:"rift_class" gorm:"type:varchar(24);not null;default:''"`
	RiftFloors int    `json:"rift_floors" gorm:"not null;default:0;index:idx_wendao_rank_rift,priority:1"`
	RiftScore  int    `json:"rift_score" gorm:"not null;default:0;index:idx_wendao_rank_rift,priority:2"`
	UpdatedAt  int64  `json:"updated_at" gorm:"bigint;not null;default:0"`
}

func buildWendaoRank(userId int, data string, now int64) (WendaoRank, bool) {
	trimmed := strings.TrimSpace(data)
	if !strings.HasPrefix(trimmed, "{") {
		return WendaoRank{}, false
	}
	save, err := wendao.ParseSave(trimmed)
	if err != nil {
		return WendaoRank{}, false
	}
	row := WendaoRank{UserId: userId, UpdatedAt: now}
	if save.Hero != nil {
		row.HeroClass = save.Hero.Class
		row.Identity = save.Identity()
		row.Realm = save.Hero.Realm
		row.Layer = save.Hero.Layer
		row.Steps = save.Hero.Steps
	}
	if save.Sect != nil && save.Sect.IsFounded() {
		for _, d := range save.Sect.Disciples {
			row.SectPower += save.Sect.Power(d)
		}
	}
	if save.Rift != nil {
		for cls, rec := range save.Rift.Records {
			if rec == nil || rec.Best <= 0 {
				continue
			}
			if rec.Best > row.RiftScore || (rec.Best == row.RiftScore && (row.RiftClass == "" || cls < row.RiftClass)) {
				row.RiftScore = rec.Best
				row.RiftFloors = rec.Best / doufa.FloorSteps
				row.RiftClass = cls
			}
		}
	}
	if row.HeroClass == "" && row.RiftScore == 0 {
		return WendaoRank{}, false
	}
	return row, true
}

// syncWendaoRankTx 在写回问道存档的同一事务里更新该玩家的榜单投影行。
func syncWendaoRankTx(tx *gorm.DB, userId int, data string, now int64) error {
	row, ok := buildWendaoRank(userId, data, now)
	if !ok {
		return nil
	}
	if !tx.Migrator().HasTable(&WendaoRank{}) {
		return nil
	}
	return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
}

// SyncWendaoRankForUser 在当前玩家尚未有榜单行时按其已有问道存档懒补建一行，不做全表扫描。
func SyncWendaoRankForUser(userId int) error {
	var existing []WendaoRank
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&existing).Error; err != nil {
		return err
	}
	if len(existing) > 0 {
		return nil
	}
	data, err := GetGameSave(userId, wendao.SaveKey)
	if err != nil || data == "" {
		return err
	}
	row, ok := buildWendaoRank(userId, data, common.GetTimestamp())
	if !ok {
		return nil
	}
	return DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
}

// ListWendaoRealmTop 返回境界榜前 limit 名(境界、层数、问心阶依次降序)。
func ListWendaoRealmTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := DB.Where("hero_class <> ''").
		Order("realm desc").Order("layer desc").Order("steps desc").Order("updated_at asc").Order("user_id asc").
		Limit(limit).Find(&rows).Error
	return rows, err
}

// ListWendaoRiftTop 返回秘境榜前 limit 名(最深步数与重数降序)。
func ListWendaoRiftTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := DB.Where("rift_score > 0").
		Order("rift_score desc").Order("rift_floors desc").Order("updated_at asc").Order("user_id asc").
		Limit(limit).Find(&rows).Error
	return rows, err
}

// GetWendaoMyRanks 返回当前用户在境界、秘境、论剑三个个人榜中的名次(未上榜为 0)。
func GetWendaoMyRanks(userId int) (realmRank int, riftRank int, arenaRank int, err error) {
	var rows []WendaoRank
	if err = DB.Where("user_id = ?", userId).Limit(1).Find(&rows).Error; err != nil {
		return 0, 0, 0, err
	}
	if len(rows) > 0 {
		me := rows[0]
		if me.HeroClass != "" {
			var ahead int64
			if err = DB.Model(&WendaoRank{}).Where(
				"hero_class <> '' AND (realm > ? OR (realm = ? AND layer > ?) OR (realm = ? AND layer = ? AND steps > ?) OR (realm = ? AND layer = ? AND steps = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.Realm, me.Realm, me.Layer, me.Realm, me.Layer, me.Steps,
				me.Realm, me.Layer, me.Steps, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return 0, 0, 0, err
			}
			realmRank = int(ahead) + 1
		}
		if me.RiftScore > 0 {
			var ahead int64
			if err = DB.Model(&WendaoRank{}).Where(
				"rift_score > 0 AND (rift_score > ? OR (rift_score = ? AND rift_floors > ?) OR (rift_score = ? AND rift_floors = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.RiftScore, me.RiftScore, me.RiftFloors,
				me.RiftScore, me.RiftFloors, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return 0, 0, 0, err
			}
			riftRank = int(ahead) + 1
		}
	}
	arena, err := GetSectArena(userId)
	if err != nil {
		return 0, 0, 0, err
	}
	if arena != nil {
		var ahead int64
		if err = DB.Model(&SectArena{}).Where(
			"rating > ? OR (rating = ? AND user_id < ?)",
			arena.Rating, arena.Rating, arena.UserId,
		).Count(&ahead).Error; err != nil {
			return 0, 0, 0, err
		}
		arenaRank = int(ahead) + 1
	}
	return realmRank, riftRank, arenaRank, nil
}
