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

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/gin-gonic/gin"
)

// 问道宗门的论剑：掌门之间的异步对战。守擂阵容与积分存在 sect_arenas 表里，一场挑战是一局存在 sect_arena 标识下的对局，
// 规则与大比的斗法相同(见 pkg/sect/arena.go)。论剑不发游戏币，只发宗门资源；积分只用来排名与匹配对手。

const sectArenaGame = model.SectArenaGame

func arenaSeason() string {
	return wendao.ArenaSeasonOfDay(gameCenterDay())
}

const (
	// sectArenaOpponents 是论剑页列出几个积分相近的对手。
	sectArenaOpponents = 6
	// sectArenaTop 是论剑榜显示前几名。
	sectArenaTop = 20
	// sectArenaBattles 是最近战报显示几条。
	sectArenaBattles = 10
)

// sectArenaLineup 读出守擂阵容(弟子编号)。
func sectArenaLineup(row *model.SectArena) []int {
	var ids []int
	if row == nil || row.Lineup == "" {
		return ids
	}
	if err := common.UnmarshalJsonStr(row.Lineup, &ids); err != nil {
		return nil
	}
	return ids
}

// loadSectArenaDefenders 按守擂宗门现在的实力排出它的守擂弟子。没有宗门、没设阵容或阵容里的弟子都走了时返回空。
func loadSectArenaDefenders(row *model.SectArena) ([]*wendao.Fighter, error) {
	ids := sectArenaLineup(row)
	if len(ids) == 0 {
		return nil, nil
	}
	data, err := model.GetGameSave(row.UserId, wendao.SaveKey)
	if err != nil {
		return nil, err
	}
	s, err := wendao.ParseSect(data)
	if err != nil || s == nil {
		return nil, err
	}
	return s.ArenaDefenders(ids), nil
}

// getSectArena 是论剑页：自己的积分与守擂阵容、积分相近的对手(连同他们的守擂弟子)、论剑榜与最近战报。
func getSectArena(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	userId := c.GetInt("id")
	me, err := model.GetSectArena(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	rating := model.SectArenaStartRating
	currentRating := 0
	var mine gin.H
	if me != nil {
		rating = me.Rating
		currentRating = me.Rating
		defenders, err := loadSectArenaDefenders(me)
		if err != nil {
			respondSectError(c, err)
			return
		}
		// 自己的守擂战力按现在的实力展示，GET 保持只读不写库。
		if power := wendao.ArenaPower(defenders); power != me.Power && len(defenders) > 0 {
			me.Power = power
		}
		mine = gin.H{"row": me, "lineup": sectArenaLineup(me), "rank": wendao.ArenaRankOf(me.Rating)}
	}
	mySaveData, err := model.GetGameSave(userId, wendao.SaveKey)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	mySect, err := wendao.ParseSect(mySaveData)
	if err != nil {
		respondSectError(c, err)
		return
	}
	seasonSummary := mySect.ArenaSeasonSummary(arenaSeason(), currentRating)
	opponents, err := model.ListSectArenaOpponents(userId, rating, sectArenaOpponents)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	top, err := model.ListSectArenaTop(sectArenaTop)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	battles, err := model.ListSectArenaBattles(userId, sectArenaBattles)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	ids := []int{userId}
	for _, row := range append(append([]model.SectArena{}, opponents...), top...) {
		ids = append(ids, row.UserId)
	}
	for _, battle := range battles {
		ids = append(ids, battle.Attacker, battle.Defender)
	}
	names, err := model.GetGameDisplayNames(ids)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	oppIds := make([]int, 0, len(opponents))
	for i := range opponents {
		oppIds = append(oppIds, opponents[i].UserId)
	}
	oppSaves, err := model.ListGameSaves(wendao.SaveKey, oppIds)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	saveByUser := make(map[int]string, len(oppSaves))
	for _, sv := range oppSaves {
		saveByUser[sv.UserId] = sv.Data
	}
	opponentViews := make([]gin.H, 0, len(opponents))
	for i := range opponents {
		lineup := sectArenaLineup(&opponents[i])
		if len(lineup) == 0 {
			continue
		}
		s, err := wendao.ParseSect(saveByUser[opponents[i].UserId])
		if err != nil {
			respondSectError(c, err)
			return
		}
		if s == nil {
			continue
		}
		defenders := s.ArenaDefenders(lineup)
		if len(defenders) == 0 {
			continue
		}
		opponentViews = append(opponentViews, gin.H{"row": opponents[i], "defenders": defenders})
	}
	common.ApiSuccess(c, gin.H{
		"self":       userId,
		"me":         mine,
		"rank":       wendao.ArenaRankOf(rating),
		"season":     seasonSummary,
		"opponents":  opponentViews,
		"top":        top,
		"battles":    battles,
		"names":      names,
		"daily_runs": wendao.ArenaDailyRuns,
	})
}

// claimSectArenaSeason 领取本月论剑赛季里程碑奖励(仅宗门资源/丹药/灵药，不发游戏币)，支持 request_id 幂等。
func claimSectArenaSeason(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Goal      int    `json:"goal"`
		RequestId string `json:"request_id,omitempty"`
	}
	if decodeGameRequest(c, &req) != nil || req.Goal <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if _, ok := wendao.ArenaSeasonGoalOf(req.Goal); !ok {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	sum, err := wendaoRequestSum("arena_season_claim", struct {
		Goal int `json:"goal"`
	}{Goal: req.Goal})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userId := c.GetInt("id")
	me, err := model.GetSectArena(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	currentRating := 0
	if me != nil {
		currentRating = me.Rating
	}
	season := arenaSeason()
	now := common.GetTimestamp()
	var evs []wendao.Ev
	var currentSect *wendao.Sect
	_, err = model.UpdateGameSave(userId, wendao.SaveKey, func(data string) (string, error) {
		return wendao.UpdateSave(data, func(save *wendao.Save) error {
			if err := save.Admit(req.RequestId, sum, now); err != nil {
				return err
			}
			if save.Sect == nil || !save.Sect.IsFounded() {
				return wendao.ErrUnavailable
			}
			save.Sect.Tick(now)
			var claimErr error
			evs, claimErr = save.Sect.ClaimArenaSeasonGoal(req.Goal, season, currentRating)
			if claimErr != nil {
				return claimErr
			}
			currentSect = save.Sect
			return nil
		})
	})
	if errors.Is(err, wendao.ErrReplayed) {
		data, loadErr := model.GetGameSave(userId, wendao.SaveKey)
		if loadErr != nil {
			common.ApiError(c, loadErr)
			return
		}
		s, parseErr := wendao.ParseSect(data)
		if parseErr != nil {
			respondSectError(c, parseErr)
			return
		}
		resp := gin.H{
			"replayed": true,
			"season":   s.ArenaSeasonSummary(season, currentRating),
			"events":   []wendao.Ev{},
		}
		if s != nil {
			resp["sect"] = s.ViewForUser(userId, now)
		}
		common.ApiSuccess(c, resp)
		return
	}
	if err != nil {
		respondSectError(c, err)
		return
	}
	if evs == nil {
		evs = []wendao.Ev{}
	}
	common.ApiSuccess(c, gin.H{
		"season": currentSect.ArenaSeasonSummary(season, currentRating),
		"sect":   currentSect.ViewForUser(userId, now),
		"events": evs,
	})
}

// setSectArenaDefense 设置守擂阵容：一到三名宗门里的弟子(在外历练或受伤也照常守擂)。第一次设置时上论剑榜。
func setSectArenaDefense(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Team []int `json:"team"`
	}
	if decodeGameRequest(c, &req) != nil || len(req.Team) == 0 || len(req.Team) > wendao.TeamSize {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userId := c.GetInt("id")
	data, err := model.GetGameSave(userId, wendao.SaveKey)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	s, err := wendao.ParseSect(data)
	if err != nil {
		respondSectError(c, err)
		return
	}
	if s == nil {
		common.ApiErrorI18n(c, i18n.MsgGameSectUnavailable)
		return
	}
	lineup, err := s.ArenaLineup(req.Team)
	if err != nil {
		respondSectError(c, err)
		return
	}
	encoded, err := common.Marshal(lineup)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	row, err := model.SetSectArenaDefense(userId, string(encoded), wendao.ArenaPower(s.ArenaDefenders(lineup)))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"row": row, "lineup": lineup})
}

func getSectArenaBattle(c *gin.Context) { getSectDuel(c, sectArenaGame) }

// startSectArena 带选好的弟子挑战另一个宗门的守擂阵容。守擂弟子按对方宗门现在的实力上场。
func startSectArena(c *gin.Context) {
	if !requireGameEnabled(c, wendaoGame) {
		return
	}
	var req struct {
		Opponent int   `json:"opponent"`
		Team     []int `json:"team"`
	}
	if decodeGameRequest(c, &req) != nil || len(req.Team) == 0 || len(req.Team) > wendao.TeamSize ||
		req.Opponent <= 0 || req.Opponent == c.GetInt("id") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	row, err := model.GetSectArena(req.Opponent)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	defenders, err := loadSectArenaDefenders(row)
	if err != nil {
		respondSectError(c, err)
		return
	}
	if len(defenders) == 0 {
		common.ApiErrorI18n(c, i18n.MsgGameSectUnavailable)
		return
	}
	startSectDuel(c, sectArenaGame, req.Opponent, func(seed uint64, s *wendao.Sect, now int64) (*wendao.Tournament, error) {
		return wendao.NewArenaBattle(seed, s, req.Team, defenders, now)
	})
}

func actSectArena(c *gin.Context) { actSectDuel(c, sectArenaGame) }
