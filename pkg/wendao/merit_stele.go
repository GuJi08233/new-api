package wendao

import "time"

// 草创山门、灵脉初兴、名震九州、洞天福地、仙宗巨擘。下标也是前端封号的翻译编号。
var meritThresholds = [...]int{0, 100, 300, 600, 1000}

// MeritBreakdown 的各项都是功德分，合计即为宗门当前的功德指数。
type MeritBreakdown struct {
	Buildings int `json:"buildings"`
	Disciples int `json:"disciples"`
	Grades    int `json:"grades"`
	Harvests  int `json:"harvests"`
	Manuals   int `json:"manuals"`
}

type MeritSteleView struct {
	Day        string                    `json:"day"`
	Score      int                       `json:"score"`
	Tier       int                       `json:"tier"`
	Thresholds [len(meritThresholds)]int `json:"thresholds"`
	Breakdown  MeritBreakdown            `json:"breakdown"`
	Claimed    bool                      `json:"claimed"`
	ClockStale bool                      `json:"clock_stale,omitempty"`
	Preview    Cost                      `json:"preview"`
	Gain       *Cost                     `json:"gain,omitempty"`
}

// MeritSteleView 只读取在册弟子、建筑、图鉴和已解锁的秘卷。散修的储物处没有功德碑。
func (s *Sect) MeritSteleView(now int64) *MeritSteleView {
	if !s.IsFounded() {
		return nil
	}
	var points MeritBreakdown
	for _, key := range BuildingOrder {
		points.Buildings += 10 * min(max(s.Buildings[key], 0), MaxBuildingLevel)
	}
	for _, d := range s.Disciples {
		talent := min(max(d.Talent, 0), len(talentMult)-1)
		realm := min(max(d.Realm, 0), MaxRealm)
		points.Disciples += 10
		points.Grades += 2*talent + 4*realm
	}
	// 旧档与新图鉴的同一茬只算一次，最多记 200 茬，避免单靠种植升满封号。
	for _, crop := range Crops {
		points.Harvests += min(s.gardenAlmanacCount(crop.Key), 200-points.Harvests)
	}
	for _, m := range s.Manuals[:min(s.ManualCount(), MaxSectManuals)] {
		if m != nil {
			points.Manuals += 10 * min(max(m.Level, 0), MaxManualLevel)
		}
	}
	score := points.Buildings + points.Disciples + points.Grades + points.Harvests + points.Manuals
	tier := 0
	for tier+1 < len(meritThresholds) && score >= meritThresholds[tier+1] {
		tier++
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	stipend := Cost{Stone: 20 + 10*tier, Herb: 10 + 5*tier}
	v := &MeritSteleView{
		Day: day, Score: score, Tier: tier, Thresholds: meritThresholds, Breakdown: points,
		Claimed: s.MeritDay == day, ClockStale: now < s.Last || s.MeritDay > day,
		Preview: stipend.cappedByStock(s.Res),
	}
	if v.Claimed {
		v.Gain = s.MeritGain
	}
	return v
}

func (s *Sect) claimMeritStipend(expectedDay string, now int64) ([]Ev, error) {
	v := s.MeritSteleView(now)
	if v == nil {
		return nil, ErrUnavailable
	}
	if expectedDay != v.Day || v.ClockStale || v.Claimed {
		return nil, ErrStaleState
	}
	if v.Preview == (Cost{}) {
		return nil, ErrUnavailable
	}
	// 先拒绝旧页面，再结算离线产出并按剩余容量发放。当天升降阶都不会改写回执。
	evs := s.Tick(now)
	gain := v.Preview.cappedByStock(s.Res)
	if gain == (Cost{}) {
		return nil, ErrUnavailable
	}
	s.MeritDay, s.MeritGain = v.Day, &gain
	return append(evs, s.gain(gain)...), nil
}
