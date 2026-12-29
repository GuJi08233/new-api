/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

// 八卦轮转、晨钟、剑意辨势和四宫道阵共用道印、实收和两日收据链。字段顺序也是已有签名的一部分。
const (
	sectSealTopStone = 36
	sectSealTopRep   = 12
	sectSealTopExp   = 30
)

type sectSealReward struct {
	Stone int     `json:"stone"`
	Rep   int     `json:"rep"`
	Exp   float64 `json:"exp"`
}

type sectSealState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

func (s sectSealState) payload() string { return fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head) }

type sectSealReport[A, B any] struct {
	Action   A              `json:"action"`
	Initial  B              `json:"initial"`
	Solves   int            `json:"solves"`
	Previous string         `json:"previous,omitempty"`
	Reward   sectSealReward `json:"reward"`
	Events   []Ev           `json:"events,omitempty"`
	MAC      string         `json:"mac"`
}

func (r *Receipt) sectSealDigest() (string, error) {
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), nil
}

type sectSealLedger[A any, B [3]int | [5]int | [9]int | [16]int | FourPalaceGrid] struct {
	save         *Save
	name         string
	state        *sectSealState
	archive      *[]Receipt
	report       func(*Receipt) *sectSealReport[A, B]
	validReceipt func(Receipt) bool
	payload      func(Receipt) (string, error)
}

// 每种每日玩法都有同名的收据和 _archive。启动时按 JSON 标签收集实际字段，
// 包括旧档中拆开的主角、宗门进度和收据的 _events、_mac 等附属字段。
var dailySealFields = func() map[string]string {
	fields := make(map[string]string)
	save := reflect.TypeFor[Save]()
	for i := range save.NumField() {
		key, _, _ := strings.Cut(save.Field(i).Tag.Get("json"), ",")
		if name, ok := strings.CutSuffix(key, "_archive"); ok {
			fields[key] = name
			fields[name] = name
		}
	}
	for _, typ := range []reflect.Type{reflect.TypeFor[Hero](), reflect.TypeFor[Sect](), reflect.TypeFor[Receipt]()} {
		for i := range typ.NumField() {
			key, _, _ := strings.Cut(typ.Field(i).Tag.Get("json"), ",")
			if end := strings.LastIndexByte(key, '_'); end > 0 && fields[key[:end]] != "" {
				fields[key] = fields[key[:end]]
			}
		}
	}
	return fields
}()

// 解码失败时原文可能不完整，保守遮蔽含每日字段的错误。JSON 的简单折叠
// 允许 ſ/S 和 K/K 等价，不能用 ASCII 字节长度截取这两种别名。
func hasDailySealKey(data, name string) bool {
	prefix, suffix, _ := strings.Cut(name, "_")
	prefix = `"` + prefix
	if strings.Contains(data, `\u`) || strings.Contains(data, "ſ") || strings.Contains(data, "K") {
		return true
	}
	for {
		before, after, ok := strings.Cut(data, "_")
		if !ok {
			return false
		}
		if len(before) >= len(prefix) && len(after) >= len(suffix) &&
			strings.EqualFold(before[len(before)-len(prefix):], prefix) && strings.EqualFold(after[:len(suffix)], suffix) {
			return true
		}
		data = after
	}
}

// 成功解码后只扫描一次实际键名，跳过文本值和无关子树。即使 null 已把
// 解码后的指针清空，也要拒绝非规范拼写并按原始信封校验对应玩法。
func collectDailySealKeys(data string, found map[string]bool) bool {
	valid := true
	check := func(key, value gjson.Result) bool {
		if !strings.Contains(key.Str, "_") {
			return true
		}
		if game := dailySealFields[key.Str]; game != "" {
			// 每日字段未写入时由 omitempty 省略。显式 null 会被解码成缺省值，
			// 早期玩法没有统一的信封校验，必须在这里区分这两种情况。
			if value.Type == gjson.Null {
				valid = false
				return false
			}
			found[game] = true
			return true
		}
		// ToLower 会折叠 K，另补长 s。再以 EqualFold 排除仅小写相同的无关字段。
		name := strings.ToLower(strings.ReplaceAll(key.Str, "ſ", "s"))
		valid = dailySealFields[name] == "" || !strings.EqualFold(key.Str, name)
		return valid
	}
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		if !check(key, value) {
			return false
		}
		switch {
		case strings.EqualFold(key.Str, "hero"), strings.EqualFold(key.Str, "sect"):
			value.ForEach(check)
		case strings.EqualFold(key.Str, "receipts"), strings.HasSuffix(key.Str, "_archive"):
			value.ForEach(func(_, item gjson.Result) bool {
				item.ForEach(check)
				return valid
			})
		}
		return valid
	})
	return valid
}

func validSectSealMAC(value string) bool {
	if len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

func hasSectSealField(item gjson.Result, name string) bool {
	found := false
	item.ForEach(func(k, _ gjson.Result) bool {
		found = strings.EqualFold(k.Str, name)
		return !found
	})
	return found
}

func (ledger sectSealLedger[A, B]) validEnvelope(data string) bool {
	seen := make(map[string]bool)
	if !utf8.ValidString(data) {
		return false
	}
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		name := strings.ToLower(strings.ReplaceAll(key.Str, "ſ", "s"))
		if name != ledger.name && name != "receipts" && !strings.HasSuffix(name, "_archive") {
			return true
		}
		if seen[name] || name != key.Str {
			valid = false
			return false
		}
		seen[name] = true
		switch name {
		case ledger.name:
			state := ledger.state
			if state == nil || !validRelicFields(value, "day", "solves", "head", "mac") || state.Solves <= 0 ||
				!validSectSealMAC(state.Head) || !validSectSealMAC(state.MAC) {
				valid = false
				return false
			}
			_, err := time.Parse(time.DateOnly, state.Day)
			valid = err == nil
		case ledger.name + "_archive":
			valid = ledger.state != nil && value.IsArray() && ledger.validReceipts(value, *ledger.archive, true)
		case "receipts":
			valid = value.Type == gjson.Null && ledger.state == nil || value.IsArray() && ledger.validReceipts(value, ledger.save.Receipts, false)
		default:
			value.ForEach(func(_, item gjson.Result) bool {
				valid = !hasSectSealField(item, ledger.name)
				return valid
			})
		}
		return valid
	})
	if !valid {
		return false
	}
	_, ok := ledger.receipts()
	return ok
}

func (ledger sectSealLedger[A, B]) validReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	// 八卦轮转旧档按解码后的修为数值验签。后续玩法另要求原文为整数，避免小数舍入后与实收相同。
	strictExp := ledger.name != "array_align"
	choices := "moves"
	switch ledger.name {
	case "sword_stance":
		choices = "picks"
	case "four_palace", "rune_nonogram", "lantern_hall", "lotus_balance", "rune_sum", "peak_sight":
		choices = "grid"
	case "jade_sort":
		choices = "swaps"
	}
	for i, item := range items {
		r := &list[i]
		report := ledger.report(r)
		if report == nil {
			if archive || hasSectSealField(item, ledger.name) {
				return false
			}
			continue
		}
		body := item.Get(ledger.name)
		reward := body.Get("reward")
		exp := reward.Get("exp")
		// 固定数组解码会截断多余元素、为缺项和 null 补零。
		initial := body.Get("initial")
		phases := initial.Array()
		if !initial.IsArray() || len(phases) != len(report.Initial) {
			return false
		}
		// FourPalaceGrid 在解码时已逐行逐格校验。
		if ledger.name != "four_palace" {
			for _, phase := range phases {
				if phase.Type != gjson.Number || phase.Raw == "-0" {
					return false
				}
			}
		}
		if ledger.state == nil || !item.Get("at").Exists() || !validRelicFields(item, "id", "sum", "at", ledger.name) ||
			!validRelicFields(body, "action", "initial", "solves", "previous", "reward", "events", "mac") ||
			!validRelicFields(body.Get("action"), "request_id", "expected_day", choices) ||
			!validRelicFields(reward, "stone", "rep", "exp") || !reward.Get("stone").Exists() || !reward.Get("rep").Exists() ||
			!exp.Exists() || (strictExp && exp.Raw != fmt.Sprint(report.Reward.Exp)) ||
			!validSectSealMAC(report.MAC) ||
			(report.Previous != "" && !validSectSealMAC(report.Previous)) ||
			body.Get("previous").Exists() != (report.Previous != "") || !ledger.validReceipt(*r) {
			return false
		}
		events := body.Get("events").Array()
		if len(events) != len(report.Events) {
			return false
		}
		for j, event := range events {
			ev := report.Events[j]
			if !validRelicFields(event, "k", "s", "n", "exp") || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("exp").Exists() != (ev.Exp != 0) ||
				(strictExp && ev.Exp != 0 && event.Get("exp").Raw != fmt.Sprint(ev.Exp)) {
				return false
			}
		}
	}
	return true
}

func (ledger sectSealLedger[A, B]) receipts() ([]*Receipt, bool) {
	sv := ledger.save
	state := ledger.state
	if state != nil && (sv.Sect == nil || sv.Hero == nil) {
		return nil, false
	}
	ids := make(map[string]bool)
	var chain []*Receipt
	var head string
	for index, list := range [][]Receipt{*ledger.archive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			report := ledger.report(r)
			if index == 1 && report == nil {
				continue
			}
			if report == nil || state == nil || ids[r.Id] || len(chain) >= 2 ||
				r.At < 0 || r.At < sv.Sect.Created || r.At > sv.Hero.Last {
				return nil, false
			}
			if len(chain) > 0 {
				prev := chain[len(chain)-1]
				if r.At/86400 != prev.At/86400+1 || report.Solves != ledger.report(prev).Solves+1 || report.Previous != head {
					return nil, false
				}
			}
			digest, err := r.sectSealDigest()
			if err != nil {
				return nil, false
			}
			head = digest
			ids[r.Id] = true
			chain = append(chain, r)
		}
	}
	for i := range sv.Receipts {
		if r := &sv.Receipts[i]; ids[r.Id] && ledger.report(r) == nil {
			return nil, false
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == ledger.archive {
			continue
		}
		for i := range *archive {
			if r := &(*archive)[i]; ids[r.Id] || ledger.report(r) != nil {
				return nil, false
			}
		}
	}
	// 仅在存档时间确已跨过保留窗口时，才允许缺少道印指向的收据或前驱。
	if state != nil {
		asOf := max(sv.Seen, sv.Hero.Last, sv.Sect.Last, sv.latestReceiptAt())
		day, err := time.Parse(time.DateOnly, state.Day)
		if err != nil || day.Unix() > sv.Hero.Last || int64(state.Solves) > day.Unix()/86400-sv.Sect.Created/86400+1 ||
			(len(chain) == 0 && asOf/86400 <= day.Unix()/86400+1) ||
			(len(chain) == 1 && asOf/86400 <= day.Unix()/86400 && ledger.report(chain[0]).Previous != "") {
			return nil, false
		}
	}
	if len(chain) > 0 {
		last := chain[len(chain)-1]
		if time.Unix(last.At, 0).UTC().Format(time.DateOnly) != state.Day || ledger.report(last).Solves != state.Solves || head != state.Head {
			return nil, false
		}
	}
	return chain, true
}

// 维持晨钟已有的签名格式，玩法、账号与签名用途各自隔离。
func sectSealMAC(name, key string, userID int, domain, payload string) string {
	slug := strings.ReplaceAll(name, "_", "-")
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:%s:v1:%s:%d:%s", slug, domain, userID, payload))
}

// verifiedDay 校验道印和两日收据链。返回空日期表示不能开盘，latest 只返回今天或昨天可重放的最后一张收据。
func (ledger sectSealLedger[A, B]) verifiedDay(userID int, now int64, gameDay string, keys []string) (day string, latest *Receipt) {
	sv := ledger.save
	if len(keys) == 0 || !sv.sectSealAvailable(gameDay) {
		return "", nil
	}
	verify := func(domain, payload, signature string) bool {
		for _, key := range keys {
			if hmac.Equal([]byte(signature), []byte(sectSealMAC(ledger.name, key, userID, domain, payload))) {
				return true
			}
		}
		return false
	}
	last := ""
	if state := ledger.state; state != nil {
		last = state.Day
		if last == "" || state.Solves <= 0 || !verify("progress", state.payload(), state.MAC) {
			return "", nil
		}
	}
	day = sv.elementBoardDay(userID, now, last)
	if day == "" {
		return "", nil
	}
	chain, ok := ledger.receipts()
	if !ok {
		return "", nil
	}
	for _, r := range chain {
		report := ledger.report(r)
		if last == day && len(chain) == 1 && report.Previous != "" {
			return "", nil
		}
		payload, err := ledger.payload(*r)
		if err != nil || !verify("receipt", payload, report.MAC) || !ledger.validReceipt(*r) {
			return "", nil
		}
		latest = r
	}
	yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
	if last < yesterday {
		return day, nil
	}
	if latest == nil {
		return "", nil
	}
	return day, latest
}

func (ledger sectSealLedger[A, B]) signedState(r *Receipt, day string, userID int, key string) (*sectSealState, error) {
	payload, err := ledger.payload(*r)
	if err != nil {
		return nil, err
	}
	report := ledger.report(r)
	report.MAC = sectSealMAC(ledger.name, key, userID, "receipt", payload)
	head, err := r.sectSealDigest()
	if err != nil {
		return nil, err
	}
	state := &sectSealState{Day: day, Solves: report.Solves, Head: head}
	state.MAC = sectSealMAC(ledger.name, key, userID, "progress", state.payload())
	return state, nil
}

func (sv *Save) sectSealAvailable(gameDay string) bool {
	h, res := sv.Hero, sv.Sect.Res
	week, _ := WeekOf(gameDay)
	if week == "" || h.Day > gameDay || sv.dailyAheadOf(gameDay) || h.Tower.aheadOf(week) ||
		(h.Weekly != nil && h.Weekly.Week > week) || res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return false
	}
	return true
}

func (sv *Save) sectSealFull(now int64) bool {
	// 闭关先于奖励结算。只在副本上推进修为，容量不足时不动收据、时间或资源。
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	top := Cost{Stone: sectSealTopStone, Rep: sectSealTopRep}
	return top.cappedByStock(sv.Sect.Res) != top || !(preview.expCapacity() >= sectSealTopExp)
}

func (reward sectSealReward) matches(events []Ev) bool {
	gains := []Ev{
		{K: "res", S: "stone", N: reward.Stone},
		{K: "res", S: "rep", N: reward.Rep},
		{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp},
	}
	if reward.Stone == 0 && reward.Rep == 0 {
		gains = gains[2:]
	}
	n := len(events) - len(gains)
	return n >= 0 && validHeroSettlement(events[:n]) && slices.Equal(events[n:], gains)
}

func (sv *Save) grantSectSealReward(reward sectSealReward, now int64, gameDay string) ([]Ev, error) {
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
	if err != nil {
		return nil, err
	}
	if !(sv.Hero.expCapacity() >= reward.Exp) {
		return nil, ErrItemLimit
	}
	events = append(events, sv.Hero.addExp(reward.Exp)...)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Rep: reward.Rep})...)
	return append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp}), nil
}
