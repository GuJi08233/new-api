package request_plugin_setting

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/setting/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGlobalConfigLoadExportAndDeepCopy(t *testing.T) {
	t.Cleanup(func() { SetInstances(nil) })

	raw := `[{"id":"rp_known","name":"Known","plugin":"history-guard","enabled":true,"groups":["default"],"config":{"maxTurns":50}}]`
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		InstancesOption: raw,
	}))

	got := GetInstances()
	require.Len(t, got, 1)
	assert.Equal(t, "rp_known", got[0].ID)
	assert.Equal(t, "Known", got[0].Name)
	assert.Equal(t, "history-guard", got[0].Plugin)
	assert.True(t, got[0].Enabled)
	assert.False(t, got[0].Global, "global must default to false")
	assert.Equal(t, []string{"default"}, got[0].Groups)
	assert.NotNil(t, got[0].Models)
	assert.Empty(t, got[0].Models)
	assert.JSONEq(t, `{"maxTurns":50}`, string(got[0].Config))

	// Mutating the returned copy must not affect stored state.
	got[0].Name = "Mutated"
	got[0].Groups[0] = "other"
	got[0].Config[0] = 'X'

	fresh := GetInstances()
	require.Len(t, fresh, 1)
	assert.Equal(t, "Known", fresh[0].Name)
	assert.Equal(t, []string{"default"}, fresh[0].Groups)
	assert.JSONEq(t, `{"maxTurns":50}`, string(fresh[0].Config))

	// ExportAllConfigs must round-trip under InstancesOption.
	exported := config.GlobalConfig.ExportAllConfigs()
	require.Contains(t, exported, InstancesOption)
	assert.JSONEq(t, `[{"id":"rp_known","name":"Known","plugin":"history-guard","enabled":true,"global":false,"groups":["default"],"models":[],"config":{"maxTurns":50}}]`, exported[InstancesOption])

	// Updating via UpdateConfigFromMap (as model.UpdateOption does) replaces the list cleanly.
	cfg := config.GlobalConfig.Get("request_plugin_setting")
	require.NotNil(t, cfg)
	require.NoError(t, config.UpdateConfigFromMap(cfg, map[string]string{"instances": "[]"}))
	assert.Empty(t, GetInstances())
}

func TestSetInstancesDeepCopiesInput(t *testing.T) {
	t.Cleanup(func() { SetInstances(nil) })

	input := []Instance{{
		ID:          "rp_1",
		Name:        "One",
		Plugin:      "p",
		Groups:      []string{"g1"},
		Config:      json.RawMessage(`{"k":"v"}`),
		PluginScope: &Scope{Models: []string{"m1"}, ChannelTypes: []int{1}},
	}}
	SetInstances(input)

	input[0].Groups[0] = "changed"
	input[0].Config[2] = 'z'
	input[0].PluginScope.Models[0] = "changed"
	input[0].PluginScope.ChannelTypes[0] = 99

	got := GetInstances()
	require.Len(t, got, 1)
	assert.Equal(t, []string{"g1"}, got[0].Groups)
	assert.Equal(t, `{"k":"v"}`, string(got[0].Config))
	require.NotNil(t, got[0].PluginScope)
	assert.Equal(t, []string{"m1"}, got[0].PluginScope.Models)
	assert.Equal(t, []int{1}, got[0].PluginScope.ChannelTypes)
}

func TestConcurrentAccess(t *testing.T) {
	t.Cleanup(func() { SetInstances(nil) })

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			payload := fmt.Sprintf(`[{"id":"rp_%d","name":"N%d","plugin":"p","enabled":true}]`, id, id)
			for range 25 {
				_ = config.GlobalConfig.LoadFromDB(map[string]string{InstancesOption: payload})
				SetInstances([]Instance{{ID: fmt.Sprintf("rp_%d", id), Name: "X", Plugin: "p"}})
				_ = GetInstances()
				_ = config.GlobalConfig.ExportAllConfigs()
			}
		}(i)
	}
	wg.Wait()
}

func TestGenerateInstanceID(t *testing.T) {
	pattern := regexp.MustCompile(`^rp_[a-z0-9]{8}$`)
	seen := make(map[string]bool, 32)
	for range 32 {
		id := GenerateInstanceID()
		assert.Regexp(t, pattern, id)
		assert.False(t, seen[id], "generated duplicate id %s", id)
		seen[id] = true
	}
}

func TestScopeCoversEqualClone(t *testing.T) {
	var nilScope *Scope
	assert.False(t, nilScope.Covers("gpt-4", "gpt-4", 1))
	assert.False(t, nilScope.Equal(nil, nil))
	assert.Nil(t, nilScope.Clone())

	s := &Scope{Models: []string{"gpt-5", "claude-4@high"}, ChannelTypes: []int{1, 8}}
	assert.True(t, s.Covers("gpt-5@medium", "gpt-5", 1))
	assert.True(t, s.Covers("claude-4@high", "claude-4", 8))
	assert.False(t, s.Covers("gpt-5", "gpt-5", 0), "channel type 0 does not match constrained channel types")
	assert.False(t, s.Covers("gpt-5", "gpt-5", 2))
	assert.False(t, s.Covers("other", "other", 1))

	openChannels := &Scope{Models: []string{"gpt-5"}}
	assert.True(t, openChannels.Covers("gpt-5", "gpt-5", 0))
	assert.True(t, openChannels.Covers("gpt-5", "gpt-5", 42))

	openModels := &Scope{ChannelTypes: []int{1}}
	assert.True(t, openModels.Covers("anything", "anything", 1))
	assert.False(t, openModels.Covers("anything", "anything", 2))

	assert.True(t, s.Equal([]string{"claude-4@high", "gpt-5"}, []int{8, 1}))
	assert.False(t, s.Equal([]string{"gpt-5", "gpt-5"}, []int{1, 8}))
	assert.False(t, s.Equal([]string{"gpt-5"}, []int{1, 8}))

	cloned := openChannels.Clone()
	require.NotNil(t, cloned)
	assert.NotNil(t, cloned.ChannelTypes)
	cloned.Models[0] = "mutated"
	assert.Equal(t, "gpt-5", openChannels.Models[0])
}

func TestValidateInstances(t *testing.T) {
	t.Run("normalizes defaults, trims, dedupes, and generates ids", func(t *testing.T) {
		in := []Instance{
			{
				Name:   "  History Guard  ",
				Plugin: " history-guard ",
				Groups: []string{" default ", "default", "vip"},
				Models: []string{" gpt-5 ", "gpt-5", "o3"},
			},
			{
				ID:          "rp_scoped",
				Name:        "Scoped",
				Plugin:      "scoped-plugin",
				Config:      json.RawMessage("null"),
				PluginScope: &Scope{Models: []string{"m1", "m1"}, ChannelTypes: []int{1, 1, 2}},
			},
		}

		out, err := ValidateInstances(in)
		require.NoError(t, err)
		require.Len(t, out, 2)

		assert.Regexp(t, `^rp_[a-z0-9]{8}$`, out[0].ID)
		assert.Equal(t, "History Guard", out[0].Name)
		assert.Equal(t, "history-guard", out[0].Plugin)
		assert.False(t, out[0].Global)
		assert.Equal(t, []string{"default", "vip"}, out[0].Groups)
		assert.Equal(t, []string{"gpt-5", "o3"}, out[0].Models)
		assert.Equal(t, `{}`, string(out[0].Config))

		assert.Equal(t, "rp_scoped", out[1].ID)
		assert.Equal(t, `{}`, string(out[1].Config))
		require.NotNil(t, out[1].PluginScope)
		assert.Equal(t, []string{"m1"}, out[1].PluginScope.Models)
		assert.Equal(t, []int{1, 2}, out[1].PluginScope.ChannelTypes)
	})

	tooManyModels := make([]string, MaxInstanceModels+1)
	for i := range tooManyModels {
		tooManyModels[i] = fmt.Sprintf("model-%d", i)
	}
	exactMaxModels := tooManyModels[:MaxInstanceModels]

	t.Run("accepts exact boundary counts and rune lengths", func(t *testing.T) {
		out, err := ValidateInstances([]Instance{{
			ID:     "rp_exact",
			Name:   strings.Repeat("中", MaxInstanceNameRunes),
			Plugin: "p",
			Models: append(append([]string{}, exactMaxModels[:MaxInstanceModels-1]...), strings.Repeat("m", MaxInstanceModelRunes)),
		}})
		require.NoError(t, err)
		require.Len(t, out, 1)
		assert.Len(t, out[0].Models, MaxInstanceModels)
	})

	for name, tc := range map[string]struct {
		instances []Instance
		errSubstr string
	}{
		"duplicate IDs": {
			instances: []Instance{
				{ID: "rp_dup", Name: "A", Plugin: "p"},
				{ID: "rp_dup", Name: "B", Plugin: "p"},
			},
			errSubstr: "used more than once",
		},
		"empty name": {
			instances: []Instance{{Name: "   ", Plugin: "p"}},
			errSubstr: "1 to 64 characters",
		},
		"name exceeds 64 runes": {
			instances: []Instance{{Name: strings.Repeat("中", MaxInstanceNameRunes+1), Plugin: "p"}},
			errSubstr: "1 to 64 characters",
		},
		"empty group": {
			instances: []Instance{{Name: "A", Plugin: "p", Groups: []string{" "}}},
			errSubstr: "empty group",
		},
		"empty model": {
			instances: []Instance{{Name: "A", Plugin: "p", Models: []string{""}}},
			errSubstr: "empty model name",
		},
		"model exceeds 128 runes": {
			instances: []Instance{{Name: "A", Plugin: "p", Models: []string{strings.Repeat("a", MaxInstanceModelRunes+1)}}},
			errSubstr: "longer than 128 characters",
		},
		"more than 100 models": {
			instances: []Instance{{Name: "A", Plugin: "p", Models: tooManyModels}},
			errSubstr: "more than 100 models",
		},
		"plugin_scope mutually exclusive with global": {
			instances: []Instance{{
				Name:        "A",
				Plugin:      "p",
				Global:      true,
				PluginScope: &Scope{},
			}},
			errSubstr: "cannot combine plugin_scope",
		},
		"plugin_scope mutually exclusive with groups": {
			instances: []Instance{{
				Name:        "A",
				Plugin:      "p",
				Groups:      []string{"default"},
				PluginScope: &Scope{},
			}},
			errSubstr: "cannot combine plugin_scope",
		},
		"plugin_scope mutually exclusive with models": {
			instances: []Instance{{
				Name:        "A",
				Plugin:      "p",
				Models:      []string{"gpt-5"},
				PluginScope: &Scope{},
			}},
			errSubstr: "cannot combine plugin_scope",
		},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := ValidateInstances(tc.instances)
			require.ErrorContains(t, err, tc.errSubstr)
		})
	}
}

func TestMarshalInstancesSizeLimit(t *testing.T) {
	encoded, err := MarshalInstances(nil)
	require.NoError(t, err)
	assert.Equal(t, "[]", encoded)

	oversized := []Instance{{
		ID:     "rp_big",
		Name:   "Big",
		Plugin: "p",
		Config: json.RawMessage(`{"blob":"` + strings.Repeat("a", MaxOptionBytes) + `"}`),
	}}
	_, err = MarshalInstances(oversized)
	require.ErrorContains(t, err, "must not exceed")
}
