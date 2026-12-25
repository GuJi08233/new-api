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
func respondSectManagement(c *gin.Context, save *wendao.Save, now int64, events []wendao.Ev, replayed bool) {
	if events == nil {
		events = []wendao.Ev{}
	}
	view := save.OutpostView(now)
	lineage := save.LineageView(now)
	answer := gin.H{"sect": nil, "standing": save.PathView(gameCenterDay()), "outposts": view, "lineage": lineage, "events": events}
	if save.Sect != nil {
		answer["sect"] = save.Sect.View(now)
	}
	if replayed {
		answer["replayed"] = true
	}

	if view != nil || lineage != nil {
		userId := c.GetInt("id")
		sessions, err := model.GetPlayingGameSessions(userId, []string{sectTournamentGame, sectArenaGame}, now-skillSessionTTL)
		var busy []int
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
	common.ApiSuccess(c, answer)
}

// previewSectManagement 只在读档副本上结算，查询和重放都展示同一时刻的进度，不重复发放事件。
func previewSectManagement(save *wendao.Save, now int64) {
	rollWendaoDaily(save)
	if save.Sect != nil {
		save.Sect.Tick(now)
	}
	save.TickHero(now)
}

func getSectOutpost(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	save, err := loadWendaoSave(c.GetInt("id"))
	if err != nil {
		respondSectError(c, err)
		return
	}
	now := common.GetTimestamp()
	previewSectManagement(save, now)
	respondSectManagement(c, save, now, nil, false)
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
	allianceLevel, err := model.GetSectAllianceLevel(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var current *wendao.Save
	var events []wendao.Ev
	_, err = model.UpdateGameSaveWithSessions(userId, wendao.SaveKey, []string{sectTournamentGame, sectArenaGame}, now-skillSessionTTL,
		func(data string, sessions []*model.GameSession) (string, error) {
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
		previewSectManagement(current, now)
	}
	respondSectManagement(c, current, now, events, replayed)
}
