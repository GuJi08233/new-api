package wendao

import (
	"math"
	"strconv"
)

const (
	sparkDailyLimit = 6
	sparkLifetime   = 30 * 60
)

var sparkKinds = [...]string{"array", "immortal", "spring", "coffer"}

// SparkState 首次点亮才写入旧档。每日首个有效动作必出，此后每两次出一张，待决时不攒进度。
type SparkState struct {
	Day       string        `json:"day"`
	UsedToday int           `json:"used_today"`
	Seq       uint64        `json:"seq"`
	Primed    bool          `json:"primed,omitempty"`
	Pending   *PendingSpark `json:"pending,omitempty"`
}

type PendingSpark struct {
	Id        string `json:"id"`
	Kind      string `json:"kind"`
	ExpiresAt int64  `json:"expires_at"`
	Realm     int    `json:"realm"`
}

// SparkView 只在有有效灵光时下发。Remaining 不含手上这张。
type SparkView struct {
	PendingSpark
	Remaining int `json:"remaining"`
	Limit     int `json:"limit"`
}

func (s *SparkState) active(now int64, day string) *PendingSpark {
	if s == nil || s.Day > day || s.Pending == nil || s.Pending.ExpiresAt <= now {
		return nil
	}
	return s.Pending
}

func (h *Hero) sparkView(now int64, day string) *SparkView {
	s := h.Spark
	p := s.active(now, day)
	if p == nil {
		return nil
	}
	used := max(s.UsedToday, 0)
	if s.Day != day || used == 0 {
		used = 1 // 跨零点仍可领满 30 分钟，领取时占用新日第一份。
	}
	return &SparkView{PendingSpark: *p, Remaining: max(0, sparkDailyLimit-used), Limit: sparkDailyLimit}
}

func (h *Hero) advanceSpark(now int64) {
	if h.Spark == nil {
		h.Spark = &SparkState{Day: h.Day}
	}
	s := h.Spark
	if s.Day != h.Day || s.Seq == math.MaxUint64 || now > math.MaxInt64-sparkLifetime {
		return
	}
	if s.Pending != nil {
		if now < s.Pending.ExpiresAt {
			return
		}
		s.Pending = nil
	}
	s.UsedToday = max(0, s.UsedToday)
	if s.UsedToday >= sparkDailyLimit {
		return
	}
	if s.UsedToday > 0 && !s.Primed {
		s.Primed = true
		return
	}
	s.Primed = false
	s.UsedToday++ // 点亮即扣次数，过期不退，不能靠等到过期刷卡。
	s.Seq++
	s.Pending = &PendingSpark{
		Id:        strconv.FormatUint(s.Seq, 10),
		Kind:      sparkKinds[(s.Seq-1)%uint64(len(sparkKinds))],
		ExpiresAt: now + sparkLifetime,
		Realm:     h.Realm,
	}
}

// claimSpark 在 HeroApply 校验后执行。按点亮时的境界发放，只有博弈选项消耗宗门随机数。
func (h *Hero) claimSpark(s *Sect, choice int) []Ev {
	p := h.Spark.Pending
	realm := min(max(p.Realm, 0), MaxRealm)
	stone, essence := 60+30*realm, 5+2*realm
	reward := Ev{K: "hero_spark", S: p.Kind, N: choice}
	var evs []Ev
	switch choice {
	case 0:
		reward.Stone, reward.Herb, reward.Ore = stone, stone/2, stone/3
	case 1:
		reward.Essence = essence
		// 即时获得半小时基础闭关修为。单次低于任意一层所需修为，九层圆满时只记实收。
		reward.Exp = heroExpPerHour * float64(int(1)<<realm) / 2
		if h.Layer == MaxLayer {
			reward.Exp = min(reward.Exp, max(0, ExpNeed(h.Realm, h.Layer)-h.Exp))
		}
		evs = h.addExp(reward.Exp)
	case 2:
		if s.Rng.Chance(70) {
			reward.Stone, reward.Essence = stone*2, essence*2
		} else {
			reward.Stone = stone / 2
		}
	}
	gain := Cost{Stone: reward.Stone, Herb: reward.Herb, Ore: reward.Ore}.cappedByStock(s.Res)
	reward.Stone, reward.Herb, reward.Ore = gain.Stone, gain.Herb, gain.Ore
	s.gain(gain)
	reward.Essence = stockGain(h.Essence, reward.Essence)
	h.Essence += reward.Essence
	h.Spark.UsedToday = max(1, h.Spark.UsedToday)
	h.Spark.Pending = nil
	return append(evs, reward)
}
