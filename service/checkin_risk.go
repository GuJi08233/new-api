package service

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

type CheckinRiskAssessment struct {
	Score    int
	Reasons  []string
	Evidence model.CheckinRiskEvidence
}

func checkinRiskHash(kind, value string) string {
	if value == "" {
		return ""
	}
	h := hmac.New(sha256.New, []byte(common.CryptoSecret))
	h.Write([]byte(kind + "\x00" + value))
	return hex.EncodeToString(h.Sum(nil))
}

// EnsureCheckinRiskDevice 下发或校验服务端签名的第一方设备标记 Cookie，
// 仅作为跨账号聚集的辅助证据，落库只存单向 HMAC 哈希，不存原始 IP 与 Cookie 明文。
func EnsureCheckinRiskDevice(c *gin.Context) string {
	if c == nil || c.Request == nil {
		return ""
	}
	if cached, ok := c.Get("checkin_risk_device"); ok {
		return cached.(string)
	}
	raw, _ := c.Cookie("checkin_device")
	parts := strings.Split(raw, ".")
	valid := len(parts) == 2 && len(parts[0]) == 32 && hmac.Equal([]byte(parts[1]), []byte(checkinRiskHash("device-signature", parts[0])))
	if !valid {
		nonce := make([]byte, 16)
		if _, err := rand.Read(nonce); err != nil {
			return ""
		}
		id := hex.EncodeToString(nonce)
		raw = id + "." + checkinRiskHash("device-signature", id)
		c.SetSameSite(http.SameSiteLaxMode)
		c.SetCookie("checkin_device", raw, 30*86400, "/", "", c.Request.TLS != nil || c.GetHeader("X-Forwarded-Proto") == "https", true)
	}
	value := checkinRiskHash("device", raw)
	c.Set("checkin_risk_device", value)
	return value
}

func AssessCheckinRisk(c *gin.Context, userID int) CheckinRiskAssessment {
	return assessCheckinRiskAt(c, userID, time.Now())
}

func assessCheckinRiskAt(c *gin.Context, userID int, now time.Time) CheckinRiskAssessment {
	result := CheckinRiskAssessment{Score: 100}
	setting := operation_setting.GetCheckinSetting()
	if setting == nil || !setting.ClientCheckEnabled {
		return result
	}
	reasons := []string{}
	header := clientEnvironmentScore(c)
	behavior := checkinBehaviorScore(userID, now)
	result.Score = header + behavior
	if header < checkinHeaderMaxScore {
		reasons = append(reasons, "client_inconsistent")
	}
	if behavior < checkinBehaviorMaxScore {
		reasons = append(reasons, "precise_schedule_without_usage")
	}
	if c != nil && c.Request != nil {
		result.Evidence.Network = checkinRiskHash("network", c.ClientIP())
		result.Evidence.Client = checkinRiskHash("client", strings.ToLower(strings.TrimSpace(c.Request.UserAgent())))
		result.Evidence.Device = EnsureCheckinRiskDevice(c)
	}
	stats, err := model.GetCheckinClusterStats(userID, result.Evidence.Network, result.Evidence.Client, result.Evidence.Device, now.Unix())
	if err != nil {
		reasons = append(reasons, "cluster_data_unavailable")
	} else {
		// 仅共享出口 IP 绝不惩罚；同设备 Cookie 复用多账号才直接扣分。
		if stats.DeviceAccounts >= 4 {
			result.Score -= min(55, 15+(stats.DeviceAccounts-4)*5)
			reasons = append(reasons, "multi_account_device")
		}
		// 同 NAT 下相同浏览器版本很常见，网络突发聚集必须由其他独立风险信号交叉印证。
		corroborated := header < checkinHeaderMaxScore || behavior < checkinBehaviorMaxScore || stats.DeviceAccounts >= 4
		if stats.ClientAccounts >= 10 && stats.ClientMinuteAccounts >= 5 && corroborated {
			result.Score -= min(40, 15+(stats.ClientAccounts-10)*2)
			reasons = append(reasons, "synchronized_account_cluster")
		}
	}
	result.Score = max(0, min(100, result.Score))
	result.Reasons = reasons
	detail := struct {
		Version  int                       `json:"version"`
		Header   int                       `json:"header"`
		Behavior int                       `json:"behavior"`
		Clusters model.CheckinClusterStats `json:"clusters"`
		Reasons  []string                  `json:"reasons"`
	}{2, header, behavior, stats, reasons}
	if data, err := common.Marshal(detail); err == nil {
		result.Evidence.Detail = string(data)
	}
	return result
}

// RecordCheckinRiskAlert 将显著低分签到以聚合告警方式汇入风控事件中心，供管理员静默排查，不暴露给用户。
func RecordCheckinRiskAlert(userId int, username, ip string, score int, reasons []string, awarded int) {
	if score >= 80 || len(reasons) == 0 {
		return
	}
	reason := fmt.Sprintf("用户 #%d 签到风控低分抑制（信任分 %d/100，命中：%s，实际发放额度 %d）",
		userId, score, strings.Join(reasons, ", "), awarded)
	evidence := &model.RiskRuleEvidence{
		RuleId:     "checkin_risk",
		Name:       "签到风控抑制",
		Metric:     "checkin_risk",
		Threshold:  80,
		Observed:   score,
		Comparison: "<",
		Action:     operation_setting.RiskRuleActionAlert,
	}
	_ = recordRuleAlert("checkin_risk", userId, username, ip, reason, evidence)
}
