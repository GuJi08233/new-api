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
	"fmt"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 请求收据：同一次请求重发认得出来，编号被拿去装别的内容要拒绝；过期与超出张数的收据丢掉；收据随存档保存下来。
func TestAdmitRemembersRequests(t *testing.T) {
	const now = int64(1_800_000_000)
	save := &Save{}
	buy, err := RequestSum(Action{Type: "buy", Item: "qi", Count: 2})
	require.NoError(t, err)
	other, err := RequestSum(Action{Type: "buy", Item: "qi", Count: 3})
	require.NoError(t, err)
	assert.NotEqual(t, buy, other)

	require.NoError(t, save.Admit("", buy, now), "requests without an id are never remembered")
	assert.Empty(t, save.Receipts)

	require.NoError(t, save.Admit("a", buy, now))
	assert.ErrorIs(t, save.Admit("a", buy, now+5), ErrReplayed)
	assert.ErrorIs(t, save.Admit("a", other, now+5), ErrRequestReused)
	require.NoError(t, save.Admit("b", buy, now+5), "a new id for the same content is a new request")
	assert.ErrorIs(t, save.Admit(string(make([]byte, RequestIdMaxLen+1)), buy, now), ErrRequestReused)

	data, err := save.Encode()
	require.NoError(t, err)
	parsed, err := ParseSave(data)
	require.NoError(t, err)
	assert.ErrorIs(t, parsed.Admit("a", buy, now+10), ErrReplayed, "receipts survive saving and loading")

	require.NoError(t, parsed.Admit("a", buy, now+ReceiptTTL), "an expired receipt is forgotten")
	assert.Equal(t, []string{"b", "a"}, receiptIds(parsed), "b is five seconds younger and still kept")

	for i := range ReceiptKeep + 3 {
		require.NoError(t, parsed.Admit(fmt.Sprintf("r%d", i), buy, now+ReceiptTTL+int64(i)))
	}
	ids := receiptIds(parsed)
	assert.Len(t, ids, ReceiptKeep)
	assert.Equal(t, "r3", ids[0], "the oldest receipts go first")
	require.NoError(t, parsed.Admit("a", buy, now+ReceiptTTL+100), "a dropped receipt no longer blocks its id")
}

func receiptIds(save *Save) []string {
	ids := make([]string, 0, len(save.Receipts))
	for _, r := range save.Receipts {
		ids = append(ids, r.Id)
	}
	return ids
}

// 旧页面的出牌操作不能推进斗法，也不能把另一页正在打的战斗结算掉。
func TestCardMovesCannotAdvanceAJourneyFight(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	running := save.Hero.Battle
	_, err := save.HeroApply(HeroAction{Type: "battle", Move: "end"}, 0, "d1", 7)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Same(t, running, save.Hero.Battle)
	assert.Zero(t, save.Hero.Stats.Wins)
}

func TestAdmitReplayClearsExpiredReceiptsOnEitherSide(t *testing.T) {
	const now = 1800000000
	save := &Save{Receipts: []Receipt{
		{Id: "retry", Sum: "old", At: now - ReceiptTTL},
		{Id: "retry", Sum: "ok", At: now - 1, HeroFight: &HeroFightResult{Won: true, Kills: 4}},
		{Id: "expired", At: now - ReceiptTTL - 1},
		{Id: "last", Sum: "last", At: now},
	}}
	require.ErrorIs(t, save.Admit("retry", "ok", now), ErrReplayed)
	assert.Equal(t, []string{"retry", "last"}, receiptIds(save))
	require.NotNil(t, save.Receipt("retry"))
	assert.Equal(t, &HeroFightResult{Won: true, Kills: 4}, save.Receipt("retry").HeroFight)
}

// 试投只记收据，不推进主角、宗门或心跳。跨 UTC 午夜回拨后，其他玩法也不能再结算旧盘。
func TestDailyPuzzleRejectsRollbackPastBeastLureProbe(t *testing.T) {
	const midnight = relicNow + 86400
	const tomorrow = "2024-01-02"
	s := relicFixture(t)
	s.Hero.Last = midnight - 1
	board := s.ArrayAlignViewForDay(42, midnight-1, relicDay)
	require.NotNil(t, board)
	align := ArrayAlignAction{"late", relicDay, arrayAlignSolution(board.Initial)}
	probe := BeastLureAction{"probe", tomorrow, BeastLureRecipe{0, 1, 2, 3}}
	_, _, err := s.ApplyBeastLure(probe, false, 42, midnight, tomorrow)
	require.NoError(t, err)
	for _, window := range []string{"recent", "archive"} {
		if window == "archive" {
			// 回拨后普通请求挤出试投，唯一能证明跨日的时间戳在专属归档。
			for i := range ReceiptKeep {
				require.NoError(t, s.Admit(fmt.Sprintf("other-%d", i), "other", midnight-1))
			}
			require.Len(t, s.BeastLureArchive, 1)
		}
		before, err := s.Encode()
		require.NoError(t, err)
		assert.Nil(t, s.HeartLampViewForDay(42, midnight-1, relicDay), window)
		assert.Nil(t, s.TribulationWardViewForDay(42, midnight-1, relicDay), window)
		assert.Nil(t, s.TowerSealViewForDay(42, midnight-1, relicDay), window)
		assert.Nil(t, s.ArrayAlignViewForDay(42, midnight-1, relicDay), window)
		_, _, err = s.ApplyArrayAlign(align, 42, midnight-1, relicDay)
		require.ErrorIs(t, err, ErrStaleState, window)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after, window)
	}
	next := s.ArrayAlignViewForDay(42, midnight, tomorrow)
	require.NotNil(t, next)
	assert.Equal(t, tomorrow, next.Day)
	_, _, err = s.ApplyArrayAlign(align, 42, midnight, tomorrow)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestArchivedProbePreservesSaveAfterDailyReceiptExpiry(t *testing.T) {
	const midnight = relicNow + 2*86400
	const day = "2024-01-03"
	for _, puzzle := range []string{"array_align", "tower_seal"} {
		t.Run(puzzle, func(t *testing.T) {
			s := relicFixture(t)
			if puzzle == "array_align" {
				v := s.ArrayAlignViewForDay(42, relicNow, relicDay)
				require.NotNil(t, v)
				_, _, err := s.ApplyArrayAlign(ArrayAlignAction{"first", relicDay, arrayAlignSolution(v.Initial)}, 42, relicNow, relicDay)
				require.NoError(t, err)
			} else {
				_, _, err := s.ApplyTowerSeal(TowerSealAction{"first", relicDay, [][2]int{}}, 42, relicNow, relicDay)
				require.NoError(t, err)
			}
			// 第三天试投清掉第一天的收据，回拨后普通操作又把试投挤入归档。
			probe := BeastLureAction{"probe", day, BeastLureRecipe{0, 1, 2, 3}}
			_, _, err := s.ApplyBeastLure(probe, false, 42, midnight, day)
			require.NoError(t, err)
			for i := range ReceiptKeep {
				require.NoError(t, s.Admit(fmt.Sprintf("other-%d", i), "other", midnight-1))
			}
			raw, err := s.Encode()
			require.NoError(t, err)
			loaded, err := ParseSave(raw)
			require.NoError(t, err)
			require.Len(t, loaded.BeastLureArchive, 1)
			assert.Nil(t, loaded.ArrayAlignViewForDay(42, midnight-1, "2024-01-02"))
			assert.Nil(t, loaded.TowerSealViewForDay(42, midnight-1, "2024-01-02"))
			require.NotNil(t, loaded.ArrayAlignViewForDay(42, midnight, day))
			require.NotNil(t, loaded.TowerSealViewForDay(42, midnight, day))
			_, _, err = loaded.ApplyBeastLure(probe, false, 42, midnight, day)
			assert.ErrorIs(t, err, ErrReplayed)
			assert.Equal(t, s.Sect.Res, loaded.Sect.Res)
			assert.Equal(t, s.Hero.Exp, loaded.Hero.Exp)
		})
	}
}

// 普通操作的编号在 24 小时后可复用，昨日的每日玩法仍保留至 UTC 次日结束。
func TestDailyPuzzlesRespectOrdinaryReceiptTTL(t *testing.T) {
	const now = relicNow + ReceiptTTL
	const day = "2024-01-02"
	s := relicFixture(t)
	probe := BeastLureAction{"probe", relicDay, BeastLureRecipe{0, 1, 2, 3}}
	_, _, err := s.ApplyBeastLure(probe, false, 42, relicNow, relicDay)
	require.NoError(t, err)
	for _, id := range []string{"palace", "stance", "flip", "jade"} {
		require.NoError(t, s.Admit(id, "ordinary", relicNow))
	}
	s.Hero.Last = now
	_, _, err = s.ApplyJadeSort(jadeSortWin(s.JadeSortViewForDay(42, now, day), "probe"), 42, now, day)
	require.ErrorIs(t, err, ErrRequestReused)
	raw, err := s.Encode()
	require.NoError(t, err)
	for _, id := range []string{"palace", "stance", "flip", "jade"} {
		t.Run(id, func(t *testing.T) {
			save, err := ParseSave(raw)
			require.NoError(t, err)
			switch id {
			case "palace":
				_, _, err = save.ApplyFourPalace(fourPalaceWin(t, save.FourPalaceViewForDay(42, now, day), id), 42, now, day)
			case "stance":
				_, _, err = save.ApplySwordStance(swordStanceWin(save.SwordStanceViewForDay(42, now, day), id), 42, now, day)
			case "flip":
				_, _, err = save.ApplyYinYangFlip(yinYangFlipWin(save.YinYangFlipViewForDay(42, now, day), id), 42, now, day)
			case "jade":
				_, _, err = save.ApplyJadeSort(jadeSortWin(save.JadeSortViewForDay(42, now, day), id), 42, now, day)
			}
			require.NoError(t, err)
			require.Len(t, save.Receipts, 1)
			assert.Equal(t, now, save.Receipts[0].At)
			_, _, err = save.ApplyBeastLure(probe, false, 42, now, day)
			assert.ErrorIs(t, err, ErrReplayed)
		})
	}
}
