package requestplugin

import (
	"bytes"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/tidwall/gjson"
)

const (
	maxRecordChanges    = 20
	maxRecordPathRunes  = 256
	maxRecordValueRunes = 64
)

func pluginName(meta jsplugin.Meta) map[string]string {
	if len(meta.NameI18n) > 0 {
		return maps.Clone(meta.NameI18n)
	}
	return map[string]string{"en": meta.Name}
}

func recorded(entry relaycommon.RequestPluginRecord) bool {
	return len(entry.Changes) > 0 ||
		entry.Headers != nil ||
		entry.ReasoningEffort != "" ||
		len(entry.Media) > 0 ||
		len(entry.Attachments) > 0 ||
		entry.Masked > 0 ||
		len(entry.Findings) > 0 ||
		len(entry.Notice) > 0 ||
		entry.Rejected != nil ||
		entry.Unchecked
}

// describeChanges renders up to 20 json.patch operations in dotted path form.
// Values are strictly redacted: only short safe scalars (<=64 runes without
// newlines/secrets, numbers, booleans, null) include Value; arrays, objects,
// and long/sensitive strings record only Type, Length, and Summary.
func describeChanges(effects []requestpatch.Effect, before, after []byte) ([]relaycommon.RequestPluginChange, int) {
	var changes []relaycommon.RequestPluginChange
	more := 0
	for _, effect := range effects {
		if effect.Type != requestpatch.EffectJSONPatch {
			continue
		}
		for _, op := range effect.Ops {
			if op.Op == "test" {
				continue
			}
			if len(changes) == maxRecordChanges {
				more++
				continue
			}
			change := relaycommon.RequestPluginChange{
				Op:      op.Op,
				Path:    dottedPath(op.Path, before, after),
				Pointer: op.Path,
			}
			switch op.Op {
			case "move", "copy":
				change.From = dottedPath(op.From, before, after)
			case "add", "replace":
				describeValue(&change, op.Value)
			}
			changes = append(changes, change)
		}
	}
	return changes, more
}

func describeValue(change *relaycommon.RequestPluginChange, raw []byte) {
	value := gjson.ParseBytes(raw)
	length := 0
	switch {
	case value.Type == gjson.Number, value.Type == gjson.True, value.Type == gjson.False, value.Type == gjson.Null:
		change.Value = append([]byte(nil), value.Raw...)
		change.Summary = value.Raw
		return
	case value.Type == gjson.String:
		runes := utf8.RuneCountInString(value.Str)
		if runes <= maxRecordValueRunes && !strings.ContainsAny(value.Str, "\r\n") && common.MaskSensitiveInfo(value.Str) == value.Str {
			change.Value = append([]byte(nil), value.Raw...)
			change.Summary = value.Str
			return
		}
		change.Type, length = "string", runes
	case value.IsArray():
		change.Type, length = "array", len(value.Array())
	default:
		change.Type = "object"
		value.ForEach(func(_, _ gjson.Result) bool {
			length++
			return true
		})
	}
	change.Length = &length
	change.Summary = fmt.Sprintf("%s(%d)", change.Type, length)
}

func dottedPath(pointer string, bodies ...[]byte) string {
	values := make([]gjson.Result, len(bodies))
	for index, body := range bodies {
		values[index] = gjson.ParseBytes(body)
	}
	var path strings.Builder
	for _, raw := range strings.Split(pointer, "/")[1:] {
		token := strings.ReplaceAll(strings.ReplaceAll(raw, "~1", "/"), "~0", "~")
		array, known := false, false
		for _, value := range values {
			if value.IsArray() || value.IsObject() {
				array, known = value.IsArray(), true
				break
			}
		}
		if !known {
			_, err := strconv.Atoi(token)
			array = token == "-" || err == nil
		}
		if array {
			path.WriteString("[" + token + "]")
		} else {
			if path.Len() > 0 {
				path.WriteByte('.')
			}
			path.WriteString(token)
		}
		for index, value := range values {
			values[index] = childOf(value, token)
		}
	}
	text := path.String()
	if utf8.RuneCountInString(text) > maxRecordPathRunes {
		text = string([]rune(text)[:maxRecordPathRunes])
	}
	return text
}

func childOf(value gjson.Result, token string) gjson.Result {
	var child gjson.Result
	switch {
	case value.IsArray():
		if index, err := strconv.Atoi(token); err == nil && index >= 0 {
			child = value.Get(token)
		}
	case value.IsObject():
		value.ForEach(func(key, member gjson.Result) bool {
			if key.Str == token {
				child = member
				return false
			}
			return true
		})
	}
	return child
}

// describeHeaders records only lowercase header names set or removed, never values.
func describeHeaders(effects []requestpatch.Effect) *relaycommon.RequestPluginHeaderChange {
	var set, removed []string
	for _, effect := range effects {
		for name := range effect.Set {
			set = append(set, strings.ToLower(strings.TrimSpace(name)))
		}
		for _, name := range effect.Remove {
			removed = append(removed, strings.ToLower(strings.TrimSpace(name)))
		}
	}
	if len(set) == 0 && len(removed) == 0 {
		return nil
	}
	slices.Sort(set)
	slices.Sort(removed)
	return &relaycommon.RequestPluginHeaderChange{
		Set:    slices.Compact(set),
		Remove: slices.Compact(removed),
	}
}

func cloneChanges(changes []relaycommon.RequestPluginChange) []relaycommon.RequestPluginChange {
	if len(changes) == 0 {
		return nil
	}
	cloned := make([]relaycommon.RequestPluginChange, len(changes))
	for i, ch := range changes {
		ch.Value = bytes.Clone(ch.Value)
		if ch.Length != nil {
			n := *ch.Length
			ch.Length = &n
		}
		cloned[i] = ch
	}
	return cloned
}

func cloneHeaderChange(hc *relaycommon.RequestPluginHeaderChange) *relaycommon.RequestPluginHeaderChange {
	if hc == nil {
		return nil
	}
	return &relaycommon.RequestPluginHeaderChange{
		Set:        slices.Clone(hc.Set),
		Remove:     slices.Clone(hc.Remove),
		Overridden: slices.Clone(hc.Overridden),
	}
}
