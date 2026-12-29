package wendao

import "slices"

// 山门纪事 · 弟子奇遇故事线：
// 三段一次性永久记录的弟子奇遇，在满足宗门发展条件时确定性触发，绝不阻断正常经营，
// 也不发放游戏币。掌门抉择后记入山门纪事碑(Sect.Chronicles)，部分选项赋予宗门永久增益。

const (
	StoryHerbalCodex  = "herbal_codex"  // 残缺药典
	StoryAncientSword = "ancient_sword" // 古剑问心
	StorySpiritOrphan = "spirit_orphan" // 灵兽托孤

	ChoiceHerbalRestore      = "restore"       // 留守丹室修复
	ChoiceHerbalVisitOutpost = "visit_outpost" // 携师赴下院寻访故人
	ChoiceSwordTemperBlade   = "temper_blade"  // 淬剑铸锋
	ChoiceSwordReturnTomb    = "return_tomb"   // 归剑入冢
	ChoiceOrphanShelter      = "shelter"       // 收入灵田庇护
	ChoiceOrphanGuideWild    = "guide_wild"    // 引归深山灵脉

	chronicleAlchemyBonus     = 5
	chronicleCombatPct        = 5
	chronicleGardenYieldPct   = 5
	chronicleHerbalOutpostExp = 1800
)

// DiscipleStory 是当前等待掌门抉择的弟子奇遇。
type DiscipleStory struct {
	Key        string `json:"key"`
	DiscipleId int    `json:"disciple_id"`
	Name       [3]int `json:"name"`
	Triggered  int64  `json:"triggered"`
}

// ChronicleEntry 是刻入山门纪事碑的一条永久记录。
type ChronicleEntry struct {
	Key        string `json:"key"`
	Choice     string `json:"choice"`
	DiscipleId int    `json:"disciple_id"`
	Name       [3]int `json:"name"`
	At         int64  `json:"at"`
	// UsedRoad 表示「残缺药典」选赴下院时宗门尚未建下院，改走山路寻访故人，确保两项抉择始终可完成。
	UsedRoad bool `json:"used_road,omitempty"`
}

// ChronicleBonuses 是已完成的山门纪事赋予宗门的永久增益汇总。
type ChronicleBonuses struct {
	AlchemyScore int `json:"alchemy_score,omitempty"`
	CombatPct    int `json:"combat_pct,omitempty"`
	GardenYield  int `json:"garden_yield,omitempty"`
}

func (s *Sect) hasChronicle(key string) bool {
	if s == nil {
		return false
	}
	return slices.ContainsFunc(s.Chronicles, func(e ChronicleEntry) bool { return e.Key == key })
}

func (s *Sect) chronicleChoice(key string) string {
	if s == nil {
		return ""
	}
	for _, e := range s.Chronicles {
		if e.Key == key {
			return e.Choice
		}
	}
	return ""
}

// ChronicleAlchemyBonus 返回「残缺药典·留守丹室修复」提供的永久炼丹品质分(+5)。
func (s *Sect) ChronicleAlchemyBonus() int {
	if s.chronicleChoice(StoryHerbalCodex) == ChoiceHerbalRestore {
		return chronicleAlchemyBonus
	}
	return 0
}

// ChronicleCombatPct 返回「古剑问心·淬剑铸锋」提供的永久历练/论剑战力加成(+5%)。
func (s *Sect) ChronicleCombatPct() int {
	if s.chronicleChoice(StoryAncientSword) == ChoiceSwordTemperBlade {
		return chronicleCombatPct
	}
	return 0
}

// ChronicleGardenYieldPct 返回「灵兽托孤·收入灵田庇护」提供的永久灵田收成加成(+5%)。
func (s *Sect) ChronicleGardenYieldPct() int {
	if s.chronicleChoice(StorySpiritOrphan) == ChoiceOrphanShelter {
		return chronicleGardenYieldPct
	}
	return 0
}

// ChronicleBonuses 返回山门纪事赋予的全部永久增益。
func (s *Sect) ChronicleBonuses() ChronicleBonuses {
	return ChronicleBonuses{
		AlchemyScore: s.ChronicleAlchemyBonus(),
		CombatPct:    s.ChronicleCombatPct(),
		GardenYield:  s.ChronicleGardenYieldPct(),
	}
}

func (s *Sect) triggerStory(key string, actor *Disciple, now int64) bool {
	if s == nil || !s.IsFounded() || s.PendingStory != nil || s.hasChronicle(key) {
		return false
	}
	if actor == nil {
		actor = s.pickStoryDisciple(0)
	}
	if actor == nil {
		return false
	}
	s.PendingStory = &DiscipleStory{
		Key:        key,
		DiscipleId: actor.Id,
		Name:       actor.Name,
		Triggered:  now,
	}
	return true
}

// pickStoryDisciple 按确定性规则选出一名境界满足 minRealm 的主角弟子(优先高境界、低编号)。
func (s *Sect) pickStoryDisciple(minRealm int) *Disciple {
	var best *Disciple
	for _, d := range s.Disciples {
		if d == nil || d.Realm < minRealm {
			continue
		}
		if best == nil || d.Realm > best.Realm || (d.Realm == best.Realm && d.Id < best.Id) {
			best = d
		}
	}
	return best
}

// checkChronicleTriggers 按当前宗门状态确定性检查是否有未触发过的弟子奇遇满足条件。
// 每次最多挂起一段奇遇，已完成的弧线绝不重复触发。
func (s *Sect) checkChronicleTriggers(now int64, missionDisciple *Disciple, missionWon bool, breakthroughDisciple *Disciple, tournamentWon bool, tournamentDisciple *Disciple) {
	if s == nil || !s.IsFounded() || s.PendingStory != nil {
		return
	}
	// 1. 残缺药典：弟子完成历练或踏入筑基时触发。
	if !s.hasChronicle(StoryHerbalCodex) {
		if missionDisciple != nil {
			if s.triggerStory(StoryHerbalCodex, missionDisciple, now) {
				return
			}
		}
		if breakthroughDisciple != nil && breakthroughDisciple.Realm >= 1 {
			if s.triggerStory(StoryHerbalCodex, breakthroughDisciple, now) {
				return
			}
		}
		if s.Stats.Missions > 0 {
			if s.triggerStory(StoryHerbalCodex, s.pickStoryDisciple(0), now) {
				return
			}
		}
		if d := s.pickStoryDisciple(1); d != nil {
			if s.triggerStory(StoryHerbalCodex, d, now) {
				return
			}
		}
	}
	// 2. 古剑问心：弟子踏入金丹，或赢得大比/历练胜利时触发。
	if !s.hasChronicle(StoryAncientSword) {
		if breakthroughDisciple != nil && breakthroughDisciple.Realm >= 2 {
			if s.triggerStory(StoryAncientSword, breakthroughDisciple, now) {
				return
			}
		}
		if tournamentWon {
			actor := tournamentDisciple
			if actor == nil {
				actor = s.pickStoryDisciple(0)
			}
			if s.triggerStory(StoryAncientSword, actor, now) {
				return
			}
		}
		if missionWon && missionDisciple != nil {
			if s.triggerStory(StoryAncientSword, missionDisciple, now) {
				return
			}
		}
		if d := s.pickStoryDisciple(2); d != nil {
			if s.triggerStory(StoryAncientSword, d, now) {
				return
			}
		}
		if s.Stats.Wins > 0 || s.Stats.MissionWins > 0 {
			if s.triggerStory(StoryAncientSword, s.pickStoryDisciple(0), now) {
				return
			}
		}
	}
	// 3. 灵兽托孤：灵田 >= 2 级且弟子 >= 3 人时触发。
	if !s.hasChronicle(StorySpiritOrphan) && s.Buildings[BuildingField] >= 2 && len(s.Disciples) >= 3 {
		if s.triggerStory(StorySpiritOrphan, s.pickStoryDisciple(0), now) {
			return
		}
	}
}

// resolveChronicle 结算当前挂起的弟子奇遇，写入永久山门纪事碑并返回事件。
func (s *Sect) resolveChronicle(choice string, now int64) ([]Ev, error) {
	if s.PendingStory == nil {
		return nil, ErrUnavailable
	}
	story := s.PendingStory
	if s.hasChronicle(story.Key) || now < story.Triggered {
		return nil, ErrUnavailable
	}
	var evs []Ev
	usedRoad := false
	switch story.Key {
	case StoryHerbalCodex:
		switch choice {
		case ChoiceHerbalRestore:
			if s.Pills == nil || stockGain(s.Pills[PillQi], 1) != 1 {
				return nil, ErrItemLimit
			}
			evs = append(evs, s.gain(Cost{Herb: 200}.cappedByStock(s.Res))...)
			s.Pills[PillQi]++
			evs = append(evs, Ev{K: "pill", S: PillQi, N: 1})
		case ChoiceHerbalVisitOutpost:
			if s.Rare == nil || stockGain(s.Rare[RareFruit], 2) != 2 {
				return nil, ErrItemLimit
			}
			d := s.disciple(story.DiscipleId)
			if d == nil {
				// 旧档主角已下山时，优先交给境界高、编号小且尚可修炼的弟子。
				for _, candidate := range s.Disciples {
					if !candidate.validCultivation() || candidate.Bottleneck() {
						continue
					}
					if d == nil || candidate.Realm > d.Realm || (candidate.Realm == d.Realm && candidate.Id < d.Id) {
						d = candidate
					}
				}
				if d == nil {
					return nil, ErrUnavailable
				}
				story.DiscipleId, story.Name = d.Id, d.Name
			}
			if !d.validCultivation() {
				return nil, ErrUnavailable
			}
			usedRoad = len(s.Outposts) == 0
			s.Rare[RareFruit] += 2
			evs = append(evs, Ev{K: "rare", S: RareFruit, N: 2})
			evs = append(evs, s.gain(Cost{Rep: 150}.cappedByStock(s.Res))...)
			evs = append(evs, s.addExp(d, chronicleHerbalOutpostExp)...)
		default:
			return nil, ErrAction
		}
	case StoryAncientSword:
		switch choice {
		case ChoiceSwordTemperBlade:
			evs = append(evs, s.gain(Cost{Ore: 300}.cappedByStock(s.Res))...)
		case ChoiceSwordReturnTomb:
			if s.Pills == nil || stockGain(s.Pills[PillBreak], 2) != 2 {
				return nil, ErrItemLimit
			}
			evs = append(evs, s.gain(Cost{Rep: 200}.cappedByStock(s.Res))...)
			s.Pills[PillBreak] += 2
			evs = append(evs, Ev{K: "pill", S: PillBreak, N: 2})
		default:
			return nil, ErrAction
		}
	case StorySpiritOrphan:
		switch choice {
		case ChoiceOrphanShelter:
			if s.Rare == nil || stockGain(s.Rare[RareLingzhi], 1) != 1 {
				return nil, ErrItemLimit
			}
			evs = append(evs, s.gain(Cost{Herb: 250}.cappedByStock(s.Res))...)
			s.Rare[RareLingzhi]++
			evs = append(evs, Ev{K: "rare", S: RareLingzhi, N: 1})
		case ChoiceOrphanGuideWild:
			if s.Pills == nil || stockGain(s.Pills[PillQi], 2) != 2 {
				return nil, ErrItemLimit
			}
			evs = append(evs, s.gain(Cost{Stone: 250, Rep: 120}.cappedByStock(s.Res))...)
			s.Pills[PillQi] += 2
			evs = append(evs, Ev{K: "pill", S: PillQi, N: 2})
		default:
			return nil, ErrAction
		}
	default:
		return nil, ErrAction
	}
	name := story.Name
	entry := ChronicleEntry{
		Key:        story.Key,
		Choice:     choice,
		DiscipleId: story.DiscipleId,
		Name:       name,
		At:         now,
		UsedRoad:   usedRoad,
	}
	s.Chronicles = append(s.Chronicles, entry)
	s.PendingStory = nil
	evs = append([]Ev{{K: "chronicle", S: story.Key, Who: &name}}, evs...)
	return evs, nil
}
