package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"gorm.io/gorm"
)

type SectAllianceGiftResult struct {
	AllianceId         int
	AllianceLevel      int
	Now                int64
	Sect               *wendao.Sect
	Gift               wendao.AllianceGiftView
	MemberContribution int64
	Events             []wendao.Ev
	Replayed           bool
}

// UpdateSectAllianceGift 与入退盟按相同顺序锁本人存档、仙盟、本人成员行。
// 收据、礼池与资源一起提交，无需读取其他掌门的存档或列出全盟成员。
func UpdateSectAllianceGift(userId int, req wendao.AllianceGiftRequest, sum string, clock func() SectAllianceTime) (*SectAllianceGiftResult, error) {
	var result SectAllianceGiftResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		row, err := lockGameSaveTx(tx, userId, sectGameKey)
		if err != nil {
			return err
		}
		id, err := allianceOf(tx, userId)
		if err != nil {
			return err
		}
		save, err := wendao.ParseSave(row.Data)
		if err != nil {
			return err
		}
		if save.Sect == nil || !save.Sect.IsFounded() {
			return wendao.ErrUnavailable
		}
		alliance, err := lockAlliance(tx.Select("id", "level", "gift_state"), id)
		if err != nil {
			return err
		}
		member, err := lockAllianceMember(tx.Select("user_id", "alliance_id", "contribution"), userId)
		if err != nil {
			return err
		}
		if member.AllianceId != id {
			return ErrSectAllianceNotMember
		}
		at := clock()
		state := wendao.ReadAllianceGift(alliance.GiftState, at.Day)
		result.AllianceId, result.AllianceLevel = id, alliance.Level
		result.Now, result.Sect = at.Now, save.Sect
		result.MemberContribution = member.Contribution
		err = save.Admit(req.RequestID, sum, at.Now)
		// 盟号仅作为新操作的前置条件。旧客户端仍按 UTC 日和请求号重试。
		if err == nil && req.ExpectedAllianceID != nil && *req.ExpectedAllianceID != id {
			return wendao.ErrStaleState
		}
		if err == nil {
			result.Events, err = save.Sect.ApplyAllianceGift(&state, userId, at.Day, req)
		}
		if errors.Is(err, wendao.ErrReplayed) {
			result.Replayed = true
			result.Events = []wendao.Ev{}
			result.Gift = state.View(userId, save.Sect)
			return nil
		}
		if err != nil {
			return err
		}
		if req.Action == wendao.AllianceGiftSend {
			if member.Contribution < 0 || member.Contribution >= common.MaxQuota-wendao.AllianceGiftContribution {
				return ErrSectAllianceFunds
			}
			result.MemberContribution += wendao.AllianceGiftContribution
			update := tx.Model(&SectAllianceMember{}).Where("user_id = ? AND alliance_id = ?", userId, id).
				Updates(map[string]any{"contribution": result.MemberContribution})
			if update.Error != nil {
				return update.Error
			}
			if update.RowsAffected != 1 {
				return ErrSectAllianceNotMember
			}
		}
		data, err := common.Marshal(state)
		if err != nil {
			return err
		}
		// 局部读取只写礼池，连仙盟的 UpdatedAt 也保持不变。
		update := tx.Model(&SectAlliance{}).Where("id = ?", id).UpdateColumn("gift_state", string(data))
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return ErrSectAllianceNotMember
		}
		updated, err := save.Encode()
		if err != nil {
			return err
		}
		result.Gift = state.View(userId, save.Sect)
		return writeGameSaveRowTx(tx, row, updated, at.Now)
	})
	if err != nil {
		return nil, err
	}
	return &result, nil
}
