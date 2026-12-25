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
	UserId          int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	HeroClass       string `json:"class" gorm:"type:varchar(24);not null;default:''"`
	Identity        string `json:"identity" gorm:"type:varchar(16);not null;default:''"`
	Realm           int    `json:"realm" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:1;index:idx_wendao_rank_gear,priority:2"`
	Layer           int    `json:"layer" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:2;index:idx_wendao_rank_gear,priority:3"`
	Steps           int    `json:"steps" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:3"`
	SectPower       int    `json:"sect_power" gorm:"not null;default:0"`
	GearScore       int    `json:"gear_score" gorm:"not null;default:0;index:idx_wendao_rank_gear,priority:1"`
	GearSetElement  int    `json:"gear_set_element" gorm:"not null;default:0"`
	GearSetPieces   int    `json:"gear_set_pieces" gorm:"not null;default:0"`
	HeroTitle       string `json:"hero_title" gorm:"type:varchar(48);not null;default:''"`
	RiftClass       string `json:"rift_class" gorm:"type:varchar(24);not null;default:''"`
	RiftFloors      int    `json:"rift_floors" gorm:"not null;default:0;index:idx_wendao_rank_rift,priority:1;index:idx_wendao_rank_trib,priority:2"`
	RiftScore       int    `json:"rift_score" gorm:"not null;default:0;index:idx_wendao_rank_rift,priority:2"`
	BestTribulation int    `json:"best_tribulation" gorm:"not null;default:0;index:idx_wendao_rank_trib,priority:1"`
	RiftRuns        int    `json:"rift_runs" gorm:"not null;default:0"`
	RiftEarned      int    `json:"rift_earned" gorm:"not null;default:0;index:idx_wendao_rank_trib,priority:3"`
	UpdatedAt       int64  `json:"updated_at" gorm:"bigint;not null;default:0"`
}

// WendaoMyRanks 是当前玩家在问道各个人榜中的名次(未上榜为 0)。
type WendaoMyRanks struct {
	Realm       int
	Gear        int
	Rift        int
	Tribulation int
	Arena       int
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
		row.HeroTitle = save.Hero.Title
		eq := save.Hero.EquipSummary()
		row.GearScore = eq.Score
		if len(eq.Sets) > 0 {
			top := eq.Sets[0]
			for _, set := range eq.Sets[1:] {
				if set.Pieces > top.Pieces || (set.Pieces == top.Pieces && set.Element < top.Element) {
					top = set
				}
			}
			row.GearSetElement = top.Element
			row.GearSetPieces = top.Pieces
		}
	}
	if save.Sect != nil && save.Sect.IsFounded() {
		for _, d := range save.Sect.Disciples {
			row.SectPower += save.Sect.Power(d)
		}
	}
	if save.Rift != nil {
		row.BestTribulation = save.Rift.BestTribulation
		row.RiftRuns = save.Rift.Runs
		row.RiftEarned = save.Rift.Earned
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
	if row.HeroClass == "" && row.RiftScore == 0 && row.RiftRuns == 0 && row.BestTribulation == 0 {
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

// SyncWendaoRankForUser 在当前玩家尚未有榜单行或缺少新增投影列时按其已有问道存档懒补建一行，不做全表扫描。
func SyncWendaoRankForUser(userId int) error {
	var existing []WendaoRank
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&existing).Error; err != nil {
		return err
	}
	if len(existing) > 0 {
		cur := existing[0]
		if cur.GearScore > 0 || cur.RiftRuns > 0 || cur.BestTribulation > 0 || cur.HeroTitle != "" {
			return nil
		}
		data, err := GetGameSave(userId, wendao.SaveKey)
		if err != nil || data == "" {
			return err
		}
		row, ok := buildWendaoRank(userId, data, cur.UpdatedAt)
		if !ok {
			return nil
		}
		if row.GearScore == 0 && row.RiftRuns == 0 && row.BestTribulation == 0 && row.HeroTitle == "" {
			return nil
		}
		return DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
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

// ListWendaoGearTop 返回法器评分榜前 limit 名(评分、境界、层数依次降序)。
func ListWendaoGearTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := DB.Where("hero_class <> '' AND gear_score > 0").
		Order("gear_score desc").Order("realm desc").Order("layer desc").Order("updated_at asc").Order("user_id asc").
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

// ListWendaoTribulationTop 返回渡劫秘境榜前 limit 名(最高劫数、最高重数、累计道韵依次降序)。
func ListWendaoTribulationTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := DB.Where("rift_runs > 0 OR best_tribulation > 0 OR rift_floors > 0").
		Order("best_tribulation desc").Order("rift_floors desc").Order("rift_earned desc").Order("updated_at asc").Order("user_id asc").
		Limit(limit).Find(&rows).Error
	return rows, err
}

// GetWendaoMyRanks 返回当前用户在境界、法器、秘境、渡劫、论剑五个个人榜中的名次(未上榜为 0)。
func GetWendaoMyRanks(userId int) (WendaoMyRanks, error) {
	var res WendaoMyRanks
	var rows []WendaoRank
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&rows).Error; err != nil {
		return res, err
	}
	if len(rows) > 0 {
		me := rows[0]
		if me.HeroClass != "" {
			var ahead int64
			if err := DB.Model(&WendaoRank{}).Where(
				"hero_class <> '' AND (realm > ? OR (realm = ? AND layer > ?) OR (realm = ? AND layer = ? AND steps > ?) OR (realm = ? AND layer = ? AND steps = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.Realm, me.Realm, me.Layer, me.Realm, me.Layer, me.Steps,
				me.Realm, me.Layer, me.Steps, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return res, err
			}
			res.Realm = int(ahead) + 1
		}
		if me.HeroClass != "" && me.GearScore > 0 {
			var ahead int64
			if err := DB.Model(&WendaoRank{}).Where(
				"hero_class <> '' AND gear_score > 0 AND (gear_score > ? OR (gear_score = ? AND realm > ?) OR (gear_score = ? AND realm = ? AND layer > ?) OR (gear_score = ? AND realm = ? AND layer = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.GearScore, me.GearScore, me.Realm, me.GearScore, me.Realm, me.Layer,
				me.GearScore, me.Realm, me.Layer, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return res, err
			}
			res.Gear = int(ahead) + 1
		}
		if me.RiftScore > 0 {
			var ahead int64
			if err := DB.Model(&WendaoRank{}).Where(
				"rift_score > 0 AND (rift_score > ? OR (rift_score = ? AND rift_floors > ?) OR (rift_score = ? AND rift_floors = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.RiftScore, me.RiftScore, me.RiftFloors,
				me.RiftScore, me.RiftFloors, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return res, err
			}
			res.Rift = int(ahead) + 1
		}
		if me.RiftRuns > 0 || me.BestTribulation > 0 || me.RiftFloors > 0 {
			var ahead int64
			if err := DB.Model(&WendaoRank{}).Where(
				"(rift_runs > 0 OR best_tribulation > 0 OR rift_floors > 0) AND (best_tribulation > ? OR (best_tribulation = ? AND rift_floors > ?) OR (best_tribulation = ? AND rift_floors = ? AND rift_earned > ?) OR (best_tribulation = ? AND rift_floors = ? AND rift_earned = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?))))",
				me.BestTribulation, me.BestTribulation, me.RiftFloors,
				me.BestTribulation, me.RiftFloors, me.RiftEarned,
				me.BestTribulation, me.RiftFloors, me.RiftEarned, me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return res, err
			}
			res.Tribulation = int(ahead) + 1
		}
	}
	arena, err := GetSectArena(userId)
	if err != nil {
		return res, err
	}
	if arena != nil {
		var ahead int64
		if err := DB.Model(&SectArena{}).Where(
			"rating > ? OR (rating = ? AND user_id < ?)",
			arena.Rating, arena.Rating, arena.UserId,
		).Count(&ahead).Error; err != nil {
			return res, err
		}
		res.Arena = int(ahead) + 1
	}
	return res, nil
}
