package wendao

import (
	"math/bits"
	"time"
)

// 篇序也是 GazetteMask 的位序。标题、正文和地域印章由客户端按固定 ID 翻译。
var gazetteArticles = [...]struct{ id, region string }{
	{"cloud_tea", "qingyun"},
	{"sunset_kiln", "chixia"},
	{"ice_bells", "beiming"},
	{"fox_market", "wanyao"},
	{"tide_letters", "guixu"},
	{"crane_post", "qingyun"},
	{"singing_sand", "chixia"},
	{"whale_lamps", "beiming"},
	{"deer_path", "wanyao"},
	{"shell_clock", "guixu"},
	{"rain_bridge", "qingyun"},
	{"ember_seeds", "chixia"},
	{"snow_ink", "beiming"},
	{"mushroom_stage", "wanyao"},
}

const gazetteAll = 1<<len(gazetteArticles) - 1

var gazetteMilestones = [...]struct {
	need int
	gift Cost
}{
	{3, Cost{Stone: 30, Herb: 12, Ore: 6}},
	{7, Cost{Stone: 60, Herb: 24, Ore: 12}},
	{14, Cost{Stone: 120, Herb: 48, Ore: 24}},
}

type GazetteMilestone struct {
	Tier      int  `json:"tier"`
	Need      int  `json:"need"`
	Claimed   bool `json:"claimed"`
	Claimable bool `json:"claimable"`
	Reward    Cost `json:"reward"`
}

type GazetteView struct {
	Day        string                                   `json:"day"`
	ArticleID  string                                   `json:"article_id"`
	Region     string                                   `json:"region"`
	ReadToday  bool                                     `json:"read_today"`
	ClockSkew  bool                                     `json:"clock_skew,omitempty"`
	Stone      int                                      `json:"stone"`
	Exp        float64                                  `json:"exp"`
	Mask       uint16                                   `json:"mask"`
	Collected  int                                      `json:"collected"`
	Total      int                                      `json:"total"`
	Milestones [len(gazetteMilestones)]GazetteMilestone `json:"milestones"`
}

// 以 UTC 零点距 Unix 纪元的天数排期，跨年和闰日都连续，不消耗宗门随机数。
func gazetteIssue(now int64) (string, int) {
	at := time.Unix(now, 0).UTC()
	index := int(at.Truncate(24*time.Hour).Unix() / 86400 % int64(len(gazetteArticles)))
	if index < 0 {
		index += len(gazetteArticles)
	}
	return at.Format(time.DateOnly), index
}

// 两种操作都不能早于主角或储物处的上次结算。盖章日是 UTC 日，不能与本地功课的日键比较。
func (h *Hero) gazetteClockAhead(s *Sect, now int64, utcDay string) bool {
	return h.Last > now || s.Last > now || h.GazetteDay > utcDay
}

func (sv *Save) validateGazetteAction(a HeroAction, now int64, localDay string) error {
	h := sv.Hero
	utcDay, _ := gazetteIssue(now)
	if !h.validCultivation() || h.gazetteClockAhead(sv.Sect, now, utcDay) || h.Day > localDay || sv.dailyAheadOf(localDay) {
		return ErrStaleState
	}
	if h.Battle != nil {
		return ErrUnavailable
	}
	if a.Type == "read_gazette" {
		if a.ExpectedDay != utcDay || h.GazetteDay == utcDay {
			return ErrStaleState
		}
		return nil
	}
	// 赏格资格跨日保留，只认累计收录与档位。
	if a.Tier == nil || *a.Tier < 1 || *a.Tier > len(gazetteMilestones) {
		return ErrAction
	}
	if !h.gazetteMilestone(sv.Sect, *a.Tier).Claimable {
		return ErrUnavailable
	}
	return nil
}

func (h *Hero) gazetteMilestone(s *Sect, tier int) GazetteMilestone {
	m := gazetteMilestones[tier-1]
	claimed := h.GazetteClaimMask&(1<<(tier-1)) != 0
	return GazetteMilestone{
		Tier: tier, Need: m.need, Claimed: claimed,
		Claimable: !claimed && bits.OnesCount16(h.GazetteMask&gazetteAll) >= m.need,
		Reward:    m.gift.cappedByStock(s.Res),
	}
}

func (h *Hero) gazetteGift(s *Sect) (int, float64) {
	if !h.validCultivation() {
		return 0, 0
	}
	return stockGain(s.Res.Stone, 12), min(h.expCapacity(), 10)
}

func (h *Hero) GazetteView(s *Sect, now int64) GazetteView {
	day, index := gazetteIssue(now)
	article := gazetteArticles[index]
	v := GazetteView{
		Day: day, ArticleID: article.id, Region: article.region, ReadToday: h.GazetteDay == day,
		Mask: h.GazetteMask & gazetteAll, Total: len(gazetteArticles),
		ClockSkew: h.gazetteClockAhead(s, now, day),
	}
	v.Collected = bits.OnesCount16(v.Mask)
	v.Stone, v.Exp = h.gazetteGift(s)
	for i := range v.Milestones {
		v.Milestones[i] = h.gazetteMilestone(s, i+1)
		if v.ClockSkew || !h.validCultivation() {
			v.Milestones[i].Claimable = false
		}
	}
	return v
}

// HeroApply 已在闭关结算前校验日键。旧篇再版仍可领当日微礼，收录只算一次。
func (h *Hero) readGazette(s *Sect, now int64) []Ev {
	day, index := gazetteIssue(now)
	h.GazetteDay = day
	h.GazetteMask |= 1 << index
	stone, exp := h.gazetteGift(s)
	s.gain(Cost{Stone: stone})
	return append(h.addExp(exp), Ev{K: "read_gazette", S: gazetteArticles[index].id, Stone: stone, Exp: exp})
}

func (h *Hero) claimGazetteMilestone(s *Sect, tier int) []Ev {
	gift := h.gazetteMilestone(s, tier).Reward
	h.GazetteClaimMask |= 1 << (tier - 1)
	s.gain(gift)
	return []Ev{{K: "claim_gazette_milestone", N: tier, Stone: gift.Stone, Herb: gift.Herb, Ore: gift.Ore}}
}
