package wendao

import (
	"slices"
	"time"
)

const (
	DiscipleStudyRouteCount    = len(discipleStudyBase)
	discipleStudyAnecdoteCount = 6
)

// DiscipleStudyReport 是最近一次结伴游学的紧凑纪要。姓名保存字表下标，换语言时仍能重建姓名。
type DiscipleStudyReport struct {
	Day         string    `json:"day"`
	Route       int       `json:"route"`
	DiscipleIds [2]int    `json:"disciple_ids"`
	Names       [2][3]int `json:"names"`
	Fit         int       `json:"fit"`
	Gain        Cost      `json:"gain"`
	Anecdote    int       `json:"anecdote"`
}

// DiscipleStudyPreview 是卡片上无需选人即可展示的每日游学小礼预览。
type DiscipleStudyPreview struct {
	Route int  `json:"route"`
	Gain  Cost `json:"gain"`
}

// DiscipleStudyView 是宗门页游学卡片所需的状态，不会推进日期或随机数。
type DiscipleStudyView struct {
	Day        string                 `json:"day"`
	ResetAt    int64                  `json:"reset_at"`
	DrawnToday bool                   `json:"drawn_today"`
	Preview    []DiscipleStudyPreview `json:"preview"`
	LastReport *DiscipleStudyReport   `json:"last_report,omitempty"`
}

var discipleStudyBase = [...]Cost{
	{Stone: 5, Herb: 20, Ore: 2},
	{Stone: 14, Herb: 3, Ore: 16},
	{Stone: 9, Herb: 9, Ore: 9, Rep: 3},
}

func discipleStudyDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

func discipleStudyGain(route, fit int) Cost {
	if route < 0 || route >= DiscipleStudyRouteCount {
		return Cost{}
	}
	// 每 25 点契合度增加一档宗门资源，至多四档。
	bonus := max(0, min(fit, 100)) / 25
	gain := discipleStudyBase[route]
	gain.Stone += bonus
	gain.Herb += bonus
	gain.Ore += bonus
	if route == 0 {
		gain.Herb += bonus * 2
	} else if route == 1 {
		gain.Ore += bonus * 2
	} else {
		gain.Rep += bonus
	}
	return gain
}

// 资质、境界与相同特质共同决定契合度。
func discipleStudyFit(a, b *Disciple) int {
	talent := min(max(a.Talent, 0), len(talentMult)-1) + min(max(b.Talent, 0), len(talentMult)-1)
	realm := min(max(a.Realm, 0), MaxRealm) + min(max(b.Realm, 0), MaxRealm)
	fit := 24 + 8*talent + 5*realm
	if a.Trait != "" && a.Trait == b.Trait {
		fit += 16
	}
	return min(100, max(0, fit))
}

// 日限独立于短期请求收据，缺少日期标记时仍可由手札恢复。
func (s *Sect) lastDiscipleStudyDay() string {
	last := savedGameDay(s.DiscipleStudyDay)
	if s.DiscipleStudyLast != nil {
		last = max(last, savedGameDay(s.DiscipleStudyLast.Day))
	}
	return last
}

// DiscipleStudyView 只展示当日手札的副本。换日无需改写旧存档。
func (s *Sect) DiscipleStudyView(now int64) DiscipleStudyView {
	midnight := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	day := midnight.Format(time.DateOnly)
	view := DiscipleStudyView{
		Day: day, ResetAt: midnight.Add(24 * time.Hour).Unix(),
		DrawnToday: s.clockAhead(now) || s.lastDiscipleStudyDay() >= day,
		Preview:    make([]DiscipleStudyPreview, DiscipleStudyRouteCount),
	}
	for route, gain := range discipleStudyBase {
		view.Preview[route] = DiscipleStudyPreview{Route: route, Gain: gain}
	}
	if last := s.DiscipleStudyLast; last != nil && last.Day == day {
		report := *last
		view.LastReport = &report
	}
	return view
}

// DiscipleStudyPair 沿用派遣队伍字段，也兼容轻量客户端的两种写法。混用时拒绝，
// 避免出战占用校验和游学结算使用不同的弟子。
func (a Action) DiscipleStudyPair() []int {
	if a.Disciple != 0 || a.Index != 0 {
		if a.Team != nil || a.Disciples != nil || a.Disciple <= 0 || a.Index <= 0 {
			return nil
		}
		return []int{a.Disciple, a.Index}
	}
	if a.Disciples != nil {
		if a.Team != nil {
			return nil
		}
		return a.Disciples
	}
	return a.Team
}

func (s *Sect) discipleStudy(a Action, now int64, hero *Hero) ([]Ev, error) {
	if a.Route < 0 || a.Route >= DiscipleStudyRouteCount {
		return nil, ErrAction
	}
	day := discipleStudyDay(now)
	if a.ExpectedDay != day || s.lastDiscipleStudyDay() >= day {
		return nil, ErrStaleState
	}
	if !s.IsFounded() || s.clockAhead(now) {
		return nil, ErrUnavailable
	}
	pair := a.DiscipleStudyPair()
	if len(pair) != 2 || pair[0] == pair[1] || pair[0] < 0 || pair[1] < 0 {
		return nil, ErrAction
	}
	// 仅规则层的零起点下标对可含 0。正编号一律按 ID 查找，不能把已离宗的 ID 当作下标。
	var first, second *Disciple
	if pair[0] == 0 || pair[1] == 0 {
		if max(pair[0], pair[1]) >= len(s.Disciples) {
			return nil, ErrAction
		}
		first, second = s.Disciples[pair[0]], s.Disciples[pair[1]]
	} else {
		first, second = s.disciple(pair[0]), s.disciple(pair[1])
	}
	if first == nil || second == nil || first.Id == second.Id {
		return nil, ErrAction
	}
	if hero != nil && hero.Battle != nil && (slices.Contains(hero.Battle.Team, first.Id) || slices.Contains(hero.Battle.Team, second.Id)) {
		return nil, ErrUnavailable
	}
	if !first.home(now) || !second.home(now) || s.assignedElsewhere(first.Id, nil) || s.assignedElsewhere(second.Id, nil) {
		return nil, ErrUnavailable
	}
	if !s.Res.nonNegative() {
		return nil, ErrItemLimit
	}

	// 校验通过后先结算离线产出，再按剩余容量入账，手札和事件都只记录实际所得。
	evs := s.Tick(now)
	fit := discipleStudyFit(first, second)
	gain := discipleStudyGain(a.Route, fit).cappedByStock(s.Res)
	s.DiscipleStudyDay = day
	s.DiscipleStudyLast = &DiscipleStudyReport{
		Day: day, Route: a.Route, DiscipleIds: [2]int{first.Id, second.Id},
		Names: [2][3]int{first.Name, second.Name}, Fit: fit, Gain: gain,
		Anecdote: int((uint64(now/86400) + uint64(a.Route*7) + uint64(first.Id)*3 + uint64(second.Id) + uint64(fit)) % discipleStudyAnecdoteCount),
	}
	return append(evs, s.gain(gain)...), nil
}
