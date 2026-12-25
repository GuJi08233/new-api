package wendao

const (
	masteryGraduation = 4
	masteryAllTrials  = (1 << masteryGraduation) - 1
)

type MasteryTrialReward struct {
	Key string `json:"key"`
	Cost
	Essence int `json:"essence"`
}

// 下标与存档位固定对应。最后一项是结业礼，不计入四项试炼的进度。
var masteryRewards = [masteryGraduation + 1]MasteryTrialReward{
	{Key: "footwork", Cost: Cost{Stone: 150}, Essence: 8},
	{Key: "combo", Cost: Cost{Stone: 200}, Essence: 12},
	{Key: "burst", Cost: Cost{Stone: 250}, Essence: 15},
	{Key: "cleave", Cost: Cost{Stone: 300}, Essence: 20},
	{Key: "graduation", Cost: Cost{Stone: 500, Herb: 120}, Essence: 30},
}

type MasteryTrialsView struct {
	Mask              int                                       `json:"mask"`
	Graduated         bool                                      `json:"graduated"`
	GraduationClaimed bool                                      `json:"graduation_claimed"`
	Rewards           [masteryGraduation + 1]MasteryTrialReward `json:"rewards"`
}

func (h *Hero) masteryTrialsView() MasteryTrialsView {
	mask := h.MasteryMask & masteryAllTrials
	return MasteryTrialsView{
		Mask: mask, Graduated: mask == masteryAllTrials,
		GraduationClaimed: h.MasteryMask&(1<<masteryGraduation) != 0,
		Rewards:           masteryRewards,
	}
}

// 试剑台在本地判定本场成绩，服务端仅按固定档位发放一次修行资源。
func (h *Hero) claimMasteryTrial(s *Sect, index int) ([]Ev, error) {
	if index < 0 || index > masteryGraduation {
		return nil, ErrAction
	}
	if h.MasteryMask&(1<<index) != 0 || (index == masteryGraduation && h.MasteryMask&masteryAllTrials != masteryAllTrials) {
		return nil, ErrUnavailable
	}
	reward := masteryRewards[index]
	if reward.Cost.cappedByStock(s.Res) != reward.Cost || stockGain(h.Essence, reward.Essence) != reward.Essence {
		return nil, ErrItemLimit
	}

	h.MasteryMask |= 1 << index
	h.Essence += reward.Essence
	evs := []Ev{{K: "hero_mastery_trial", S: reward.Key, N: index}}
	evs = append(evs, s.gain(reward.Cost)...)
	return append(evs, Ev{K: "hero_essence", N: reward.Essence}), nil
}
