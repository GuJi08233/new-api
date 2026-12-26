package controller

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

func registerTravelRoutes(group *gin.RouterGroup) {
	group.GET("", middleware.GamePollRateLimit("wendao-world"), getWorldActivities)
	group.POST("/action", middleware.GameActionRateLimit("wendao-travel"), actTravel)
}

// worldActivityAnswer 与历练共用主角和储物处概况，游历只预览收益，结束时才真正入账。
func worldActivityAnswer(save *wendao.Save, now int64, riftActive bool, userID int) gin.H {
	return worldActivityView(save, now, riftActive, false, userID)
}

func worldActivityView(save *wendao.Save, now int64, riftActive, summary bool, userID int) gin.H {
	day := model.GameCenterDay(time.Unix(now, 0))
	// 灵潮取功课和主角日键中较新的一天。只调整视图副本的日键，避免预览时重抽功课或刷新契约。
	preview := *save
	if save.Sect != nil && save.Sect.Daily.Day != day {
		sect := *save.Sect
		// 灵潮需要预览日期，但其他日期的功课不能参与当天活跃度计算。
		sect.Daily = wendao.Daily{Day: day}
		preview.Sect = &sect
	}
	if save.Hero != nil && save.Hero.Day > day {
		hero := *save.Hero
		// RollDaily 会清空灵树今日次数，不能透过浅拷贝改写原存档。
		if hero.SpiritTree != nil {
			tree := *hero.SpiritTree
			hero.SpiritTree = &tree
		}
		hero.RollDaily(day)
		preview.Hero = &hero
	}
	travel, meditation := preview.TravelView(now), preview.MeditationView(now)
	var answer gin.H
	if summary {
		// 心跳只计算可直接合入主角的动态字段。活动结束时显式发 null，清掉客户端上一次的活动。
		answer = heroResources(&preview)
		answer["summary"] = true
		if h := preview.Hero; h != nil && preview.Sect != nil {
			var hunt *wendao.BeastHuntView
			if !save.ActivityClockAhead(now) {
				hunt = h.BeastHuntView(now)
			}
			answer["hero"] = gin.H{
				"now": now, "identity": preview.Identity(), "class": h.Class,
				"realm": h.Realm, "layer": h.Layer, "steps": h.Steps,
				"exp": h.Exp, "need": wendao.ExpNeed(h.Realm, h.Layer), "rate": h.IdleRate(preview.Sect),
				"bottleneck": h.Bottleneck(), "qi_ready": h.QiReady, "essence": h.Essence,
				"tide": h.TideView(day), "battle": h.BattleView(),
				"travel": travel.Active, "meditation": meditation.Active,
				"heart_mirror":    h.HeartMirrorView(userID, now),
				"array_tuning":    h.ArrayTuningView(preview.Sect, userID, now),
				"leyline_gather":  save.LeylineGatherView(userID, now),
				"forge_temper":    save.ForgeTemperView(userID, now),
				"relic_dig":       save.RelicDigView(userID, now),
				"realm_compass":   save.RealmCompassView(userID, now),
				"stele_cipher":    save.SteleCipherView(userID, now),
				"beast_hunt":      hunt,
				"beast_formation": save.BeastFormationView(userID, now),
				"curio_box":       h.CurioBoxView(now),
				"duel_insight":    h.DuelInsightView(userID, now),
				"spar_bounty":     save.SparBountyView(userID, now),
				"incense":         h.CaveIncenseView(preview.Sect, now),
				// 无效盘面也要显式返回 null，避免合并摘要后保留旧星位。
				"star_observatory": save.StarObservatoryView(userID, now),
				"beast_lure_marks": save.BeastLureMarks(userID, now),
			}
		}
	} else {
		answer = heroView(&preview, now, day, userID)
		// 图鉴独立于各活动共用的 travel 信封，心跳不传风物条目。
		answer["atlas"] = preview.TravelAtlasView()
	}
	answer["travel"], answer["meditation"], answer["rift_active"] = travel, meditation, riftActive
	return answer
}

func getWorldActivities(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	save, err := loadWendaoSave(c.GetInt("id"))
	if err != nil {
		respondSectError(c, err)
		return
	}
	playing, err := model.GetPlayingGameSession(c.GetInt("id"), riftGame)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	now := wendaoNow().Unix()
	save.TickHero(now)
	summary := c.Query("summary") == "1" || c.Query("view") == "summary"
	common.ApiSuccess(c, worldActivityView(save, now, playing != nil && now-playing.CreatedAt <= riftRunTTL, summary, c.GetInt("id")))
}

// actTravel 的奖励、行程 token 与请求收据在同一个事务里改写；开始游历与九幽开局还锁住同一份存档，堵住双页面同时出发。
func actTravel(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Action    string `json:"action"`
		Region    *int   `json:"region,omitempty"`
		Token     string `json:"token,omitempty"`
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || (req.Action != "start" && req.Action != "finish") ||
		(req.Action == "start" && req.Region == nil) || (req.Action == "finish" && req.Token == "") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	requestId := req.RequestId
	req.RequestId = ""
	sum, err := wendaoRequestSum("travel", req)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var loot *wendao.TravelLoot
	answer := updateWorldActivity(c, req.Action, requestId, sum, func(save *wendao.Save, now int64) error {
		if req.Action == "start" {
			return save.StartTravel(*req.Region, now)
		}
		var err error
		loot, err = save.FinishTravel(req.Token, now)
		if err != nil {
			return err
		}
		if receipt := save.Receipt(requestId); receipt != nil {
			receipt.TravelLoot = loot
		}
		return nil
	})
	if answer == nil {
		return
	}
	if loot != nil {
		answer["loot"] = loot
	}
	common.ApiSuccess(c, answer)
}

// updateWorldActivity 在同一存档锁内判重、换日、结清旧活动并切换活动。重放只预览锁内读出的存档。
func updateWorldActivity(c *gin.Context, action, requestId, sum string, apply func(*wendao.Save, int64) error) gin.H {
	userId := c.GetInt("id")
	sessionGame := ""
	if action == "start" {
		sessionGame = riftGame
	}
	var now int64
	var current *wendao.Save
	err := model.UpdateWendaoActivityWithCutoff(userId, sessionGame, func(data string, allianceLevel int) (string, int64, error) {
		now = wendaoNow().Unix()
		next, err := wendao.UpdateSave(data, func(save *wendao.Save) error {
			current = save
			if err := save.Admit(requestId, sum, now); err != nil {
				return err
			}
			if save.Hero == nil || save.Sect == nil {
				return wendao.ErrUnavailable
			}
			if err := advanceWendaoActivityClock(save, now); err != nil {
				return err
			}
			save.SettleBeforeActivity(now, allianceLevel)
			return apply(save, now)
		})
		return next, now - riftRunTTL, err
	})
	replayed := errors.Is(err, wendao.ErrReplayed)
	if errors.Is(err, model.ErrGameRoundOpen) {
		common.ApiErrorI18n(c, i18n.MsgGameRoundOpen)
		return nil
	}
	if err != nil && !replayed {
		respondSectError(c, err)
		return nil
	}
	if replayed {
		current.TickHero(now)
	}
	playing, err := model.GetPlayingGameSession(userId, riftGame)
	if err != nil {
		common.ApiError(c, err)
		return nil
	}
	answer := worldActivityAnswer(current, now, playing != nil && now-playing.CreatedAt <= riftRunTTL, userId)
	if replayed {
		answer["replayed"] = true
		if receipt := current.Receipt(requestId); receipt != nil && receipt.TravelLoot != nil {
			answer["loot"] = receipt.TravelLoot
		}
	}
	return answer
}
