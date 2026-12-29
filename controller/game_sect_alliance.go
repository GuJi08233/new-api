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

package controller

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

// 问道宗门的仙盟：几位掌门结成同盟，捐资源升级仙盟(给成员产出加成)，每周合力讨伐一个 Boss。仙盟与成员存在数据库里，花费与
// 奖励在同一个事务里记进掌门的宗门存档(见 model/sect_alliance.go)。仙盟只发宗门资源与丹药，不发游戏币。

const (
	// sectAllianceList 是没有入盟时列出几个仙盟。
	sectAllianceList = 20
	// sectAllianceNoticeRunes 是仙盟公告最多几个字。
	sectAllianceNoticeRunes = 100
)

// sectAllianceBoss 是周 Boss 的规则(血量、轮换机制、全盟协作阶段与个人周目标)，来自 pkg/wendao。
var sectAllianceBoss = model.SectAllianceBoss{
	Hp:   wendao.AllianceBossHp,
	Kind: wendao.AllianceBossKindForWeek,
	Kill: func(level int) (int, int, int) {
		reward := wendao.AllianceKillReward(level)
		return reward.Stone, reward.Rep, wendao.AllianceKillPills
	},
	StageMask: wendao.AllianceStageReachedMask,
	StageReward: func(level int, stageBit int) (int, int, int) {
		reward, pills := wendao.AllianceStageReward(level, stageBit)
		return reward.Stone, reward.Rep, pills
	},
	PersonalMask: wendao.AlliancePersonalReachedMask,
	PersonalReward: func(level int, goalBit int) (int, int, int) {
		reward, pills := wendao.AlliancePersonalReward(level, goalBit)
		return reward.Stone, reward.Rep, pills
	},
}

func readSectAllianceCarry(data string, week string) (model.SectAllianceCarry, error) {
	save, err := wendao.ParseSave(data)
	if err != nil {
		return model.SectAllianceCarry{}, err
	}
	return sectAllianceCarry(save.Sect, week)
}

func sectAllianceCarry(s *wendao.Sect, week string) (model.SectAllianceCarry, error) {
	if s == nil || !s.IsFounded() {
		return model.SectAllianceCarry{}, wendao.ErrUnavailable
	}
	if s.AllianceBoss != nil && week < s.AllianceBoss.Week {
		return model.SectAllianceCarry{}, wendao.ErrStaleState
	}
	attackDay, attacks, stageMask, personalMask := s.AllianceBossState(week)
	return model.SectAllianceCarry{
		AttackDay: attackDay, Attacks: attacks, StageMask: stageMask, PersonalMask: personalMask,
	}, nil
}

func syncSectAllianceBossSave(data string, m *model.SectAllianceMember) (string, error) {
	return wendao.UpdateSave(data, func(save *wendao.Save) error {
		if save.Sect == nil {
			return nil
		}
		save.Sect.SyncAllianceBoss(m.Week, m.AttackDay, m.WeekAttacks, m.WeekStageMask, m.WeekPersonalMask)
		return nil
	})
}

// sectAllianceWeek 是周 Boss 所在的周，按服务器本地时间的 ISO 周计算(与游戏中心按本地 0 点切日一致)。
func sectAllianceWeek() string {
	return sectAllianceWeekAt(wendaoNow())
}

func sectAllianceWeekAt(at time.Time) string {
	return wendao.ISOWeekKey(at)
}

func sectAllianceNow() model.SectAllianceTime {
	at := wendaoNow()
	return model.SectAllianceTime{Now: at.Unix(), Day: model.GameCenterDay(at), Week: sectAllianceWeekAt(at)}
}

// 仙盟同心祈愿、同门灵礼和传功按 UTC 自然日结算，与宗门页面本地时区的其他日常操作隔离。
func sectAllianceUTCNow() model.SectAllianceTime {
	at := wendaoNow()
	return model.SectAllianceTime{Now: at.Unix(), Day: at.UTC().Format(time.DateOnly), Week: sectAllianceWeekAt(at)}
}

// sectAllianceAstrolabeNow 使用 UTC 日与 ISO 周，星盘不随服务器本地时区切换。
func sectAllianceAstrolabeNow() model.SectAllianceTime {
	at := wendaoNow().UTC()
	return model.SectAllianceTime{Now: at.Unix(), Day: wendao.AllianceAstrolabeDay(at), Week: wendao.AllianceAstrolabeWeek(at)}
}

// respondAllianceError 把仙盟与宗门规则的错误写成响应。
func respondAllianceError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrSectAllianceJoined):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceJoined)
	case errors.Is(err, model.ErrSectAllianceNotMember):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceNotMember)
	case errors.Is(err, model.ErrSectAllianceNotLeader):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceNotLeader)
	case errors.Is(err, model.ErrSectAllianceFull):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceFull)
	case errors.Is(err, model.ErrSectAllianceName):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceName)
	case errors.Is(err, model.ErrSectAllianceFunds):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceFunds)
	case errors.Is(err, model.ErrSectAllianceAttacked):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceAttacked)
	case errors.Is(err, model.ErrSectAllianceNothing):
		common.ApiErrorI18n(c, i18n.MsgGameAllianceNothing)
	default:
		respondSectError(c, err)
	}
}

// updateSectSave 是改写宗门存档的一步：还没有宗门时报 ErrUnavailable(仙盟的操作都要先有宗门)。
func updateSectSave(data string, edit func(s *wendao.Sect) error) (string, error) {
	return wendao.UpdateSave(data, func(save *wendao.Save) error {
		// 仙盟只收开了宗的掌门，散修与宗门弟子的储物处不算。
		if save.Sect == nil || !save.Sect.IsFounded() {
			return wendao.ErrUnavailable
		}
		return edit(save.Sect)
	})
}

// 读页面可能失败，已提交的兑换也可以直接使用事务里的快照组装旧版页面。
type sectAllianceSnapshot struct {
	at       time.Time
	alliance *model.SectAlliance
	member   *model.SectAllianceMember
	save     *wendao.Save
}

func sectAllianceBaseView(userId int, at time.Time) gin.H {
	rules := gin.H{
		"create_cost":     wendao.AllianceCreateCost,
		"min_hall":        wendao.AllianceMinHall,
		"max_level":       wendao.AllianceMaxLevel,
		"bonus_per_level": wendao.AllianceBonusPerLevel,
		"name_max":        wendao.AllianceNameMaxRunes,
		"notice_max":      sectAllianceNoticeRunes,
		"assist_limit":    wendao.AllianceAssistDailyLimit,
		"assist_reward":   wendao.AllianceAssistReward,
		"assist_funds":    wendao.AllianceAssistFunds,
	}
	week := sectAllianceWeekAt(at)
	return gin.H{
		"rules": rules, "self": userId, "day": model.GameCenterDay(at), "week": week,
		"bounty_week": week, "bounties": []wendao.AllianceBounty{}, "bounty_active": false,
	}
}

// sectAllianceView 是仙盟页：自己所在的仙盟(成员、周 Boss、升级要的盟资)，没有入盟时列出现有的仙盟。
func sectAllianceView(userId int, includeSect bool) (gin.H, error) {
	alliance, member, err := model.GetSectAllianceOf(userId)
	if err != nil {
		return nil, err
	}
	at := wendaoNow()
	view := sectAllianceBaseView(userId, at)
	var save *wendao.Save
	if alliance != nil || includeSect {
		save, err = loadWendaoSave(userId)
		if err != nil {
			return nil, err
		}
		if alliance != nil && save.Sect == nil {
			return nil, wendao.ErrUnavailable
		}
		if includeSect && save.Sect != nil {
			view["sect"] = save.Sect.ViewForUser(userId, at.Unix())
		}
	}
	if alliance == nil {
		list, err := model.ListSectAlliances(sectAllianceList)
		if err != nil {
			return nil, err
		}
		ids := make([]int, 0, len(list))
		for _, row := range list {
			ids = append(ids, row.LeaderId)
		}
		names, err := model.GetGameDisplayNames(ids)
		if err != nil {
			return nil, err
		}
		caps := make([]int, 0, len(list))
		for _, row := range list {
			caps = append(caps, wendao.AllianceCap(row.Level))
		}
		view["list"], view["names"], view["caps"] = list, names, caps
		return view, nil
	}
	members, err := alliance.ListMembers()
	if err != nil {
		return nil, err
	}
	ids := make([]int, 0, len(members))
	for _, row := range members {
		ids = append(ids, row.UserId)
	}
	names, err := model.GetGameDisplayNames(ids)
	if err != nil {
		return nil, err
	}
	snapshot := sectAllianceSnapshot{at: at, alliance: alliance, member: member, save: save}
	snapshot.populate(view, members, names)
	return view, nil
}

func (snapshot sectAllianceSnapshot) populate(view gin.H, members []model.SectAllianceMember, names map[int]string) {
	alliance, member, save := snapshot.alliance, snapshot.member, snapshot.save
	day := model.GameCenterDay(snapshot.at)
	view["banquet"] = wendao.ReadAllianceBanquet(alliance.BanquetState, day).View(save.Sect, alliance.Level)
	astrolabeAt := snapshot.at.UTC()
	astrolabeWeek := wendao.AllianceAstrolabeWeek(astrolabeAt)
	view["astrolabe"] = save.Sect.AllianceAstrolabeView(wendao.AllianceAstrolabeState{
		Week: alliance.AstrolabeWeek, Points: alliance.AstrolabePoints,
	}, astrolabeWeek, wendao.AllianceAstrolabeDay(astrolabeAt))
	// 页面上按本周显示：还没换周的仙盟，周 Boss 视同已经换过(满血、等级按上周是否击杀、轮换新机制)，成员的本周伤害与目标视同清零。
	// 时钟回拨时重放仍展示已经保存的进度。藏宝库独立按服务器周次读取。
	serverWeek := sectAllianceWeekAt(snapshot.at)
	week := max(serverWeek, alliance.Week)
	level, hp, maxHp, kind, stageMask := alliance.BossLevel, alliance.BossHp, alliance.BossMaxHp, alliance.BossKind, alliance.BossStageMask
	if week > alliance.Week {
		level = alliance.NextBossLevel()
		hp = wendao.AllianceBossHp(level, alliance.Members)
		maxHp = hp
		kind = wendao.AllianceBossKindForWeek(week)
		stageMask = 0
	} else {
		if kind == "" {
			kind = wendao.AllianceBossKindForWeek(week)
		}
		if stageMask == 0 && maxHp > 0 && hp < maxHp {
			stageMask = wendao.AllianceStageReachedMask(hp, maxHp)
		}
	}
	log, err := alliance.WeeklyBossLog(week, members)
	if err != nil {
		common.SysError(fmt.Sprintf("alliance %d weekly boss log: %v", alliance.Id, err))
	}
	report := log.WeeklyReport()
	// 灵潮共鸣仍与结算一致，只计当前在籍且在本盟出过手的成员。
	attackers, otherAttackers := 0, 0
	for i := range members {
		if members[i].Week != week {
			members[i].WeekDamage, members[i].WeekAttacks, members[i].WeekStageMask, members[i].WeekPersonalMask = 0, 0, 0, 0
		}
		if members[i].WeekDamage > 0 {
			attackers++
			if members[i].UserId != member.UserId {
				otherAttackers++
			}
		}
	}
	myAttacks, myStageMask, myPersonalMask := 0, 0, 0
	if member.Week == week {
		myAttacks, myStageMask, myPersonalMask = member.WeekAttacks, member.WeekStageMask, member.WeekPersonalMask
	}
	stages := make([]gin.H, 0, len(wendao.AllianceStageGoals))
	for _, g := range wendao.AllianceStageGoals {
		cost, pills := alliance.StageReward(week, level, g.Bit)
		stages = append(stages, gin.H{
			"stage": g.Stage, "damage_pct": g.DamagePct,
			"stone": cost.Stone, "rep": cost.Rep, "pills": pills,
			"reached": stageMask&g.Bit != 0, "earned": myStageMask&g.Bit != 0,
		})
	}
	personal := make([]gin.H, 0, len(wendao.AlliancePersonalGoals))
	for _, g := range wendao.AlliancePersonalGoals {
		cost, pills := wendao.AlliancePersonalReward(level, g.Bit)
		personal = append(personal, gin.H{
			"id": g.Id, "attacks": g.Attacks,
			"stone": cost.Stone, "rep": cost.Rep, "pills": pills,
			"done": myAttacks >= g.Attacks, "earned": myPersonalMask&g.Bit != 0,
		})
	}
	boss := gin.H{
		"level": level, "hp": hp, "max_hp": maxHp, "kills": alliance.BossKills,
		"kind": kind, "stage_mask": stageMask,
		"attackers": attackers, "other_attackers": otherAttackers,
		"weekly_report": report,
		"my_attacks":    myAttacks, "stages": stages, "personal": personal,
	}
	if rec := save.Sect.AllianceBoss; rec != nil {
		day = max(day, rec.AssistDay)
	}
	assistUsed, assistedIds := save.Sect.AllianceAssistState(day)
	vaultBought := save.Sect.AllianceVaultBought(serverWeek)
	vault := make([]gin.H, 0, len(wendao.AllianceVaultGoods))
	for _, g := range wendao.AllianceVaultGoods {
		bought := vaultBought[g.Id]
		vault = append(vault, gin.H{
			"id":           g.Id,
			"kind":         g.Kind,
			"item":         g.Item,
			"amount":       g.Amount,
			"cost":         g.Cost,
			"min_level":    g.MinLevel,
			"weekly_limit": g.WeeklyLimit,
			"bought":       bought,
			"remaining":    max(g.WeeklyLimit-bought, 0),
			"unlocked":     alliance.Level >= g.MinLevel,
		})
	}
	view["alliance"] = alliance
	view["member"] = member
	view["members"] = members
	view["names"] = names
	view["boss"] = boss
	view["array"] = report.Array(myAttacks)
	bounties := alliance.WeeklyBounties(serverWeek)
	view["bounties"] = save.Sect.AllianceBounties(serverWeek, bounties, member.UserId)
	view["bounty_active"] = bounties.Active(member.UserId)
	view["cap"] = wendao.AllianceCap(alliance.Level)
	view["upgrade_cost"] = wendao.AllianceUpgradeFunds(alliance.Level)
	view["assist_used"] = assistUsed
	view["assist_limit"] = wendao.AllianceAssistDailyLimit
	view["assisted_ids"] = assistedIds
	view["vault"] = vault
	view["vault_bought"] = vaultBought
	view["has_hero"] = save.Hero != nil
	utcDay := snapshot.at.UTC().Format(time.DateOnly)
	wishState := wendao.ReadAllianceWish(alliance.WishState, utcDay)
	view["wish"] = wishState.View(member.UserId, save.Sect, names)
	view["gift"] = wendao.ReadAllianceGift(alliance.GiftState, utcDay).View(member.UserId, save.Sect)
	view["mentor"] = wendao.ReadAllianceMentor(alliance.MentorState, utcDay).View(member.UserId, save, snapshot.at.Unix())
}

func getSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	view, err := sectAllianceView(c.GetInt("id"), false)
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	common.ApiSuccess(c, view)
}

// respondSectAlliance 在一次仙盟操作之后回应最新的仙盟页，以及(改了宗门时)最新的宗门。
func respondSectAlliance(c *gin.Context, extra gin.H) {
	view, err := sectAllianceView(c.GetInt("id"), true)
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	for key, value := range extra {
		view[key] = value
	}
	common.ApiSuccess(c, view)
}

// cleanAllianceText 去掉首尾空白，不接受控制字符与超过 maxRunes 个字的文字。
func cleanAllianceText(text string, maxRunes int) (string, bool) {
	text = strings.TrimSpace(text)
	if utf8.RuneCountInString(text) > maxRunes || !utf8.ValidString(text) {
		return "", false
	}
	for _, r := range text {
		if unicode.IsControl(r) {
			return "", false
		}
	}
	return text, true
}

// createSectAlliance 建一个仙盟：主殿要到 AllianceMinHall 级，花费从宗门里扣。
func createSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	name, ok := cleanAllianceText(req.Name, wendao.AllianceNameMaxRunes)
	if !ok || name == "" {
		common.ApiErrorI18n(c, i18n.MsgGameAllianceName)
		return
	}
	userId := c.GetInt("id")
	if _, member, err := model.GetSectAllianceOf(userId); err != nil || member != nil {
		if err != nil {
			common.ApiError(c, err)
			return
		}
		common.ApiErrorI18n(c, i18n.MsgGameAllianceJoined)
		return
	}
	_, err := model.CreateSectAllianceWithClock(userId, name, sectAllianceNow, sectAllianceBoss, func(data string, at model.SectAllianceTime) (string, model.SectAllianceCarry, error) {
		var carry model.SectAllianceCarry
		updated, err := updateSectSave(data, func(s *wendao.Sect) error {
			var err error
			carry, err = sectAllianceCarry(s, at.Week)
			if err != nil {
				return err
			}
			s.Tick(at.Now)
			return s.FoundAlliance()
		})
		return updated, carry, err
	})
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

func joinSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Id int `json:"id"`
	}
	if decodeGameRequest(c, &req) != nil || req.Id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userId := c.GetInt("id")
	if err := model.JoinSectAllianceWithClock(userId, req.Id, sectAllianceNow, sectAllianceBoss, wendao.AllianceCap, readSectAllianceCarry); err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

// leaveSectAlliance 退出仙盟(user_id 为空或是自己)，或者由盟主把一名成员请出仙盟。
func leaveSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		UserId             int  `json:"user_id"`
		ExpectedAllianceID uint `json:"expected_alliance_id"`
	}
	if decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userId := c.GetInt("id")
	target := req.UserId
	if target == 0 {
		target = userId
	}
	if err := model.LeaveSectAlliance(userId, target, req.ExpectedAllianceID, syncSectAllianceBossSave); err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

// donateSectAlliance 把宗门的灵石、灵草与玄铁捐给仙盟，折成盟资与自己的贡献。
func donateSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		wendao.Cost
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || wendao.DonationFunds(req.Cost) <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_donate", req.Cost)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	// 收据与捐献在同一个事务里：网络断了重发同一次捐献时不会再捐一份。
	_, err = model.DonateSectAlliance(c.GetInt("id"), sectAllianceNow, sectAllianceBoss,
		func(data string, at model.SectAllianceTime) (string, int64, error) {
			now := at.Now
			var funds int64
			updated, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
				if err := save.Admit(req.RequestId, sum, now); err != nil {
					return err
				}
				if save.Sect == nil {
					return wendao.ErrUnavailable
				}
				save.Sect.Tick(now)
				var err error
				funds, err = save.Sect.Donate(req.Cost)
				return err
			})
			return updated, funds, err
		})
	if errors.Is(err, wendao.ErrReplayed) {
		respondSectAlliance(c, gin.H{"replayed": true})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

// assistSectAlliance 同门灵气互助：每天最多 3 次(同一位同门每天 1 次、不能互助自己)，自己获灵石 80 + 声望 10，
// 同时在仙盟事务内加 20 盟资与 20 个人贡献(不发游戏币)，支持 request_id 幂等。
func assistSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		TargetUserId int    `json:"target_user_id"`
		RequestId    string `json:"request_id,omitempty"`
	}
	userId := c.GetInt("id")
	if decodeGameRequest(c, &req) != nil || req.TargetUserId <= 0 || req.TargetUserId == userId {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_assist", struct {
		TargetUserId int `json:"target_user_id"`
	}{TargetUserId: req.TargetUserId})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var evs []wendao.Ev
	_, err = model.AssistSectAlliance(userId, req.TargetUserId,
		wendao.AllianceAssistFunds, wendao.AllianceAssistContrib, sectAllianceNow, sectAllianceBoss,
		func(data string, at model.SectAllianceTime) (string, error) {
			now, day := at.Now, at.Day
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				if err := save.Admit(req.RequestId, sum, now); err != nil {
					return err
				}
				if save.Sect == nil || !save.Sect.IsFounded() {
					return wendao.ErrUnavailable
				}
				save.Sect.Tick(now)
				var assistErr error
				evs, assistErr = save.Sect.AssistAllianceMember(req.TargetUserId, day)
				return assistErr
			})
		})
	if errors.Is(err, wendao.ErrReplayed) {
		respondSectAlliance(c, gin.H{"replayed": true, "events": []wendao.Ev{}, "assisted_user_id": req.TargetUserId})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	if evs == nil {
		evs = []wendao.Ev{}
	}
	respondSectAlliance(c, gin.H{"events": evs, "assisted_user_id": req.TargetUserId})
}

// buySectAllianceVault 仙盟藏宝库兑换：花成员个人仙盟贡献兑换器魂、丹药或灵药（零游戏币），周限购跨盟保留，支持 request_id 幂等。
func buySectAllianceVault(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		SupportsRefresh bool   `json:"supports_refresh,omitempty"`
		Item            string `json:"item"`
		RequestId       string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	good, ok := wendao.AllianceVaultGoodOf(req.Item)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_vault_buy", struct {
		Item string `json:"item"`
	}{Item: req.Item})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userId := c.GetInt("id")
	var snapshot sectAllianceSnapshot
	var evs []wendao.Ev
	snapshot.alliance, snapshot.member, err = model.RedeemSectAllianceVault(userId, func(data string, allianceLevel int, contribution int64) (string, int64, error) {
		snapshot.at = wendaoNow()
		now := snapshot.at.Unix()
		updated, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
			snapshot.save = save
			if err := save.Admit(req.RequestId, sum, now); err != nil {
				return err
			}
			if save.Sect == nil || !save.Sect.IsFounded() {
				return wendao.ErrUnavailable
			}
			save.Sect.Tick(now)
			save.TickHero(now)
			var redeemErr error
			_, evs, redeemErr = save.RedeemAllianceVault(good.Id, allianceLevel, contribution, sectAllianceWeekAt(snapshot.at))
			return redeemErr
		})
		return updated, good.Cost, err
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondAllianceError(c, err)
		return
	}

	// 购买已提交或有有效收据。刷新失败只影响视图，不能把它报成可重新购买的失败。
	view, readErr := sectAllianceView(userId, true)
	if readErr != nil {
		view = gin.H{}
		if !req.SupportsRefresh {
			// 旧页面直接替换整个视图，使用锁内快照，成员列表至少包含自己。
			view = sectAllianceBaseView(userId, snapshot.at)
			snapshot.populate(view, []model.SectAllianceMember{*snapshot.member}, map[int]string{})
			if snapshot.save.Sect != nil {
				view["sect"] = snapshot.save.Sect.ViewForUser(userId, snapshot.at.Unix())
			}
		} else if !replayed {
			week := sectAllianceWeekAt(snapshot.at)
			view["member"] = snapshot.member
			view["week"] = week
			view["vault_bought"] = snapshot.save.Sect.AllianceVaultBought(week)
		}
		view["refresh_required"] = true
	}
	view["vault_item"] = good.Id
	if replayed {
		view["replayed"], view["events"] = true, []wendao.Ev{}
	} else {
		view["vault_cost"], view["events"] = good.Cost, evs
		if snapshot.save.Hero != nil {
			view["hero_essence"] = snapshot.save.Hero.Essence
		}
	}
	common.ApiSuccess(c, view)
}

func upgradeSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedAllianceID *int `json:"expected_alliance_id"`
		ExpectedLevel      *int `json:"expected_level"`
	}
	if c.Request.ContentLength != 0 && decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, err := model.UpgradeSectAlliance(c.GetInt("id"), req.ExpectedAllianceID, req.ExpectedLevel, wendao.AllianceUpgradeFunds); err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

func setSectAllianceNotice(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Notice string `json:"notice"`
	}
	if decodeGameRequest(c, &req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	notice, ok := cleanAllianceText(req.Notice, sectAllianceNoticeRunes)
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if err := model.SetSectAllianceNotice(c.GetInt("id"), notice); err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, nil)
}

// attackSectAlliance 派弟子讨伐本周的 Boss(每人每天一次)，伤害按出战弟子的生命总和叠加本周首领机制算，奖励先记在仙盟里待领。
func attackSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Team      []int  `json:"team"`
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || len(req.Team) == 0 || len(req.Team) > wendao.TeamSize {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendao.RequestSum(struct {
		Action string `json:"action"`
		Team   []int  `json:"team"`
	}{Action: "alliance_attack", Team: req.Team})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.AttackSectAllianceBossWithClock(c.GetInt("id"), sectAllianceNow, sectAllianceBoss,
		func(data string, ctx model.SectAllianceAttackCtx) (model.SectAllianceAttackPlan, error) {
			now := ctx.At.Now
			var calc wendao.AllianceAttackCalc
			updated, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
				if err := save.Admit(req.RequestId, sum, now); err != nil {
					return err
				}
				if save.Sect == nil || !save.Sect.IsFounded() {
					return wendao.ErrUnavailable
				}
				rec := save.Sect.AllianceBoss
				if ctx.StaleWeek || (rec != nil && ctx.At.Week < rec.Week) {
					return wendao.ErrStaleState
				}
				if ctx.AlreadyAttacked || (rec != nil && ctx.At.Day <= rec.AttackDay) {
					return model.ErrSectAllianceAttacked
				}
				save.Sect.Tick(now)
				var err error
				calc, err = save.Sect.AllianceAttackWithBoss(req.Team, now, wendao.AllianceBossContext{
					Kind:           ctx.BossKind,
					Hp:             ctx.BossHp,
					MaxHp:          ctx.BossMaxHp,
					PriorAttackers: ctx.PriorAttackers,
				})
				return err
			})
			return model.SectAllianceAttackPlan{
				SaveData: updated, BaseDamage: calc.BaseDamage, BonusPct: calc.BonusPct, Damage: calc.Damage,
			}, err
		},
		func(damage int64) (int, int) {
			reward := wendao.AllianceAttackReward(damage)
			return reward.Stone, reward.Rep
		},
		syncSectAllianceBossSave)
	if errors.Is(err, wendao.ErrReplayed) {
		respondSectAlliance(c, gin.H{"replayed": true})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, gin.H{"attack": result})
}

// claimSectAlliance 把讨伐、全盟协作阶段、个人周目标与击杀攒下的奖励领进宗门。
func claimSectAlliance(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		RequestId string `json:"request_id,omitempty"`
	}
	// 兼容旧版空请求。分块传输的长度未知，也必须解析完整请求以保留重放编号。
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, gameRequestMaxBytes))
	if err != nil || (len(body) > 0 && common.Unmarshal(body, &req) != nil) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendao.RequestSum("alliance_claim")
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var evs []wendao.Ev
	err = model.ClaimSectAllianceRewards(c.GetInt("id"), func(data string, m *model.SectAllianceMember) (string, error) {
		now := wendaoNow().Unix()
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(req.RequestId, sum, now); err != nil {
				return err
			}
			if m.PendingStone == 0 && m.PendingRep == 0 && m.PendingPills == 0 {
				return model.ErrSectAllianceNothing
			}
			if save.Sect == nil || !save.Sect.IsFounded() {
				return wendao.ErrUnavailable
			}
			save.Sect.Tick(now)
			// 成员行会整笔清零。按自然产出后的实际增量核对，满仓或仅部分入账都回滚。
			before, pills := save.Sect.Res, save.Sect.Pills[wendao.PillBreak]
			evs = save.Sect.ClaimAlliance(wendao.Cost{Stone: m.PendingStone, Rep: m.PendingRep}, m.PendingPills)
			if len(evs) == 0 || save.Sect.Res.Stone-before.Stone != m.PendingStone ||
				save.Sect.Res.Rep-before.Rep != m.PendingRep || save.Sect.Pills[wendao.PillBreak]-pills != m.PendingPills {
				return wendao.ErrItemLimit
			}
			save.Sect.SyncAllianceBoss(m.Week, m.AttackDay, m.WeekAttacks, m.WeekStageMask, m.WeekPersonalMask)
			return nil
		})
	})
	if errors.Is(err, wendao.ErrReplayed) {
		respondSectAlliance(c, gin.H{"replayed": true, "events": []wendao.Ev{}})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, gin.H{"events": evs})
}

// claimSectAllianceBounty 领取一档或全部已达标的周悬赏。请求收据先于周次校验，跨周重试也不会误领新一周的奖励。
func claimSectAllianceBounty(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		BountyIndex  *int   `json:"bounty_index"`
		ExpectedWeek string `json:"expected_week"`
		RequestId    string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || req.BountyIndex == nil || *req.BountyIndex < -1 ||
		*req.BountyIndex >= wendao.AllianceBountyCount || req.ExpectedWeek == "" || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	sum, err := wendaoRequestSum("alliance_bounty_claim", req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userId := c.GetInt("id")
	var evs []wendao.Ev
	var contribution int64
	err = model.ClaimSectAllianceBounty(userId, func(data string, alliance *model.SectAlliance) (string, int64, error) {
		at := sectAllianceNow()
		updated, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(requestId, sum, at.Now); err != nil {
				return err
			}
			if at.Week != req.ExpectedWeek || at.Week < alliance.Week {
				return wendao.ErrStaleState
			}
			if save.Sect == nil || !save.Sect.IsFounded() {
				return wendao.ErrUnavailable
			}
			save.Sect.Tick(at.Now)
			var claimErr error
			contribution, evs, claimErr = save.Sect.ClaimAllianceBounty(
				at.Week, alliance.WeeklyBounties(at.Week), userId, *req.BountyIndex, requestId)
			return claimErr
		})
		return updated, contribution, err
	})
	if errors.Is(err, wendao.ErrReplayed) {
		respondSectAlliance(c, gin.H{"replayed": true, "events": []wendao.Ev{}})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAlliance(c, gin.H{"events": evs, "bounty_contribution": contribution})
}

// toastSectAllianceBanquet 举杯与补领共用同一个按日签收的操作。
func toastSectAllianceBanquet(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedDay string `json:"expected_day"`
		RequestId   string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_banquet_toast", req.ExpectedDay)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.ToastSectAllianceBanquet(c.GetInt("id"), req.ExpectedDay, req.RequestId, sum, sectAllianceNow)
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	// 沿用宗门页的离线产出预览，只改事务提交后的响应快照，不额外查盟或写榜单。
	result.Sect.AllianceLevel = result.AllianceLevel
	result.Sect.Tick(result.Now)
	common.ApiSuccess(c, gin.H{
		"alliance_id": result.AllianceId, "banquet": result.Banquet, "sect": result.Sect.ViewForUser(c.GetInt("id"), result.Now),
		"replayed": result.Replayed, "events": result.Events,
	})
}

func respondSectAllianceWish(c *gin.Context, result *model.SectAllianceWishResult, err error) {
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	// 与论道宴一致，离线产出仅用于显示，不提前结算到存档。
	result.Sect.AllianceLevel = result.AllianceLevel
	result.Sect.Tick(result.Now)
	view := gin.H{
		"alliance_id": result.AllianceId, "wish": result.Wish, "sect": result.Sect.View(result.Now),
		"replayed": result.Replayed, "events": result.Events,
	}
	if result.Contribution != nil {
		view["contribution"] = *result.Contribution
	}
	common.ApiSuccess(c, view)
}

func publishSectAllianceWish(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedDay string `json:"expected_day"`
		Kind        string `json:"kind"`
		RequestId   string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || strings.TrimSpace(req.Kind) == "" || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_wish_publish", struct {
		ExpectedDay string `json:"expected_day"`
		Kind        string `json:"kind"`
	}{req.ExpectedDay, req.Kind})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.PublishSectAllianceWish(c.GetInt("id"), req.ExpectedDay, req.Kind, req.RequestId, sum, sectAllianceUTCNow)
	respondSectAllianceWish(c, result, err)
}

func boostSectAllianceWish(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedDay  string `json:"expected_day"`
		TargetUserId int    `json:"target_user_id"`
		RequestId    string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || req.TargetUserId <= 0 || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_wish_boost", struct {
		ExpectedDay  string `json:"expected_day"`
		TargetUserId int    `json:"target_user_id"`
	}{req.ExpectedDay, req.TargetUserId})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.BoostSectAllianceWish(c.GetInt("id"), req.TargetUserId, req.ExpectedDay, req.RequestId, sum, sectAllianceUTCNow)
	respondSectAllianceWish(c, result, err)
}

func claimSectAllianceWish(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedDay string `json:"expected_day"`
		RequestId   string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_wish_claim", req.ExpectedDay)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.ClaimSectAllianceWish(c.GetInt("id"), req.ExpectedDay, req.RequestId, sum, sectAllianceUTCNow)
	respondSectAllianceWish(c, result, err)
}

// infuseSectAllianceAstrolabe 每个 UTC 日注灵一次，奖励宗门灵石与仙盟贡献。
func infuseSectAllianceAstrolabe(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedDay  string `json:"expected_day"`
		ExpectedWeek string `json:"expected_week"`
		RequestId    string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || req.ExpectedWeek == "" || strings.TrimSpace(req.RequestId) == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("alliance_astrolabe_infuse", struct {
		ExpectedDay  string `json:"expected_day"`
		ExpectedWeek string `json:"expected_week"`
	}{req.ExpectedDay, req.ExpectedWeek})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.InfuseSectAllianceAstrolabe(c.GetInt("id"), req.ExpectedDay, req.ExpectedWeek, req.RequestId, sum, sectAllianceAstrolabeNow)
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAllianceAstrolabe(c, result)
}

// claimSectAllianceAstrolabe 单领绑定档位，合领绑定页面星辉数。
// 通用收据过期或被挤出后，旧合领请求也不能领走后来才解锁的档位。
func claimSectAllianceAstrolabe(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		ExpectedWeek   string `json:"expected_week"`
		Tier           *int   `json:"tier"`
		ExpectedPoints *int   `json:"expected_points"`
		RequestId      string `json:"request_id"`
	}
	if decodeGameRequest(c, &req) != nil || req.ExpectedWeek == "" || strings.TrimSpace(req.RequestId) == "" ||
		(req.Tier != nil && (*req.Tier < -1 || *req.Tier >= wendao.AllianceAstrolabeTierCount)) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	tier := -1
	if req.Tier != nil {
		tier = *req.Tier
	}
	if (tier == -1) != (req.ExpectedPoints != nil) || (req.ExpectedPoints != nil && *req.ExpectedPoints < 0) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	claim := model.SectAllianceAstrolabeClaim{Tier: tier, ExpectedPoints: req.ExpectedPoints}
	sum, err := wendaoRequestSum("alliance_astrolabe_claim", struct {
		ExpectedWeek string `json:"expected_week"`
		model.SectAllianceAstrolabeClaim
	}{req.ExpectedWeek, claim})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.ClaimSectAllianceAstrolabe(c.GetInt("id"), req.ExpectedWeek, claim, req.RequestId, sum, sectAllianceAstrolabeNow)
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	respondSectAllianceAstrolabe(c, result)
}

func respondSectAllianceAstrolabe(c *gin.Context, result *model.SectAllianceAstrolabeResult) {
	// 与仙盟宴席一致，离线产出只在已提交的快照上预览。
	result.Sect.AllianceLevel = result.AllianceLevel
	result.Sect.Tick(result.Now)
	common.ApiSuccess(c, gin.H{
		"alliance_id": result.AllianceId, "astrolabe": result.Astrolabe,
		"member_contribution": result.MemberContribution,
		"sect":                result.Sect.ViewForUser(c.GetInt("id"), result.Now),
		"replayed":            result.Replayed, "events": result.Events,
		"astrolabe_contribution": result.Contribution,
	})
}

// 投赠和领取的操作类型由路由指定，收据绑定操作与页面上的 UTC 日。
func sectAllianceGift(action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !requireGameEnabled(c, wendaoGame) {
			return
		}
		var req wendao.AllianceGiftRequest
		if decodeGameRequest(c, &req) != nil || req.ExpectedDay == "" || strings.TrimSpace(req.RequestID) == "" ||
			(req.ExpectedAllianceID != nil && *req.ExpectedAllianceID <= 0) {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		req.Action = action
		sum, err := wendaoRequestSum("alliance_gift_"+action, req.ExpectedDay)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		result, err := model.UpdateSectAllianceGift(c.GetInt("id"), req, sum, sectAllianceUTCNow)
		if err != nil {
			respondAllianceError(c, err)
			return
		}
		// 只在提交后的页面快照上预览离线产出。
		result.Sect.AllianceLevel = result.AllianceLevel
		result.Sect.Tick(result.Now)
		common.ApiSuccess(c, gin.H{
			"alliance_id": result.AllianceId, "gift": result.Gift,
			"member_contribution": result.MemberContribution,
			"sect":                result.Sect.ViewForUser(c.GetInt("id"), result.Now),
			"replayed":            result.Replayed, "events": result.Events,
		})
	}
}

func actSectAllianceMentor(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userID := c.GetInt("id")
	var req wendao.AllianceMentorRequest
	if decodeGameRequest(c, &req) != nil || !req.Valid(userID) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	body := req
	body.RequestID = ""
	sum, err := wendaoRequestSum("alliance_mentor", body)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result, err := model.UpdateSectAllianceMentor(userID, req, sum, sectAllianceUTCNow)
	if errors.Is(err, wendao.ErrItemLimit) {
		// 双方任一仓库已满时，客户端可按错误码提示参悟次数仍保留。
		const code = i18n.MsgGameShopItemLimit
		c.JSON(http.StatusOK, gin.H{"success": false, "code": code, "message": common.TranslateMessage(c, code)})
		return
	}
	if err != nil {
		respondAllianceError(c, err)
		return
	}
	// 只在已提交的本人快照上预览离线产出，授业回礼不推进对方的修炼时钟。
	result.Sect.AllianceLevel = result.AllianceLevel
	result.Sect.Tick(result.Now)
	common.ApiSuccess(c, gin.H{
		"alliance_id": result.AllianceId, "mentor": result.Mentor,
		"member_contribution": result.MemberContribution,
		"sect":                result.Sect.ViewForUser(userID, result.Now),
		"replayed":            result.Replayed, "events": result.Events,
	})
}
