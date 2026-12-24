package request_plugin_setting

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	// InstancesOption is the option key of the instance list.
	InstancesOption = "request_plugin_setting.instances"

	// MaxOptionBytes bounds the serialized instance list so it stays under
	// MySQL's default max_allowed_packet of 4 MiB.
	MaxOptionBytes = 3 << 20

	// Bounds of instance metadata.
	MaxInstanceNameRunes  = 64
	MaxInstanceModels     = 100
	MaxInstanceModelRunes = 128
)

// Instance is one configured use of a request plugin. Global instances run
// on every request, group instances on the requests of their groups, and a
// channel runs the instances its request_plugins setting lists. Models
// narrows any of them to requests for those models; empty means every
// model. Global defaults to false so new instances are opt-in.
//
// A plugin scope instance runs where its plugin's meta.scope says instead,
// on every channel and model that fits it, new ones included, but only where
// the scope an administrator confirmed holds the request too. PluginScope is
// mutually exclusive with Global, Groups and Models.
type Instance struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Plugin  string          `json:"plugin"`
	Enabled bool            `json:"enabled"`
	Global  bool            `json:"global"`
	Groups  []string        `json:"groups"`
	Models  []string        `json:"models"`
	Config  json.RawMessage `json:"config"`
	// DisableFetch turns off utils.fetch for this instance across all stages
	// even when the plugin declares allowedHosts or URL config fields.
	DisableFetch bool `json:"disable_fetch,omitempty"`
	// PluginScope is the confirmed scope of a plugin scope instance; nil for
	// an instance placed by hand.
	PluginScope *Scope `json:"plugin_scope,omitempty"`
}

// Clone returns a deep copy of the instance so callers cannot mutate shared
// state.
func (in Instance) Clone() Instance {
	return Instance{
		ID:           in.ID,
		Name:         in.Name,
		Plugin:       in.Plugin,
		Enabled:      in.Enabled,
		Global:       in.Global,
		Groups:       slices.Clone(in.Groups),
		Models:       slices.Clone(in.Models),
		Config:       bytes.Clone(in.Config),
		DisableFetch: in.DisableFetch,
		PluginScope:  in.PluginScope.Clone(),
	}
}

// Scope is a plugin's scope as an administrator confirmed it: its models
// and channel types; an empty list leaves that side open.
type Scope struct {
	Models       []string `json:"models"`
	ChannelTypes []int    `json:"channel_types"`
}

// Covers reports whether the scope holds a request for model, whose name
// without its @ modifiers is base, sent through a channel of channelType; 0
// before a channel is selected, when only a scope without channel types
// holds it.
func (s *Scope) Covers(model, base string, channelType int) bool {
	if s == nil {
		return false
	}
	if len(s.Models) > 0 && !slices.Contains(s.Models, base) && !slices.Contains(s.Models, model) {
		return false
	}
	return len(s.ChannelTypes) == 0 || (channelType > 0 && slices.Contains(s.ChannelTypes, channelType))
}

// Equal reports whether the scope holds the same models and channel types,
// in any order.
func (s *Scope) Equal(models []string, channelTypes []int) bool {
	if s == nil {
		return false
	}
	return sameItems(s.Models, models) && sameItems(s.ChannelTypes, channelTypes)
}

func sameItems[T comparable](a, b []T) bool {
	if len(a) != len(b) {
		return false
	}
	counts := make(map[T]int, len(a))
	for _, item := range a {
		counts[item]++
	}
	for _, item := range b {
		counts[item]--
		if counts[item] < 0 {
			return false
		}
	}
	return true
}

// Clone returns a copy with empty lists, never nil ones, or nil if s is nil.
func (s *Scope) Clone() *Scope {
	if s == nil {
		return nil
	}
	return &Scope{
		Models:       append([]string{}, s.Models...),
		ChannelTypes: append([]int{}, s.ChannelTypes...),
	}
}

var (
	instancesMu     sync.RWMutex
	storedInstances = []Instance{}
)

// instancesStore adapts the mutex-protected instance list to config.GlobalConfig.
// Because its reflect.Kind is reflect.Struct, ConfigManager invokes UnmarshalJSON
// directly on the address of the field (without an unsynchronized reflection
// field.Set) and invokes MarshalJSON on an empty value copy (never copying a lock).
type instancesStore struct{}

func (instancesStore) MarshalJSON() ([]byte, error) {
	return common.Marshal(GetInstances())
}

func (*instancesStore) UnmarshalJSON(data []byte) error {
	var decoded []Instance
	if err := common.Unmarshal(data, &decoded); err != nil {
		return err
	}
	SetInstances(decoded)
	return nil
}

type RequestPluginSetting struct {
	Instances instancesStore `json:"instances"`
}

var requestPluginSetting = RequestPluginSetting{}

func init() {
	config.GlobalConfig.Register("request_plugin_setting", &requestPluginSetting)
}

// GetInstances returns a deep copy of the instance list in option order.
func GetInstances() []Instance {
	instancesMu.RLock()
	defer instancesMu.RUnlock()
	copied := make([]Instance, len(storedInstances))
	for i, instance := range storedInstances {
		copied[i] = instance.Clone()
	}
	return copied
}

// SetInstances atomically replaces the in-memory instance list with a deep
// copy of instances.
func SetInstances(instances []Instance) {
	copied := make([]Instance, len(instances))
	for i, instance := range instances {
		cloned := instance.Clone()
		// Lists saved before models existed read as every model.
		if cloned.Models == nil {
			cloned.Models = []string{}
		}
		copied[i] = cloned
	}
	instancesMu.Lock()
	storedInstances = copied
	instancesMu.Unlock()
}

// GenerateInstanceID returns a new random request plugin instance ID with
// the prefix "rp_" followed by 8 lowercase alphanumeric characters.
func GenerateInstanceID() string {
	return "rp_" + strings.ToLower(rand.Text()[:8])
}

// ValidateInstances validates and normalizes an ordered list of request plugin
// instances without mutating the caller's slice. It enforces:
//   - unique non-empty IDs (generating "rp_<8chars>" when an ID is empty),
//   - trimmed names of 1..64 runes,
//   - non-empty groups (deduped),
//   - models <= 100 entries, each 1..128 runes (trimmed & deduped),
//   - PluginScope mutual exclusion with Global, Groups, and Models,
//   - non-empty default Config ("{}").
func ValidateInstances(instances []Instance) ([]Instance, error) {
	ids := make(map[string]bool, len(instances))
	for _, instance := range instances {
		id := strings.TrimSpace(instance.ID)
		if id == "" {
			continue
		}
		if ids[id] {
			return nil, fmt.Errorf("request plugin instance id %q is used more than once", id)
		}
		ids[id] = true
	}

	normalized := make([]Instance, 0, len(instances))
	for _, raw := range instances {
		instance := raw.Clone()
		instance.ID = strings.TrimSpace(instance.ID)
		instance.Plugin = strings.TrimSpace(instance.Plugin)
		instance.Name = strings.TrimSpace(instance.Name)
		if instance.Name == "" || utf8.RuneCountInString(instance.Name) > MaxInstanceNameRunes {
			return nil, fmt.Errorf("request plugin instance names must be 1 to %d characters", MaxInstanceNameRunes)
		}
		if instance.ID == "" {
			for instance.ID == "" || ids[instance.ID] {
				instance.ID = GenerateInstanceID()
			}
			ids[instance.ID] = true
		}

		groups := make([]string, 0, len(instance.Groups))
		for _, group := range instance.Groups {
			group = strings.TrimSpace(group)
			if group == "" {
				return nil, fmt.Errorf("request plugin instance %q has an empty group", instance.Name)
			}
			if !slices.Contains(groups, group) {
				groups = append(groups, group)
			}
		}
		instance.Groups = groups

		models, err := validateModels(instance.Name, instance.Models)
		if err != nil {
			return nil, err
		}
		instance.Models = models

		if instance.PluginScope != nil {
			if instance.Global || len(instance.Groups) > 0 || len(instance.Models) > 0 {
				return nil, fmt.Errorf("request plugin instance %q cannot combine plugin_scope with global, groups, or models", instance.Name)
			}
			scopeModels, err := validateModels(instance.Name, instance.PluginScope.Models)
			if err != nil {
				return nil, err
			}
			channelTypes := make([]int, 0, len(instance.PluginScope.ChannelTypes))
			for _, ct := range instance.PluginScope.ChannelTypes {
				if !slices.Contains(channelTypes, ct) {
					channelTypes = append(channelTypes, ct)
				}
			}
			instance.PluginScope = &Scope{
				Models:       scopeModels,
				ChannelTypes: channelTypes,
			}
		}

		trimmedConfig := bytes.TrimSpace(instance.Config)
		if len(trimmedConfig) == 0 || bytes.Equal(trimmedConfig, []byte("null")) {
			instance.Config = json.RawMessage("{}")
		} else {
			instance.Config = trimmedConfig
		}

		normalized = append(normalized, instance)
	}
	return normalized, nil
}

func validateModels(instanceName string, rawModels []string) ([]string, error) {
	models := make([]string, 0, len(rawModels))
	for _, name := range rawModels {
		name = strings.TrimSpace(name)
		if name == "" {
			return nil, fmt.Errorf("request plugin instance %q has an empty model name", instanceName)
		}
		if utf8.RuneCountInString(name) > MaxInstanceModelRunes {
			return nil, fmt.Errorf("request plugin instance %q has a model name longer than %d characters", instanceName, MaxInstanceModelRunes)
		}
		if !slices.Contains(models, name) {
			models = append(models, name)
		}
	}
	if len(models) > MaxInstanceModels {
		return nil, fmt.Errorf("request plugin instance %q lists more than %d models", instanceName, MaxInstanceModels)
	}
	return models, nil
}

// MarshalInstances serializes instances to JSON and enforces MaxOptionBytes.
func MarshalInstances(instances []Instance) (string, error) {
	if instances == nil {
		instances = []Instance{}
	}
	encoded, err := common.Marshal(instances)
	if err != nil {
		return "", err
	}
	if len(encoded) > MaxOptionBytes {
		return "", fmt.Errorf("request plugin settings must not exceed %d bytes", MaxOptionBytes)
	}
	return string(encoded), nil
}
