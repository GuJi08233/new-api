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
