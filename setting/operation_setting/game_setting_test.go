package operation_setting

import (
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/spellingbee"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestValidateGameOption pins the per-field contract enforced before a game
// setting reaches the database: coin quantities are positive integers below the
// shared 2^53 wallet bound, chain fields are well-formed, unknown fields fail.
func TestValidateGameOption(t *testing.T) {
	valid := map[string]string{
		"unrelated_key":                              "anything",
		GameSettingPrefix + "enabled":                "true",
		GameSettingPrefix + "withdraw_enabled":       "false",
		GameSettingPrefix + "play_turnstile_enabled": "true",
		GameSettingPrefix + "withdraw_min_amount":    "1",
		GameSettingPrefix + "withdraw_daily_limit":   strconv.FormatInt(common.MaxQuota-1, 10),
		GameSettingPrefix + "chain_id":               "11155111",
		GameSettingPrefix + "rpc_url":                "",
		GameSettingPrefix + "explorer_url":           "https://sepolia.etherscan.io",
		GameSettingPrefix + "token_address":          "0x64bf89340562AB4fE829a481E6797B012664425B",
		GameSettingPrefix + "token_symbol":           "✦",
		GameSettingPrefix + "token_decimals":         "18",
		GameSettingPrefix + "confirmations":          "64",
	}
	for key, value := range valid {
		assert.NoError(t, ValidateGameOption(key, value), key)
	}

	invalid := map[string]string{
		GameSettingPrefix + "enabled":                "yes",
		GameSettingPrefix + "play_turnstile_enabled": "on",
		GameSettingPrefix + "withdraw_min_amount":    "0",
		GameSettingPrefix + "withdraw_max_amount":    "1.5",
		GameSettingPrefix + "withdraw_daily_limit":   strconv.FormatInt(common.MaxQuota, 10),
		GameSettingPrefix + "chain_id":               "-1",
		GameSettingPrefix + "rpc_url":                "ftp://node.example",
		GameSettingPrefix + "token_address":          "0x64bf89340562ab4fe829a481e6797b01266442",
		GameSettingPrefix + "token_symbol":           "   ",
		GameSettingPrefix + "token_decimals":         "37",
		GameSettingPrefix + "confirmations":          "0",
		GameSettingPrefix + "unknown_field":          "x",
	}
	for key, value := range invalid {
		assert.Error(t, ValidateGameOption(key, value), key)
	}

	// 所有免费奖励的每日合计上限可以为 0(不限制)，不能为负。
	assert.NoError(t, ValidateGameOption(GameSettingPrefix+"free_daily_limit", "0"))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"free_daily_limit", "-1"))

	// 游戏记录保留天数为 0(一直保留)或 7 到 3650 天。
	for value, valid := range map[string]bool{"0": true, "7": true, "3650": true, "6": false, "3651": false, "-1": false, "x": false} {
		assert.Equal(t, valid, ValidateGameOption(GameSettingPrefix+"record_retention_days", value) == nil, value)
	}

	// 免费游戏的规则：每日领奖次数 0 到 GameMaxDailyRewards，至少一档奖励，成绩严格递增、奖励不减，奖励最少 0.01 个币、
	// 最多两位小数，难度类游戏(扫雷)的成绩不超过最高难度。
	for game, cases := range map[string]map[string]bool{
		"wordle": {
			`{"enabled":true,"daily_rewards":1,"tiers":[{"score":3,"coins":1}]}`: true,
			`{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}]}`: false,
		},
		"spellingbee": {
			`{"enabled":false,"daily_rewards":1,"tiers":[{"score":100,"coins":1}],"min_seconds_per_coin":180}`: true,
			`{"enabled":false,"daily_rewards":1,"tiers":[{"score":0,"coins":1}]}`:                              false,
		},
		"tetris": {
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":1},{"score":20000,"coins":2}],"min_seconds_per_coin":60}`: true,
			`{"enabled":true,"daily_rewards":0,"tiers":[{"score":1,"coins":1}]}`:                                                        true,
			`{"enabled":true,"daily_rewards":101,"tiers":[{"score":1,"coins":1}]}`:                                                      false,
			`{"enabled":true,"daily_rewards":3,"tiers":[]}`:                                                                             false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":20000,"coins":1},{"score":5000,"coins":2}]}`:                           false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":2},{"score":20000,"coins":1}]}`:                           false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":0.5},{"score":20000,"coins":1.25}]}`:                      true,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":0.01}]}`:                                                  true,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":0.29}]}`:                                                  true,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":0.005}]}`:                                                 false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":1.234}]}`:                                                 false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":0}]}`:                                                     false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":5000,"coins":101}]}`:                                                   false,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":1,"coins":1}],"min_seconds_per_coin":3601}`:                            false,
			`not json`: false,
		},
		"minesweeper": {
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":2,"coins":1},{"score":3,"coins":2}]}`: true,
			`{"enabled":true,"daily_rewards":3,"tiers":[{"score":2,"coins":1},{"score":4,"coins":2}]}`: false,
		},
		"snakegrid": {
			`{"enabled":false,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`: true,
			`{"enabled":false,"daily_rewards":1,"tiers":[{"score":4,"coins":1}]}`:                            false,
		},
		// 下注游戏只限制单次下注；按公式计算赔率的游戏返还率必须低于 100%，赔付表固定的游戏不能配置返还率；
		// 分档投入的游戏只能从固定的几档里选最高开放到哪一档。
		"dice": {
			`{"enabled":true,"max_bet":10,"rtp_percent":96}`:   true,
			`{"enabled":true,"max_bet":1000,"rtp_percent":99}`: true,
			`{"enabled":true,"max_bet":10,"rtp_percent":100}`:  false,
			`{"enabled":true,"max_bet":10,"rtp_percent":49}`:   false,
			`{"enabled":true,"max_bet":10}`:                    false,
			`{"enabled":true,"max_bet":1001,"rtp_percent":96}`: false,
			`{"enabled":true,"max_bet":0,"rtp_percent":96}`:    false,
		},
		"slots": {
			`{"enabled":true,"max_bet":10}`:                  true,
			`{"enabled":true,"max_bet":10,"rtp_percent":90}`: false,
		},
		"blackjack": {
			`{"enabled":true,"max_bet":1}`: true,
			`{"enabled":true,"max_bet":0}`: false,
		},
		"plinko": {
			`{"enabled":true,"max_bet":10}`: true,
			`{"enabled":true,"max_bet":50}`: false,
		},
		// 大转盘每次花费 1 到 GameMaxWheelSpinCost，免费次数 0 到 GameMaxWheelFreeSpins。
		"wheel": {
			`{"enabled":true,"free_spins":1,"spin_cost":1}`:   true,
			`{"enabled":true,"free_spins":0,"spin_cost":100}`: true,
			`{"enabled":true,"free_spins":101,"spin_cost":1}`: false,
			`{"enabled":true,"free_spins":1,"spin_cost":0}`:   false,
		},
		// 对战的押注上限可以为 0(只能友谊赛)，抽成不超过 GameMaxRakePercent，每步限时有上下限；
		// 人机对战的领奖规则按免费游戏校验，不支持人机对战的游戏不能打开它。
		"gomoku": {
			`{"enabled":true,"max_stake":100,"rake_percent":5,"move_seconds":60,"ai":{"enabled":true,"daily_rewards":2,"tiers":[{"score":2,"coins":1},{"score":3,"coins":2}]}}`: true,
			`{"enabled":true,"max_stake":0,"rake_percent":0,"move_seconds":10,"ai":{"enabled":false,"tiers":[{"score":1,"coins":1}]}}`:                                          true,
			`{"enabled":true,"max_stake":100,"rake_percent":21,"move_seconds":60,"ai":{"tiers":[{"score":1,"coins":1}]}}`:                                                       false,
			`{"enabled":true,"max_stake":100,"rake_percent":5,"move_seconds":9,"ai":{"tiers":[{"score":1,"coins":1}]}}`:                                                         false,
			`{"enabled":true,"max_stake":100,"rake_percent":5,"move_seconds":60,"ai":{"tiers":[{"score":4,"coins":1}]}}`:                                                        false,
		},
		"rps": {
			`{"enabled":true,"max_stake":100,"rake_percent":5,"move_seconds":20}`:                       true,
			`{"enabled":true,"max_stake":100,"rake_percent":5,"move_seconds":20,"ai":{"enabled":true}}`: false,
		},
		"jackpot": {
			`{"enabled":true,"max_bet":100,"round_seconds":60,"rake_percent":5}`: true,
			`{"enabled":true,"max_bet":0,"round_seconds":60,"rake_percent":5}`:   false,
			`{"enabled":true,"max_bet":100,"round_seconds":10,"rake_percent":5}`: false,
		},
	} {
		for value, valid := range cases {
			err := ValidateGameOption(GameSettingPrefix+game, value)
			if valid {
				assert.NoError(t, err, "%s %s", game, value)
			} else {
				assert.Error(t, err, "%s %s", game, value)
			}
		}
	}

	// 热钱包私钥也能经通用选项接口写入，同样要在落库前挡住格式错误；空值表示清除。
	assert.NoError(t, ValidateGameOption(GameHotWalletPrivateKeyOption, ""))
	assert.NoError(t, ValidateGameOption(GameHotWalletPrivateKeyOption, "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318"))
	assert.Error(t, ValidateGameOption(GameHotWalletPrivateKeyOption, "0x1234"))
	assert.Error(t, ValidateGameOption(GameHotWalletPrivateKeyOption, "not-a-private-key"))

	// 新增的充币、流水解锁与订阅支付配置。
	for key, ok := range map[string]bool{
		GameSettingPrefix + "deposit_enabled":               true,
		GameSettingPrefix + "convert_enabled":               true,
		GameSettingPrefix + "subscription_enabled":          true,
		GameSettingPrefix + "subscription_require_unlocked": true,
	} {
		assert.Equal(t, ok, ValidateGameOption(key, "true") == nil, key)
		assert.Error(t, ValidateGameOption(key, "yes"), key)
	}
	assert.NoError(t, ValidateGameOption(GameSettingPrefix+"convert_daily_limit", "0"))
	assert.NoError(t, ValidateGameOption(GameSettingPrefix+"convert_daily_limit", "50"))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"convert_daily_limit", "-1"))
	assert.NoError(t, ValidateGameOption(GameSettingPrefix+"free_wager_multiplier", "0"))
	assert.NoError(t, ValidateGameOption(GameSettingPrefix+"free_wager_multiplier", "20"))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"free_wager_multiplier", "21"))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"deposit_wager_multiplier", "-1"))
}

// TestValidateGameSettingChecksWithdrawRange: the defaults must pass their own
// validation, and saving the whole setting must also reject a single-withdrawal
// range that no amount could satisfy.
func TestValidateGameSettingChecksWithdrawRange(t *testing.T) {
	setting := gameSetting.Clone()
	require.NoError(t, ValidateGameSetting(setting))

	setting.WithdrawMinAmount = 50
	setting.WithdrawMaxAmount = 10
	assert.Error(t, ValidateGameSetting(setting))
}

// 每个游戏的配置字段都登记了规则类型，按游戏标识读出的规则与字段一致，未知的游戏视为没开放。
func TestGameRulesAreRegisteredByKey(t *testing.T) {
	values, err := config.ConfigToMap(gameSetting.Clone())
	require.NoError(t, err)
	for game := range gameRuleSpecs {
		_, ok := values[game]
		assert.True(t, ok, "%s 在 GameSetting 里有字段", game)
	}
	setting := gameSetting.Clone()
	setting.Enabled = true
	setting.Game2048.Enabled = true
	setting.Hex2048.Enabled = true
	setting.Suika.Enabled = true
	setting.BlockBlast.Enabled = true
	setting.Ballz.Enabled = true
	setting.Pegball.Enabled = true
	setting.TowerDefense.Enabled = true
	setting.Survivor.Enabled = true
	setting.Bubble.Enabled = true
	setting.TripleMatch.Enabled = true
	setting.Spire.Enabled = true
	setting.Mines.Enabled = true
	setting.Xiangqi.Enabled = true
	for game := range gameRuleSpecs {
		want := game == "2048" || game == "hex2048" || game == "suika" || game == "blockblast" || game == "ballz" || game == "pegball" || game == "towerdefense" || game == "survivor" || game == "bubble" || game == "triplematch" || game == "spire" || game == "mines" || game == "xiangqi"
		assert.Equal(t, want, setting.GameEnabled(game), game)
	}
	assert.False(t, setting.GameEnabled("unknown"))

	// 游戏中心总开关关闭时，单个游戏的开关打开也算关闭。
	setting.Enabled = false
	for game := range gameRuleSpecs {
		assert.False(t, setting.GameEnabled(game), game)
	}
}

// 免费玩法的默认规则是产品规定：每个技巧游戏与人机对战每天最多发 1 个游戏币，并且要当天在这个游戏里累计玩 2 到 5 分钟。
// 1 个游戏币就是 1 美元额度，默认值放宽了，新部署的站点每天就会多送出额度。
func TestDefaultFreeGameRulesPayOneCoinADay(t *testing.T) {
	setting := gameSetting.Clone()
	checked := 0
	for game, spec := range gameRuleSpecs {
		rule, ok := setting.SkillRuleOf(game)
		if spec.Ai {
			pvp, _ := setting.PvpRuleOf(game)
			rule, ok = pvp.Ai, true
		}
		if !ok {
			continue
		}
		checked++
		assert.Equal(t, 1.0, float64(rule.DailyRewards)*rule.MaxReward(), "%s 每天最多发的游戏币", game)
		assert.GreaterOrEqual(t, rule.MinSecondsPerCoin, 120, game)
		assert.LessOrEqual(t, rule.MinSecondsPerCoin, 300, game)
	}
	assert.Equal(t, 147, checked, "140 个技巧游戏与 7 个人机对战")
}

func TestGameSettingKnightsTour(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("knightstour")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["knightstour"])
	key := GameSettingPrefix + "knightstour"
	require.NoError(t, ValidateGameOption(key, `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingPyramid(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("pyramid")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["pyramid"])
	key := GameSettingPrefix + "pyramid"
	require.NoError(t, ValidateGameOption(key, `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingHex2048(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("hex2048")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 0.0, rule.Reward(2999))
	assert.Equal(t, 1.0, rule.Reward(3000))
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"hex2048", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3000,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingKenKen(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("kenken")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(0))
	assert.Equal(t, 1.0, rule.Reward(1))
	assert.Equal(t, 3, GameMaxTierScores()["kenken"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kenken", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3,"coins":1}],"min_seconds_per_coin":180}`))
	require.Error(t, ValidateGameOption(GameSettingPrefix+"kenken", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingSlitherlink(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("slitherlink")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"slitherlink", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"slitherlink", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingKakuro(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("kakuro")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kakuro", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"kakuro", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingNurikabe(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("nurikabe")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"nurikabe", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"nurikabe", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingFutoshiki(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("futoshiki")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["futoshiki"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"futoshiki", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"futoshiki", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingLightsOut(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("lightsout"))
	rule, ok := setting.SkillRuleOf("lightsout")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["lightsout"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"lightsout", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"lightsout", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingHanoi(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("hanoi"))
	rule, ok := setting.SkillRuleOf("hanoi")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	// Existing operator settings keep the same key and override the defaults.
	const configured = `{"enabled":true,"daily_rewards":2,"tiers":[{"score":3,"coins":1}],"min_seconds_per_coin":240}`
	require.NoError(t, common.UnmarshalJsonStr(`{"hanoi":`+configured+`}`, setting))
	assert.True(t, setting.GameEnabled("hanoi"))
	rule, ok = setting.SkillRuleOf("hanoi")
	require.True(t, ok)
	data, err := common.Marshal(rule)
	require.NoError(t, err)
	assert.JSONEq(t, configured, string(data))
	assert.Equal(t, 3, GameMaxTierScores()["hanoi"])
	key := GameSettingPrefix + "hanoi"
	require.NoError(t, ValidateGameOption(key, configured))
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingPegSolitaire(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("pegsolitaire"))
	rule, ok := setting.SkillRuleOf("pegsolitaire")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.PegSolitaire.Enabled = true
	assert.True(t, setting.GameEnabled("pegsolitaire"))
	assert.Equal(t, 3, GameMaxTierScores()["pegsolitaire"])
	key := GameSettingPrefix + "pegsolitaire"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingBubble(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("bubble")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 0.0, rule.Reward(999))
	assert.Equal(t, 1.0, rule.Reward(1000))
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"bubble", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":1000,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingSurvivor(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("survivor")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 0.0, rule.Reward(3299))
	assert.Equal(t, 1.0, rule.Reward(3300))
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"survivor", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3300,"coins":1}],"min_seconds_per_coin":180}`))
}

// 快照是只读的：Clone 出来的配置改奖励档位不会写进原来的快照。
func TestGameSettingCloneIsDeep(t *testing.T) {
	original := gameSetting.Clone()
	clone := original.Clone()
	require.NoError(t, common.UnmarshalJsonStr(`{"tetris":{"tiers":[{"score":1,"coins":5}]}}`, clone))
	assert.Equal(t, 5000, original.Tetris.Tiers[0].Score)
	assert.Equal(t, 1, clone.Tetris.Tiers[0].Score)
	require.NoError(t, common.UnmarshalJsonStr(`{"towerdefense":{"enabled":true,"tiers":[{"score":8000,"coins":1}]}}`, clone))
	assert.False(t, original.TowerDefense.Enabled)
	assert.Equal(t, 6000, original.TowerDefense.Tiers[0].Score)
	assert.True(t, clone.TowerDefense.Enabled)
	assert.Equal(t, 8000, clone.TowerDefense.Tiers[0].Score)
}

func TestGameTurnstileExemptionsValidateAndNormalize(t *testing.T) {
	key := GameSettingPrefix + "play_turnstile_exempt_games"
	for _, invalid := range []string{`null`, `{}`, `"tetris"`, `[1]`, `["unknown"]`, `["rps"]`, `["slots"]`, `["jackpot"]`, `["tetris_ai"]`} {
		assert.Error(t, ValidateGameOption(key, invalid), invalid)
	}
	for game, spec := range gameRuleSpecs {
		value, err := common.Marshal([]string{game})
		require.NoError(t, err)
		err = ValidateGameOption(key, string(value))
		if spec.Kind == GameKindSkill || spec.Ai || game == "wheel" {
			assert.NoError(t, err, game)
		} else {
			assert.Error(t, err, game)
		}
	}
	value, err := NormalizeGameOption(key, `["wheel","tetris","wheel","2048"]`)
	require.NoError(t, err)
	assert.Equal(t, `["2048","tetris","wheel"]`, value)
	value, err = NormalizeGameOption(key, `[]`)
	require.NoError(t, err)
	assert.Equal(t, `[]`, value)
	assert.Equal(t, []string{}, DefaultGameSetting().PlayTurnstileExemptGames)
}

func TestGameTurnstileRequirementUsesTheActualFreeGame(t *testing.T) {
	previous := common.TurnstileCheckEnabled
	common.TurnstileCheckEnabled = true
	t.Cleanup(func() { common.TurnstileCheckEnabled = previous })
	setting := DefaultGameSetting()
	for game, spec := range gameRuleSpecs {
		want := spec.Kind == GameKindSkill || spec.Ai || game == "wheel"
		assert.Equal(t, want, setting.PlayTurnstileRequired(game), game)
	}
	assert.False(t, setting.PlayTurnstileRequired("unknown"))
	setting.PlayTurnstileExemptGames = []string{"tetris", "gomoku", "wheel"}
	for _, game := range setting.PlayTurnstileExemptGames {
		assert.False(t, setting.PlayTurnstileRequired(game), game)
	}
	assert.True(t, setting.PlayTurnstileRequired("2048"))
	clone := setting.Clone()
	clone.PlayTurnstileExemptGames[0] = "snake"
	assert.Equal(t, "tetris", setting.PlayTurnstileExemptGames[0])
	setting.PlayTurnstileEnabled = false
	assert.False(t, setting.PlayTurnstileRequired("2048"))
	setting.PlayTurnstileEnabled = true
	common.TurnstileCheckEnabled = false
	assert.False(t, setting.PlayTurnstileRequired("2048"))
}

func TestGameSolitaireRewardTiers(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("solitaire"))
	setting.Solitaire.Enabled = true
	assert.True(t, setting.GameEnabled("solitaire"))
	assert.Equal(t, 2, GameMaxTierScores()["solitaire"])
	key := GameSettingPrefix + "solitaire"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":1,"coins":0.5},{"score":2,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
}

func TestGameSettingBridges(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("bridges"))
	setting.Bridges.Enabled = true
	assert.True(t, setting.GameEnabled("bridges"))
	rule, ok := setting.SkillRuleOf("bridges")
	require.True(t, ok)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 1.0, rule.Reward(1))
	assert.Equal(t, 3, GameMaxTierScores()["bridges"])
	key := GameSettingPrefix + "bridges"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingFreeCell(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("freecell"))
	setting.FreeCell.Enabled = true
	assert.True(t, setting.GameEnabled("freecell"))
	rule, ok := setting.SkillRuleOf("freecell")
	require.True(t, ok)
	assert.Equal(t, 1.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 2, GameMaxTierScores()["freecell"])
	key := GameSettingPrefix + "freecell"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":1,"coins":0.5},{"score":2,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
}

func TestGameSettingSpider(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("spider"))
	setting.Spider.Enabled = true
	assert.True(t, setting.GameEnabled("spider"))
	rule, ok := setting.SkillRuleOf("spider")
	require.True(t, ok)
	assert.Equal(t, 0.0, rule.Reward(0))
	assert.Equal(t, 1.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 2, GameMaxTierScores()["spider"])
	key := GameSettingPrefix + "spider"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":1,"coins":0.5},{"score":2,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
}

func TestGameSettingTriPeaks(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("tripeaks"))
	rule, ok := setting.SkillRuleOf("tripeaks")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.TriPeaks.Enabled = true
	assert.True(t, setting.GameEnabled("tripeaks"))
	assert.Equal(t, 3, GameMaxTierScores()["tripeaks"])
	key := GameSettingPrefix + "tripeaks"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingGolf(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("golf"))
	rule, ok := setting.SkillRuleOf("golf")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.Golf.Enabled = true
	assert.True(t, setting.GameEnabled("golf"))
	assert.Equal(t, 3, GameMaxTierScores()["golf"])
	key := GameSettingPrefix + "golf"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingSpire(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("spire"))
	setting.Spire.Enabled = true
	assert.True(t, setting.GameEnabled("spire"))
	rule, ok := setting.SkillRuleOf("spire")
	require.True(t, ok)
	assert.Equal(t, 0.0, rule.Reward(599))
	assert.Equal(t, 1.0, rule.Reward(600))
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
}

func TestGameMahjongRewardTiers(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("mahjong"))
	setting.Mahjong.Enabled = true
	assert.True(t, setting.GameEnabled("mahjong"))
	assert.Equal(t, 3, GameMaxTierScores()["mahjong"])
	rule, ok := setting.SkillRuleOf("mahjong")
	require.True(t, ok)
	assert.Equal(t, setting.Mahjong, rule)
	assert.Equal(t, 0.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	key := GameSettingPrefix + "mahjong"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":1,"coins":0.5},{"score":2,"coins":1},{"score":3,"coins":2}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameShisenRewardTiers(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("shisen"))
	setting.Shisen.Enabled = true
	assert.True(t, setting.GameEnabled("shisen"))
	rule, ok := setting.SkillRuleOf("shisen")
	require.True(t, ok)
	assert.Equal(t, setting.Shisen, rule)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 0.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["shisen"])
	key := GameSettingPrefix + "shisen"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingSpellingBee(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("spellingbee")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1.0, float64(rule.DailyRewards)*rule.MaxReward())
	assert.GreaterOrEqual(t, rule.MinSecondsPerCoin, 120)
	assert.LessOrEqual(t, rule.MinSecondsPerCoin, 300)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 0.0, rule.Reward(99))
	assert.Equal(t, 1.0, rule.Reward(100))
	// Every hive must allow reaching the reward before automatic settlement.
	for i := 0; i < spellingbee.PuzzleCount(); i++ {
		game, err := spellingbee.NewPuzzle(i)
		require.NoError(t, err)
		geniusScore := (game.State.MaxScore*spellingbee.GeniusPercent + 99) / 100
		assert.Equal(t, 1.0, rule.Reward(geniusScore), "puzzle %d", i)
	}
}

func TestGameSettingColorLines(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("colorlines")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 100, rule.Tiers[0].Score)
	assert.Equal(t, 1.0, rule.Reward(100))
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"colorlines", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":100,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingPegball(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("pegball")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(19999))
	assert.Equal(t, 1.0, rule.Reward(20000))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"pegball", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":20000,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingYahtzee(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("yahtzee")
	require.True(t, ok)
	assert.Equal(t, setting.Yahtzee, rule)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(199))
	assert.Equal(t, 1.0, rule.Reward(200))
	assert.Equal(t, 1.0, rule.MaxReward())
	assert.Equal(t, 1575, GameMaxTierScores()["yahtzee"])
	key := GameSettingPrefix + "yahtzee"
	require.NoError(t, ValidateGameOption(key, `{"enabled":true,"daily_rewards":1,"tiers":[{"score":200,"coins":1}],"min_seconds_per_coin":180}`))
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":1575,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":1576,"coins":1}]}`))
}

func TestGameSettingMosaic(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("mosaic")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["mosaic"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("mosaic"))
	setting.Mosaic.Enabled = true
	assert.True(t, setting.GameEnabled("mosaic"))
	setting.Enabled = false
	assert.False(t, setting.GameEnabled("mosaic"))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"mosaic", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"mosaic", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingHitori(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("hitori")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["hitori"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"hitori", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"hitori", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingAcesUp(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("acesup"))
	rule, ok := setting.SkillRuleOf("acesup")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.AcesUp.Enabled = true
	assert.True(t, setting.GameEnabled("acesup"))
	assert.Equal(t, 3, GameMaxTierScores()["acesup"])
	key := GameSettingPrefix + "acesup"
	require.NoError(t, ValidateGameOption(key, `{"tiers":[{"score":3,"coins":1}]}`))
	assert.Error(t, ValidateGameOption(key, `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingQueens(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("queens")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["queens"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"queens", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"queens", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingAquarium(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("aquarium")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["aquarium"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"aquarium", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"aquarium", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingTakuzu(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("takuzu"))
	rule, ok := setting.SkillRuleOf("takuzu")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["takuzu"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"takuzu", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"takuzu", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingTents(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("tents")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
}

func TestGameSettingStarBattle(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("starbattle")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["starbattle"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"starbattle", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"starbattle", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingSkyscrapers(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("skyscrapers")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["skyscrapers"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"skyscrapers", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"skyscrapers", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingAkari(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("akari")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["akari"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"akari", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"akari", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingBattleship(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("battleship")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["battleship"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"battleship", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"battleship", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingDominosa(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("dominosa")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["dominosa"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"dominosa", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"dominosa", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingMagnets(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("magnets"))
	rule, ok := setting.SkillRuleOf("magnets")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["magnets"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"magnets", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"magnets", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingMasyu(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("masyu")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["masyu"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"masyu", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"masyu", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingGalaxies(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("galaxies"))
	rule, ok := setting.SkillRuleOf("galaxies")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["galaxies"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"galaxies", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"galaxies", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingFillomino(t *testing.T) {
	setting := DefaultGameSetting()
	rule, ok := setting.SkillRuleOf("fillomino")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["fillomino"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("fillomino"))
	setting.Fillomino.Enabled = true
	assert.True(t, setting.GameEnabled("fillomino"))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"fillomino", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":3,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"fillomino", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingSlant(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("slant"))
	rule, ok := setting.SkillRuleOf("slant")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["slant"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"slant", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"slant", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingShikaku(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("shikaku")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["shikaku"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"shikaku", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"shikaku", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingShakashaka(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("shakashaka")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["shakashaka"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"shakashaka", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"shakashaka", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingHeyawake(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("heyawake"))
	rule, ok := setting.SkillRuleOf("heyawake")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["heyawake"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"heyawake", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"heyawake", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingKurodoko(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("kurodoko"))
	rule, ok := setting.SkillRuleOf("kurodoko")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["kurodoko"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kurodoko", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"kurodoko", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingYajilin(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("yajilin"))
	rule, ok := setting.SkillRuleOf("yajilin")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["yajilin"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"yajilin", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"yajilin", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingThermometers(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("thermometers"))
	rule, ok := setting.SkillRuleOf("thermometers")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["thermometers"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"thermometers", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"thermometers", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingNumberlink(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("numberlink"))
	rule, ok := setting.SkillRuleOf("numberlink")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["numberlink"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"numberlink", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"numberlink", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingTapa(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("tapa"))
	rule, ok := setting.SkillRuleOf("tapa")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["tapa"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"tapa", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"tapa", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingHidato(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("hidato")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 0.0, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["hidato"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"hidato", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"hidato", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingNorinori(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("norinori"))
	rule, ok := setting.SkillRuleOf("norinori")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["norinori"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"norinori", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"norinori", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingLits(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("lits"))
	rule, ok := setting.SkillRuleOf("lits")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["lits"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"lits", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"lits", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingStitches(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("stitches"))
	rule, ok := setting.SkillRuleOf("stitches")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["stitches"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"stitches", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"stitches", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingKakurasu(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("kakurasu"))
	rule, ok := setting.SkillRuleOf("kakurasu")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["kakurasu"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kakurasu", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"kakurasu", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingKropki(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("kropki"))
	rule, ok := setting.SkillRuleOf("kropki")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["kropki"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kropki", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"kropki", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingCreek(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("creek"))
	rule, ok := setting.SkillRuleOf("creek")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	setting.Creek.Enabled = true
	assert.True(t, setting.GameEnabled("creek"))
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["creek"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"creek", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"creek", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingRipple(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("ripple"))
	rule, ok := setting.SkillRuleOf("ripple")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["ripple"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"ripple", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"ripple", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingYinyang(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("yinyang"))
	rule, ok := setting.SkillRuleOf("yinyang")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["yinyang"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"yinyang", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"yinyang", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingShingoki(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("shingoki"))
	rule, ok := setting.SkillRuleOf("shingoki")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["shingoki"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"shingoki", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"shingoki", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingNurimisaki(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("nurimisaki"))
	rule, ok := setting.SkillRuleOf("nurimisaki")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["nurimisaki"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"nurimisaki", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"nurimisaki", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingCountryRoad(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("countryroad"))
	rule, ok := setting.SkillRuleOf("countryroad")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["countryroad"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"countryroad", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"countryroad", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingCorral(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("corral"))
	rule, ok := setting.SkillRuleOf("corral")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["corral"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"corral", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"corral", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingEasyAsABC(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("easyasabc")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["easyasabc"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"easyasabc", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"easyasabc", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingCastleWall(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("castlewall"))
	rule, ok := setting.SkillRuleOf("castlewall")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["castlewall"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"castlewall", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"castlewall", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingAquapelago(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("aquapelago"))
	rule, ok := setting.SkillRuleOf("aquapelago")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["aquapelago"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"aquapelago", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"aquapelago", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingYajikazu(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("yajikazu"))
	rule, ok := setting.SkillRuleOf("yajikazu")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["yajikazu"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"yajikazu", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"yajikazu", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingTetrominous(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("tetrominous"))
	rule, ok := setting.SkillRuleOf("tetrominous")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["tetrominous"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"tetrominous", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"tetrominous", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingSuguru(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("suguru"))
	rule, ok := setting.SkillRuleOf("suguru")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["suguru"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"suguru", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"suguru", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingKurotto(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("kurotto"))
	rule, ok := setting.SkillRuleOf("kurotto")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["kurotto"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"kurotto", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"kurotto", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingCompass(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("compass"))
	setting.Compass.Enabled = true
	assert.True(t, setting.GameEnabled("compass"))
	setting.Compass.Enabled = false
	rule, ok := setting.SkillRuleOf("compass")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["compass"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"compass", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"compass", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingTracks(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("tracks"))
	rule, ok := setting.SkillRuleOf("tracks")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["tracks"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"tracks", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"tracks", `{"tiers":[{"score":4,"coins":1}]}`))
}
func TestGameSettingUndead(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("undead"))
	rule, ok := setting.SkillRuleOf("undead")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["undead"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"undead", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"undead", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingStatuePark(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("statuepark"))
	rule, ok := setting.SkillRuleOf("statuepark")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["statuepark"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"statuepark", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"statuepark", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingChocona(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("chocona"))
	rule, ok := setting.SkillRuleOf("chocona")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["chocona"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"chocona", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"chocona", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingBalanceLoop(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("balanceloop"))
	rule, ok := setting.SkillRuleOf("balanceloop")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["balanceloop"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"balanceloop", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"balanceloop", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingShimaguni(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("shimaguni"))
	rule, ok := setting.SkillRuleOf("shimaguni")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["shimaguni"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"shimaguni", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"shimaguni", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingTatamibari(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("tatamibari")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["tatamibari"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"tatamibari", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"tatamibari", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}

func TestGameSettingMochikoro(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("mochikoro"))
	rule, ok := setting.SkillRuleOf("mochikoro")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["mochikoro"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"mochikoro", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"mochikoro", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingChocobanana(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("chocobanana"))
	rule, ok := setting.SkillRuleOf("chocobanana")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["chocobanana"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"chocobanana", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"chocobanana", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingMidLoop(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("midloop"))
	rule, ok := setting.SkillRuleOf("midloop")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["midloop"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"midloop", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"midloop", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingNuribou(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("nuribou"))
	rule, ok := setting.SkillRuleOf("nuribou")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["nuribou"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"nuribou", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"nuribou", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingAqre(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("aqre"))
	rule, ok := setting.SkillRuleOf("aqre")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["aqre"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"aqre", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"aqre", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingNurimaze(t *testing.T) {
	setting := DefaultGameSetting()
	setting.Enabled = true
	assert.False(t, setting.GameEnabled("nurimaze"))
	rule, ok := setting.SkillRuleOf("nurimaze")
	require.True(t, ok)
	assert.Equal(t, SkillRule{
		DailyRewards: 1, MinSecondsPerCoin: 180,
		Tiers: []RewardTier{{Score: 2, Coins: 1}},
	}, rule)
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	assert.Equal(t, 3, GameMaxTierScores()["nurimaze"])
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"nurimaze", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"nurimaze", `{"tiers":[{"score":4,"coins":1}]}`))
}

func TestGameSettingHotaru(t *testing.T) {
	rule, ok := DefaultGameSetting().SkillRuleOf("hotaru")
	require.True(t, ok)
	assert.False(t, rule.Enabled)
	assert.Equal(t, 1, rule.DailyRewards)
	assert.Equal(t, []RewardTier{{Score: 2, Coins: 1}}, rule.Tiers)
	assert.Equal(t, 180, rule.MinSecondsPerCoin)
	assert.Equal(t, 3, GameMaxTierScores()["hotaru"])
	assert.Zero(t, rule.Reward(1))
	assert.Equal(t, 1.0, rule.Reward(2))
	assert.Equal(t, 1.0, rule.Reward(3))
	require.NoError(t, ValidateGameOption(GameSettingPrefix+"hotaru", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":2,"coins":1}],"min_seconds_per_coin":180}`))
	assert.Error(t, ValidateGameOption(GameSettingPrefix+"hotaru", `{"enabled":true,"daily_rewards":1,"tiers":[{"score":4,"coins":1}],"min_seconds_per_coin":180}`))
}
