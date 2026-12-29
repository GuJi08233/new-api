package wendao

// DaoTitleView 是成就碑上的一枚道号。进度只取长期记录，卸下、换周或消耗物品都不会丢失。
type DaoTitleView struct {
	Id       string `json:"id"`
	Progress int    `json:"progress"`
	Target   int    `json:"target"`
	Unlocked bool   `json:"unlocked"`
}

type DaoTitles []DaoTitleView

func daoTitle(id string, progress, target int) DaoTitleView {
	progress = min(max(progress, 0), target)
	return DaoTitleView{Id: id, Progress: progress, Target: target, Unlocked: progress == target}
}

// DaoTitleViews 从存档派生全部道号，不写解锁记录。只统计已知的丹方、兽种和图鉴里程碑。
func (h *Hero) DaoTitleViews(s *Sect) DaoTitles {
	if h == nil {
		return nil
	}
	mastery, beasts, expeditions, claimed := 0, 0, 0, 0
	for _, recipe := range ElixirRecipes {
		mastery += min(max(h.Mastery[recipe.Id], 0), masteryMax)
	}
	for _, kind := range BeastKinds {
		if h.BeastDex[kind] > 0 {
			beasts++
		}
	}
	if s != nil {
		expeditions = s.ExpeditionClears
	}
	for id, at := range h.Achieves {
		if at > 0 && achieveIndex[id] != nil {
			claimed++
		}
	}

	return DaoTitles{
		daoTitle("dao_initiate", 1, 1), // 创建主角即有第一枚印章。
		daoTitle("dao_smith", h.AscendedGears, 1),
		daoTitle("dao_alchemist", mastery, 10),
		daoTitle("dao_tamer", beasts, 6),
		daoTitle("dao_starwalker", h.TowerBestFloor(), 5),
		daoTitle("dao_pillar", expeditions, 1),
		daoTitle("dao_roamer", h.TideCount, 9),
		daoTitle("dao_evergreen", claimed, 30),
	}
}

// check 只允许佩戴已解锁的道号。旧图鉴称号仍由 set_title 按领取记录校验。
func (titles DaoTitles) check(id string) error {
	if id == "" {
		return nil
	}
	for _, title := range titles {
		if title.Id == id {
			if !title.Unlocked {
				return ErrUnavailable
			}
			return nil
		}
	}
	return ErrAction
}

// displayed 保留旧档的图鉴称号，隐藏未知或未达门槛的道号。
func (titles DaoTitles) displayed(id string) string {
	if _, legacy := titleToAchieve[id]; legacy || titles.check(id) == nil {
		return id
	}
	return ""
}

// 旧版称号可以早于成就时间戳。明确标记为未领取的记录不能用于公开展示。
func (h *Hero) publicTitle(s *Sect) string {
	if id, legacy := titleToAchieve[h.Title]; legacy {
		if at, recorded := h.Achieves[id]; recorded && at <= 0 {
			return ""
		}
		return h.Title
	}
	return h.DaoTitleViews(s).displayed(h.Title)
}
