package wendao

import (
	"maps"
	"math"
	"slices"
)

// 执事堂：宗门设四处执事位，由筑基以上、在宗且未受伤的弟子担任，为修炼、炼丹、灵田、历练与斗法提供增益。
// 任命与卸任前必须先结算到当前时刻(Sect.Tick)，保证增益不会倒推生效；弟子下山、派驻下院时自动卸任，
// 受伤或外出历练期间职位暂停，待伤愈归宗后恢复生效。

const (
	OfficerTeaching = "teaching" // 传功长老：提升全宗弟子自然修炼速度 (+12% ~ +30%)
	OfficerAlchemy  = "alchemy"  // 丹鼎执事：提升洞府丹室炼丹品质分 (+6 ~ +18) 与宗门丹房灵草/灵石折扣 (10% ~ 20%)
	OfficerGarden   = "garden"   // 灵田管事：缩短灵田生长时间 (12% ~ 25%) 与提升大宗作物收成 (+10% ~ +25%)
	OfficerGuardian = "guardian" // 护法统领：提升历练成功率 (+8% ~ +16%) 与大比/论剑战队战力 (+6% ~ +15%)

	OfficerMinRealm = 1 // 筑基起可任执事
)

// OfficerPosts 是执事堂四个职位的固定顺序。
var OfficerPosts = []string{OfficerTeaching, OfficerAlchemy, OfficerGarden, OfficerGuardian}

// OfficerBonuses 是当前全部生效执事位合并后的实时增益快照。
type OfficerBonuses struct {
	TeachingPct   int `json:"teaching_pct,omitempty"`
	AlchemyScore  int `json:"alchemy_score,omitempty"`
	AlchemyDisc   int `json:"alchemy_disc,omitempty"`
	GardenTimePct int `json:"garden_time_pct,omitempty"`
	GardenYield   int `json:"garden_yield,omitempty"`
	MissionPct    int `json:"mission_pct,omitempty"`
	CombatPct     int `json:"combat_pct,omitempty"`
}

// OfficerSlotView 是单个执事位在页面上的展示状态。
type OfficerSlotView struct {
	Post          string `json:"post"`
	DiscipleId    int    `json:"disciple_id,omitempty"`
	Active        bool   `json:"active"`
	Suspended     bool   `json:"suspended,omitempty"`
	TeachingPct   int    `json:"teaching_pct,omitempty"`
	AlchemyScore  int    `json:"alchemy_score,omitempty"`
	AlchemyDisc   int    `json:"alchemy_disc,omitempty"`
	GardenTimePct int    `json:"garden_time_pct,omitempty"`
	GardenYield   int    `json:"garden_yield,omitempty"`
	MissionPct    int    `json:"mission_pct,omitempty"`
	CombatPct     int    `json:"combat_pct,omitempty"`
}

// OfficerPostRule 描述一个执事位的增益区间，供 sectInfo 下发给前端展示规则。
type OfficerPostRule struct {
	Post         string `json:"post"`
	MinRealm     int    `json:"min_realm"`
	PrimaryMin   int    `json:"primary_min"`
	PrimaryMax   int    `json:"primary_max"`
	SecondaryMin int    `json:"secondary_min,omitempty"`
	SecondaryMax int    `json:"secondary_max,omitempty"`
}

// OfficerRules 是执事堂规则总表。
type OfficerRules struct {
	MinRealm int               `json:"min_realm"`
	Posts    []OfficerPostRule `json:"posts"`
}

// OfficerRulesOf 返回执事堂的规则配置。
func OfficerRulesOf() OfficerRules {
	return OfficerRules{
		MinRealm: OfficerMinRealm,
		Posts: []OfficerPostRule{
			{Post: OfficerTeaching, MinRealm: OfficerMinRealm, PrimaryMin: 12, PrimaryMax: 30},
			{Post: OfficerAlchemy, MinRealm: OfficerMinRealm, PrimaryMin: 6, PrimaryMax: 18, SecondaryMin: 10, SecondaryMax: 20},
			{Post: OfficerGarden, MinRealm: OfficerMinRealm, PrimaryMin: 12, PrimaryMax: 25, SecondaryMin: 10, SecondaryMax: 25},
			{Post: OfficerGuardian, MinRealm: OfficerMinRealm, PrimaryMin: 8, PrimaryMax: 16, SecondaryMin: 6, SecondaryMax: 15},
		},
	}
}

func isValidOfficerPost(post string) bool {
	return slices.Contains(OfficerPosts, post)
}

// officerRankScore 按弟子的境界(1..MaxRealm)与资质(1..5)算出 0..10 的执事能力分。
func officerRankScore(d *Disciple) int {
	if d == nil {
		return 0
	}
	realm := min(max(d.Realm, OfficerMinRealm), MaxRealm) - OfficerMinRealm
	talent := min(max(d.Talent, 1), len(talentMult)-1) - 1
	return min(max(realm*2+talent, 0), 10)
}

// officerPostBonus 计算弟子 d 担任 post 时的职位增益(不含是否暂停的判断)。
func officerPostBonus(post string, d *Disciple) OfficerBonuses {
	if d == nil || d.Realm < OfficerMinRealm {
		return OfficerBonuses{}
	}
	score := float64(officerRankScore(d))
	switch post {
	case OfficerTeaching:
		return OfficerBonuses{
			TeachingPct: 12 + int(math.Round(score*1.8)), // 12% ~ 30%
		}
	case OfficerAlchemy:
		return OfficerBonuses{
			AlchemyScore: 6 + int(math.Round(score*1.2)), // +6 ~ +18
			AlchemyDisc:  10 + int(math.Round(score)),    // 10% ~ 20%
		}
	case OfficerGarden:
		return OfficerBonuses{
			GardenTimePct: 12 + int(math.Round(score*1.3)), // 12% ~ 25%
			GardenYield:   10 + int(math.Round(score*1.5)), // +10% ~ +25%
		}
	case OfficerGuardian:
		return OfficerBonuses{
			MissionPct: 8 + int(math.Round(score*0.8)), // +8% ~ +16%
			CombatPct:  6 + int(math.Round(score*0.9)), // +6% ~ +15%
		}
	default:
		return OfficerBonuses{}
	}
}

// OfficerPostOf 返回弟子当前担任的执事职位(没有则为空字符串)。
func (s *Sect) OfficerPostOf(discipleId int) string {
	if s == nil || discipleId <= 0 || len(s.Officers) == 0 {
		return ""
	}
	for _, post := range OfficerPosts {
		if s.Officers[post] == discipleId {
			return post
		}
	}
	return ""
}

// activeOfficer 返回 post 在 now 时刻实际生效的执事弟子；空缺、不合资格、受伤、外出历练或驻守下院时返回 nil。
func (s *Sect) activeOfficer(post string, now int64) *Disciple {
	if s == nil || !s.IsFounded() || len(s.Officers) == 0 {
		return nil
	}
	id := s.Officers[post]
	if id <= 0 {
		return nil
	}
	d := s.disciple(id)
	if d == nil || d.Realm < OfficerMinRealm || !d.home(now) {
		return nil
	}
	return d
}

// teachingOfficerBase 返回不考虑伤势时(已在宗且未历练/未驻守)的传功长老，供 Tick 按伤愈边界精确分段积分。
func (s *Sect) teachingOfficerBase() (*Disciple, int) {
	if s == nil || !s.IsFounded() || len(s.Officers) == 0 {
		return nil, 0
	}
	id := s.Officers[OfficerTeaching]
	if id <= 0 {
		return nil, 0
	}
	d := s.disciple(id)
	if d == nil || d.Realm < OfficerMinRealm || d.Mission != 0 || d.Outpost != 0 {
		return nil, 0
	}
	return d, officerPostBonus(OfficerTeaching, d).TeachingPct
}

// OfficerBonuses 返回 now 时刻所有生效执事位的增益汇总。
func (s *Sect) OfficerBonuses(now int64) OfficerBonuses {
	var total OfficerBonuses
	if s == nil || !s.IsFounded() {
		return total
	}
	if d := s.activeOfficer(OfficerTeaching, now); d != nil {
		total.TeachingPct = officerPostBonus(OfficerTeaching, d).TeachingPct
	}
	if d := s.activeOfficer(OfficerAlchemy, now); d != nil {
		b := officerPostBonus(OfficerAlchemy, d)
		total.AlchemyScore = b.AlchemyScore
		total.AlchemyDisc = b.AlchemyDisc
	}
	if d := s.activeOfficer(OfficerGarden, now); d != nil {
		b := officerPostBonus(OfficerGarden, d)
		total.GardenTimePct = b.GardenTimePct
		total.GardenYield = b.GardenYield
	}
	if d := s.activeOfficer(OfficerGuardian, now); d != nil {
		b := officerPostBonus(OfficerGuardian, d)
		total.MissionPct = b.MissionPct
		total.CombatPct = b.CombatPct
	}
	return total
}

// OfficerAlchemyBonus 返回当前生效丹鼎执事给洞府丹室提供的品质分加成(+6 ~ +18)，未任命或暂停时为 0。
func (s *Sect) OfficerAlchemyBonus(now int64) int {
	if s == nil {
		return 0
	}
	if now <= 0 {
		now = s.Last
	}
	return s.OfficerBonuses(now).AlchemyScore
}

// officerCraftCost 按当前生效丹鼎执事的折扣(10%~20%)折算宗门丹房炼丹所需的灵石与灵草。
func (s *Sect) officerCraftCost(spec PillSpec, count int, now int64) Cost {
	base := spec.Cost.scale(float64(count))
	disc := s.OfficerBonuses(now).AlchemyDisc
	if disc <= 0 {
		return base
	}
	apply := func(v int) int {
		if v <= 0 {
			return 0
		}
		return max(1, int(math.Round(float64(v)*float64(100-disc)/100)))
	}
	return Cost{
		Stone: apply(base.Stone),
		Herb:  apply(base.Herb),
		Ore:   base.Ore,
		Rep:   base.Rep,
	}
}

// vacateDiscipleOfficer 清空弟子 discipleId 担任的任何执事位(下山或派驻下院时调用)。
func (s *Sect) vacateDiscipleOfficer(discipleId int) bool {
	if s == nil || discipleId <= 0 || len(s.Officers) == 0 {
		return false
	}
	removed := false
	for post, id := range s.Officers {
		if id == discipleId {
			delete(s.Officers, post)
			removed = true
		}
	}
	if len(s.Officers) == 0 {
		s.Officers = nil
	}
	return removed
}

// AppointOfficer 先结算到 now，再任命弟子担任 post 执事位。
func (s *Sect) AppointOfficer(post string, discipleId int, now int64) ([]Ev, error) {
	if !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if now < s.Last {
		return nil, ErrStaleState
	}
	next := *s
	next.Officers = maps.Clone(s.Officers)
	more, err := next.appointOfficer(post, discipleId, now)
	if err != nil {
		return nil, err
	}
	if !s.canTick(now) {
		return nil, ErrUnavailable
	}
	evs := s.Tick(now)
	s.Officers = next.Officers
	s.record(now, more)
	return append(evs, more...), nil
}

// VacateOfficer 先结算到 now，再免去 post 执事位上的弟子。
func (s *Sect) VacateOfficer(post string, now int64) ([]Ev, error) {
	if !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if now < s.Last {
		return nil, ErrStaleState
	}
	next := *s
	next.Officers = maps.Clone(s.Officers)
	more, err := next.vacateOfficer(post)
	if err != nil {
		return nil, err
	}
	if !s.canTick(now) {
		return nil, ErrUnavailable
	}
	evs := s.Tick(now)
	s.Officers = next.Officers
	s.record(now, more)
	return append(evs, more...), nil
}

func (s *Sect) appointOfficer(post string, discipleId int, now int64) ([]Ev, error) {
	if !isValidOfficerPost(post) || discipleId <= 0 {
		return nil, ErrAction
	}
	d := s.disciple(discipleId)
	if d == nil {
		return nil, ErrAction
	}
	if d.Realm < OfficerMinRealm || !d.home(now) {
		return nil, ErrUnavailable
	}
	existingPost := s.OfficerPostOf(discipleId)
	if existingPost == post {
		return nil, nil
	}
	if existingPost != "" {
		return nil, ErrUnavailable
	}
	if s.Officers == nil {
		s.Officers = map[string]int{}
	}
	s.Officers[post] = discipleId
	return []Ev{{K: "officer_appoint", S: post, Who: &d.Name}}, nil
}

func (s *Sect) vacateOfficer(post string) ([]Ev, error) {
	if !isValidOfficerPost(post) {
		return nil, ErrAction
	}
	if len(s.Officers) == 0 || s.Officers[post] == 0 {
		return nil, ErrUnavailable
	}
	id := s.Officers[post]
	delete(s.Officers, post)
	if len(s.Officers) == 0 {
		s.Officers = nil
	}
	ev := Ev{K: "officer_vacate", S: post}
	if d := s.disciple(id); d != nil {
		ev.Who = &d.Name
	}
	return []Ev{ev}, nil
}

// officersView 生成页面展示用的四处执事位状态列表。
func (s *Sect) officersView(now int64) []OfficerSlotView {
	slots := make([]OfficerSlotView, 0, len(OfficerPosts))
	for _, post := range OfficerPosts {
		slot := OfficerSlotView{Post: post}
		id := 0
		if s.Officers != nil {
			id = s.Officers[post]
		}
		if id > 0 {
			if d := s.disciple(id); d != nil {
				slot.DiscipleId = id
				b := officerPostBonus(post, d)
				slot.TeachingPct = b.TeachingPct
				slot.AlchemyScore = b.AlchemyScore
				slot.AlchemyDisc = b.AlchemyDisc
				slot.GardenTimePct = b.GardenTimePct
				slot.GardenYield = b.GardenYield
				slot.MissionPct = b.MissionPct
				slot.CombatPct = b.CombatPct
				if d.Realm >= OfficerMinRealm && d.home(now) {
					slot.Active = true
				} else {
					slot.Suspended = true
				}
			}
		}
		slots = append(slots, slot)
	}
	return slots
}
