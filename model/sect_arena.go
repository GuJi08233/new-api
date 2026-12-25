package model

import (
	"errors"
	"math"

	"github.com/QuantumNous/new-api/common"
	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 问道宗门的论剑：每个宗门设一套守擂阵容(只记弟子编号，被挑战时按守擂宗门当时的实力上场，由电脑代打)，别的掌门挑战它，
// 按 Elo 积分排名。论剑只发宗门资源，不发游戏币；积分只用来排名与匹配对手。

const SectArenaGame = "wendao_arena"

// SectArenaStartRating 是第一次设守擂阵容时的积分。
const SectArenaStartRating = 1000

// sectArenaK 是 Elo 的 K 值：一场最多变动这么多分。
const sectArenaK = 32

// ErrSectArenaBattleRecorded 表示这一局论剑的结果已经记过了(重复结算)。
var ErrSectArenaBattleRecorded = errors.New("sect arena battle already recorded")

// SectArena 是一个宗门在论剑榜上的一行。Lineup 是守擂弟子的编号(JSON 数组)，Power 是最近一次算出的守擂总战力，只用于展示。
type SectArena struct {
	UserId       int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Rating       int    `json:"rating" gorm:"index;not null;default:1000"`
	Power        int    `json:"power" gorm:"not null;default:0"`
	Lineup       string `json:"lineup" gorm:"type:varchar(64)"`
	Wins         int    `json:"wins" gorm:"not null;default:0"`
	Losses       int    `json:"losses" gorm:"not null;default:0"`
	DefendWins   int    `json:"defend_wins" gorm:"not null;default:0"`
	DefendLosses int    `json:"defend_losses" gorm:"not null;default:0"`
	UpdatedAt    int64  `json:"updated_at" gorm:"bigint"`
}

// SectArenaBattle 是一场论剑的记录。SessionId 唯一：同一局重复结算只记一次积分。
type SectArenaBattle struct {
	Id            int   `json:"id"`
	SessionId     int   `json:"session_id" gorm:"uniqueIndex"`
	Attacker      int   `json:"attacker" gorm:"index"`
	Defender      int   `json:"defender" gorm:"index"`
	Win           bool  `json:"win"`
	Wins          int   `json:"wins"`
	AttackerDelta int   `json:"attacker_delta"`
	DefenderDelta int   `json:"defender_delta"`
	CreatedAt     int64 `json:"created_at" gorm:"bigint;index"`
}

// SectArenaEloDelta 是积分 rating 的一方对积分 other 的一方赢了(win)或输了之后的积分变动。
func SectArenaEloDelta(rating int, other int, win bool) int {
	expected := 1 / (1 + math.Pow(10, float64(other-rating)/400))
	score := 0.0
	if win {
		score = 1
	}
	return int(math.Round(sectArenaK * (score - expected)))
}

// GetSectArena 返回玩家在论剑榜上的一行，还没设过守擂阵容时返回 nil。
func GetSectArena(userId int) (*SectArena, error) {
	var rows []SectArena
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return &rows[0], nil
}

// SetSectArenaDefense 设置守擂阵容，第一次设置时上榜(积分 SectArenaStartRating)。
func SetSectArenaDefense(userId int, lineup string, power int) (*SectArena, error) {
	now := common.GetTimestamp()
	row := &SectArena{UserId: userId, Rating: SectArenaStartRating, Power: power, Lineup: lineup, UpdatedAt: now}
	err := DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}},
		DoUpdates: clause.Assignments(map[string]interface{}{"lineup": lineup, "power": power, "updated_at": now}),
	}).Create(row).Error
	if err != nil {
		return nil, err
	}
	return GetSectArena(userId)
}

// UpdateSectArenaPower 记下按守擂宗门现在的实力算出的守擂总战力(只用于展示)。
func UpdateSectArenaPower(userId int, power int) error {
	return DB.Model(&SectArena{}).Where("user_id = ? AND power <> ?", userId, power).Update("power", power).Error
}

// ListSectArenaOpponents 返回积分与 rating 最接近的最多 limit 个别的宗门：比它高的与比它低的各取一半，不够时另一边补齐。
func ListSectArenaOpponents(userId int, rating int, limit int) ([]SectArena, error) {
	var above, below []SectArena
	// 没设守擂阵容的宗门(只挑战过别人)挑战不了，不列出来。
	if err := DB.Where("user_id <> ? AND lineup <> '' AND rating >= ?", userId, rating).Order("rating asc").Order("user_id asc").
		Limit(limit).Find(&above).Error; err != nil {
		return nil, err
	}
	if err := DB.Where("user_id <> ? AND lineup <> '' AND rating < ?", userId, rating).Order("rating desc").Order("user_id asc").
		Limit(limit).Find(&below).Error; err != nil {
		return nil, err
	}
	half := limit / 2
	takeAbove := min(len(above), max(half, limit-len(below)))
	takeBelow := min(len(below), limit-takeAbove)
	result := append([]SectArena{}, above[:takeAbove]...)
	return append(result, below[:takeBelow]...), nil
}

// ListSectArenaTop 返回积分最高的 limit 个宗门，同分先上榜的在前。
func ListSectArenaTop(limit int) ([]SectArena, error) {
	var rows []SectArena
	err := DB.Order("rating desc").Order("user_id asc").Limit(limit).Find(&rows).Error
	return rows, err
}

// ListSectArenaBattles 返回玩家最近的论剑记录(挑战别人的与被别人挑战的)，新的在前。
func ListSectArenaBattles(userId int, limit int) ([]SectArenaBattle, error) {
	var rows []SectArenaBattle
	err := DB.Where("attacker = ? OR defender = ?", userId, userId).Order("id desc").Limit(limit).Find(&rows).Error
	return rows, err
}

// SectArenaSettlement 在同一事务内生成战报和挑战方赛后积分，供存档同步本月峰值。
type SectArenaSettlement struct {
	Defender int
	Win      bool
	Wins     int
	Battle   *SectArenaBattle
	Rating   int
}

func ensureSectArenaTx(tx *gorm.DB, userId int, now int64) error {
	return tx.Clauses(clause.OnConflict{DoNothing: true}).
		Create(&SectArena{UserId: userId, Rating: SectArenaStartRating, UpdatedAt: now}).Error
}

// 死锁会回滚整个事务，必须按原对局编号重试整局，不能只重试最后一条语句。
func (a *SectArenaSettlement) transaction(settle func(*gorm.DB) error) error {
	var err error
	for range 3 {
		err = DB.Transaction(settle)
		if err == nil {
			return nil
		}
		// 存档或计数写入也可能失败，不能把已回滚的战报交给重放请求。
		a.Battle, a.Rating = nil, 0
		var my *mysql.MySQLError
		var pg *pgconn.PgError
		if (errors.As(err, &my) && my.Number == 1213) || (errors.As(err, &pg) && pg.Code == "40P01") {
			continue
		}
		break
	}
	return err
}

// RecordSectArenaBattle 单独记录一场论剑。同一局只记一次，重复时返回 ErrSectArenaBattleRecorded。
func RecordSectArenaBattle(sessionId int, attacker int, defender int, win bool, wins int) (*SectArenaBattle, error) {
	arena := &SectArenaSettlement{Defender: defender, Win: win, Wins: wins}
	err := arena.transaction(func(tx *gorm.DB) error {
		return arena.recordTx(tx, sessionId, attacker)
	})
	if err != nil {
		return nil, err
	}
	return arena.Battle, nil
}

func (a *SectArenaSettlement) recordTx(tx *gorm.DB, sessionId, attacker int) error {
	now := common.GetTimestamp()
	ratings := map[int]int{}
	// 反向挑战也按同一顺序逐行加锁。旧对局可能尚无挑战方行，轮到该编号时才补建。
	for _, id := range []int{min(attacker, a.Defender), max(attacker, a.Defender)} {
		var row SectArena
		err := lockForUpdate(tx).Where("user_id = ?", id).Take(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) && id == attacker {
			if err := ensureSectArenaTx(tx, id, now); err != nil {
				return err
			}
			err = lockForUpdate(tx).Where("user_id = ?", id).Take(&row).Error
		}
		if err != nil {
			return err
		}
		ratings[id] = row.Rating
	}

	attackerRating, defenderRating := ratings[attacker], ratings[a.Defender]
	battle := &SectArenaBattle{
		SessionId: sessionId, Attacker: attacker, Defender: a.Defender, Win: a.Win, Wins: a.Wins, CreatedAt: now,
		AttackerDelta: SectArenaEloDelta(attackerRating, defenderRating, a.Win),
		DefenderDelta: SectArenaEloDelta(defenderRating, attackerRating, !a.Win),
	}
	created := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(battle)
	if created.Error != nil {
		return created.Error
	}
	if created.RowsAffected != 1 {
		return ErrSectArenaBattleRecorded
	}
	attackerResult, defenderResult := "losses", "defend_wins"
	if a.Win {
		attackerResult, defenderResult = "wins", "defend_losses"
	}
	rating := max(attackerRating+battle.AttackerDelta, 0)
	if err := tx.Model(&SectArena{}).Where("user_id = ?", attacker).Updates(map[string]interface{}{
		"rating":       rating,
		attackerResult: gorm.Expr(attackerResult + " + 1"),
	}).Error; err != nil {
		return err
	}
	if err := tx.Model(&SectArena{}).Where("user_id = ?", a.Defender).Updates(map[string]interface{}{
		"rating":       max(defenderRating+battle.DefenderDelta, 0),
		defenderResult: gorm.Expr(defenderResult + " + 1"),
	}).Error; err != nil {
		return err
	}
	a.Battle, a.Rating = battle, rating
	return nil
}
