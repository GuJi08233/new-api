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

func (s *Save) archiveDailyReceipt(r *Receipt) {
	switch {
	case r.ArenaDrill != nil:
		s.ArenaDrillArchive = append(s.ArenaDrillArchive, *r)
	case r.SteleCipher != nil:
		s.SteleCipherArchive = append(s.SteleCipherArchive, *r)
	case r.ForgeTemper != nil:
		s.ForgeTemperArchive = append(s.ForgeTemperArchive, *r)
	case r.VeinBreath != nil:
		s.VeinBreathArchive = append(s.VeinBreathArchive, *r)
	case r.RelicDig != nil:
		s.RelicDigArchive = append(s.RelicDigArchive, *r)
	case r.MeridianFlow != nil:
		s.MeridianFlowArchive = append(s.MeridianFlowArchive, *r)
	case r.BeastLure != nil:
		s.BeastLureArchive = append(s.BeastLureArchive, *r)
	case r.SpiritGraft != nil:
		s.SpiritGraftArchive = append(s.SpiritGraftArchive, *r)
	case r.HeartLamp != nil:
		s.HeartLampArchive = append(s.HeartLampArchive, *r)
	case r.TribulationWard != nil:
		s.TribulationWardArchive = append(s.TribulationWardArchive, *r)
	case r.TowerSeal != nil:
		s.TowerSealArchive = append(s.TowerSealArchive, *r)
	case r.ArrayAlign != nil:
		s.ArrayAlignArchive = append(s.ArrayAlignArchive, *r)
	case r.BellChime != nil:
		s.BellChimeArchive = append(s.BellChimeArchive, *r)
	case r.FourPalace != nil:
		s.FourPalaceArchive = append(s.FourPalaceArchive, *r)
	case r.SwordStance != nil:
		s.SwordStanceArchive = append(s.SwordStanceArchive, *r)
	case r.YinYangFlip != nil:
		s.YinYangFlipArchive = append(s.YinYangFlipArchive, *r)
	case r.JadeSort != nil:
		s.JadeSortArchive = append(s.JadeSortArchive, *r)
	case r.QiSlide != nil:
		s.QiSlideArchive = append(s.QiSlideArchive, *r)
	case r.PillBalance != nil:
		s.PillBalanceArchive = append(s.PillBalanceArchive, *r)
	case r.RuneNonogram != nil:
		s.RuneNonogramArchive = append(s.RuneNonogramArchive, *r)
	case r.TalismanSeal != nil:
		s.TalismanSealArchive = append(s.TalismanSealArchive, *r)
	case r.StarObservatory != nil:
		s.StarObservatoryArchive = append(s.StarObservatoryArchive, *r)
	case r.RealmCompass != nil:
		s.RealmCompassArchive = append(s.RealmCompassArchive, *r)
	case r.MarketAppraise != nil:
		s.MarketAppraiseArchive = append(s.MarketAppraiseArchive, *r)
	case r.GardenBrew != nil:
		s.GardenBrewArchive = append(s.GardenBrewArchive, *r)
	case r.PillRefine != nil:
		s.PillRefineArchive = append(s.PillRefineArchive, *r)
	}
}

// 归档查询、清理和跨玩法收据归属校验共用同一目录。
func (s *Save) dailyReceiptArchives() []*[]Receipt {
	return []*[]Receipt{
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
	}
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
