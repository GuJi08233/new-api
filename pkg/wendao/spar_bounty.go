package wendao

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// 三种应手按强攻、守御、破招排列，后一招克制前一招。
const (
	SparBountyStrong = 0
	SparBountyGuard  = 1
	SparBountyBreak  = 2
)

var (
	sparBountyStyles  = [...]string{"sword", "thunder", "pill", "talisman", "wind"}
	sparBountyFriends = [...]string{"sword_friend", "thunder_friend", "pill_friend", "talisman_friend", "wind_friend"}
	sparBountyOmens   = [...]string{"ember", "jade", "star"}
)

// SparBountyMilestones 只标识累计全胜进度，不额外发奖。
var SparBountyMilestones = [...]int{3, 10, 25}

const (
	sparBountyResultGrand         = "grand"
	sparBountyResultSmall         = "small"
	sparBountyResultParticipation = "participation"
)

type sparBountyChallenge struct {
	Day   string
	Moves [3]int `json:"-"`
}

// SparBountyRound 只在结算后生成。
type SparBountyRound struct {
	PlayerMove int    `json:"player_move"`
	FriendMove int    `json:"friend_move"`
	Result     string `json:"result"`
}

// SparBountyResult 记录三回合和实收，跨日重放也不按当前库存或境界重算。
type SparBountyResult struct {
	Day         string            `json:"day"`
	Wins        int               `json:"wins"`
	Outcome     string            `json:"outcome"`
	Moves       []int             `json:"moves"`
	FriendMoves []int             `json:"friend_moves"`
	Rounds      []SparBountyRound `json:"rounds"`
	Reward      Cost              `json:"reward"`
	Exp         float64           `json:"exp"`
}

// SparBountyView 供主角、世界及心跳共用。未完成时仅展示征兆，不附战报。
type SparBountyView struct {
	Day        string            `json:"day"`
	FriendID   string            `json:"friend_id"`
	Portrait   string            `json:"portrait"`
	Style      string            `json:"style"`
	Omens      []string          `json:"omens"`
	Claimed    bool              `json:"claimed"`
	SparWins   int               `json:"wins"`
	Milestones []int             `json:"milestones"`
	Result     *SparBountyResult `json:"result,omitempty"`
}

func sparBountyDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

// 预览只生成起手，读取任意次数都不消耗宗门随机数。
func sparBountyOpenings(userID int, day string) [3]int {
	seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:spar-bounty:%d:%s", userID, day)))
	var openings [3]int
	for i := range openings {
		openings[i] = int(binary.LittleEndian.Uint32(seed[i*4:]) % 3)
	}
	return openings
}

// 只在结算时生成真招。服务端按用户和 UTC 日固定变招，不受提交时间或请求编号影响。
func sparBountyChallengeFor(userID int, now int64) sparBountyChallenge {
	day := sparBountyDay(now)
	challenge := sparBountyChallenge{Day: day, Moves: sparBountyOpenings(userID, day)}
	feints := common.GenerateHMAC(fmt.Sprintf("wendao:spar-bounty:%d:%s", userID, day))
	for i, opening := range challenge.Moves {
		// 每回合独立取一位十六进制字符，12 种顺势，另外两招各占 2 种。
		switch feints[i] {
		case '0', '1':
			challenge.Moves[i] = (opening + 1) % 3
		case '2', '3':
			challenge.Moves[i] = (opening + 2) % 3
		}
	}
	return challenge
}

func validSparBountyMoves(moves []int) bool {
	if len(moves) != 3 {
		return false
	}
	for _, move := range moves {
		if move < SparBountyStrong || move > SparBountyBreak {
			return false
		}
	}
	return true
}

func sparBountyRound(player, friend int) SparBountyRound {
	round := SparBountyRound{PlayerMove: player, FriendMove: friend}
	switch (player - friend + 3) % 3 {
	case 0:
		round.Result = "draw"
	case 1:
		round.Result = "win"
	case 2:
		round.Result = "loss"
	}
	return round
}

func sparBountyOutcome(wins int) string {
	switch wins {
	case 3:
		return sparBountyResultGrand
	case 2:
		return sparBountyResultSmall
	default:
		return sparBountyResultParticipation
	}
}

func sparBountyReward(outcome string) (Cost, float64) {
	switch outcome {
	case sparBountyResultGrand:
		return Cost{Stone: 80, Herb: 30}, 120
	case sparBountyResultSmall:
		return Cost{Stone: 50, Herb: 20}, 70
	default:
		return Cost{Stone: 15, Herb: 8}, 25
	}
}

// 心跳、储物处和主角的结算时间分别推进，同日回拨也不能开局。
func (sv *Save) sparBountyClockAhead(now int64) bool {
	// 预览和写入必须使用相同门槛，损坏的修为不能消耗本日挑战。
	return sv.ActivityClockAhead(now) || !sv.Hero.validCultivation()
}

func (sv *Save) SparBountyView(userID int, now int64) *SparBountyView {
	if sv == nil || sv.Sect == nil || sv.Hero == nil || sv.sparBountyClockAhead(now) {
		return nil
	}
	return sv.Hero.SparBountyView(userID, now)
}

// 仅当今天已盖章且战报完整时揭晓。只读预览不写存档。
func (h *Hero) SparBountyView(userID int, now int64) *SparBountyView {
	if !h.validCultivation() || userID <= 0 || h.Last > now {
		return nil
	}
	day := sparBountyDay(now)
	if h.SparBountyDay > day || (h.SparBountyResult != nil && h.SparBountyResult.Day > day) {
		return nil
	}
	const n = len(sparBountyStyles)
	style := mod(int(now/86400%int64(n))+userID%n, n)
	view := &SparBountyView{
		Day:        day,
		FriendID:   sparBountyFriends[style],
		Portrait:   sparBountyStyles[style],
		Style:      sparBountyStyles[style],
		Omens:      make([]string, 3),
		SparWins:   max(h.SparWins, 0),
		Milestones: sparBountyCompletedMilestones(h.SparWins),
	}
	for i, opening := range sparBountyOpenings(userID, day) {
		view.Omens[i] = sparBountyOmens[opening]
	}
	if h.SparBountyDay != day {
		return view
	}
	if !h.SparBountyClaimed || !h.SparBountyResult.ValidForDay(day) {
		return nil
	}
	view.Claimed = true
	result := *h.SparBountyResult
	result.Moves = slices.Clone(result.Moves)
	result.FriendMoves = slices.Clone(result.FriendMoves)
	result.Rounds = slices.Clone(result.Rounds)
	view.Result = &result
	return view
}

func sparBountyCompletedMilestones(wins int) []int {
	completed := make([]int, 0, len(SparBountyMilestones))
	for _, milestone := range SparBountyMilestones {
		if wins >= milestone {
			completed = append(completed, milestone)
		}
	}
	return completed
}

// ValidForDay 校验已落盘的战报，损坏的结果不能用于揭晓或重放。
func (result *SparBountyResult) ValidForDay(day string) bool {
	if result == nil || result.Day != day || len(result.Rounds) != 3 ||
		!validSparBountyMoves(result.Moves) || !validSparBountyMoves(result.FriendMoves) {
		return false
	}
	wins := 0
	for i, round := range result.Rounds {
		if round != sparBountyRound(result.Moves[i], result.FriendMoves[i]) {
			return false
		}
		if round.Result == "win" {
			wins++
		}
	}
	reward, exp := sparBountyReward(sparBountyOutcome(wins))
	return result.Wins == wins && result.Outcome == sparBountyOutcome(wins) &&
		result.Reward.nonNegative() && result.Reward.Stone <= reward.Stone && result.Reward.Herb <= reward.Herb && result.Reward.Rep == 0 && result.Reward.Ore == 0 &&
		result.Exp >= 0 && result.Exp <= exp
}

// HeroApply 已在闭关、切日之前校验三招与当日资格。
func (h *Hero) applySparBounty(s *Sect, moves []int, challenge sparBountyChallenge) []Ev {
	result := &SparBountyResult{
		Day:         challenge.Day,
		Moves:       slices.Clone(moves),
		FriendMoves: slices.Clone(challenge.Moves[:]),
		Rounds:      make([]SparBountyRound, 3),
	}
	for i, move := range moves {
		result.Rounds[i] = sparBountyRound(move, challenge.Moves[i])
		if result.Rounds[i].Result == "win" {
			result.Wins++
		}
	}
	result.Outcome = sparBountyOutcome(result.Wins)
	reward, exp := sparBountyReward(result.Outcome)
	result.Reward = reward.cappedByStock(s.Res)
	if h.validCultivation() {
		result.Exp = min(exp, h.expCapacity())
	}

	// 即使满仓且修为圆满，仍保存本次战报和全胜进度。
	h.SparBountyDay, h.SparBountyClaimed = challenge.Day, true
	h.SparBountyResult = result
	if result.Wins == 3 {
		h.SparWins += stockGain(h.SparWins, 1)
	}
	evs := s.gain(result.Reward)
	if result.Exp > 0 {
		evs = append(evs, Ev{K: "hero_exp", N: int(result.Exp), Exp: result.Exp})
	}
	evs = append(evs, h.addExp(result.Exp)...)
	return append(evs, Ev{K: "hero_spar_bounty", S: result.Outcome, N: result.Wins,
		Stone: result.Reward.Stone, Herb: result.Reward.Herb, Exp: result.Exp})
}
