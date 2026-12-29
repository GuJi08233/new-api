package wendao

import (
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	AllianceWishBoostLimit  = 3
	AllianceWishRequired    = 2
	AllianceWishMaxEntries  = 64
	AllianceWishMaxBoosters = AllianceWishRequired
)

// AllianceWishKinds 是每日同心祈愿允许的三种普通修行补给。
var AllianceWishKinds = []string{"stone", "herb", "aura"}

// AllianceWishBoostReward 是点香助力立即发给助力者的宗门资源，另有少量仙盟贡献由事务层记账。
var AllianceWishBoostReward = Cost{Stone: 20, Rep: 5}

const AllianceWishBoostContribution int64 = 10

// AllianceWishRewards 是许愿者领取的同心祈愿礼。aura 使用宗门声望作为灵气资源。
var AllianceWishRewards = map[string]Cost{
	"stone": {Stone: 100},
	"herb":  {Herb: 60},
	"aura":  {Rep: 30},
}

type AllianceWish struct {
	UserId   int    `json:"user_id"`
	Kind     string `json:"kind"`
	Boosts   int    `json:"boosts"`
	Boosters []int  `json:"boosters,omitempty"`
}

type AllianceWishState struct {
	Day        string         `json:"day"`
	Wishes     []AllianceWish `json:"wishes"`
	clockStale bool
}

// ReadAllianceWish 对旧行、跨日行和损坏行采取空榜策略。未来日期会保留，避免时钟回拨清掉已经写入的状态。
func ReadAllianceWish(data, day string) AllianceWishState {
	empty := AllianceWishState{Day: day, Wishes: []AllianceWish{}}
	var state AllianceWishState
	if data == "" || len(data) > 64*1024 || common.UnmarshalJsonStr(data, &state) != nil ||
		state.Day < day || state.Wishes == nil || len(state.Wishes) > AllianceWishMaxEntries {
		return empty
	}
	if _, err := time.Parse(time.DateOnly, state.Day); err != nil {
		return empty
	}
	seen := make(map[int]bool, len(state.Wishes))
	for i := range state.Wishes {
		wish := &state.Wishes[i]
		if wish.UserId <= 0 || seen[wish.UserId] || !validAllianceWishKind(wish.Kind) ||
			wish.Boosts < 0 || wish.Boosts > AllianceWishMaxBoosters || len(wish.Boosters) != wish.Boosts {
			return empty
		}
		seen[wish.UserId] = true
		boosted := make(map[int]bool, len(wish.Boosters))
		for _, id := range wish.Boosters {
			if id <= 0 || id == wish.UserId || boosted[id] {
				return empty
			}
			boosted[id] = true
		}
	}
	state.clockStale = state.Day > day
	return state
}

func validAllianceWishKind(kind string) bool {
	return slices.Contains(AllianceWishKinds, kind)
}

func AllianceWishReward(kind string) (Cost, bool) {
	reward, ok := AllianceWishRewards[kind]
	return reward, ok
}

func (s AllianceWishState) Find(userId int) *AllianceWish {
	for i := range s.Wishes {
		if s.Wishes[i].UserId == userId {
			return &s.Wishes[i]
		}
	}
	return nil
}

func (s *AllianceWishState) Publish(userId int, kind string) error {
	if s == nil || userId <= 0 || !validAllianceWishKind(kind) || !validGameDay(s.Day) || s.Find(userId) != nil {
		return ErrAction
	}
	if s.clockStale {
		return ErrStaleState
	}
	if len(s.Wishes) >= AllianceWishMaxEntries {
		return ErrUnavailable
	}
	s.Wishes = append(s.Wishes, AllianceWish{UserId: userId, Kind: kind, Boosters: []int{}})
	return nil
}

func (s *AllianceWishState) Boost(targetUserId, boosterUserId int) error {
	if s == nil || targetUserId <= 0 || boosterUserId <= 0 || targetUserId == boosterUserId {
		return ErrAction
	}
	if s.clockStale {
		return ErrStaleState
	}
	wish := s.Find(targetUserId)
	if wish == nil {
		return ErrUnavailable
	}
	if slices.Contains(wish.Boosters, boosterUserId) {
		return ErrUnavailable
	}
	if !validGameDay(s.Day) || wish.Boosts != len(wish.Boosters) || wish.Boosts >= AllianceWishRequired {
		return ErrUnavailable
	}
	wish.Boosters = append(wish.Boosters, boosterUserId)
	wish.Boosts++
	return nil
}

// AllianceWishCard 只展示进度和本人是否已助力，不公开其他助力者的编号。
type AllianceWishCard struct {
	UserId  int    `json:"user_id"`
	Name    string `json:"name,omitempty"`
	Kind    string `json:"kind"`
	Boosts  int    `json:"boosts"`
	Boosted bool   `json:"boosted,omitempty"`
}

type AllianceWishView struct {
	Day        string             `json:"day"`
	Kinds      []string           `json:"kinds"`
	Mine       *AllianceWishCard  `json:"mine,omitempty"`
	Wishes     []AllianceWishCard `json:"wishes"`
	BoostUsed  int                `json:"boost_used"`
	BoostLimit int                `json:"boost_limit"`
	Published  bool               `json:"published"`
	Claimable  bool               `json:"claimable"`
	Claimed    bool               `json:"claimed"`
	Required   int                `json:"required"`
}

// 仙盟页用在籍成员的名字过滤榜单。操作响应直接使用事务快照，客户端复用已有的成员名字。
func (s AllianceWishState) View(userId int, sect *Sect, names map[int]string) AllianceWishView {
	used, boosted := sect.AllianceBoostState(s.Day)
	view := AllianceWishView{
		Day: s.Day, Kinds: slices.Clone(AllianceWishKinds), Wishes: []AllianceWishCard{},
		BoostUsed: used, BoostLimit: AllianceWishBoostLimit, Required: AllianceWishRequired,
		Published: sect != nil && sect.IsFounded() && userId > 0 && validGameDay(s.Day) && sect.AllianceWishDay == s.Day,
	}
	view.Claimed = view.Published && sect.AllianceWishClaimed
	for _, wish := range s.Wishes {
		name, member := names[wish.UserId]
		if names != nil && !member {
			continue
		}
		card := AllianceWishCard{UserId: wish.UserId, Name: name, Kind: wish.Kind, Boosts: wish.Boosts}
		if wish.UserId == userId {
			view.Mine = &card
			reward, ok := AllianceWishReward(wish.Kind)
			view.Claimable = !s.clockStale && view.Published && !view.Claimed && savedGameDay(sect.AllianceBoostDay) <= s.Day && sect.AllianceWishKind == wish.Kind &&
				wish.Boosts == AllianceWishRequired && ok && sect.Res.nonNegative() && reward.cappedByStock(sect.Res) != (Cost{})
			continue
		}
		card.Boosted = slices.Contains(boosted, wish.UserId) || slices.Contains(wish.Boosters, userId)
		view.Wishes = append(view.Wishes, card)
	}
	return view
}

// AdmitAllianceWish 与存档、祈愿榜一起提交。重试先验收据，即使目标已经离盟也不重复发奖。
func (s *Save) AdmitAllianceWish(id, sum string, now int64, day string) error {
	if s == nil || s.Sect == nil || !s.Sect.IsFounded() {
		return ErrUnavailable
	}
	if strings.TrimSpace(id) == "" || sum == "" || !validGameDay(day) {
		return ErrAction
	}
	sect := s.Sect
	last := max(savedGameDay(sect.AllianceWishDay), savedGameDay(sect.AllianceBoostDay))
	if last > day || s.ActivityClockAhead(now) || s.Sect.clockAhead(now) {
		return ErrStaleState
	}
	if prior, ok := sect.AllianceWishRequests[id]; ok && last == day {
		if prior != sum {
			return ErrRequestReused
		}
		return ErrReplayed
	}
	// Admit 会清理其他过期记录，先只读检查通用收据，重放时保留整份存档。
	if prior := s.retainedReceipt(id, now); prior != nil {
		if prior.Sum != sum {
			return ErrRequestReused
		}
		return ErrReplayed
	}
	if time.Unix(now, 0).UTC().Format(time.DateOnly) != day {
		return ErrStaleState
	}
	if err := s.Admit(id, sum, now); err != nil {
		return err
	}
	if last < day || sect.AllianceWishRequests == nil {
		sect.AllianceWishRequests = make(map[string]string)
	}
	sect.AllianceWishRequests[id] = sum
	return nil
}

func (s *Sect) PublishAllianceWish(day, kind string, userId int) error {
	if s == nil || !s.IsFounded() || !validGameDay(day) || userId <= 0 || !validAllianceWishKind(kind) {
		return ErrAction
	}
	if savedGameDay(s.AllianceWishDay) > day || savedGameDay(s.AllianceBoostDay) > day {
		return ErrStaleState
	}
	if s.AllianceWishDay == day {
		return ErrUnavailable
	}
	s.AllianceWishDay, s.AllianceWishKind, s.AllianceWishClaimed = day, kind, false
	return nil
}

func (s *Sect) BoostAllianceWish(day string, targetUserId int) error {
	if s == nil || !s.IsFounded() || !validGameDay(day) || targetUserId <= 0 {
		return ErrAction
	}
	if savedGameDay(s.AllianceBoostDay) > day || savedGameDay(s.AllianceWishDay) > day {
		return ErrStaleState
	}
	if !s.Res.nonNegative() || AllianceWishBoostReward.cappedByStock(s.Res) == (Cost{}) {
		return ErrItemLimit
	}
	if s.AllianceBoostDay != day {
		s.AllianceBoostDay, s.AllianceBoostCount, s.AllianceBoosted = day, 0, nil
	}
	if s.AllianceBoostCount != len(s.AllianceBoosted) || s.AllianceBoostCount >= AllianceWishBoostLimit || slices.Contains(s.AllianceBoosted, targetUserId) {
		return ErrUnavailable
	}
	s.AllianceBoosted = append(s.AllianceBoosted, targetUserId)
	s.AllianceBoostCount++
	return nil
}

func (s *Sect) ClaimAllianceWish(day, kind string) (Cost, error) {
	if s == nil || !s.IsFounded() || !validGameDay(day) || !validAllianceWishKind(kind) {
		return Cost{}, ErrAction
	}
	if savedGameDay(s.AllianceWishDay) > day || savedGameDay(s.AllianceBoostDay) > day {
		return Cost{}, ErrStaleState
	}
	if s.AllianceWishDay != day || s.AllianceWishKind != kind || s.AllianceWishClaimed {
		return Cost{}, ErrUnavailable
	}
	reward, ok := AllianceWishReward(kind)
	if !ok {
		return Cost{}, ErrAction
	}
	if !s.Res.nonNegative() || reward.cappedByStock(s.Res) == (Cost{}) {
		return Cost{}, ErrItemLimit
	}
	s.AllianceWishClaimed = true
	return reward, nil
}

// ApplyAllianceWishBoostReward 与 ApplyAllianceWishReward 只把免费祈愿资源写进宗门存档，不涉及游戏币。
func (s *Sect) ApplyAllianceWishBoostReward() []Ev {
	if s == nil || !s.IsFounded() || !s.Res.nonNegative() {
		return nil
	}
	return s.gain(AllianceWishBoostReward.cappedByStock(s.Res))
}

func (s *Sect) ApplyAllianceWishReward(reward Cost) []Ev {
	if s == nil || !s.IsFounded() || !s.Res.nonNegative() || !reward.nonNegative() {
		return nil
	}
	return s.gain(reward.cappedByStock(s.Res))
}

// AllianceBoostState 返回跨仙盟保留的今日点香次数与目标编号，只读拷贝用于页面投影。
func (s *Sect) AllianceBoostState(day string) (int, []int) {
	if s == nil || day == "" || s.AllianceBoostDay != day {
		return 0, []int{}
	}
	return s.AllianceBoostCount, slices.Clone(s.AllianceBoosted)
}
