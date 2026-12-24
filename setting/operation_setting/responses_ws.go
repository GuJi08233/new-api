package operation_setting

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/setting/config"
)

const (
	DefaultResponsesWSMaxConcurrentTurns  = 1
	DefaultResponsesWSMaxFrameBytes       = 4 * 1024 * 1024 // 4 MiB
	DefaultResponsesWSReadTimeoutSec      = 60
	DefaultResponsesWSIdleTimeoutSec      = 300
	DefaultResponsesWSMaxConnDurationSec  = 3600
	DefaultResponsesWSPingIntervalSec     = 30
	DefaultResponsesWSPongTimeoutSec      = 15
	DefaultResponsesWSMaxConnsPerUser     = 10
	DefaultResponsesWSUpstreamDialSec     = 15

	MinResponsesWSMaxFrameBytes = 1024             // 1 KiB
	MaxResponsesWSMaxFrameBytes = 64 * 1024 * 1024 // 64 MiB
)

// ResponsesWSSetting controls inbound/outbound OpenAI/Codex Responses over WebSocket limits and timeouts.
// DB keys: responses_ws_setting.*
type ResponsesWSSetting struct {
	Enabled                    bool  `json:"enabled"`
	MaxConcurrentTurnsPerConn  int   `json:"max_concurrent_turns_per_conn"`
	MaxFrameBytes              int64 `json:"max_frame_bytes"`
	ReadTimeoutSeconds         int   `json:"read_timeout_seconds"`
	IdleTimeoutSeconds         int   `json:"idle_timeout_seconds"`
	MaxConnDurationSeconds     int   `json:"max_conn_duration_seconds"`
	PingIntervalSeconds        int   `json:"ping_interval_seconds"`
	PongTimeoutSeconds         int   `json:"pong_timeout_seconds"`
	MaxConnsPerUser            int   `json:"max_conns_per_user"`
	UpstreamDialTimeoutSeconds int   `json:"upstream_dial_timeout_seconds"`
}

var responsesWSSetting = ResponsesWSSetting{
	Enabled:                    true,
	MaxConcurrentTurnsPerConn:  DefaultResponsesWSMaxConcurrentTurns,
	MaxFrameBytes:              DefaultResponsesWSMaxFrameBytes,
	ReadTimeoutSeconds:         DefaultResponsesWSReadTimeoutSec,
	IdleTimeoutSeconds:         DefaultResponsesWSIdleTimeoutSec,
	MaxConnDurationSeconds:     DefaultResponsesWSMaxConnDurationSec,
	PingIntervalSeconds:        DefaultResponsesWSPingIntervalSec,
	PongTimeoutSeconds:         DefaultResponsesWSPongTimeoutSec,
	MaxConnsPerUser:            DefaultResponsesWSMaxConnsPerUser,
	UpstreamDialTimeoutSeconds: DefaultResponsesWSUpstreamDialSec,
}

func init() {
	config.GlobalConfig.Register("responses_ws_setting", &responsesWSSetting)
}

func GetResponsesWSSetting() ResponsesWSSetting {
	cfg := responsesWSSetting
	if cfg.MaxConcurrentTurnsPerConn <= 0 {
		cfg.MaxConcurrentTurnsPerConn = DefaultResponsesWSMaxConcurrentTurns
	}
	if cfg.MaxFrameBytes <= 0 {
		cfg.MaxFrameBytes = DefaultResponsesWSMaxFrameBytes
	}
	if cfg.ReadTimeoutSeconds <= 0 {
		cfg.ReadTimeoutSeconds = DefaultResponsesWSReadTimeoutSec
	}
	if cfg.IdleTimeoutSeconds <= 0 {
		cfg.IdleTimeoutSeconds = DefaultResponsesWSIdleTimeoutSec
	}
	if cfg.MaxConnDurationSeconds <= 0 {
		cfg.MaxConnDurationSeconds = DefaultResponsesWSMaxConnDurationSec
	}
	if cfg.PingIntervalSeconds <= 0 {
		cfg.PingIntervalSeconds = DefaultResponsesWSPingIntervalSec
	}
	if cfg.PongTimeoutSeconds <= 0 {
		cfg.PongTimeoutSeconds = DefaultResponsesWSPongTimeoutSec
	}
	if cfg.MaxConnsPerUser <= 0 {
		cfg.MaxConnsPerUser = DefaultResponsesWSMaxConnsPerUser
	}
	if cfg.UpstreamDialTimeoutSeconds <= 0 {
		cfg.UpstreamDialTimeoutSeconds = DefaultResponsesWSUpstreamDialSec
	}
	return cfg
}

func (s ResponsesWSSetting) ReadTimeout() time.Duration {
	return time.Duration(s.ReadTimeoutSeconds) * time.Second
}

func (s ResponsesWSSetting) IdleTimeout() time.Duration {
	return time.Duration(s.IdleTimeoutSeconds) * time.Second
}

func (s ResponsesWSSetting) MaxConnDuration() time.Duration {
	return time.Duration(s.MaxConnDurationSeconds) * time.Second
}

func (s ResponsesWSSetting) PingInterval() time.Duration {
	return time.Duration(s.PingIntervalSeconds) * time.Second
}

func (s ResponsesWSSetting) PongTimeout() time.Duration {
	return time.Duration(s.PongTimeoutSeconds) * time.Second
}

func (s ResponsesWSSetting) UpstreamDialTimeout() time.Duration {
	return time.Duration(s.UpstreamDialTimeoutSeconds) * time.Second
}

func ValidateResponsesWSSettingOption(key, value string) error {
	if !strings.HasPrefix(key, "responses_ws_setting.") {
		return nil
	}
	field := strings.TrimPrefix(key, "responses_ws_setting.")
	trimmed := strings.TrimSpace(value)
	switch field {
	case "enabled":
		if _, err := strconv.ParseBool(trimmed); err != nil {
			return fmt.Errorf("%s must be a boolean", key)
		}
		return nil
	case "max_concurrent_turns_per_conn":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 1 || v > 16 {
			return fmt.Errorf("%s must be an integer between 1 and 16", key)
		}
		return nil
	case "max_frame_bytes":
		v, err := strconv.ParseInt(trimmed, 10, 64)
		if err != nil || v < MinResponsesWSMaxFrameBytes || v > MaxResponsesWSMaxFrameBytes {
			return fmt.Errorf("%s must be between %d and %d bytes", key, MinResponsesWSMaxFrameBytes, MaxResponsesWSMaxFrameBytes)
		}
		return nil
	case "read_timeout_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 5 || v > 3600 {
			return fmt.Errorf("%s must be between 5 and 3600 seconds", key)
		}
		return nil
	case "idle_timeout_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 10 || v > 86400 {
			return fmt.Errorf("%s must be between 10 and 86400 seconds", key)
		}
		return nil
	case "max_conn_duration_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 60 || v > 86400 {
			return fmt.Errorf("%s must be between 60 and 86400 seconds", key)
		}
		return nil
	case "ping_interval_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 5 || v > 600 {
			return fmt.Errorf("%s must be between 5 and 600 seconds", key)
		}
		return nil
	case "pong_timeout_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 5 || v > 300 {
			return fmt.Errorf("%s must be between 5 and 300 seconds", key)
		}
		return nil
	case "max_conns_per_user":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 1 || v > 1000 {
			return fmt.Errorf("%s must be between 1 and 1000", key)
		}
		return nil
	case "upstream_dial_timeout_seconds":
		v, err := strconv.Atoi(trimmed)
		if err != nil || v < 2 || v > 120 {
			return fmt.Errorf("%s must be between 2 and 120 seconds", key)
		}
		return nil
	default:
		return fmt.Errorf("unknown responses_ws_setting option %q", key)
	}
}

// SetResponsesWSSettingForTest swaps the in-memory ResponsesWSSetting for tests and returns a cleanup func.
func SetResponsesWSSettingForTest(next ResponsesWSSetting) func() {
	prev := responsesWSSetting
	responsesWSSetting = next
	return func() {
		responsesWSSetting = prev
	}
}
