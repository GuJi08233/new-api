package controller

import (
	"errors"
	"fmt"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

// sectOccupiedDisciples 只占用主动出战的弟子；论剑守擂沿用虚影名单，不占用本宗或下院的实际弟子。
func sectOccupiedDisciples(save *wendao.Save, sessions []*model.GameSession) ([]int, error) {
	busy := []int{}
	if save.Hero != nil && save.Hero.Battle != nil {
		busy = append(busy, save.Hero.Battle.Team...)
	}
	for _, session := range sessions {
		state, err := parseSectTournament(session)
		if err != nil {
			return nil, err
		}
		for _, fighter := range state.Tournament.Fighters {
			if fighter != nil && fighter.Id > 0 && !slices.Contains(busy, fighter.Id) {
				busy = append(busy, fighter.Id)
			}
		}
	}
	return busy, nil
}

// respondSectManagement 让同步与下院操作使用同一视图，出战占用只是提示，写操作仍在存档锁内重新判断。
func respondSectManagement(c *gin.Context, save *wendao.Save, now int64, events []wendao.Ev, replayed bool, exam *wendao.WeeklyExamReceipt, brew ...*wendao.GardenBrewResult) {
	userId := c.GetInt("id")
	if replayed {
		if err := previewSectManagement(userId, save, now); err != nil {
			respondSectError(c, err)
			return
		}
	}
	if events == nil {
		events = []wendao.Ev{}
	}
	view := save.OutpostView(now)
	lineage := save.LineageView(now)
	answer := gin.H{"sect": nil, "standing": save.PathView(gameCenterDay()), "outposts": view, "lineage": lineage, "events": events}
	if exam != nil {
		answer["weekly_exam_receipt"] = exam
	}
	if len(brew) > 0 && brew[0] != nil {
		answer["garden_brew_result"] = brew[0]
	}
	if replayed {
		answer["replayed"] = true
	}

	var busy []int
	if save.Sect != nil && save.Sect.IsFounded() {
		sessions, err := model.GetPlayingGameSessions(userId, []string{sectTournamentGame, sectArenaGame}, now-skillSessionTTL)
		if err == nil {
			busy, err = sectOccupiedDisciples(save, sessions)
		}
		if err != nil {
			// 操作可能已提交，名单不可用时仅在本次响应中把所有弟子标为忙碌。
			common.SysError(fmt.Sprintf("failed to load sect disciple occupancy for user %d: %v", userId, err))
			busy = make([]int, 0, len(save.Sect.Disciples))
			for _, d := range save.Sect.Disciples {
				busy = append(busy, d.Id)
			}
		}
		if view != nil {
			view.Busy = busy
		}
		if lineage != nil {
			lineage.Busy = busy
		}
	}
	if save.Sect != nil {
		// 首次打开宗门走只读下院快照，旧档也要能预览当天的游商与丹炉温养。
		save.Sect.RollHaggleBooth(userId, now)
		sect := save.Sect.ViewForUser(userId, now)
		if save.ActivityClockAhead(now) {
			sect.MarketAppraise = nil
		}
		// 宗门视图只知道宗门结算时间。存档心跳或主角修炼领先时也要收起护园入口。
		if sect.GardenWard != nil && (now < save.Seen || (save.Hero != nil && now < save.Hero.Last)) {
			sect.GardenWard.ClockStale = true
		}
		if sect.GardenBrew != nil && (now < save.Seen || (save.Hero != nil && now < save.Hero.Last)) {
			sect.GardenBrew.ClockStale = true
		}
		// 没有主角的旧宗门也能远征，此时没有下院视图可供页面读取占用名单。
		sect.Expedition.Busy = busy
		if patrol := sect.PatrolBounty; patrol != nil {
			if now < save.Seen || (save.Hero != nil && now < save.Hero.Last) {
				patrol.ClockStale = true
			}
			if !patrol.Claimed && len(busy) > 0 && !save.Sect.HasPatrolDisciple(now, busy) {
				sect.PatrolBounty = nil
			}
		}
		answer["sect"] = sect
	}
	common.ApiSuccess(c, answer)
}

// previewSectManagement 只在读档副本上结算，查询和重放都展示同一时刻的进度，不重复发放事件。
func previewSectManagement(userId int, save *wendao.Save, now int64) error {
	rollWendaoDailyAt(save, now)
	if save.Sect != nil {
		level, err := model.GetSectAllianceLevel(userId)
		if err != nil {
			return err
		}
		save.Sect.AllianceLevel = level
		save.Sect.Tick(now)
	}
	save.TickHero(now)
	return nil
}

func getSectOutpost(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userId := c.GetInt("id")
	save, err := loadWendaoSave(userId)
	if err != nil {
		respondSectError(c, err)
		return
	}
	now := wendaoNow().Unix()
	if err := previewSectManagement(userId, save, now); err != nil {
		respondSectError(c, err)
		return
	}
	respondSectManagement(c, save, now, nil, false, nil)
}

// actSectOutpost 的行程 token、收据和资源改动同事务保存；派驻与大比/主动论剑开局共用存档锁，不能穿插双用同一弟子。
func actSectOutpost(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		wendao.OutpostAction
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || (req.Type != "build" && req.Type != "upgrade" && req.Type != "station" && req.Type != "recall") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendao.RequestSum(struct {
		Kind string               `json:"kind"`
		Body wendao.OutpostAction `json:"body"`
	}{Kind: "outpost", Body: req.OutpostAction})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	now, userId := common.GetTimestamp(), c.GetInt("id")
	var current *wendao.Save
	var events []wendao.Ev
	_, err = model.UpdateGameSaveWithSessions(userId, wendao.SaveKey, []string{sectTournamentGame, sectArenaGame}, now-skillSessionTTL,
		func(data string, sessions []*model.GameSession, allianceLevel int) (string, error) {
			return wendao.UpdateSave(data, func(save *wendao.Save) error {
				if err := save.Admit(req.RequestId, sum, now); err != nil {
					return err
				}
				if req.Type == "station" {
					busy, err := sectOccupiedDisciples(save, sessions)
					if err != nil {
						return err
					}
					if slices.Contains(busy, req.Disciple) {
						return wendao.ErrUnavailable
					}
				}
				if save.Sect != nil {
					save.Sect.AllianceLevel = allianceLevel
				}
				rollWendaoDaily(save)
				save.TickHero(now)
				var err error
				events, err = save.OutpostApply(req.OutpostAction, now)
				current = save
				return err
			})
		})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if err != nil && !replayed {
		respondSectError(c, err)
		return
	}
	if replayed {
		current, err = loadWendaoSave(userId)
		if err != nil {
			respondSectError(c, err)
			return
		}
	}
	respondSectManagement(c, current, now, events, replayed, nil)
}
