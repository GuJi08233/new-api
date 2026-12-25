package model

import (
	"errors"
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"gorm.io/gorm"
)

type SectAllianceMentorResult struct {
	AllianceId         int
	AllianceLevel      int
	Now                int64
	Sect               *wendao.Sect
	Mentor             wendao.AllianceMentorView
	MemberContribution int64
	Events             []wendao.Ev
	Replayed           bool
}

func (a *SectAlliance) saveMentorWall(tx *gorm.DB, state wendao.AllianceMentorState) error {
	data, err := common.Marshal(state)
	if err != nil {
		return err
	}
	update := tx.Model(&SectAlliance{}).Where("id = ?", a.Id).UpdateColumn("mentor_state", string(data))
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return ErrSectAllianceNotMember
	}
	return nil
}

// 互相参悟时也按用户 ID 升序锁存档，然后锁仙盟、成员。发帖只锁本人存档。
// lockGameSaveTx 的首次写操作也让 SQLite 在读墙前串行化写事务。
func UpdateSectAllianceMentor(userID int, req wendao.AllianceMentorRequest, sum string, clock func() SectAllianceTime) (*SectAllianceMentorResult, error) {
	if !req.Valid(userID) {
		return nil, wendao.ErrAction
	}
	ids := []int{userID}
	if target := req.TargetUserID; target != 0 {
		// 事务外预筛，避免伪造目标让服务器创建、锁定或读取任意玩家的存档。
		// 退盟后仍要查本人收据。授权以事务内锁定的成员行为准。
		pair := []int{min(userID, target), max(userID, target)}
		var count int64
		if err := DB.Model(&SectAllianceMember{}).
			Where("alliance_id = ? AND user_id IN ?", req.ExpectedAllianceID, pair).Count(&count).Error; err != nil {
			return nil, err
		}
		if count == 2 {
			ids = pair
		}
	}
	var result SectAllianceMentorResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		var row, targetRow *GameSave
		for _, id := range ids {
			locked, err := lockGameSaveTx(tx, id, sectGameKey)
			if err != nil {
				return err
			}
			if id == userID {
				row = locked
			} else {
				targetRow = locked
			}
		}
		id, err := allianceOf(tx, userID)
		if err != nil {
			return err
		}
		if id != req.ExpectedAllianceID {
			return wendao.ErrStaleState
		}
		alliance, err := lockAlliance(tx.Select("id", "level", "mentor_state"), id)
		if err != nil {
			return err
		}
		var members []SectAllianceMember
		if err := lockForUpdate(tx).Select("user_id", "contribution").
			Where("alliance_id = ? AND user_id IN ?", id, ids).Order("user_id").Find(&members).Error; err != nil {
			return err
		}
		var member *SectAllianceMember
		for i := range members {
			if members[i].UserId == userID {
				member = &members[i]
			}
		}
		if member == nil {
			return ErrSectAllianceNotMember
		}

		at := clock()
		save, err := wendao.ParseSave(row.Data)
		if err != nil {
			return err
		}
		if save.Sect == nil || !save.Sect.IsFounded() {
			return wendao.ErrUnavailable
		}
		state := wendao.ReadAllianceMentor(alliance.MentorState, at.Day)
		result.AllianceId, result.AllianceLevel = id, alliance.Level
		result.Now, result.Sect = at.Now, save.Sect
		result.MemberContribution = member.Contribution
		err = save.Admit(req.RequestID, sum, at.Now)
		var teacher *wendao.Save
		if err == nil {
			// 目标退盟后仍可识别当天已完成的参悟。只有双方仍在本盟才读取其进度并发放回礼。
			record := save.Sect.AllianceMentor
			learned := record != nil && record.Day == at.Day && record.Learn != nil
			if targetRow != nil && len(members) == 2 && !learned {
				teacher, err = wendao.ParseSave(targetRow.Data)
				if err != nil {
					common.SysError(fmt.Sprintf("alliance mentor %d: read save: %v", targetRow.UserId, err))
					return wendao.ErrUnavailable
				}
			}
			result.Events, err = save.ApplyAllianceMentor(&state, userID, teacher, at.Now, req)
		}
		if errors.Is(err, wendao.ErrReplayed) {
			result.Replayed = true
			result.Events = []wendao.Ev{}
			result.Mentor = state.View(userID, save, at.Now)
			return err
		}
		if err != nil {
			return err
		}
		if teacher != nil {
			delta := save.Sect.AllianceMentor.Gain.Contribution
			if delta <= 0 || member.Contribution < 0 || member.Contribution >= common.MaxQuota-delta {
				return ErrSectAllianceFunds
			}
			result.MemberContribution += delta
			update := tx.Model(&SectAllianceMember{}).Where("user_id = ? AND alliance_id = ?", userID, id).
				UpdateColumn("contribution", result.MemberContribution)
			if update.Error != nil {
				return update.Error
			}
			if update.RowsAffected != 1 {
				return ErrSectAllianceNotMember
			}
			data, err := teacher.Encode()
			if err != nil {
				return err
			}
			if err := writeGameSaveRowTx(tx, targetRow, data, at.Now); err != nil {
				return err
			}
		}
		if err := alliance.saveMentorWall(tx, state); err != nil {
			return err
		}
		data, err := save.Encode()
		if err != nil {
			return err
		}
		result.Mentor = state.View(userID, save, at.Now)
		return writeGameSaveRowTx(tx, row, data, at.Now)
	})
	if err != nil && !errors.Is(err, wendao.ErrReplayed) {
		return nil, err
	}
	return &result, nil
}
