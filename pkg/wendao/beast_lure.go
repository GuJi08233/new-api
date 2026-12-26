package wendao

import (
	"bytes"
	"crypto/hmac"
	"encoding/hex"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const beastLureProbeLimit = 3

// 依次是金髓、青木、玄水、赤炎、厚土。沿用五行盘的 []*int 解码，另拒绝 -0。
type BeastLureRecipe []int

func (p *BeastLureRecipe) UnmarshalJSON(data []byte) error {
	recipe, err := decodeElementSequence(data, 4)
	if err != nil || bytes.ContainsRune(data, '-') {
		return ErrStaleState
	}
	*p = recipe
	return nil
}

type BeastLureAction struct {
	RequestID   string          `json:"request_id"`
	ExpectedDay string          `json:"expected_day"`
	Recipe      BeastLureRecipe `json:"recipe"`
}

func (a BeastLureAction) Valid() bool {
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil && ValidStarRequestID(a.RequestID) && validElementSequence(a.Recipe, 4)
}

func (a *BeastLureAction) UnmarshalJSON(data []byte) error {
	type wire BeastLureAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !BeastLureAction(decoded).Valid() ||
		!validRelicFields(gjson.ParseBytes(data), "request_id", "expected_day", "recipe") {
		return ErrStaleState
	}
	*a = BeastLureAction(decoded)
	return nil
}

// 动作只由路由指定，同一食谱的试投和定契不能互相重放。
func (a BeastLureAction) sum(settle bool) (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind   string
		Settle bool
		Body   BeastLureAction
	}{"beast_lure", settle, a})
}

type beastLureKey string

func activeBeastLureKey() beastLureKey {
	if common.CryptoSecret != "" {
		return beastLureKey(common.CryptoSecret)
	}
	return beastLureKey(common.SessionSecret)
}

func (key beastLureKey) mac(userID int, domain, payload string) string {
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:beast-lure:v1:%s:%d:%s", domain, userID, payload))
}

// 旧密钥仅用于验签和还原已开盘的题目。保留 v1 签名格式，不在存档中保存密钥或种子。
func verifiedBeastLureKey(userID int, domain, payload, signature string) beastLureKey {
	active := activeBeastLureKey()
	if active == "" || signature == "" {
		return ""
	}
	if hmac.Equal([]byte(signature), []byte(active.mac(userID, domain, payload))) {
		return active
	}
	var previous []beastLureKey
	raw := os.Getenv("WENDAO_BEAST_LURE_PREVIOUS_KEYS")
	if raw == "" || common.UnmarshalJsonStr(raw, &previous) != nil {
		return ""
	}
	for _, key := range previous {
		if key != "" && hmac.Equal([]byte(signature), []byte(key.mac(userID, domain, payload))) {
			return key
		}
	}
	return ""
}

func dailyBeastLure(userID int, day string) [4]int {
	return activeBeastLureKey().recipe(userID, day)
}

// 每个编号恰有两个可接受的字节值。用 5、4、3、2 混合进制依次无放回取味。
// 不消耗宗门随机数，不在存档或公开视图中放入种子或答案。
func (key beastLureKey) recipe(userID int, day string) [4]int {
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(key.mac(userID, "recipe", fmt.Sprintf("%s:%d", day, block)))
		for _, b := range digest {
			if b >= 240 {
				continue
			}
			rank := int(b) % 120
			pool := [5]int{0, 1, 2, 3, 4}
			var recipe [4]int
			for i := range recipe {
				n := len(pool) - i
				j := rank % n
				recipe[i], pool[j] = pool[j], pool[n-1]
				rank /= n
			}
			return recipe
		}
	}
}

type BeastLureProbe struct {
	Recipe    BeastLureRecipe `json:"recipe"`
	Exact     int             `json:"exact"`
	Misplaced int             `json:"misplaced"`
	Matched   bool            `json:"matched"`
}

func (p BeastLureRecipe) feedback(secret [4]int) BeastLureProbe {
	clue := BeastLureProbe{Recipe: slices.Clone(p)}
	var present [5]bool
	for _, v := range secret {
		present[v] = true
	}
	for i, v := range p {
		if secret[i] == v {
			clue.Exact++
		} else if present[v] {
			clue.Misplaced++
		}
	}
	clue.Matched = clue.Exact == 4
	return clue
}

type BeastLureReward struct {
	Stone int     `json:"stone"`
	Herb  int     `json:"herb"`
	Exp   float64 `json:"exp"`
}

func (p BeastLureProbe) payout() (string, BeastLureReward) {
	switch {
	case p.Exact == 4:
		return "supreme", BeastLureReward{Stone: 36, Herb: 18, Exp: 30}
	case p.Exact >= 2 || (p.Exact == 1 && p.Misplaced >= 2):
		return "refined", BeastLureReward{Stone: 24, Herb: 12, Exp: 20}
	default:
		return "steady", BeastLureReward{Stone: 12, Herb: 6, Exp: 10}
	}
}

// 进度在次日归档到期后仍可独立验签。Previous 串联同日操作，防止删去一次试投。
type BeastLureState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

type BeastLureReport struct {
	Action   BeastLureAction  `json:"action"`
	Previous string           `json:"previous,omitempty"`
	Solves   int              `json:"solves"`
	Reward   *BeastLureReward `json:"reward,omitempty"`
}

func (s BeastLureState) payload() string {
	return fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head)
}

func (r Receipt) beastLurePayload() (string, error) {
	r.BeastLureMAC = ""
	data, err := common.Marshal(r)
	return string(data), err
}

type BeastLureMarks struct {
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
}

func beastLureMarks(solves int) BeastLureMarks {
	m := BeastLureMarks{Solves: solves}
	for i, at := range [...]int{1, 5, 15} {
		m.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return m
}

type BeastLureView struct {
	BeastLureMarks
	Day    string           `json:"day"`
	Done   bool             `json:"done"`
	Full   bool             `json:"full,omitempty"`
	Probes []BeastLureProbe `json:"probes"`
	Tier   string           `json:"tier,omitempty"`
	Reward *BeastLureReward `json:"reward,omitempty"`
}

// 结构体解码会覆盖同名键、忽略未知字段、把显式零值和缺省混为一谈。
// 在其他玩法有机会写回存档之前，检查进度、通用窗口与独立归档的原始结构。
func (sv *Save) validBeastLureEnvelope(data string) bool {
	seen := make(map[string]bool)
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		for _, name := range []string{"beast_lure", "beast_lure_archive", "receipts"} {
			if !strings.EqualFold(key.Str, name) {
				continue
			}
			if seen[name] || key.Str != name {
				valid = false
				return false
			}
			seen[name] = true
			switch name {
			case "beast_lure":
				valid = validRelicFields(value, "day", "solves", "head", "mac") && value.Get("solves").Exists()
			case "beast_lure_archive":
				valid = value.IsArray() && validLureReceipts(value, sv.BeastLureArchive, true)
			case "receipts":
				valid = value.Type == gjson.Null && sv.BeastLure == nil && sv.BeastLureArchive == nil ||
					value.IsArray() && validLureReceipts(value, sv.Receipts, false)
			}
			break
		}
		return valid
	})
	return valid
}

func validLureReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	for i, item := range items {
		r := &list[i]
		if !archive && !r.hasBeastLure() {
			var hidden bool
			item.ForEach(func(k, _ gjson.Result) bool {
				hidden = strings.EqualFold(k.Str, "beast_lure") || strings.EqualFold(k.Str, "beast_lure_events") ||
					strings.EqualFold(k.Str, "beast_lure_mac")
				return !hidden
			})
			if hidden {
				return false
			}
			continue
		}
		report := item.Get("beast_lure")
		if r.BeastLure == nil || !item.Get("at").Exists() ||
			!validRelicFields(item, "id", "sum", "at", "beast_lure", "beast_lure_events", "beast_lure_mac") ||
			!validRelicFields(report, "action", "previous", "solves", "reward") || !report.Get("solves").Exists() ||
			report.Get("previous").Exists() != (r.BeastLure.Previous != "") {
			return false
		}
		if reward := report.Get("reward"); reward.Exists() &&
			(!validRelicFields(reward, "stone", "herb", "exp") || !reward.Get("exp").Exists()) {
			return false
		}
		rawEvents := item.Get("beast_lure_events")
		events := rawEvents.Array()
		if rawEvents.Exists() != (len(r.BeastLureEvents) > 0) || len(events) != len(r.BeastLureEvents) {
			return false
		}
		for j, event := range events {
			ev := r.BeastLureEvents[j]
			if !validRelicFields(event, "k", "s", "n", "exp") || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("exp").Exists() != (ev.Exp != 0) {
				return false
			}
		}
	}
	return true
}

func (r *Receipt) hasBeastLure() bool {
	return r.BeastLure != nil || r.BeastLureMAC != "" || r.BeastLureEvents != nil
}

// 只从签名收据复算反馈和评阶。定契战报不含最终配方或试投明细。
func (v *BeastLureView) advance(r *Receipt, clue BeastLureProbe) bool {
	report := r.BeastLure
	if v.Done || report.Solves != v.Solves {
		return false
	}
	if report.Reward == nil {
		if len(v.Probes) >= beastLureProbeLimit || len(r.BeastLureEvents) != 0 {
			return false
		}
		v.Probes = append(v.Probes, clue)
		return true
	}
	tier, want := clue.payout()
	got := *report.Reward
	if got.Stone != want.Stone || got.Herb != want.Herb || !(got.Exp >= 0 && got.Exp <= want.Exp) {
		return false
	}
	gains := []Ev{{K: "res", S: "stone", N: got.Stone}, {K: "res", S: "herb", N: got.Herb}}
	if got.Exp > 0 {
		gains = append(gains, Ev{K: "hero_exp", N: int(got.Exp), Exp: got.Exp})
	}
	events := r.BeastLureEvents
	n := len(events) - len(gains)
	if n < 0 || !slices.Equal(events[n:], gains) || !validHeroSettlement(events[:n]) {
		return false
	}
	v.Done, v.Tier, v.Reward = true, tier, &got
	v.Probes = []BeastLureProbe{}
	v.BeastLureMarks = beastLureMarks(v.Solves + 1)
	return true
}

func (sv *Save) beastLureDay(userID int, now int64) string {
	if sv == nil || sv.Hero == nil || sv.Sect == nil ||
		activeBeastLureKey() == "" {
		return ""
	}
	last := ""
	if s := sv.BeastLure; s != nil {
		if s.Day == "" || s.Head == "" || s.Solves < 0 || verifiedBeastLureKey(userID, "progress", s.payload(), s.MAC) == "" {
			return ""
		}
		last = s.Day
	}
	return sv.elementBoardDay(userID, now, last)
}

// 图鉴只取永久进度，不生成食谱，也不携带当日操作或战报。
func (sv *Save) BeastLureMarks(userID int, now int64) *BeastLureMarks {
	if sv == nil || sv.BeastLure == nil || sv.beastLureDay(userID, now) == "" {
		return nil
	}
	m := beastLureMarks(sv.BeastLure.Solves)
	return &m
}

func (sv *Save) BeastLureViewForDay(userID int, now int64, gameDay string) *BeastLureView {
	return sv.checkedBeastLure(userID, now, gameDay, "").view
}

// 私有盘面只在存档锁内用于续投，两个公开视图均不携带答案。
type beastLureRound struct {
	view, replay *BeastLureView
	secret       [4]int
}

// 先按写入顺序验证归档和通用窗口，再允许过期清理。重放只截取原操作当时的
// 公开视图，不能带出后续试投、定契结果或新一天的进度。
func (sv *Save) checkedBeastLure(userID int, now int64, gameDay, replayID string) beastLureRound {
	day := sv.beastLureDay(userID, now)
	week, _ := WeekOf(gameDay)
	if day == "" || week == "" || sv.Hero.Day > gameDay || sv.dailyAheadOf(gameDay) {
		return beastLureRound{}
	}
	res, h := sv.Sect.Res, sv.Hero
	// 定契的 sync 会切换周天试炼与星渊塔，不能回拨已记录的游戏中心周。
	if h.Tower.aheadOf(week) || (h.Weekly != nil && h.Weekly.Week > week) {
		return beastLureRound{}
	}
	if res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || h.Realm < 0 || h.Realm > MaxRealm ||
		h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return beastLureRound{}
	}
	// 同一编号不能同时出现在本玩法与其他玩法的任一窗口。
	ids := make(map[string]bool)
	for i := range sv.Receipts {
		if r := &sv.Receipts[i]; !r.hasBeastLure() {
			ids[r.Id] = true
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.BeastLureArchive {
			continue
		}
		for i := range *archive {
			r := &(*archive)[i]
			if r.hasBeastLure() {
				return beastLureRound{}
			}
			ids[r.Id] = true
		}
	}
	state := sv.BeastLure
	var v, replay *BeastLureView
	var secret [4]int
	var head string
	var at int64
	for index, list := range [][]Receipt{sv.BeastLureArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			if index == 1 && !r.hasBeastLure() {
				continue
			}
			report := r.BeastLure
			if state == nil || report == nil || ids[r.Id] || r.At < at || r.At < sv.Sect.Created || r.At > now {
				return beastLureRound{}
			}
			ids[r.Id] = true
			a := report.Action
			if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay > state.Day ||
				a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) || report.Solves < 0 {
				return beastLureRound{}
			}
			sum, err := a.sum(report.Reward != nil)
			if err != nil || sum != r.Sum {
				return beastLureRound{}
			}
			payload, err := r.beastLurePayload()
			if err != nil {
				return beastLureRound{}
			}
			key := verifiedBeastLureKey(userID, "receipt", payload, r.BeastLureMAC)
			if key == "" {
				return beastLureRound{}
			}
			if v == nil || v.Day != a.ExpectedDay {
				if v != nil && v.Solves != report.Solves {
					return beastLureRound{}
				}
				v = &BeastLureView{Day: a.ExpectedDay, BeastLureMarks: beastLureMarks(report.Solves)}
				// 首张收据的签名密钥固定当天食谱，后续收据可以使用新密钥。
				secret = key.recipe(userID, v.Day)
				head = ""
			}
			if report.Previous != head || !v.advance(r, a.Recipe.feedback(secret)) {
				return beastLureRound{}
			}
			head, at = r.BeastLureMAC, r.At
			if r.Id == replayID && r.At/86400 >= now/86400-1 {
				snapshot := *v
				snapshot.Probes = slices.Clip(v.Probes)
				replay = &snapshot
			}
		}
	}
	solves := 0
	if state != nil {
		solves = state.Solves
		yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
		if v == nil {
			if state.Day >= yesterday {
				return beastLureRound{}
			}
		} else if v.Day != state.Day || v.Solves != solves || head != state.Head {
			return beastLureRound{}
		}
	}
	if v == nil || v.Day != day {
		secret = [4]int{}
		v = &BeastLureView{Day: day, BeastLureMarks: beastLureMarks(solves), Probes: []BeastLureProbe{}}
	}
	_, top := (BeastLureProbe{Exact: 4}).payout()
	v.Full = !v.Done && (stockGain(res.Stone, top.Stone) < top.Stone || stockGain(res.Herb, top.Herb) < top.Herb)
	return beastLureRound{view: v, replay: replay, secret: secret}
}

// ApplyBeastLure 在存档锁内执行。试投不推进闭关或日常，不发放任何奖励。
func (sv *Save) ApplyBeastLure(a BeastLureAction, settle bool, userID int, now int64, gameDay string) (*BeastLureView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	round := sv.checkedBeastLure(userID, now, gameDay, a.RequestID)
	v, replay := round.view, round.replay
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum(settle)
	if err != nil {
		return nil, nil, err
	}
	if replay != nil {
		r := sv.Receipt(a.RequestID)
		if r == nil {
			r = sv.archivedReceipt(a.RequestID)
		}
		if r == nil || r.BeastLure == nil || r.Sum != sum || replay.Day != a.ExpectedDay ||
			replay.Done != settle || !slices.Equal(r.BeastLure.Action.Recipe, a.Recipe) {
			return nil, nil, ErrRequestReused
		}
		return replay, slices.Clone(r.BeastLureEvents), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done || (!settle && len(v.Probes) >= beastLureProbeLimit) {
		return nil, nil, ErrStaleState
	}
	// 两个入口一律预留上等容量，在计分、清理窗口或占用编号之前拒绝。
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	if err := sv.pruneAndCheckReceipt(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			err = ErrRequestReused
		}
		return nil, nil, err
	}
	a.Recipe = slices.Clone(a.Recipe)
	report := &BeastLureReport{Action: a, Solves: v.Solves}
	if state := sv.BeastLure; state != nil && state.Day == v.Day {
		report.Previous = state.Head
	} else {
		round.secret = dailyBeastLure(userID, v.Day)
	}
	clue := a.Recipe.feedback(round.secret)
	var events []Ev
	if settle {
		events, err = sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
		if err != nil {
			return nil, nil, err
		}
		_, reward := clue.payout()
		reward.Exp = min(reward.Exp, sv.Hero.expCapacity())
		events = append(events, sv.Hero.addExp(reward.Exp)...)
		events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Herb: reward.Herb})...)
		if reward.Exp > 0 {
			events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
		report.Reward = &reward
	}
	r := Receipt{Id: a.RequestID, At: now, Sum: sum, BeastLure: report, BeastLureEvents: slices.Clone(events)}
	payload, err := r.beastLurePayload()
	if err != nil {
		return nil, nil, err
	}
	key := activeBeastLureKey()
	r.BeastLureMAC = key.mac(userID, "receipt", payload)
	if !v.advance(&r, clue) {
		return nil, nil, ErrStaleState
	}
	state := &BeastLureState{Day: v.Day, Solves: v.Solves, Head: r.BeastLureMAC}
	state.MAC = key.mac(userID, "progress", state.payload())
	sv.BeastLure = state
	sv.recordReceipt(r)
	return v, events, nil
}
