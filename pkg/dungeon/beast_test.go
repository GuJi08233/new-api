package dungeon

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBeastConstantsAndRoundTrip(t *testing.T) {
	assert.Equal(t, []string{BeastStrike, BeastHeal, BeastGuard, BeastBurn, BeastMaul, BeastSweep}, BeastMoves)
	assert.Equal(t, 99, BattleMaxBeastPower)

	raw, err := common.Marshal(BattleBeast{Kind: "baihu", Move: BeastStrike, Power: 18})
	require.NoError(t, err)
	var decoded BattleBeast
	require.NoError(t, common.Unmarshal(raw, &decoded))
	assert.Equal(t, BattleBeast{Kind: "baihu", Move: BeastStrike, Power: 18}, decoded)
}
