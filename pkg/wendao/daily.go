package wendao

import (
	"slices"
	"time"
)

// 每日功课：每天从功课表里抽 DailyTaskCount 件小事(收获灵田、炼丹、领派遣、历练获胜……)，做到了领一份资源；三件都领了再开一个
// 宝箱。连续 DailyStreakBonus 天开了宝箱，那一天的宝箱里多一颗洗髓丹。每天可以换掉一件还没做完的功课(有的功课一时做不成，例如
// 服务器上没有别的掌门可以串门)。功课只发宗门资源、丹药与灵药，不发游戏币。

const (
	// DailyTaskCount 是每天几件功课。
	DailyTaskCount = 3
	// DailyRerolls 是每天能换掉几件功课。
	DailyRerolls = 1
	// DailyStreakBonus 是连续几天开宝箱多给一颗洗髓丹。
	DailyStreakBonus = 7
	// DailyTravelSeconds 是一次游历至少走多久才算「游历归来」的功课，免得出发马上结束就算做完。
	DailyTravelSeconds = 3600
)

// 功课。
const (
	TaskHarvest = "harvest" // 收获灵田
	TaskWater   = "water"   // 帮道友浇灌
	TaskCraft   = "craft"   // 在丹房炼丹
	TaskClaim   = "claim"   // 领取派遣的收获
	TaskEvent   = "event"   // 处理奇遇
	TaskBuild   = "build"   // 升级建筑
	TaskJourney = "journey" // 历练里打赢
	TaskAbyss   = "abyss"   // 走完一轮九幽秘境
	TaskTrade   = "trade"   // 在万宝阁成交
	TaskBounty  = "bounty"  // 完成悬赏
	TaskTravel  = "travel"  // 游历归来
	TaskSect    = "sect"    // 完成宗门任务(宗门弟子)
)

// DailyTaskSpec 是一种功课要做几次。
type DailyTaskSpec struct {
	Key  string `json:"key"`
	Need int    `json:"need"`
}

// DailyTasks 是功课表。
var DailyTasks = []DailyTaskSpec{
	{Key: TaskHarvest, Need: 3},
	{Key: TaskWater, Need: 2},
	{Key: TaskCraft, Need: 2},
	{Key: TaskClaim, Need: 2},
	{Key: TaskEvent, Need: 1},
	{Key: TaskBuild, Need: 1},
	{Key: TaskJourney, Need: 2},
	{Key: TaskAbyss, Need: 1},
	{Key: TaskTrade, Need: 1},
	{Key: TaskBounty, Need: 1},
	{Key: TaskTravel, Need: 1},
	{Key: TaskSect, Need: 1},
}

// heroTasks 是要有主角才做得成的功课；soloTasks 是没开宗也能做的功课。
var (
	heroTasks = []string{TaskJourney, TaskBounty, TaskTravel, TaskSect}
	soloTasks = []string{TaskJourney, TaskAbyss, TaskWater, TaskBounty, TaskTravel, TaskSect}
)

// DailyTask 是今天的一件功课：做了几次、奖励领了没有。
type DailyTask struct {
	Key     string `json:"key"`
	Need    int    `json:"need"`
	Have    int    `json:"have"`
	Claimed bool   `json:"claimed"`
}

// Daily 是宗门今天的功课。Chest 表示今天的宝箱开了；Streak 是连续开宝箱的天数(到昨天为止断了就清零)；Rerolls 是今天换了几次。
type Daily struct {
	Day     string      `json:"day"`
	Tasks   []DailyTask `json:"tasks"`
	Chest   bool        `json:"chest"`
	Streak  int         `json:"streak"`
	Rerolls int         `json:"rerolls"`
}

// DailyTaskReward 是领一件功课的奖励：随主殿等级涨。
func DailyTaskReward(hall int) Cost {
	hall = max(hall, 1)
	return Cost{Stone: 60 * hall, Herb: 30 * hall, Rep: 2 + hall/3}
}

// chestRares 是宝箱里那份灵药的权重：朱果、九叶灵芝、七彩莲。
var chestRares = []int{60, 30, 10}

// refreshDailyEligibility 恢复换功课与页面共用的抽取条件，不抽取功课或消耗随机数。
func (sv *Save) refreshDailyEligibility() {
	s := sv.Sect
	if s == nil {
		return
	}
	s.hasHero = sv.Hero != nil
	s.inSect = sv.Identity() == "disciple"
	// 低境界的洞府仍可在突破后升级，只有最高境界五室全满才算永久封顶。
	s.caveMaxed = sv.Hero != nil && sv.Hero.Realm == MaxRealm && !slices.ContainsFunc(RoomOrder, func(room string) bool {
		return sv.Hero.Cave[room] < RoomCap(MaxRealm)
	})
	b := sv.Duels
	s.bountySpent = s.hasHero && (b == nil || !slices.ContainsFunc(b.Bounties, func(c *Contract) bool {
		return sv.Hero.contractAvailable(c, DuelBounty)
	}))
	s.sectTasksSpent = s.inSect && (b == nil || !slices.ContainsFunc(b.Tasks, func(c *Contract) bool {
		return sv.Hero.contractAvailable(c, DuelTask)
	}))
}

// allBuildingsMaxed 只看本宗与洞府的永久上限，缺料不影响功课资格。
func (s *Sect) allBuildingsMaxed() bool {
	if !s.caveMaxed {
		return false
	}
	for _, key := range BuildingOrder {
		if s.Buildings[key] < MaxBuildingLevel {
			return false
		}
	}
	return true
}

// dailyTaskAvailable 同时用于抽取功课和判断页面能否换一件。
func (s *Sect) dailyTaskAvailable(key string, hasHero bool, exclude []DailyTask) bool {
	if (!hasHero && slices.Contains(heroTasks, key)) || (key == TaskTrade && s.CanTrade() != nil) {
		return false
	}
	if (key == TaskBounty && s.bountySpent) || (key == TaskSect && (!s.inSect || s.sectTasksSpent)) {
		return false
	}
	// 没开宗时只抽不用宗门的：历练、秘境、浇灌、悬赏、游历与宗门任务。
	if !s.IsFounded() && !slices.Contains(soloTasks, key) {
		return false
	}
	if key == TaskBuild && s.allBuildingsMaxed() {
		return false
	}
	return !slices.ContainsFunc(exclude, func(t DailyTask) bool { return t.Key == key })
}

// dailyPool 是今天能抽的功课，排除已抽过的功课和当天没有可接契约的榜单。
func (s *Sect) dailyPool(hasHero bool, exclude []DailyTask) []DailyTaskSpec {
	pool := make([]DailyTaskSpec, 0, len(DailyTasks))
	for _, spec := range DailyTasks {
		if s.dailyTaskAvailable(spec.Key, hasHero, exclude) {
			pool = append(pool, spec)
		}
	}
	return pool
}

func (s *Sect) drawDailyTask() (DailyTask, bool) {
	pool := s.dailyPool(s.hasHero, s.Daily.Tasks)
	if len(pool) == 0 {
		return DailyTask{}, false
	}
	spec := pool[s.Rng.Intn(len(pool))]
	return DailyTask{Key: spec.Key, Need: spec.Need}, true
}

// RollDaily 换到 day 这一天的功课。昨天没开宝箱时连续天数清零。同一天只在功课不够三件、宝箱还没开时补上。
func (s *Sect) RollDaily(day string, yesterday string, hasHero bool) {
	if day < s.Daily.Day {
		return
	}
	s.hasHero = hasHero
	d := &s.Daily
	if d.Day != day {
		if !(d.Day == yesterday && d.Chest) {
			d.Streak = 0
		}
		d.Day, d.Chest, d.Rerolls, d.Tasks = day, false, 0, nil
	}
	for len(d.Tasks) < DailyTaskCount && !d.Chest {
		task, ok := s.drawDailyTask()
		if !ok {
			break
		}
		d.Tasks = append(d.Tasks, task)
	}
}

func (sv *Save) dailyAheadOf(day string) bool {
	return (sv.Sect != nil && day < sv.Sect.Daily.Day) || (sv.Duels != nil && day < sv.Duels.Day)
}

// RollSaveDaily 先刷新契约，再抽取功课。迟到的日期返回 false，不能先换榜清掉正在进行的契约。
func (sv *Save) RollSaveDaily(day string, yesterday string) bool {
	if sv.dailyAheadOf(day) {
		return false
	}
	sv.RollDuels(day)
	if sv.Sect == nil {
		return true
	}
	sv.refreshDailyEligibility()
	sv.Sect.RollDaily(day, yesterday, sv.Hero != nil)
	sv.reconcileSectDaily()
	return true
}

// reconcileSectDaily 免费替换退宗或永久封顶后做不完的功课，已完成的仍可领取。
func (sv *Save) reconcileSectDaily() {
	s := sv.Sect
	if s.Daily.Chest {
		return
	}
	for i := len(s.Daily.Tasks) - 1; i >= 0; i-- {
		task := s.Daily.Tasks[i]
		if task.Claimed || task.Have >= task.Need {
			continue
		}
		leftSect := task.Key == TaskSect && !s.inSect
		maxed := task.Key == TaskBuild && s.allBuildingsMaxed()
		if !leftSect && !maxed {
			continue
		}
		if replacement, ok := s.drawDailyTask(); ok {
			s.Daily.Tasks[i] = replacement
		} else {
			// 没有替代项时免去这一件，仍可领完其余功课开箱。
			s.Daily.Tasks = slices.Delete(s.Daily.Tasks, i, i+1)
		}
	}
}

// Progress 给今天的功课 task 记上 n 次，做满为止。今天没有这件功课时什么都不做。
func (s *Sect) Progress(task string, n int) {
	for i := range s.Daily.Tasks {
		t := &s.Daily.Tasks[i]
		if t.Key == task {
			t.Have = min(t.Have+n, t.Need)
		}
	}
}

// countEvs 是 evs 里有几件 kind。
func countEvs(evs []Ev, kind string) int {
	n := 0
	for _, ev := range evs {
		n += boolInt(ev.K == kind)
	}
	return n
}

// trackDaily 按一次经营操作记功课：一次结算几支派遣、收几块地就算几次。
func (s *Sect) trackDaily(action string, evs []Ev) {
	switch action {
	case "upgrade":
		s.Progress(TaskBuild, 1)
	case "craft":
		s.Progress(TaskCraft, 1)
	case "claim", "claim_all":
		s.Progress(TaskClaim, countEvs(evs, "mission"))
	case "event":
		s.Progress(TaskEvent, 1)
	case "harvest", "harvest_all":
		s.Progress(TaskHarvest, countEvs(evs, "harvest"))
	}
}

// claimDaily 领第 index 件做完了的功课的奖励。
func (s *Sect) claimDaily(index int) ([]Ev, error) {
	if index < 0 || index >= len(s.Daily.Tasks) {
		return nil, ErrAction
	}
	t := &s.Daily.Tasks[index]
	if t.Claimed || t.Have < t.Need {
		return nil, ErrUnavailable
	}
	t.Claimed = true
	return append([]Ev{{K: "daily", S: t.Key, N: t.Need}}, s.gain(DailyTaskReward(s.Buildings[BuildingHall]))...), nil
}

// claimAllDaily 一次领完今天所有已完成、尚未领取的每日功课；没有可领时返回 ErrUnavailable。
func (s *Sect) claimAllDaily() ([]Ev, error) {
	var evs []Ev
	for i := range s.Daily.Tasks {
		t := &s.Daily.Tasks[i]
		if t.Claimed || t.Have < t.Need {
			continue
		}
		got, err := s.claimDaily(i)
		if err != nil {
			return nil, err
		}
		evs = append(evs, got...)
	}
	if len(evs) == 0 {
		return nil, ErrUnavailable
	}
	return evs, nil
}

// openDailyChest 三件功课都领了之后开宝箱：一颗聚气丹、一份灵药，连续第 DailyStreakBonus 天(及其倍数)另有一颗洗髓丹。
func (s *Sect) openDailyChest() ([]Ev, error) {
	d := &s.Daily
	if d.Chest || len(d.Tasks) == 0 || slices.ContainsFunc(d.Tasks, func(t DailyTask) bool { return !t.Claimed }) {
		return nil, ErrUnavailable
	}
	d.Chest = true
	d.Streak++
	rare := RareKeys[pickWeighted(&s.Rng, chestRares)]
	s.Pills[PillQi]++
	s.Rare[rare]++
	evs := []Ev{{K: "daily_chest", N: d.Streak}, {K: "pill", S: PillQi, N: 1}, {K: "rare", S: rare, N: 1}}
	if d.Streak%DailyStreakBonus == 0 {
		s.Pills[PillMarrow]++
		evs = append(evs, Ev{K: "pill", S: PillMarrow, N: 1})
	}
	return evs, nil
}

// rerollDaily 把第 index 件还没做完的功课换成别的一件，每天 DailyRerolls 次。
func (s *Sect) rerollDaily(index int) error {
	d := &s.Daily
	if index < 0 || index >= len(d.Tasks) {
		return ErrAction
	}
	t := d.Tasks[index]
	if d.Rerolls >= DailyRerolls || t.Claimed || t.Have >= t.Need {
		return ErrUnavailable
	}
	task, ok := s.drawDailyTask()
	if !ok {
		return ErrUnavailable
	}
	d.Tasks[index] = task
	d.Rerolls++
	return nil
}

// DailyView 是页面上的功课：今天的三件、每件的奖励、宝箱开了没有与连续天数。
type DailyView struct {
	Daily
	ResetAt     int64 `json:"reset_at"`
	Reward      Cost  `json:"reward"`
	StreakBonus int   `json:"streak_bonus"`
	RerollsLeft int   `json:"rerolls_left"`
}

func (s *Sect) dailyView() DailyView {
	tasks := s.Daily.Tasks
	if tasks == nil {
		tasks = []DailyTask{}
	}
	d := s.Daily
	d.Tasks = tasks
	left := max(DailyRerolls-s.Daily.Rerolls, 0)
	// 没有别的功课可换时不给换。
	if left > 0 && !slices.ContainsFunc(DailyTasks, func(spec DailyTaskSpec) bool {
		return s.dailyTaskAvailable(spec.Key, s.hasHero, tasks)
	}) {
		left = 0
	}
	view := DailyView{Daily: d, Reward: DailyTaskReward(s.Buildings[BuildingHall]), StreakBonus: DailyStreakBonus,
		RerollsLeft: left}
	// 按功课所属日取次日本地零点，迟到的旧快照仍会按时失效。
	if date, err := time.ParseInLocation(time.DateOnly, d.Day, time.Local); err == nil {
		view.ResetAt = date.AddDate(0, 0, 1).Unix()
	}
	return view
}
