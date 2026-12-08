package service

import (
	"net"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

// 常见脚本 / SDK 的 User-Agent 特征片段（小写匹配）。
var scriptUserAgentMarkers = []string{
	"python-requests", "python-urllib", "aiohttp", "httpx", "urllib3",
	"curl/", "wget/", "go-http-client", "okhttp", "axios/", "node-fetch",
	"undici", "java/", "apache-httpclient", "postmanruntime", "insomnia",
	"scrapy", "guzzlehttp", "restsharp", "libwww-perl", "powershell",
	"reqwest", "hyper/", "winhttp", "http_request2", "httpie",
}

// checkinHeaderMaxScore 请求头信号的分数上限，其余分数由历史行为特征贡献。
const checkinHeaderMaxScore = 55

func looksLikeBrowserUserAgent(ua string) bool {
	ua = strings.ToLower(strings.TrimSpace(ua))
	if ua == "" {
		return false
	}
	for _, marker := range scriptUserAgentMarkers {
		if strings.Contains(ua, marker) {
			return false
		}
	}
	return strings.Contains(ua, "mozilla/5.0")
}

func checkinSourceURL(value string) *url.URL {
	u, err := url.Parse(strings.TrimSpace(value))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil {
		return nil
	}
	return u
}

func checkinOriginPort(u *url.URL) string {
	if port := u.Port(); port != "" {
		return port
	}
	if u.Scheme == "https" {
		return "443"
	}
	return "80"
}

func checkinLoopbackHost(host string) bool {
	return strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback()
}

func checkinSourceAllowed(c *gin.Context, value string) bool {
	source := checkinSourceURL(value)
	if source == nil {
		return false
	}
	for _, address := range []string{system_setting.ServerAddress, os.Getenv("FRONTEND_BASE_URL")} {
		configured := checkinSourceURL(address)
		if configured != nil && source.Scheme == configured.Scheme &&
			strings.EqualFold(source.Hostname(), configured.Hostname()) && checkinOriginPort(source) == checkinOriginPort(configured) {
			return true
		}
	}
	request := checkinSourceURL(source.Scheme + "://" + c.Request.Host)
	if request == nil {
		return false
	}
	if strings.EqualFold(source.Hostname(), request.Hostname()) && checkinOriginPort(source) == checkinOriginPort(request) {
		return true
	}
	peer, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	return err == nil && net.ParseIP(peer).IsLoopback() &&
		checkinLoopbackHost(request.Hostname()) && checkinLoopbackHost(source.Hostname())
}

// clientEnvironmentScore 计算签到请求的浏览器环境一致性分（0 ~ checkinHeaderMaxScore）。
// 缺失隐私/可选头保持中立，仅在明确矛盾或全部浏览器辅助头同时缺失时扣分。
func clientEnvironmentScore(c *gin.Context) int {
	if c == nil || c.Request == nil {
		return 0
	}
	ua := strings.ToLower(c.Request.UserAgent())
	if !looksLikeBrowserUserAgent(ua) || strings.Contains(ua, "headlesschrome") || strings.Contains(ua, "phantomjs") {
		return 0
	}
	score := checkinHeaderMaxScore
	for name, allowed := range map[string]map[string]bool{
		"Sec-Fetch-Mode": {"cors": true, "same-origin": true},
		"Sec-Fetch-Site": {"same-origin": true, "same-site": true},
		"Sec-Fetch-Dest": {"empty": true},
	} {
		if value := strings.ToLower(strings.TrimSpace(c.GetHeader(name))); value != "" && !allowed[value] {
			if name == "Sec-Fetch-Site" && value == "cross-site" && checkinSourceAllowed(c, c.GetHeader("Origin")) {
				continue
			}
			score -= 12
		}
	}
	for _, name := range []string{"Origin", "Referer"} {
		value := c.GetHeader(name)
		if value == "" {
			continue
		}
		if !checkinSourceAllowed(c, value) {
			score -= 12
		}
	}
	if c.GetHeader("Accept-Language") == "" && c.GetHeader("Sec-Fetch-Mode") == "" && c.GetHeader("Origin") == "" && c.GetHeader("Referer") == "" {
		score -= 45
	}
	return max(0, score)
}

// CheckinClientScore 计算签到请求的综合可信分（0-100）。
func CheckinClientScore(c *gin.Context, userId int) int {
	return checkinClientScoreAt(c, userId, time.Now())
}

func checkinClientScoreAt(c *gin.Context, userId int, now time.Time) int {
	setting := operation_setting.GetCheckinSetting()
	if setting == nil || !setting.ClientCheckEnabled {
		return 100
	}
	return assessCheckinRiskAt(c, userId, now).Score
}
