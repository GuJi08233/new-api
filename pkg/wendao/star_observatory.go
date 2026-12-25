package wendao

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const starProbeLimit = 4

type StarObservatoryAttempt struct {
	Cell        int  `json:"cell"`
	Hit         bool `json:"hit"`
	NearestDist int  `json:"nearest_dist,omitempty"`
	// 未命中时，同行或同列尚未发现的主星总数。保留零提示。
	LineHint int `json:"line_hint"`
}

type starRecord struct {
	StarObservatoryAttempt
	RequestID string `json:"request_id"`
}

type StarObservatoryReward struct {
	Stone  int     `json:"stone"`
	Exp    float64 `json:"exp"`
	Capped bool    `json:"capped,omitempty"`
}

// 仅首次落子时固定种子。存档与每步收据都不存答案、命中总数或可独立翻转的结案标志。
type StarObservatoryState struct {
	Day      string                 `json:"day"`
	Seed     uint64                 `json:"seed"`
	Attempts []starRecord           `json:"attempts"`
	Reward   *StarObservatoryReward `json:"reward,omitempty"`
	Solves   int                    `json:"solves"`
}

// 合法的第零格、落空、零提示及零修为必须是显式记录。缺字段时保留日键并
// 封住损坏的盘面，避免其他操作写回存档时将缺失字段补成可揭晓的零值。
func (s *StarObservatoryState) UnmarshalJSON(data []byte) error {
	var stored struct {
		Day      string `json:"day"`
		Seed     uint64 `json:"seed"`
		Solves   *int   `json:"solves"`
		Attempts []struct {
			Cell        *int   `json:"cell"`
			Hit         *bool  `json:"hit"`
			NearestDist *int   `json:"nearest_dist"`
			LineHint    *int   `json:"line_hint"`
			RequestID   string `json:"request_id"`
		} `json:"attempts"`
		Reward *struct {
			Stone  int      `json:"stone"`
			Exp    *float64 `json:"exp"`
			Capped bool     `json:"capped"`
		} `json:"reward"`
	}
	if err := common.Unmarshal(data, &stored); err != nil {
		return ErrStaleState
	}
	*s = StarObservatoryState{Day: stored.Day}
	if stored.Solves == nil || len(stored.Attempts) == 0 || len(stored.Attempts) > starProbeLimit {
		return nil
	}
	s.Solves = *stored.Solves
	s.Attempts = make([]starRecord, len(stored.Attempts))
	for i, a := range stored.Attempts {
		if a.Cell == nil || a.Hit == nil || a.LineHint == nil || *a.Hit != (a.NearestDist == nil) {
			return nil
		}
		clue := StarObservatoryAttempt{Cell: *a.Cell, Hit: *a.Hit, LineHint: *a.LineHint}
		if !clue.Hit {
			clue.NearestDist = *a.NearestDist
		}
		s.Attempts[i] = starRecord{clue, a.RequestID}
	}
	if reward := stored.Reward; reward != nil {
		if reward.Exp == nil {
			return nil
		}
		s.Reward = &StarObservatoryReward{Stone: reward.Stone, Exp: *reward.Exp, Capped: reward.Capped}
	}
	s.Seed = stored.Seed
	return nil
}

type StarObservatoryResult struct {
	Day       string                   `json:"day"`
	RowCounts [3]int                   `json:"row_counts"`
	ColCounts [3]int                   `json:"col_counts"`
	Attempts  []StarObservatoryAttempt `json:"attempts"`
	Hits      int                      `json:"hits"`
	Done      bool                     `json:"done"`
	Stars     *[3]int                  `json:"stars,omitempty"`
	Reward    *StarObservatoryReward   `json:"reward,omitempty"`
}

type StarObservatoryView struct {
	StarObservatoryResult
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [4]ArrayMilestone `json:"milestones"`
}

func starObservatorySeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:star-observatory:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

// 只取初始行列计数不能唯一确定任何主星的 42 种布局。六种列排列各有七种走法：
// 保持原状，或将其中一行的星移至下一行所用的列（另有三种转置）。
func starLayout(seed uint64) [3]int {
	cols := [3]int{0, 1, 2}
	for i := 2; i > 0; i-- {
		n := uint64(i + 1)
		j := seed % n
		cols[i], cols[j] = cols[j], cols[i]
		seed /= n
	}
	mode := int(seed % 7)
	if mode < 6 {
		row := mode % 3
		cols[row] = cols[(row+1)%3]
	}
	var stars [3]int
	for row, col := range cols {
		if mode >= 3 && mode < 6 {
			stars[row] = col*3 + row
		} else {
			stars[row] = row*3 + col
		}
	}
	slices.Sort(stars[:])
	return stars
}

func senseStar(stars [3]int, found [9]bool, cell int) StarObservatoryAttempt {
	a := StarObservatoryAttempt{Cell: cell, NearestDist: 4}
	for _, star := range stars {
		if star == cell {
			return StarObservatoryAttempt{Cell: cell, Hit: true}
		}
		if found[star] {
			continue
		}
		dr, dc := star/3-cell/3, star%3-cell%3
		a.NearestDist = min(a.NearestDist, max(dr, -dr)+max(dc, -dc))
		if dr == 0 || dc == 0 {
			a.LineHint++
		}
	}
	return a
}

func starPayout(hits int) StarObservatoryReward {
	return StarObservatoryReward{
		Stone: [...]int{20, 32, 48, 68}[hits],
		Exp:   [...]float64{10, 20, 30, 50}[hits],
	}
}

func ValidStarRequestID(id string) bool {
	return id != "" && len(id) <= RequestIdMaxLen && utf8.ValidString(id) &&
		strings.TrimSpace(id) == id && !strings.ContainsRune(id, utf8.RuneError) &&
		strings.IndexFunc(id, unicode.IsControl) < 0
}

// 从最初的盘面依次复算，旧提示永远按落子时剩余的主星计算。只有终局证据和实收
// 同时成立才构造 stars。读取不会补全坏档，也不会把坏档当作一次新机会。
func (s *StarObservatoryState) result() *StarObservatoryResult {
	if s == nil || s.Seed == 0 || s.Solves < 0 || len(s.Attempts) > starProbeLimit {
		return nil
	}
	stars := starLayout(s.Seed)
	r := &StarObservatoryResult{Day: s.Day, Attempts: make([]StarObservatoryAttempt, len(s.Attempts))}
	for _, star := range stars {
		r.RowCounts[star/3]++
		r.ColCounts[star%3]++
	}
	var seen [9]bool
	for i, record := range s.Attempts {
		cell := record.Cell
		if r.Hits == 3 || cell < 0 || cell >= len(seen) || seen[cell] || !ValidStarRequestID(record.RequestID) ||
			record.StarObservatoryAttempt != senseStar(stars, seen, cell) {
			return nil
		}
		for _, prev := range s.Attempts[:i] {
			if prev.RequestID == record.RequestID {
				return nil
			}
		}
		seen[cell] = true
		r.Attempts[i] = record.StarObservatoryAttempt
		if record.Hit {
			r.Hits++
		}
	}
	r.Done = r.Hits == 3 || len(r.Attempts) == starProbeLimit
	if r.Done != (s.Reward != nil) || (r.Hits == 3 && s.Solves == 0) {
		return nil
	}
	if r.Done {
		want, got := starPayout(r.Hits), *s.Reward
		if got.Stone < 1 || got.Stone > want.Stone || !(got.Exp >= 0 && got.Exp <= want.Exp) ||
			got.Capped != (got.Stone < want.Stone || got.Exp < want.Exp) {
			return nil
		}
		r.Stars, r.Reward = &stars, &got
	}
	return r
}

// 首次查看只生成临时盘面。通过校验的第一次感应才会把它写入主角存档。
func (sv *Save) starObservatoryRound(userID int, now int64) (*StarObservatoryState, *StarObservatoryResult) {
	if sv == nil || sv.Hero == nil {
		return nil, nil
	}
	s := sv.Hero.StarObservatory
	var last string
	var solves int
	if s != nil {
		if s.Day == "" {
			return nil, nil
		}
		last, solves = s.Day, max(0, s.Solves)
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil, nil
	}
	if day != last {
		s = &StarObservatoryState{Day: day, Seed: starObservatorySeed(userID, day), Solves: solves}
	} else if len(s.Attempts) == 0 || len(s.Attempts) > starProbeLimit {
		return nil, nil
	}
	result := s.result()
	if result == nil {
		return nil, nil
	}
	// 每步快照必须是当前历史的真实前缀。仅比较长度会接受换格、调包和伪造的终局。
	var confirmed [starProbeLimit]bool
	var hits [starProbeLimit]int
	for i, a := range result.Attempts {
		if i > 0 {
			hits[i] = hits[i-1]
		}
		if a.Hit {
			hits[i]++
		}
	}
	for _, list := range [][]Receipt{sv.Receipts, sv.StarObservatoryArchive} {
		for i := range list {
			rec := &list[i]
			board := rec.StarObservatory
			today := rec.At/86400 == now/86400
			if board == nil {
				if today && len(rec.StarObservatoryEvents) > 0 {
					return nil, nil
				}
				continue
			}
			if !today && board.Day != day {
				continue
			}
			n := len(board.Attempts)
			if !today || rec.At > now || board.Day != day || board.Seed != s.Seed ||
				n == 0 || n > len(s.Attempts) || confirmed[n-1] ||
				board.Attempts[n-1].RequestID != rec.Id || !slices.Equal(board.Attempts, s.Attempts[:n]) {
				return nil, nil
			}
			solves := board.Solves
			if solves < 0 {
				return nil, nil
			}
			if n < len(s.Attempts) && result.Hits == 3 {
				solves += stockGain(solves, 1)
			}
			if solves != s.Solves || (board.Reward != nil) != (n == len(s.Attempts) && result.Done) ||
				(board.Reward != nil && *board.Reward != *s.Reward) ||
				!validStarEvents(rec.StarObservatoryEvents, hits[n-1], board.Reward) {
				return nil, nil
			}
			confirmed[n-1] = true
		}
	}
	if slices.Contains(confirmed[:len(s.Attempts)], false) {
		return nil, nil
	}
	return s, result
}

func (sv *Save) StarObservatoryView(userID int, now int64) *StarObservatoryView {
	s, result := sv.starObservatoryRound(userID, now)
	if result == nil {
		return nil
	}
	v := &StarObservatoryView{StarObservatoryResult: *result, Solves: s.Solves}
	v.Full = !v.Done && stockGain(sv.Sect.Res.Stone, 1) == 0
	for i, at := range [...]int{1, 3, 7, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: s.Solves >= at}
	}
	return v
}

type starObservation struct {
	round   *StarObservatoryState
	attempt StarObservatoryAttempt
	hits    int
}

// 统一格号后沿用 wendaoRequestSum 的 kind/body 格式，两种写法可互相重试。
func (a HeroAction) starObservationSum() (string, error) {
	if a.Cell == nil || *a.Cell < 0 || *a.Cell >= 9 || !ValidStarRequestID(a.RequestId) {
		return "", ErrAction
	}
	type probe struct {
		ExpectedDay string `json:"expected_day"`
		Cell        int    `json:"cell"`
	}
	return RequestSum(struct {
		Kind string `json:"kind"`
		Body probe  `json:"body"`
	}{"star_observatory", probe{a.ExpectedDay, *a.Cell}})
}

// AdmitStarObservation 在切日前判重，跨日重试只读取原收据。
func (sv *Save) AdmitStarObservation(a HeroAction, now int64) error {
	sum, err := a.starObservationSum()
	if err != nil {
		return err
	}
	return sv.Admit(a.RequestId, sum, now)
}

func (sv *Save) checkStarObservatory(a HeroAction, now int64, day string) (*starObservation, error) {
	if a.UserID <= 0 || !ValidStarRequestID(a.RequestId) || a.ExpectedDay == "" ||
		a.Cell == nil || *a.Cell < 0 || *a.Cell >= 9 {
		return nil, ErrAction
	}
	round, v := sv.starObservatoryRound(a.UserID, now)
	if v == nil || round.Day != a.ExpectedDay || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	for _, prev := range round.Attempts {
		if prev.RequestID != a.RequestId {
			continue
		}
		if prev.Cell != *a.Cell {
			return nil, ErrRequestReused
		}
		return nil, ErrReplayed
	}
	if v.Done {
		return nil, ErrStaleState
	}
	if sv.Hero.Battle != nil {
		return nil, ErrUnavailable
	}
	// 每档至少入账一枚灵石。先统一查仓，再感应，不能借满仓错误试出第三颗星。
	if stockGain(sv.Sect.Res.Stone, 1) == 0 {
		return nil, ErrItemLimit
	}
	var seen [9]bool
	for _, prev := range v.Attempts {
		seen[prev.Cell] = true
	}
	if seen[*a.Cell] {
		return nil, ErrStaleState
	}
	turn := &starObservation{round: round, hits: v.Hits}
	turn.attempt = senseStar(starLayout(round.Seed), seen, *a.Cell)
	if turn.attempt.Hit {
		turn.hits++
	}
	return turn, nil
}

func (sv *Save) applyStarObservatory(a HeroAction, turn *starObservation, settlement []Ev, now int64) ([]Ev, error) {
	h, sect := sv.Hero, sv.Sect
	if stockGain(sect.Res.Stone, 1) == 0 {
		return nil, ErrItemLimit
	}
	// 直接调用 HeroApply 时也必须有逐步收据，不能占用同秒其他动作的编号。
	sum, err := a.starObservationSum()
	if err != nil {
		return nil, err
	}
	receipt := sv.Receipt(a.RequestId)
	if receipt == nil || receipt.At != now || receipt.Sum != sum || receipt.StarObservatory != nil {
		if err := sv.Admit(a.RequestId, sum, now); err != nil {
			return nil, err
		}
		receipt = sv.Receipt(a.RequestId)
	}
	s := turn.round
	h.StarObservatory = s
	s.Attempts = append(s.Attempts, starRecord{turn.attempt, a.RequestId})
	var events []Ev
	if turn.hits == 3 || len(s.Attempts) == starProbeLimit {
		if turn.hits == 3 {
			s.Solves += stockGain(s.Solves, 1)
		}
		want := starPayout(turn.hits)
		reward := StarObservatoryReward{Stone: stockGain(sect.Res.Stone, want.Stone), Exp: min(want.Exp, h.expCapacity())}
		reward.Capped = reward != want
		s.Reward = &reward
		events = h.addExp(reward.Exp)
		events = append(events, sect.gain(Cost{Stone: reward.Stone})...)
		if reward.Exp > 0 {
			events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
	}
	events = append(events, Ev{K: "hero_star_observatory", N: turn.hits})
	snapshot := *s
	snapshot.Attempts = slices.Clone(s.Attempts)
	if s.Reward != nil {
		reward := *s.Reward
		snapshot.Reward = &reward
	}
	receipt.StarObservatory = &snapshot
	receipt.StarObservatoryEvents = append(slices.Clone(settlement), events...)
	return events, nil
}

// Admit 匹配摘要之后才读收据。主角视图始终是当前盘，结果只展示该步当时可见的内容。
func (sv *Save) StarObservatoryReceipt(a HeroAction, now int64) (*StarObservatoryResult, []Ev) {
	rec := sv.Receipt(a.RequestId)
	if rec == nil {
		rec = sv.archivedReceipt(a.RequestId)
	}
	_, view := sv.starObservatoryRound(a.UserID, now)
	if view == nil || rec == nil || rec.At > now || time.Unix(rec.At, 0).UTC().Format(time.DateOnly) != a.ExpectedDay ||
		rec.StarObservatory == nil || sv.Hero.StarObservatory == nil {
		return nil, nil
	}
	s, current := rec.StarObservatory, sv.Hero.StarObservatory
	n := len(s.Attempts)
	if s.Day != a.ExpectedDay || current.Day < s.Day || n == 0 || a.Cell == nil ||
		s.Attempts[n-1].RequestID != a.RequestId || s.Attempts[n-1].Cell != *a.Cell {
		return nil, nil
	}
	r := s.result()
	if r == nil {
		return nil, nil
	}
	if current.Day == s.Day && (s.Seed != current.Seed || n > len(current.Attempts) ||
		!slices.Equal(s.Attempts, current.Attempts[:n]) ||
		(r.Done && (current.Reward == nil || *current.Reward != *r.Reward))) {
		return nil, nil
	}
	if !validStarEvents(rec.StarObservatoryEvents, r.Hits, r.Reward) {
		return nil, nil
	}
	return r, rec.StarObservatoryEvents
}

// 领奖与回放共用同一事件契约。只接受结算前的闭关、孵化以及当步的实收和命中数。
func validStarEvents(events []Ev, hits int, reward *StarObservatoryReward) bool {
	var expected [3]Ev
	gains := expected[:0]
	if reward != nil {
		gains = append(gains, Ev{K: "res", S: "stone", N: reward.Stone})
		if reward.Exp > 0 {
			gains = append(gains, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
	}
	gains = append(gains, Ev{K: "hero_star_observatory", N: hits})
	offset := len(events) - len(gains)
	return offset >= 0 && slices.Equal(events[offset:], gains) && validHeroSettlement(events[:offset])
}
