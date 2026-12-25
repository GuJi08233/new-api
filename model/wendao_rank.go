package model

import (
	"slices"
	"strings"
	"time"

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
	Realm           int    `json:"realm" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:1;index:idx_wendao_rank_gear,priority:2;index:idx_wendao_rank_tower,priority:3"`
	Layer           int    `json:"layer" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:2;index:idx_wendao_rank_gear,priority:3"`
	Steps           int    `json:"steps" gorm:"not null;default:0;index:idx_wendao_rank_realm,priority:3"`
	SectPower       int    `json:"sect_power" gorm:"not null;default:0"`
	GearScore       int    `json:"gear_score" gorm:"not null;default:0;index:idx_wendao_rank_gear,priority:1"`
	GearSetElement  int    `json:"gear_set_element" gorm:"not null;default:0"`
	GearSetPieces   int    `json:"gear_set_pieces" gorm:"not null;default:0"`
	Transmog        string `json:"-" gorm:"type:varchar(24);not null;default:''"`
	HeroTitle       string `json:"hero_title" gorm:"type:varchar(48);not null;default:''"`
	DaoSeals        int    `json:"dao_seals" gorm:"not null;default:0"`
	BeastKind       string `json:"beast_kind" gorm:"type:varchar(24);not null;default:''"`
	BeastStage      int    `json:"beast_stage" gorm:"not null;default:0"`
	BeastAwaken     int    `json:"beast_awaken" gorm:"not null;default:0"`
	BeastResonance  bool   `json:"beast_resonance"`
	CodexDone       int    `json:"codex_done" gorm:"not null;default:0"`
	SpiritTreeLevel int    `json:"spirit_tree_level" gorm:"not null;default:0"`
	HeroWins        int    `json:"wins" gorm:"not null;default:0"`
	SectName        string `json:"sect_name" gorm:"type:varchar(32);not null;default:''"`
	TowerBestFloor  int    `json:"tower_best_floor" gorm:"not null;default:0;index:idx_wendao_rank_tower,priority:1"`
	TowerWeekFloor  int    `json:"tower_week_floor" gorm:"not null;default:0;index:idx_wendao_rank_tower,priority:2"`
	TowerWeek       string `json:"tower_week" gorm:"type:varchar(16);not null;default:''"`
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
	Tower       int
	Rift        int
	Tribulation int
	Arena       int
}

func currentWendaoWeek(ts int64) string {
	if ts <= 0 {
		ts = common.GetTimestamp()
	}
	week, _ := wendao.WeekOf(GameCenterDay(time.Unix(ts, 0)))
	return week
}

func buildWendaoRank(userId int, data string, now int64, week string) (WendaoRank, bool) {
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
		card := wendao.DaoCardRankFromSave(save, week)
		row.Identity, row.Steps = save.Identity(), save.Hero.Steps
		row.HeroClass, row.HeroTitle, row.Transmog = card.HeroClass, card.HeroTitle, card.Transmog
		row.Realm, row.Layer, row.DaoSeals = card.Realm, card.Layer, card.DaoSeals
		row.HeroWins, row.SectName = card.HeroWins, card.SectName
		row.CodexDone, row.SpiritTreeLevel = card.CodexDone, card.SpiritTreeLevel
		row.BeastKind, row.BeastStage = card.BeastKind, card.BeastStage
		row.BeastAwaken, row.BeastResonance = card.BeastAwaken, card.BeastResonance
		row.TowerBestFloor, row.TowerWeekFloor, row.TowerWeek = card.TowerBestFloor, card.TowerWeekFloor, card.TowerWeek
		row.GearScore, row.GearSetElement, row.GearSetPieces = card.GearScore, card.GearSetElement, card.GearSetPieces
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

// GetWendaoDaoCardRank 按主键只读公开投影。索引缺失时不能回源读取他人的存档。
func GetWendaoDaoCardRank(userID int) (*wendao.DaoCardRankProjection, error) {
	var rank wendao.DaoCardRankProjection
	result := DB.Model(&WendaoRank{}).Where("user_id = ? AND hero_class <> ?", userID, "").Limit(1).Find(&rank)
	if result.Error != nil || result.RowsAffected == 0 {
		return nil, result.Error
	}
	return &rank, nil
}

// syncWendaoRankTx 在写回问道存档的同一事务里更新该玩家的榜单投影行。
func syncWendaoRankTx(tx *gorm.DB, userId int, data string, now int64) error {
	row, ok := buildWendaoRank(userId, data, now, currentWendaoWeek(now))
	if !ok {
		return nil
	}
	if !tx.Migrator().HasTable(&WendaoRank{}) {
		return nil
	}
	return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
}

// SyncWendaoRankForUser 在当前玩家尚未有榜单行或缺少新增投影列时按其已有问道存档懒补建一行，不做全表扫描。
func SyncWendaoRankForUser(userId int, week string) error {
	now := common.GetTimestamp()
	var existing []WendaoRank
	if err := DB.Where("user_id = ?", userId).Limit(1).Find(&existing).Error; err != nil {
		return err
	}
	if len(existing) > 0 {
		cur := existing[0]
		// 有主角时灵树至少一级，零表示旧榜单行尚未补齐道牒字段。仅在本人查看榜单时懒补。
		needsCard := cur.HeroClass != "" && cur.SpiritTreeLevel == 0
		if !needsCard && cur.TowerWeek == week &&
			(cur.GearScore > 0 || cur.RiftRuns > 0 || cur.BestTribulation > 0 || cur.HeroTitle != "" || cur.TowerBestFloor > 0) {
			return nil
		}
		data, err := GetGameSave(userId, wendao.SaveKey)
		if err != nil || data == "" {
			return err
		}
		row, ok := buildWendaoRank(userId, data, now, week)
		if !ok {
			return nil
		}
		if !needsCard && cur.TowerWeek == row.TowerWeek &&
			row.GearScore == cur.GearScore &&
			row.RiftRuns == cur.RiftRuns &&
			row.BestTribulation == cur.BestTribulation &&
			row.HeroTitle == cur.HeroTitle &&
			row.TowerBestFloor == cur.TowerBestFloor &&
			row.TowerWeekFloor == cur.TowerWeekFloor {
			return nil
		}
		// 无需刷新时不加锁。确需回写时与正常写档一样先锁存档，不能把锁外读到的旧成绩写回榜单。
		return DB.Transaction(func(tx *gorm.DB) error {
			save, err := lockGameSaveTx(tx, userId, wendao.SaveKey)
			if err != nil {
				return err
			}
			// 等待存档锁期间可能已跨周，旧请求不能把新周塔层重算为零。
			lockedNow := common.GetTimestamp()
			if currentWendaoWeek(lockedNow) != week {
				return nil
			}
			latest, ok := buildWendaoRank(userId, save.Data, lockedNow, week)
			if !ok {
				return nil
			}
			// 保留当前榜单行的达成时间，包括等待存档锁期间其他事务提交的新时间。
			return tx.Model(&WendaoRank{}).Where("user_id = ?", userId).
				Select("*").Omit("user_id", "updated_at").UpdateColumns(&latest).Error
		})
	}
	data, err := GetGameSave(userId, wendao.SaveKey)
	if err != nil || data == "" {
		return err
	}
	row, ok := buildWendaoRank(userId, data, now, week)
	if !ok {
		return nil
	}
	if currentWendaoWeek(common.GetTimestamp()) != week {
		return nil
	}
	// 若正常写档已补上这一行，以它提交的成绩为准。
	return DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
}

// wendaoTowerStandings 在排序、截榜和计算个人名次之前统一将旧周层数归零。
func wendaoTowerStandings(week string) *gorm.DB {
	rows := DB.Model(&WendaoRank{}).
		Select("user_id, hero_class, realm, layer, hero_title, tower_best_floor, tower_week, updated_at, "+
			"CASE WHEN tower_week = ? THEN tower_week_floor ELSE 0 END AS tower_week_floor", week).
		Where("hero_class <> '' AND tower_best_floor > 0")
	return DB.Table("(?) AS tower_standings", rows)
}

// 每张个人榜的入榜条件、成绩降序列与同分升序列。榜外名次与截榜共用同一套规则。
type wendaoStandings struct {
	rows   *gorm.DB
	scores []string
	ties   []string
}

func wendaoPersonalBoard(board, week string) wendaoStandings {
	ranks := DB.Model(&WendaoRank{})
	ties := []string{"updated_at", "user_id"}
	switch board {
	case "realm":
		return wendaoStandings{ranks.Where("hero_class <> ''"), []string{"realm", "layer", "steps"}, ties}
	case "gear":
		return wendaoStandings{ranks.Where("hero_class <> '' AND gear_score > 0"), []string{"gear_score", "realm", "layer"}, ties}
	case "tower":
		return wendaoStandings{wendaoTowerStandings(week), []string{"tower_best_floor", "tower_week_floor", "realm"}, ties}
	case "rift":
		return wendaoStandings{ranks.Where("rift_score > 0"), []string{"rift_score", "rift_floors"}, ties}
	case "tribulation":
		return wendaoStandings{ranks.Where("rift_runs > 0 OR best_tribulation > 0 OR rift_floors > 0"),
			[]string{"best_tribulation", "rift_floors", "rift_earned"}, ties}
	case "arena":
		return wendaoStandings{DB.Model(&SectArena{}), []string{"rating"}, []string{"user_id"}}
	default:
		return wendaoStandings{}
	}
}

func (b wendaoStandings) top(limit int) *gorm.DB {
	q := b.rows
	for _, col := range b.scores {
		q = q.Order(col + " desc")
	}
	for _, col := range b.ties {
		q = q.Order(col + " asc")
	}
	return q.Limit(limit)
}

// ListWendaoRealmTop 返回境界榜前 limit 名(境界、层数、问心阶依次降序)。
func ListWendaoRealmTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := wendaoPersonalBoard("realm", "").top(limit).Find(&rows).Error
	return rows, err
}

// ListWendaoGearTop 返回法器评分榜前 limit 名(评分、境界、层数依次降序)。
func ListWendaoGearTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := wendaoPersonalBoard("gear", "").top(limit).Find(&rows).Error
	return rows, err
}

// ListWendaoTowerTop 返回星渊榜前 limit 名(历史最高层、本周层数、境界依次降序)。
func ListWendaoTowerTop(limit int, week string) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := wendaoPersonalBoard("tower", week).top(limit).Find(&rows).Error
	return rows, err
}

// ListWendaoRiftTop 返回秘境榜前 limit 名(最深步数与重数降序)。
func ListWendaoRiftTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := wendaoPersonalBoard("rift", "").top(limit).Find(&rows).Error
	return rows, err
}

// ListWendaoTribulationTop 返回渡劫秘境榜前 limit 名(最高劫数、最高重数、累计道韵依次降序)。
func ListWendaoTribulationTop(limit int) ([]WendaoRank, error) {
	var rows []WendaoRank
	err := wendaoPersonalBoard("tribulation", "").top(limit).Find(&rows).Error
	return rows, err
}

// WendaoBoardMe 是单榜的当前玩家摘要。个人名次包含前二十以外的玩家。
type WendaoBoardMe struct {
	UserId     int `json:"user_id"`
	Rank       int `json:"rank"`
	AllianceId int `json:"alliance_id,omitempty"`
}

// GetWendaoBoardPlayers 批量读取展示名。仅在截榜看不到本人时随展示名带回本榜名次或仙盟 ID。
func GetWendaoBoardPlayers(board, week string, userId int, ids []int, limit int) (map[int]string, WendaoBoardMe, error) {
	me := WendaoBoardMe{UserId: userId}
	if board != "alliance" {
		me.Rank = slices.Index(ids, userId) + 1
		if me.Rank > 0 || len(ids) < limit {
			names, err := GetGameDisplayNames(ids)
			return names, me, err
		}
	}

	var mine *gorm.DB
	if board == "alliance" {
		mine = DB.Model(&SectAllianceMember{}).Select("alliance_id").Where("user_id = ?", userId)
	} else {
		b := wendaoPersonalBoard(board, week)
		if b.rows == nil {
			return nil, me, gorm.ErrInvalidData
		}
		// 只拼接上面定义的固定列名。先比成绩，再比达成时间和用户 ID；未入榜时子查询为空。
		score := "(r." + strings.Join(b.scores, ", r.") + ")"
		myScore := "(m." + strings.Join(b.scores, ", m.") + ")"
		tie := "(r." + strings.Join(b.ties, ", r.") + ")"
		myTie := "(m." + strings.Join(b.ties, ", m.") + ")"
		ahead := DB.Table("(?) AS r", b.rows).Select("COUNT(*)").
			Where(score + " > " + myScore + " OR (" + score + " = " + myScore + " AND " + tie + " < " + myTie + ")")
		mine = DB.Table("(?) AS m", b.rows).Select("(?) + 1", ahead).Where("m.user_id = ?", userId)
	}

	// 非关联标量子查询与用户名一起查询，空榜也只需返回当前玩家的摘要。
	var players []struct {
		Id          int
		Username    string
		DisplayName string
		Standing    int
	}
	users := DB.Unscoped().Model(&User{}).Select("id, username, display_name").Where("id IN ?", ids)
	err := DB.Table("(SELECT COALESCE((?), 0) AS standing) AS viewer", mine).
		Select("viewer.standing, players.id, players.username, players.display_name").
		Joins("LEFT JOIN (?) AS players ON 1 = 1", users).Find(&players).Error
	if err != nil {
		return nil, me, err
	}
	names := make(map[int]string, len(ids))
	if len(players) > 0 {
		if board == "alliance" {
			me.AllianceId = players[0].Standing
		} else {
			me.Rank = players[0].Standing
		}
	}
	for _, player := range players {
		if player.Id == 0 {
			continue
		}
		name := player.DisplayName
		if name == "" {
			name = player.Username
		}
		names[player.Id] = name
	}
	return names, me, nil
}

// GetWendaoMyRanks 返回当前用户在境界、法器、星渊、秘境、渡劫、论剑六个个人榜中的名次(未上榜为 0)。
func GetWendaoMyRanks(userId int, week string) (WendaoMyRanks, error) {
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
		if me.HeroClass != "" && me.TowerBestFloor > 0 {
			if me.TowerWeek != week {
				me.TowerWeekFloor = 0
			}
			var ahead int64
			if err := wendaoTowerStandings(week).Where(
				"tower_best_floor > ? OR (tower_best_floor = ? AND tower_week_floor > ?) OR "+
					"(tower_best_floor = ? AND tower_week_floor = ? AND realm > ?) OR "+
					"(tower_best_floor = ? AND tower_week_floor = ? AND realm = ? AND (updated_at < ? OR (updated_at = ? AND user_id < ?)))",
				me.TowerBestFloor, me.TowerBestFloor, me.TowerWeekFloor,
				me.TowerBestFloor, me.TowerWeekFloor, me.Realm,
				me.TowerBestFloor, me.TowerWeekFloor, me.Realm,
				me.UpdatedAt, me.UpdatedAt, me.UserId,
			).Count(&ahead).Error; err != nil {
				return res, err
			}
			res.Tower = int(ahead) + 1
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
