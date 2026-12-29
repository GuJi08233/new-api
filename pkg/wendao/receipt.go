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
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

// 请求收据：页面每次操作带一个请求编号(request_id)，改写存档时把编号和请求内容的摘要一起记进这份存档，和这次操作的
// 改动在同一个事务里保存。网络断了、页面没收到回应，拿同一个编号重发时，认出是做过的那一次，不再做第二遍(不重复扣料、
// 祭炼、购买或领奖)，交回现在的样子；编号相同而内容不同说明页面出了错，拒绝。操作本身失败时整次改写不保存，收据也就
// 没记下，重发会照常再试。通用窗口只记最近 ReceiptKeep 张、ReceiptTTL 秒以内的，每日小游戏另保留至次日结束。
// 没带编号的请求(旧页面)照常执行，不记。
const (
	ReceiptKeep = 32
	ReceiptTTL  = 24 * 3600
	// RequestIdMaxLen 是请求编号最长多少个字节，页面用的是 36 个字符的 UUID。
	RequestIdMaxLen = 64
)

// Receipt 是一次做过的操作：请求编号、请求内容的摘要与时间。
type Receipt struct {
	Id                   string                `json:"id"`
	Sum                  string                `json:"sum"`
	At                   int64                 `json:"at"`
	Duel                 *DuelResult           `json:"duel,omitempty"`
	HeroFight            *HeroFightResult      `json:"hero_fight,omitempty"`
	SparBounty           *SparBountyResult     `json:"spar_bounty,omitempty"`
	SparBountyEvents     []Ev                  `json:"spar_bounty_events,omitempty"`
	LeylineGather        *LeylineGatherResult  `json:"leyline_gather,omitempty"`
	LeylineGatherEvents  []Ev                  `json:"leyline_gather_events,omitempty"`
	BeastFormation       *BeastFormationResult `json:"beast_formation,omitempty"`
	BeastFormationEvents []Ev                  `json:"beast_formation_events,omitempty"`
	SteleCipher          *SteleCipherResult    `json:"stele_cipher,omitempty"`
	SteleCipherEvents    []Ev                  `json:"stele_cipher_events,omitempty"`
	ForgeTemper          *ForgeTemperResult    `json:"forge_temper,omitempty"`
	ForgeTemperEvents    []Ev                  `json:"forge_temper_events,omitempty"`
	RealmCompass         *RealmCompassResult   `json:"realm_compass,omitempty"`
	RealmCompassEvents   []Ev                  `json:"realm_compass_events,omitempty"`
	GardenBrew           *GardenBrewResult     `json:"garden_brew,omitempty"`
	GardenBrewEvents     []Ev                  `json:"garden_brew_events,omitempty"`
	MarketAppraise       *MarketAppraiseResult `json:"market_appraise,omitempty"`
	MarketAppraiseEvents []Ev                  `json:"market_appraise_events,omitempty"`
	TravelLoot           *TravelLoot           `json:"travel_loot,omitempty"`
	ArenaDrill           *ArenaDrillState      `json:"arena_drill,omitempty"`
	ArenaDrillEvents     []Ev                  `json:"arena_drill_events,omitempty"`
	ArenaDrillDigest     string                `json:"arena_drill_digest,omitempty"`
	RelicDig             *RelicDigState        `json:"relic_dig,omitempty"`
	RelicDigEvents       []Ev                  `json:"relic_dig_events,omitempty"`
	RelicDigMAC          string                `json:"relic_dig_mac,omitempty"`
	PillRefine           *PillRefineResult     `json:"pill_refine,omitempty"`
	PillRefineEvents     []Ev                  `json:"pill_refine_events,omitempty"`
	// PillRefineMAC binds the private daily-game snapshot and its settlement
	// events. It is never copied into a public view.
	PillRefineMAC    string            `json:"pill_refine_mac,omitempty"`
	VeinBreath       *VeinBreathReport `json:"vein_breath,omitempty"`
	VeinBreathEvents []Ev              `json:"vein_breath_events,omitempty"`
	VeinBreathMAC    string            `json:"vein_breath_mac,omitempty"`
	// 观星收据是当步的私有快照，重放时重新核对线索并生成公开视图。
	StarObservatory       *StarObservatoryState `json:"star_observatory,omitempty"`
	StarObservatoryEvents []Ev                  `json:"star_observatory_events,omitempty"`
	TalismanSeal          *TalismanSealState    `json:"talisman_seal,omitempty"`
	TalismanSealEvents    []Ev                  `json:"talisman_seal_events,omitempty"`
	MeridianFlow          *MeridianFlowState    `json:"meridian_flow,omitempty"`
	MeridianFlowEvents    []Ev                  `json:"meridian_flow_events,omitempty"`
	BeastLure             *BeastLureReport      `json:"beast_lure,omitempty"`
	BeastLureEvents       []Ev                  `json:"beast_lure_events,omitempty"`
	BeastLureMAC          string                `json:"beast_lure_mac,omitempty"`
	SpiritGraft           *SpiritGraftReport    `json:"spirit_graft,omitempty"`
	SpiritGraftEvents     []Ev                  `json:"spirit_graft_events,omitempty"`
	SpiritGraftMAC        string                `json:"spirit_graft_mac,omitempty"`
	HeartLamp             *HeartLampReport      `json:"heart_lamp,omitempty"`
	HeartLampEvents       []Ev                  `json:"heart_lamp_events,omitempty"`
	HeartLampMAC          string                `json:"heart_lamp_mac,omitempty"`
	// 四象护阵、九宫封印、八卦轮转和宗门晨钟各自签入手顺、实收与事件。
	TribulationWard *TribulationWardReport `json:"tribulation_ward,omitempty"`
	TowerSeal       *TowerSealReport       `json:"tower_seal,omitempty"`
	ArrayAlign      *ArrayAlignReport      `json:"array_align,omitempty"`
	BellChime       *BellChimeReport       `json:"bell_chime,omitempty"`
	FourPalace      *FourPalaceReport      `json:"four_palace,omitempty"`
	SwordStance     *SwordStanceReport     `json:"sword_stance,omitempty"`
	YinYangFlip     *YinYangFlipReport     `json:"yin_yang_flip,omitempty"`
	JadeSort        *JadeSortReport        `json:"jade_sort,omitempty"`
	QiSlide         *QiSlideReport         `json:"qi_slide,omitempty"`
	PillBalance     *PillBalanceReport     `json:"pill_balance,omitempty"`
	RuneNonogram    *RuneNonogramReport    `json:"rune_nonogram,omitempty"`
	LanternHall     *LanternHallReport     `json:"lantern_hall,omitempty"`
	LotusBalance    *LotusBalanceReport    `json:"lotus_balance,omitempty"`
	RuneSum         *RuneSumReport         `json:"rune_sum,omitempty"`
	PeakSight       *PeakSightReport       `json:"peak_sight,omitempty"`
	// 断网重发摇树时，返回原来的逐摇明细。
	SpiritTree []Ev `json:"spirit_tree,omitempty"`
	// 断网重发晨露润根时，返回原来的奖励与吉签。
	SpiritTreeDew []Ev `json:"spirit_tree_dew,omitempty"`
	BeastSniff    []Ev `json:"beast_sniff,omitempty"`
	FortuneTree   []Ev `json:"fortune_tree,omitempty"`
	Incense       []Ev `json:"incense,omitempty"`
	ArrayTuning   []Ev `json:"array_tuning,omitempty"`
	Spark         []Ev `json:"spark,omitempty"`
	// 周考核重放时原周实收与本周宗门视图分开返回。
	WeeklyExam *WeeklyExamReceipt `json:"weekly_exam,omitempty"`
}

// HeroFightResult 与历练斗法结算收据一起保存；回应丢失重发时仍能返回原战果与奖励事件。
type HeroFightResult struct {
	Won         bool `json:"won"`
	Kills       int  `json:"kills"`
	Ticks       int  `json:"ticks"`
	HP          int  `json:"hp"`
	MaxHP       int  `json:"max_hp"`
	DamageTaken int  `json:"damage_taken"`
	DamageDealt int  `json:"damage_dealt"`
	Events      []Ev `json:"events"`
}

// DuelResult 与结算收据一起保存；回应丢失后仍能返回原胜负与奖励说明。
type DuelResult struct {
	Token  string `json:"token"`
	Won    bool   `json:"won"`
	Kills  int    `json:"kills"`
	Ticks  int    `json:"ticks"`
	Events []Ev   `json:"events"`
}

// Receipt 返回请求收据供读取或补充结果；调用前先用 Admit 校验摘要与有效期。
func (s *Save) Receipt(id string) *Receipt {
	if id == "" {
		return nil
	}
	for i := range s.Receipts {
		if s.Receipts[i].Id == id {
			return &s.Receipts[i]
		}
	}
	return nil
}

var (
	// ErrReplayed 表示这次请求已经做过了，调用方不保存这次改写，交回现在的样子。
	ErrReplayed = errors.New("wendao: the request was already done")
	// ErrRequestReused 表示请求编号已经用在另一个内容不同的请求上，或者编号太长。
	ErrRequestReused = errors.New("wendao: the request id belongs to a different request")
)

// RequestSum 是请求内容的摘要，调用方先把请求里的编号清空再传进来。
func RequestSum(request any) (string, error) {
	data, err := common.Marshal(request)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:16]), nil
}

func (s *Save) dailyArchiveFor(r *Receipt) *[]Receipt {
	switch {
	case r.ArenaDrill != nil:
		return &s.ArenaDrillArchive
	case r.SteleCipher != nil:
		return &s.SteleCipherArchive
	case r.ForgeTemper != nil:
		return &s.ForgeTemperArchive
	case r.VeinBreath != nil:
		return &s.VeinBreathArchive
	case r.RelicDig != nil:
		return &s.RelicDigArchive
	case r.MeridianFlow != nil:
		return &s.MeridianFlowArchive
	case r.BeastLure != nil:
		return &s.BeastLureArchive
	case r.SpiritGraft != nil:
		return &s.SpiritGraftArchive
	case r.HeartLamp != nil:
		return &s.HeartLampArchive
	case r.TribulationWard != nil:
		return &s.TribulationWardArchive
	case r.TowerSeal != nil:
		return &s.TowerSealArchive
	case r.ArrayAlign != nil:
		return &s.ArrayAlignArchive
	case r.BellChime != nil:
		return &s.BellChimeArchive
	case r.FourPalace != nil:
		return &s.FourPalaceArchive
	case r.SwordStance != nil:
		return &s.SwordStanceArchive
	case r.YinYangFlip != nil:
		return &s.YinYangFlipArchive
	case r.JadeSort != nil:
		return &s.JadeSortArchive
	case r.QiSlide != nil:
		return &s.QiSlideArchive
	case r.PillBalance != nil:
		return &s.PillBalanceArchive
	case r.RuneNonogram != nil:
		return &s.RuneNonogramArchive
	case r.LanternHall != nil:
		return &s.LanternHallArchive
	case r.LotusBalance != nil:
		return &s.LotusBalanceArchive
	case r.RuneSum != nil:
		return &s.RuneSumArchive
	case r.PeakSight != nil:
		return &s.PeakSightArchive
	case r.TalismanSeal != nil:
		return &s.TalismanSealArchive
	case r.StarObservatory != nil:
		return &s.StarObservatoryArchive
	case r.RealmCompass != nil:
		return &s.RealmCompassArchive
	case r.MarketAppraise != nil:
		return &s.MarketAppraiseArchive
	case r.GardenBrew != nil:
		return &s.GardenBrewArchive
	case r.PillRefine != nil:
		return &s.PillRefineArchive
	}
	return nil
}

func (s *Save) archiveDailyReceipt(r *Receipt) {
	if archive := s.dailyArchiveFor(r); archive != nil {
		*archive = append(*archive, *r)
	}
}

// 只读判重与 Admit 使用相同的保留期，避免在验盘或试算前改动收据。
// 昨日超过 24 小时的收据即使尚未移出通用窗口，也只有每日玩法仍占用编号。
func (s *Save) retainedReceipt(id string, now int64) *Receipt {
	r := s.Receipt(id)
	if r == nil {
		r = s.archivedReceipt(id)
	}
	if r == nil || r.At/86400 < now/86400-1 || (now-r.At >= ReceiptTTL && s.dailyArchiveFor(r) == nil) {
		return nil
	}
	return r
}

const dailyReceiptArchiveCount = 30

// 归档查询、清理和跨玩法收据归属校验共用同一目录。按值返回数组，
// 无需在堆上分配切片，增删归档时由编译器核对目录长度。
func (s *Save) dailyReceiptArchives() [dailyReceiptArchiveCount]*[]Receipt {
	return [...]*[]Receipt{
		&s.ArenaDrillArchive, &s.RelicDigArchive, &s.TalismanSealArchive, &s.PillRefineArchive,
		&s.VeinBreathArchive, &s.SteleCipherArchive, &s.RealmCompassArchive, &s.GardenBrewArchive,
		&s.ForgeTemperArchive, &s.StarObservatoryArchive, &s.MarketAppraiseArchive, &s.MeridianFlowArchive,
		&s.SpiritGraftArchive, &s.HeartLampArchive, &s.BeastLureArchive, &s.TribulationWardArchive,
		&s.TowerSealArchive, &s.ArrayAlignArchive, &s.BellChimeArchive, &s.SwordStanceArchive,
		&s.FourPalaceArchive,
		&s.YinYangFlipArchive,
		&s.JadeSortArchive,
		&s.QiSlideArchive,
		&s.PillBalanceArchive,
		&s.RuneNonogramArchive,
		&s.LanternHallArchive,
		&s.LotusBalanceArchive,
		&s.RuneSumArchive,
		&s.PeakSightArchive,
	}
}

// 需要核对所有编号或时间时，通用窗口也参与遍历。
func (s *Save) allReceiptLists() [dailyReceiptArchiveCount + 1]*[]Receipt {
	archives := s.dailyReceiptArchives()
	var lists [dailyReceiptArchiveCount + 1]*[]Receipt
	copy(lists[:], archives[:])
	lists[len(archives)] = &s.Receipts
	return lists
}

// 试投等操作只推进收据时间。即使回拨后的普通操作挤出了试投，归档仍能证明清理窗口曾推进到哪一天。
func (s *Save) latestReceiptAt() int64 {
	var latest int64
	for _, list := range s.allReceiptLists() {
		for i := range *list {
			latest = max(latest, (*list)[i].At)
		}
	}
	return latest
}

func (s *Save) archivedReceipt(id string) *Receipt {
	for _, archive := range s.dailyReceiptArchives() {
		for i := range *archive {
			if (*archive)[i].Id == id {
				return &(*archive)[i]
			}
		}
	}
	return nil
}

// GardenBrewReceipt returns a daily puzzle receipt even after the common LRU
// window has evicted it. The daily archive is retained through the following
// UTC day so an offline response can be replayed without spending a new trial.
func (s *Save) GardenBrewReceipt(id string) *Receipt {
	if r := s.Receipt(id); r != nil && r.GardenBrew != nil {
		return r
	}
	for i := range s.GardenBrewArchive {
		if s.GardenBrewArchive[i].Id == id {
			return &s.GardenBrewArchive[i]
		}
	}
	return nil
}

// Admit 在执行一次操作之前调用：做过的同一次请求返回 ErrReplayed，编号相同而内容不同返回 ErrRequestReused，否则记下这张
// 收据。id 为空时什么都不做。顺手丢掉过期的收据，超过 ReceiptKeep 张时丢掉最早的。
func (s *Save) Admit(id, sum string, now int64) error {
	if id == "" {
		return nil
	}
	if err := s.checkReplay(id, sum, now); err != nil {
		return err
	}
	s.recordRequest(id, sum, now)
	return nil
}

// 清理过期项并识别重放。需要先验证库存的玩法可在同一存档锁内延迟到成功时才记新收据。
func (s *Save) pruneAndCheckReceipt(id, sum string, now int64) error {
	return s.checkReplay(id, sum, now)
}

// checkReplay 只清理过期记录并检查非空编号。需要先校验盘面的玩法可以在通过校验后再占用编号。
func (s *Save) checkReplay(id, sum string, now int64) error {
	if len(id) > RequestIdMaxLen {
		return ErrRequestReused
	}
	// 昨日早些时候的操作在今日晚些时候可能已超过 24 小时。直到次日结束，
	// 这些编号仍参与所有接口的摘要校验，不能被其他动作占用。
	yesterday := now/86400 - 1
	expired := func(r Receipt) bool { return r.At/86400 < yesterday }
	for _, archive := range s.dailyReceiptArchives() {
		*archive = slices.DeleteFunc(*archive, expired)
	}
	// 按原顺序清理，只有出现过期空位后才搬动收据。命中重发也要清完余下的过期项。
	kept := 0
	var conflict error
	for i := range s.Receipts {
		r := &s.Receipts[i]
		if now-r.At >= ReceiptTTL {
			if !expired(*r) {
				s.archiveDailyReceipt(r)
			}
			continue
		}
		if conflict == nil && r.Id == id {
			conflict = ErrRequestReused
			if r.Sum == sum {
				conflict = ErrReplayed
			}
		}
		if kept != i {
			s.Receipts[kept] = *r
		}
		kept++
	}
	clear(s.Receipts[kept:])
	s.Receipts = s.Receipts[:kept]
	if conflict != nil {
		return conflict
	}
	if r := s.archivedReceipt(id); r != nil {
		if r.Sum != sum {
			return ErrRequestReused
		}
		return ErrReplayed
	}
	return nil
}

func (s *Save) recordReceipt(receipt Receipt) *Receipt {
	// 先腾出新收据的位置，满窗口不需要扩容。
	if kept := len(s.Receipts); kept >= ReceiptKeep {
		for i := range kept - ReceiptKeep + 1 {
			s.archiveDailyReceipt(&s.Receipts[i])
		}
		n := copy(s.Receipts, s.Receipts[kept-ReceiptKeep+1:])
		clear(s.Receipts[n:])
		s.Receipts = s.Receipts[:n]
	}
	s.Receipts = append(s.Receipts, receipt)
	return &s.Receipts[len(s.Receipts)-1]
}

func (s *Save) recordRequest(id, sum string, now int64) *Receipt {
	return s.recordReceipt(Receipt{Id: id, Sum: sum, At: now})
}

// 每日玩法在行动前只会结算闭关和孵化，拒绝夹带其他事件的损坏收据。
func validHeroSettlement(events []Ev) bool {
	for _, ev := range events {
		switch ev.K {
		case "hero_layer":
			if ev.N < 1 || ev.N > MaxLayer || ev != (Ev{K: ev.K, N: ev.N}) {
				return false
			}
		case "hero_bottleneck":
			if ev != (Ev{K: ev.K}) {
				return false
			}
		case "hero_beast_hatch":
			if ev.N < 1 || !slices.Contains(BeastKinds, ev.S) || ev != (Ev{K: ev.K, S: ev.S, N: ev.N}) {
				return false
			}
		default:
			return false
		}
	}
	return true
}
