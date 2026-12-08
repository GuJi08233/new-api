package service

import (
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-contrib/sessions"
	"github.com/gin-gonic/gin"
)

// riskUaPatternCache 缓存已编译的 UA 黑名单条目,避免每次请求重复编译。
var riskUaPatternCache sync.Map // map[string]*operation_setting.UaPattern,非法条目存 nil

// riskCidrCache 缓存已解析的 IP 黑名单条目(*net.IPNet),避免每次请求重复解析。
var riskCidrCache sync.Map // map[string]*net.IPNet

// riskScanLimit 单轮自动封禁扫描每个规则处理的排行榜条目上限。
const riskScanLimit = 500

// ErrRiskBlocked 表示请求因命中风控黑名单(UA 或 IP)被拦截。
var ErrRiskBlocked = errors.New("request blocked by risk control")

// matchUaEntry 判断已转小写的 UA 是否命中单条黑名单条目。写法与客户端 UA 准入规则一致:
// 默认按子串匹配,以 re: 开头时按正则匹配,都不区分大小写。保存入口会拒绝非法正则,
// 手工改库留下的非法条目不命中任何请求。
func matchUaEntry(entry string, lowerUA string) bool {
	entry = strings.TrimSpace(entry)
	if entry == "" {
		return false
	}
	cached, ok := riskUaPatternCache.Load(entry)
	if !ok {
		var pattern *operation_setting.UaPattern
		if compiled, err := operation_setting.CompileUaPattern(entry); err == nil {
			pattern = &compiled
		} else {
			common.SysError(fmt.Sprintf("risk control: ua blacklist entry %q is invalid and never matches: %s", entry, err.Error()))
		}
		cached, _ = riskUaPatternCache.LoadOrStore(entry, pattern)
	}
	pattern, _ := cached.(*operation_setting.UaPattern)
	return pattern != nil && pattern.Match(lowerUA)
}

// MatchUaBlacklist 返回 UA 是否命中黑名单,以及命中的规则。
func MatchUaBlacklist(ua string) (bool, string) {
	return matchUaBlacklist(operation_setting.GetRiskControlSetting(), ua)
}

func matchUaBlacklist(setting *operation_setting.RiskControlSetting, ua string) (bool, string) {
	if ua == "" {
		return false, ""
	}
	if setting == nil || !setting.Enabled || len(setting.UaBlacklist) == 0 {
		return false, ""
	}
	lowerUA := strings.ToLower(ua)
	for _, entry := range setting.UaBlacklist {
		if matchUaEntry(entry, lowerUA) {
			return true, strings.TrimSpace(entry)
		}
	}
	return false, ""
}

// matchIpEntry 判断 IP 是否命中单条黑名单规则(精确 IP 或 CIDR)。
func matchIpEntry(entry string, ip net.IP) bool {
	entry = strings.TrimSpace(entry)
	if entry == "" || ip == nil {
		return false
	}
	if cached, ok := riskCidrCache.Load(entry); ok {
		if ipNet, ok := cached.(*net.IPNet); ok && ipNet != nil {
			return ipNet.Contains(ip)
		}
		return false
	}
	var ipNet *net.IPNet
	if _, parsed, err := net.ParseCIDR(entry); err == nil {
		ipNet = parsed
	} else if exact := net.ParseIP(entry); exact != nil {
		// 精确 IP 归一化为单地址 CIDR,统一用 Contains 判断
		bits := 32
		if exact.To4() == nil {
			bits = 128
		}
		ipNet = &net.IPNet{IP: exact, Mask: net.CIDRMask(bits, bits)}
	}
	// 解析失败缓存 nil,避免每次请求重复解析非法条目
	riskCidrCache.LoadOrStore(entry, ipNet)
	return ipNet != nil && ipNet.Contains(ip)
}

// MatchIpBlacklist 返回 IP 是否命中黑名单,以及命中的规则。
func MatchIpBlacklist(ipStr string) (bool, string) {
	return matchIpBlacklist(operation_setting.GetRiskControlSetting(), ipStr)
}

func matchIpBlacklist(setting *operation_setting.RiskControlSetting, ipStr string) (bool, string) {
	if ipStr == "" {
		return false, ""
	}
	if setting == nil || !setting.Enabled || len(setting.IpBlacklist) == 0 {
		return false, ""
	}
	ip := net.ParseIP(ipStr)
	if ip == nil {
		return false, ""
	}
	for _, entry := range setting.IpBlacklist {
		if matchIpEntry(entry, ip) {
			return true, strings.TrimSpace(entry)
		}
	}
	return false, ""
}

// isRiskWhitelisted 判断用户是否在风控白名单内:完全豁免,既不拦截也不处置。
func isRiskWhitelisted(setting *operation_setting.RiskControlSetting, userId int) bool {
	if setting == nil {
		return false
	}
	for _, id := range setting.WhitelistUserIds {
		if id == userId {
			return true
		}
	}
	return false
}

// isAccountBanExempt 判断用户的账号是否豁免自动禁用。
// 除完全白名单外,持有公开/共享密钥的账号也豁免:滥用者不是账号主人,
// 禁用账号会连带打死所有正常使用者,这类场景只应封禁来源 IP。
func isAccountBanExempt(setting *operation_setting.RiskControlSetting, userId int) bool {
	if setting == nil {
		return false
	}
	if isRiskWhitelisted(setting, userId) {
		return true
	}
	for _, id := range setting.PublicKeyUserIds {
		if id == userId {
			return true
		}
	}
	return false
}

// CheckRequestRisk 在请求分发阶段做动态 IP 封禁与 IP / UA 黑名单校验。
// 动态 IP 封禁(手动添加或自动升级产生)独立于风控总开关始终生效;
// 静态黑名单受总开关控制,总开关关闭或黑名单全空时该部分零开销返回。
// 白名单用户完全豁免(不拦截、不自动处置),但其请求仍正常记录日志、计入风控统计。
// UA 命中且动作为 disable_user 时会同时禁用当前用户;
// 命中拦截会写入风控事件(按来源聚合限流)。
func CheckRequestRisk(c *gin.Context) error {
	return checkRequestRisk(c, operation_setting.GetRiskControlSetting())
}

func checkRequestRisk(c *gin.Context, setting *operation_setting.RiskControlSetting) error {
	userId := c.GetInt("id")
	whitelisted := userId > 0 && isRiskWhitelisted(setting, userId)
	ip := c.ClientIP()
	ua := c.Request.UserAgent()

	if !whitelisted && blockedByIpBan(c, setting, ip, userId, ua) != nil {
		return ErrRiskBlocked
	}

	if setting == nil || !setting.Enabled {
		return nil
	}
	if len(setting.UaBlacklist) == 0 && len(setting.IpBlacklist) == 0 {
		return nil
	}
	if whitelisted {
		return nil
	}

	if ip != "" {
		if matched, rule := matchIpBlacklist(setting, ip); matched {
			common.SysLog(fmt.Sprintf("risk control: blocked request, ip=%q hit rule=%q", ip, rule))
			recordBlockEvent(model.RiskEventBlockIp, userId, ip, ua, rule)
			markRiskBlocked(c)
			return ErrRiskBlocked
		}
	}

	matched, rule := matchUaBlacklist(setting, ua)
	if !matched {
		return nil
	}

	if setting.UaBlacklistAction == operation_setting.RiskUaActionDisableUser && userId > 0 {
		reason := fmt.Sprintf("UA 命中黑名单规则 [%s] 触发自动封禁", rule)
		if err := escalateUserBan(setting, userId, reason, model.RiskBanSourceUaBlacklist, 0, ip, ua); err != nil {
			common.SysLog(fmt.Sprintf("risk control: failed to disable user %d: %s", userId, err.Error()))
		}
	}
	common.SysLog(fmt.Sprintf("risk control: blocked request, ua=%q hit rule=%q", ua, rule))
	recordBlockEvent(model.RiskEventBlockUa, userId, ip, ua, rule)
	markRiskBlocked(c)
	return ErrRiskBlocked
}

// blockedByIpBan 判断来源地址是否命中生效中的动态封禁,命中时记录拦截事件并打标。
// 动态封禁独立于风控总开关:它是显式处置记录(手动添加或自动升级产生),
// 关闭检测开关不应让已生效的封禁失效。若封禁开启了连带封号且请求可识别已认证普通账号
// （支持 Gin 上下文、Session 以及多协议 API Key 凭据），同时自动禁用该账号并记录关联。
func blockedByIpBan(c *gin.Context, setting *operation_setting.RiskControlSetting, ip string, userId int, ua string) *model.IpBan {
	if ip == "" {
		return nil
	}
	ban, matched := model.MatchActiveIpBan(ip)
	if !matched {
		return nil
	}
	resolvedUserId := userId
	if resolvedUserId <= 0 {
		resolvedUserId = resolveIpBanRequestUserId(c)
	}
	if resolvedUserId > 0 && isRiskWhitelisted(setting, resolvedUserId) {
		return nil
	}
	if ban.AutoBanUser && resolvedUserId > 0 {
		cascadeDisableUserByIpBan(setting, ban, resolvedUserId, ip, ua)
	}
	common.SysLog(fmt.Sprintf("risk control: blocked request, ip=%q hit active ban target=%q", ip, ban.Target))
	recordBlockEvent(model.RiskEventBlockIp, resolvedUserId, ip, ua, "ban:"+ban.Target)
	markRiskBlocked(c)
	return ban
}

func resolveIpBanRequestUserId(c *gin.Context) int {
	if c == nil || c.Request == nil {
		return 0
	}
	if id := c.GetInt("id"); id > 0 {
		return id
	}
	if _, ok := c.Get(sessions.DefaultKey); ok {
		switch v := sessions.Default(c).Get("id").(type) {
		case int:
			if v > 0 {
				return v
			}
		case int64:
			if v > 0 {
				return int(v)
			}
		case float64:
			if v > 0 {
				return int(v)
			}
		case string:
			if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
				return parsed
			}
		}
	}
	key := extractIpBanTokenKey(c)
	if key == "" {
		return 0
	}
	token, err := model.GetTokenByKey(key, false)
	if err != nil || token == nil || token.Status != common.TokenStatusEnabled {
		return 0
	}
	if token.ExpiredTime != -1 && token.ExpiredTime < common.GetTimestamp() {
		return 0
	}
	if !token.UnlimitedQuota && token.RemainQuota <= 0 {
		return 0
	}
	return token.UserId
}

func extractIpBanTokenKey(c *gin.Context) string {
	if protocol := c.Request.Header.Get("Sec-WebSocket-Protocol"); protocol != "" {
		for _, part := range strings.Split(protocol, ",") {
			part = strings.TrimSpace(part)
			if strings.HasPrefix(part, "openai-insecure-api-key.") {
				if key := normalizeIpBanTokenKey(strings.TrimPrefix(part, "openai-insecure-api-key.")); key != "" {
					return key
				}
			}
		}
	}
	path := c.Request.URL.Path
	if strings.Contains(path, "/v1/messages") || strings.Contains(path, "/v1/models") {
		if key := normalizeIpBanTokenKey(c.Request.Header.Get("x-api-key")); key != "" {
			return key
		}
	}
	if strings.HasPrefix(path, "/v1beta/models") ||
		strings.HasPrefix(path, "/v1beta/openai/models") ||
		strings.HasPrefix(path, "/v1/models/") {
		if key := normalizeIpBanTokenKey(c.Query("key")); key != "" {
			return key
		}
		if key := normalizeIpBanTokenKey(c.Request.Header.Get("x-goog-api-key")); key != "" {
			return key
		}
	}
	key := strings.TrimSpace(c.Request.Header.Get("Authorization"))
	if key == "" || key == "midjourney-proxy" {
		key = c.Request.Header.Get("mj-api-secret")
	}
	return normalizeIpBanTokenKey(key)
}

func normalizeIpBanTokenKey(key string) string {
	key = strings.TrimSpace(key)
	if key == "" {
		return ""
	}
	if len(key) > len("Bearer ") && strings.EqualFold(key[:len("Bearer ")], "Bearer ") {
		key = strings.TrimSpace(key[len("Bearer "):])
	}
	key = strings.TrimPrefix(key, "sk-")
	return strings.TrimSpace(key)
}

func cascadeDisableUserByIpBan(setting *operation_setting.RiskControlSetting, ban *model.IpBan, userId int, ip string, ua string) {
	if ban == nil || userId <= 0 || isAccountBanExempt(setting, userId) {
		return
	}
	reason := strings.TrimSpace(ban.Reason)
	if reason == "" {
		reason = fmt.Sprintf("命中封禁 IP [%s] 连带禁用", ban.Target)
	} else {
		reason = fmt.Sprintf("命中封禁 IP [%s] 连带禁用:%s", ban.Target, reason)
	}
	changed, err := model.DisableRegularUser(userId, reason, ban.ExpiresAt)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to cascade disable user %d for ip ban #%d: %s", userId, ban.Id, err.Error()))
		return
	}
	if !changed {
		// 仅对普通用户且已禁用时刷新关联，避免给管理员账号写误导关联记录
		if !model.IsAdmin(userId) {
			if recErr := model.RecordIpBanUserBan(ban.Id, userId, ip, reason); recErr != nil {
				common.SysLog(fmt.Sprintf("risk control: failed to record ip_ban_user_ban ban=%d user=%d: %s", ban.Id, userId, recErr.Error()))
			}
		}
		return
	}
	if err := model.InvalidateUserCache(userId); err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to invalidate user cache for %d: %s", userId, err.Error()))
	}
	if err := model.InvalidateUserTokensCache(userId); err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to invalidate tokens cache for %d: %s", userId, err.Error()))
	}
	if err := model.RecordIpBanUserBan(ban.Id, userId, ip, reason); err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to record ip_ban_user_ban ban=%d user=%d: %s", ban.Id, userId, err.Error()))
	}
	model.RecordLogWithAdminInfo(model.NewLogSource(ip, ua), userId, model.LogTypeManage, "[风控] "+reason, map[string]interface{}{
		"source":    model.RiskBanSourceIpBanCascade,
		"ip_ban_id": ban.Id,
		"target":    ban.Target,
		"reason":    reason,
	})
	username, _ := model.GetUsernameById(userId, false)
	_ = insertRiskEventLogged(model.RiskEvent{
		EventType: model.RiskEventBanAuto,
		UserId:    userId,
		Username:  username,
		Ip:        ip,
		Ua:        ua,
		Rule:      model.RiskBanSourceIpBanCascade,
		Reason:    reason,
	})
	common.SysLog(fmt.Sprintf("risk control: cascade disabled user %d for ip ban #%d target=%s", userId, ban.Id, ban.Target))
}

// MatchAndHandleIpBan 只做动态 IP 封禁校验并返回命中的封禁记录，供中转/控制台/页面入口复用。
// 全局白名单账号豁免；纯内存匹配，未命中时零开销。
func MatchAndHandleIpBan(c *gin.Context) *model.IpBan {
	setting := operation_setting.GetRiskControlSetting()
	userId := c.GetInt("id")
	if userId > 0 && isRiskWhitelisted(setting, userId) {
		return nil
	}
	return blockedByIpBan(c, setting, c.ClientIP(), userId, c.Request.UserAgent())
}

// CheckIpBan 只做动态 IP 封禁校验,供中转链路以外的入口(模型列表、注册、验证码)复用。
// 全局白名单账号豁免;未认证的请求没有账号身份,一律按封禁处理。
// 纯内存匹配,未命中时零开销。
func CheckIpBan(c *gin.Context) bool {
	return MatchAndHandleIpBan(c) != nil
}

// markRiskBlocked 标记本次请求是被风控主动拒绝的,供 Error Guard 排除自身产生的错误响应。
func markRiskBlocked(c *gin.Context) {
	if c != nil {
		c.Set(string(constant.ContextKeyRiskBlocked), true)
	}
}

// recordBlockEvent 记录一条黑名单拦截事件,按 (类型+用户+IP+规则) 聚合限流,
// 同一来源的重试风暴在窗口内合并为一条带累计次数的记录。
// 聚合键有意不含 UA:UA 由客户端任意填写、基数无界,注册与验证码这类未认证入口上
// 被封禁的地址只要每个请求换一个 UA,就能让每次拦截都单独落库并各占一个聚合桶。
// UA 只作为样本写入事件,取窗口内最近一次命中的值。
func recordBlockEvent(eventType string, userId int, ip string, ua string, rule string) {
	key := eventType + "\x00" + strconv.Itoa(userId) + "\x00" + ip + "\x00" + rule
	recordRiskEventThrottled(key, riskBlockEventWindow, model.RiskEvent{
		EventType: eventType,
		UserId:    userId,
		Ip:        ip,
		Ua:        ua,
		Rule:      rule,
	}, time.Now())
}

// DisableUserForRisk 因风控原因禁用账号,时长按累犯阶梯升级(见 escalateUserBan)。
// fixedMinutes > 0 时改用规则配置的固定时长。source 为触发链路(auto_rule / probe_guard 等),
// sourceIp 为触发处置的来源 IP(扫描规则为命中 IP,请求内处置为客户端 IP),可为空。
func DisableUserForRisk(userId int, reason string, source string, fixedMinutes int, sourceIp string, evidence ...*model.RiskRuleEvidence) error {
	return escalateUserBan(operation_setting.GetRiskControlSetting(), userId, reason, source, fixedMinutes, sourceIp, "", evidence...)
}

// escalateUserBan 禁用账号,时长与 IP 封禁共用同一套累犯阶梯:
// fixedMinutes > 0 时用该固定时长,为 0 时按该账号近 90 天内的自动禁用次数逐级加时,
// 达到配置的永久次数后不再自动恢复。到期恢复由 restoreExpiredUserBans 完成。
// 处置流程复用用户管理的禁用语义:置 status=禁用 → 落库 → 失效用户缓存与其全部令牌缓存
// → 记录管理日志与封禁事件。以下情况跳过处置:
//   - root/admin 角色与已禁用账号(幂等,由 DisableRegularUser 的更新条件保证);
//   - 全局白名单与用户级白名单账号,只记一条告警;
//   - 来源是扫描规则,且该账号在上次禁用之后没有新的日志活动。窗口内的旧证据会在
//     每轮扫描里反复命中,不加这道判断,一次滥用就能在每次到期后把账号再推一级。
func escalateUserBan(setting *operation_setting.RiskControlSetting, userId int, reason string,
	source string, fixedMinutes int, sourceIp string, sourceUa string, evidence ...*model.RiskRuleEvidence) error {
	_, err := escalateUserBanWithDisplayReason(setting, userId, reason, source, fixedMinutes, sourceIp, sourceUa, nil, evidence...)
	return err
}

func escalateUserBanWithDisplayReason(setting *operation_setting.RiskControlSetting, userId int, reason string,
	source string, fixedMinutes int, sourceIp string, sourceUa string,
	displayReasonBuilder func(offense int, minutes int, expiresAt int64) string,
	evidence ...*model.RiskRuleEvidence) (string, error) {
	if userId <= 0 {
		return "", nil
	}
	if isAccountBanExempt(setting, userId) {
		// 豁免不能是静默的:否则规则对着一个永远处置不了的账号空转,你无从发现
		return "", recordExemptSkipAlert(userId, sourceIp, reason, evidence...)
	}
	if source == model.RiskBanSourceAutoRule && !hasUserActivitySinceLastBan(userId) {
		return "", nil
	}

	now := time.Now()
	offenses, err := model.CountRecentUserBanEvents(userId, now.Add(-banOffenseLookback).Unix())
	if err != nil {
		return "", err
	}
	escalation := resolveBanEscalation(setting, int(offenses)+1, fixedMinutes, now)
	fullReason := fmt.Sprintf("%s:%s", escalation.describe("禁用"), reason)
	disableReason := fullReason
	if displayReasonBuilder != nil {
		if rendered := strings.TrimSpace(displayReasonBuilder(escalation.offense, escalation.minutes, escalation.expiresAt)); rendered != "" {
			disableReason = rendered
		}
	}

	changed, err := model.DisableRegularUser(userId, disableReason, escalation.expiresAt)
	if err != nil {
		return "", err
	}
	if !changed {
		return "", nil
	}
	if err := model.InvalidateUserCache(userId); err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to invalidate user cache for %d: %s", userId, err.Error()))
	}
	if err := model.InvalidateUserTokensCache(userId); err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to invalidate tokens cache for %d: %s", userId, err.Error()))
	}
	model.RecordLogWithAdminInfo(model.NewLogSource(sourceIp, sourceUa), userId, model.LogTypeManage, "[风控] "+fullReason, map[string]interface{}{
		"source":         "risk_control",
		"reason":         fullReason,
		"disable_reason": disableReason,
	})
	username, _ := model.GetUsernameById(userId, false)
	event := withRiskEvidence(model.RiskEvent{
		EventType: model.RiskEventBanAuto,
		UserId:    userId,
		Username:  username,
		Ip:        sourceIp,
		Ua:        sourceUa,
		Rule:      source,
		Reason:    fullReason,
	}, evidence...)
	if event.Evidence != nil {
		snapshot := *event.Evidence
		snapshot.ExpiresAt, snapshot.Offense = escalation.expiresAt, escalation.offense
		event.Evidence = &snapshot
	}
	auditErr := insertRiskEventLogged(event)
	common.SysLog(fmt.Sprintf("risk control: disabled user %d, source=%s, reason=%s", userId, source, fullReason))
	return disableReason, auditErr
}

var riskControlDaemonOnce sync.Once

// riskEventCleanupInterval 拦截/告警事件保留期清理的执行周期。
const riskEventCleanupInterval = 12 * time.Hour

// ipBanCacheSyncInterval 动态 IP 封禁缓存的周期同步间隔。
// 本节点变更后立即重载,该同步兜底多节点部署下其他节点的封禁生效与过期失效。
const ipBanCacheSyncInterval = time.Minute

// userBanRestoreInterval 临时禁用账号的到期检查周期,同时也是自动解禁的时间精度。
// IP 封禁到期靠匹配时比对时间戳即时失效,账号封禁则要真正把 status 改回来,
// 只能由这个循环推动。
const userBanRestoreInterval = time.Minute

// expiredIpBanGraceSeconds 过期临时封禁的保留宽限期,便于列表页查看刚过期的记录。
const expiredIpBanGraceSeconds = 72 * 3600

// RiskControlDaemon 启动风控后台任务:
// 全部节点运行拦截事件冲刷循环与 IP 封禁缓存同步;
// 仅 Master 节点运行到期账号恢复、自动封禁扫描与事件/过期封禁清理。
func RiskControlDaemon() {
	riskControlDaemonOnce.Do(func() {
		riskRuntimeMu.Lock()
		riskRuntime.StartedAt = common.GetTimestamp()
		riskRuntimeMu.Unlock()
		err := model.ReloadIpBanCache()
		recordRiskCacheSync(err)
		if err != nil {
			common.SysLog("risk control: failed to load ip ban cache: " + err.Error())
		}
		go func() {
			for {
				time.Sleep(riskEventFlushInterval)
				flushStaleRiskEvents(time.Now())
			}
		}()
		go func() {
			for {
				time.Sleep(ipBanCacheSyncInterval)
				err := model.ReloadIpBanCache()
				recordRiskCacheSync(err)
				if err != nil {
					common.SysLog("risk control: failed to sync ip ban cache: " + err.Error())
				}
			}
		}()

		if !common.IsMasterNode {
			return
		}

		// 到期恢复独立于风控总开关与扫描周期:关掉开关不该让已被临时禁用的账号
		// 永远关在门外,而扫描周期可以配到几十分钟,拿它当解禁精度太粗。
		// 启动时先跑一轮,补上进程停机期间到期的账号。
		go func() {
			for {
				restoreExpiredUserBans(time.Now())
				time.Sleep(userBanRestoreInterval)
			}
		}()
		var lastCleanup time.Time
		for {
			setting := operation_setting.GetRiskControlSetting()
			if time.Since(lastCleanup) >= riskEventCleanupInterval {
				cutoff := time.Now().AddDate(0, 0, -setting.ResolvedEventRetentionDays()).Unix()
				if deleted, err := model.CleanupRiskEvents(cutoff); err != nil {
					common.SysLog("risk control: failed to cleanup risk events: " + err.Error())
				} else if deleted > 0 {
					common.SysLog(fmt.Sprintf("risk control: cleaned up %d expired risk events", deleted))
				}
				if deleted, err := model.CleanupExpiredIpBans(expiredIpBanGraceSeconds); err != nil {
					common.SysLog("risk control: failed to cleanup expired ip bans: " + err.Error())
				} else if deleted > 0 {
					common.SysLog(fmt.Sprintf("risk control: cleaned up %d expired ip bans", deleted))
				}
				if err := model.DB.Where("started_at < ?", cutoff).Delete(&model.RiskScanRun{}).Error; err != nil {
					common.SysError("risk control: failed to cleanup scan history: " + err.Error())
				}
				lastCleanup = time.Now()
			}
			if setting == nil || !setting.Enabled || !hasEnabledAutoBanRule(setting) {
				time.Sleep(1 * time.Minute)
				continue
			}
			runRiskScan(setting)

			scanMinutes := setting.ScanMinutes
			if scanMinutes <= 0 {
				scanMinutes = operation_setting.RiskDefaultScanMinutes
			} else if scanMinutes > operation_setting.RiskMaxScanMinutes {
				scanMinutes = operation_setting.RiskMaxScanMinutes
			}
			time.Sleep(time.Duration(scanMinutes) * time.Minute)
		}
	})
}

// restoreExpiredUserBans 把到期的临时禁用账号放出来:恢复状态、失效缓存、留下解禁记录。
// 恢复记录同样进风控事件表,因此「账号什么时候被封、什么时候自己解开的」在事件列表里连得起来。
func restoreExpiredUserBans(now time.Time) {
	restored, err := model.RestoreExpiredUserBans(now.Unix())
	if err != nil {
		common.SysLog("risk control: failed to restore expired user bans: " + err.Error())
	}
	for _, item := range restored {
		if err := model.InvalidateUserCache(item.UserId); err != nil {
			common.SysLog(fmt.Sprintf("risk control: failed to invalidate user cache for %d: %s", item.UserId, err.Error()))
		}
		if err := model.InvalidateUserTokensCache(item.UserId); err != nil {
			common.SysLog(fmt.Sprintf("risk control: failed to invalidate tokens cache for %d: %s", item.UserId, err.Error()))
		}
		const reason = "临时禁用到期,账号已自动恢复"
		model.RecordLog(model.NewLogSource("", ""), item.UserId, model.LogTypeManage, "[风控] "+reason)
		insertRiskEventLogged(model.RiskEvent{
			EventType: model.RiskEventUnbanAuto,
			UserId:    item.UserId,
			Username:  item.Username,
			Reason:    reason,
		})
		common.SysLog(fmt.Sprintf("risk control: restored user %d after temporary ban expired", item.UserId))
	}
}

func hasEnabledAutoBanRule(setting *operation_setting.RiskControlSetting) bool {
	for _, rule := range setting.AutoBanRules {
		if rule.Enabled {
			return true
		}
	}
	return false
}

// runRiskScan 执行一轮自动封禁扫描:逐条评估启用的规则。
// 全局白名单账号的日志行在查询阶段就被剔除,因此它们既不会自己上榜被禁用,
// 也不会把自己使用的 IP 顶上 IP 维度排行后连带封掉整个出口地址。
func runRiskScan(setting *operation_setting.RiskControlSetting) {
	rules := operation_setting.NormalizeRiskAutoBanRules(setting.AutoBanRules)
	count := 0
	for _, rule := range rules {
		if rule.Enabled {
			count++
		}
	}
	run, recordErr := model.StartRiskScan(common.NodeName, count)
	if recordErr != nil {
		common.SysError("risk control: failed to record scan start: " + recordErr.Error())
	}
	hits := 0
	var failures []error
	for _, rule := range rules {
		if !rule.Enabled {
			continue
		}
		matched, err := scanRiskRule(rule, setting.ResolvedTinyRequestMaxTokens(), setting.WhitelistUserIds)
		hits += matched
		if err != nil {
			failures = append(failures, fmt.Errorf("%s: %w", rule.Id, err))
		}
	}
	if recordErr == nil {
		if err := model.FinishRiskScan(run, hits, errors.Join(failures...)); err != nil {
			common.SysError("risk control: failed to record scan completion: " + err.Error())
		}
	}
}

// recordRuleAlert 记录一条自动规则告警事件,按 (指标+目标) 长窗口聚合,
// 避免周期扫描对同一目标反复刷屏。
func recordRuleAlert(metric string, userId int, username string, ip string, reason string, evidence ...*model.RiskRuleEvidence) error {
	common.SysLog("risk control alert: " + reason)
	key := model.RiskEventAlert + "\x00" + metric + "\x00" + strconv.Itoa(userId) + "\x00" + ip
	if len(evidence) > 0 && evidence[0] != nil {
		key += "\x00" + evidence[0].RuleId + "\x00" + evidence[0].Version
	}
	return recordRiskEventThrottled(key, riskAlertEventWindow, withRiskEvidence(model.RiskEvent{
		EventType: model.RiskEventAlert,
		UserId:    userId,
		Username:  username,
		Ip:        ip,
		Rule:      metric,
		Reason:    reason,
	}, evidence...), time.Now())
}

// RecordGameCheatAlert 记录一条游戏作弊告警(例如操作快过人类极限的对局)，出现在风控事件列表里，
// 由管理员决定是否处置账号。同一账号在同一 IP 上的反复命中与其他告警共用聚合窗口。
func RecordGameCheatAlert(game string, userId int, ip string, reason string) {
	recordRuleAlert("game:"+game, userId, "", ip, reason)
}

// recordExemptSkipAlert 记录一条「命中规则但因白名单跳过账号处置」的告警。
// 与其他告警共用聚合窗口,同一账号的反复命中不会刷屏。
// 有意不查用户名:本函数可能被重试循环反复触发(例如用户级白名单账号命中 UA 黑名单),
// 而事件已带 user_id,列表页据此展示即可。
func recordExemptSkipAlert(userId int, sourceIp string, reason string, evidence ...*model.RiskRuleEvidence) error {
	return recordRuleAlert("exempt:disable_user", userId, "", sourceIp,
		fmt.Sprintf("用户 #%d 命中处置但已跳过:该账号在白名单内。命中原因:%s", userId, reason), evidence...)
}

// disableIpAssociatedUsers 处置某 IP 在窗口内关联的全部用户(IP 维度规则共用),
// 每个账号各自走累犯阶梯,fixedMinutes 为规则配置的固定时长。
func disableIpAssociatedUsers(ip string, window int, fixedMinutes int, reason string, evidence ...*model.RiskRuleEvidence) error {
	userIds, err := model.GetIpAssociatedUserIds(ip, window)
	if err != nil {
		common.SysLog("risk control: failed to fetch users for ip " + ip + ": " + err.Error())
		return err
	}
	var failures []error
	for _, uid := range userIds {
		if disErr := DisableUserForRisk(uid, reason, model.RiskBanSourceAutoRule, fixedMinutes, ip, evidence...); disErr != nil {
			common.SysLog(fmt.Sprintf("risk control: failed to disable user %d: %s", uid, disErr.Error()))
			failures = append(failures, disErr)
		}
	}
	return errors.Join(failures...)
}

// banOffenseLookback 累犯计数的回溯窗口:统计该目标(IP 或账号)近 90 天内的封禁事件次数。
const banOffenseLookback = 90 * 24 * time.Hour

// banEscalation 是一次自动处置的时长决策结果,IP 封禁与账号禁用共用。
type banEscalation struct {
	expiresAt int64 // 处置到期时间,0 表示永久
	minutes   int   // 临时处置的时长,永久时为 0
	offense   int   // 这是第几次违规
	fixed     bool  // 时长来自规则配置的固定值,未参与阶梯升级
}

// resolveBanEscalation 按违规次数决定本次处置的时长:
// fixedMinutes > 0 时用该固定时长且不参与升级;达到配置的永久次数时转为永久;
// 否则取阶梯的第 offense 级,次数超出阶梯长度时停在最后一级。
func resolveBanEscalation(setting *operation_setting.RiskControlSetting, offense int, fixedMinutes int, now time.Time) banEscalation {
	if fixedMinutes > 0 {
		return banEscalation{
			expiresAt: now.Add(time.Duration(fixedMinutes) * time.Minute).Unix(),
			minutes:   fixedMinutes,
			offense:   offense,
			fixed:     true,
		}
	}
	if permanent := setting.ResolvedBanPermanentOffense(); permanent > 0 && offense >= permanent {
		return banEscalation{offense: offense}
	}
	ladder := setting.ResolvedBanEscalationMinutes()
	step := offense - 1
	if step >= len(ladder) {
		step = len(ladder) - 1
	}
	if step < 0 {
		step = 0
	}
	return banEscalation{
		expiresAt: now.Add(time.Duration(ladder[step]) * time.Minute).Unix(),
		minutes:   ladder[step],
		offense:   offense,
	}
}

// describe 生成写入处置记录的动作描述,noun 为处置对象对应的动词:IP 用「封禁」,账号用「禁用」。
func (e banEscalation) describe(noun string) string {
	if e.expiresAt == 0 {
		return fmt.Sprintf("永久%s(第 %d 次违规)", noun, e.offense)
	}
	if e.fixed {
		return fmt.Sprintf("临时%s %d 分钟(第 %d 次违规,规则固定时长)", noun, e.minutes, e.offense)
	}
	if e.offense == 1 {
		return fmt.Sprintf("临时%s %d 分钟(首次违规)", noun, e.minutes)
	}
	return fmt.Sprintf("临时%s %d 分钟(第 %d 次违规)", noun, e.minutes, e.offense)
}

// whitelistIpLookbackHours 判定「该地址是否仍有全局白名单账号在用」的回溯窗口(小时)。
// 取得太长会让一个曾被白名单账号用过的动态 IP 长期免疫,太短会在账号闲置时失效。
const whitelistIpLookbackHours = 24

// isWhitelistedBanTarget 判断封禁目标是否覆盖近期有全局白名单账号在用的地址。
// 全局白名单的语义是「这个账号的任何流量都不该触发处置」,而封掉它的出口地址
// 会连带拦下同出口的其他正常用户,因此这类目标不参与自动封禁。
// 目标可能是 IPv6 归并后的整段前缀,所以判定必须按网段包含而不是地址相等。
// 判定依据 logs.ip,该列只在开启 IP 日志(全局或该用户自己的设置)时才有值。
// 查询失败时返回 false 让封禁照常执行:保护机制不该让一次日志库抖动等于风控整体停摆,
// 而白名单账号自身始终豁免封禁检查,不会被自己触发的封禁锁在门外。
func isWhitelistedBanTarget(setting *operation_setting.RiskControlSetting, target string) bool {
	if setting == nil || len(setting.WhitelistUserIds) == 0 {
		return false
	}
	ips, truncated, err := model.GetRecentIpsByUsers(whitelistIpLookbackHours, setting.WhitelistUserIds)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to load whitelist ips while evaluating %s: %s", target, err.Error()))
		return false
	}
	if truncated {
		common.SysLog(fmt.Sprintf("risk control: whitelist ip sample hit the cap while evaluating %s, exemption may be incomplete", target))
	}
	// 全局 IP 日志关闭、白名单账号又没有单独开启时,这里必然查不到地址,豁免形同虚设;
	// 实时防护直接用连接地址封禁、不依赖日志,照样会封掉白名单账号的出口。
	// 设置页在同样条件下显示警告,这里留一条日志给只看后台的人。
	if len(ips) == 0 && !common.IsGlobalRecordIpLogEnabled() {
		common.SysLog(fmt.Sprintf("risk control: whitelist ip exemption is inactive while evaluating %s: ip logging is disabled and no whitelist ip has been recorded", target))
		return false
	}
	for _, ip := range ips {
		if model.IpBanTargetCovers(target, ip) {
			return true
		}
	}
	return false
}

// hasIpActivitySinceLastBan 判断某地址在其封禁目标上次被封之后是否还有新的日志活动。
// 扫描规则的证据是窗口内的日志行,同一批行会在之后的每轮扫描里反复命中;只有上次封禁
// 之后仍有流量才算累犯,否则一次滥用会被同一批旧证据在每次到期后再推一级,直到永久。
// 实时防护的证据是当前请求,天然是新的,不走这里。从未被封过的地址视为有活动;
// exemptUserIds 与排行统计一样剔除全局白名单账号的行,免得它们的流量替别人"续"上累犯。
// 查询失败按有活动处理让封禁照常执行,与白名单查询失败时的取向一致。
func hasIpActivitySinceLastBan(target string, ip string, exemptUserIds []int) bool {
	lastBanAt, err := model.LastIpBanEventAt(target)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to load last ban time of %s: %s", target, err.Error()))
		return true
	}
	if lastBanAt == 0 {
		return true
	}
	active, err := model.HasIpLogsSince(ip, lastBanAt, exemptUserIds)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to check activity of %s since last ban: %s", ip, err.Error()))
		return true
	}
	return active
}

// hasUserActivitySinceLastBan 判断账号在上次被禁用(自动或手动)之后是否还有新的日志活动。
// 与 IP 侧同理:扫描规则的证据是窗口内的日志行,账号的临时禁用到期恢复、或被管理员重新启用后,
// 同一批行仍会命中,只有之后仍在活动才算新的违规。从未被禁用过的账号视为有活动;
// 查询失败按有活动处理,让处置照常执行——保护机制不该让一次日志库抖动等于风控停摆。
func hasUserActivitySinceLastBan(userId int) bool {
	lastBanAt, err := model.LastUserBanEventAt(userId)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to load last ban time of user %d: %s", userId, err.Error()))
		return true
	}
	if lastBanAt == 0 {
		return true
	}
	active, err := model.HasUserLogsSince(userId, lastBanAt)
	if err != nil {
		common.SysLog(fmt.Sprintf("risk control: failed to check activity of user %d since last ban: %s", userId, err.Error()))
		return true
	}
	return active
}

// EscalateIpBan 封禁某 IP。fixedMinutes > 0 时使用该固定时长,不参与累犯升级
// (规则级时长覆盖);为 0 时按累犯次数走全局阶梯:首次 → 再犯加时 → 达到配置次数后永久。
// 累犯次数以 ban_ip 风控事件为准,临时封禁过期删除后历史仍可追溯。
// 实际发生新建/延长时写入 ban_ip 事件并返回动作描述;以下情况返回空串且不记事件:
//   - 该地址仍在生效中的封禁之下。被封期间的请求进不了统计,此刻的再次命中只能是
//     同一批旧证据或豁免用户的流量,算作累犯会把一次滥用推到永久;
//   - 来源是扫描规则,且该地址在上次封禁之后没有新的日志活动;
//   - 已有更长效的封禁覆盖(幂等兜底)。
//
// IPv6 目标按配置的前缀长度归并(默认 /64),否则客户端换个地址就绕过。
// 全局白名单账号近期使用过的地址一律跳过,只记告警——这条兜底覆盖实时防护
// 与扫描规则的全部自动封禁路径;管理员手动封禁不经过本函数,不受影响。
func EscalateIpBan(ip string, reason string, source string, fixedMinutes int, evidence ...*model.RiskRuleEvidence) (string, error) {
	setting := operation_setting.GetRiskControlSetting()
	target, err := model.NormalizeAutoBanTarget(ip, setting.ResolvedIpBanIpv6PrefixLength())
	if err != nil {
		return "", err
	}
	if _, banned := model.MatchActiveIpBan(ip); banned {
		return "", nil
	}
	if source == model.RiskBanSourceAutoRule && !hasIpActivitySinceLastBan(target, ip, setting.WhitelistUserIds) {
		return "", nil
	}
	if isWhitelistedBanTarget(setting, target) {
		auditErr := recordRuleAlert(source, 0, "", target, fmt.Sprintf(
			"IP %s 命中处置但已跳过封禁:近 %d 小时内有全局白名单账号在使用该地址。命中原因:%s",
			target, whitelistIpLookbackHours, reason), evidence...)
		return "", auditErr
	}
	now := time.Now()

	offenses, err := model.CountRecentIpBanEvents(target, now.Add(-banOffenseLookback).Unix())
	if err != nil {
		return "", err
	}
	escalation := resolveBanEscalation(setting, int(offenses)+1, fixedMinutes, now)
	action := escalation.describe("封禁")

	ban, changed, err := model.UpsertIpBan(target, reason, escalation.expiresAt, source, 0)
	if err != nil {
		return "", err
	}
	if !changed {
		return "", nil
	}
	event := withRiskEvidence(model.RiskEvent{
		EventType: model.RiskEventBanIp,
		Ip:        target,
		Rule:      source,
		Reason:    fmt.Sprintf("%s:%s", action, reason),
	}, evidence...)
	if event.Evidence != nil {
		snapshot := *event.Evidence
		snapshot.ExpiresAt, snapshot.Offense = escalation.expiresAt, escalation.offense
		event.Evidence = &snapshot
	}
	auditErr := insertRiskEventLogged(event)
	common.SysLog(fmt.Sprintf("risk control: ip %s banned (%s), source=%s, ban_id=%d", target, action, source, ban.Id))
	return action, auditErr
}

// applyIpRuleAction 执行 IP 维度规则命中后的处置动作。
// ban_both 会同时封禁来源 IP 与该 IP 在窗口内关联的账号;公开密钥账号只会被跳过账号处置,
// IP 封禁照常生效。规则的固定时长同时作用于两者,为 0 时各自走累犯阶梯。
func applyIpRuleAction(rule operation_setting.RiskAutoBanRule, ip string, window int, reason string, evidence ...*model.RiskRuleEvidence) error {
	if rule.Action == operation_setting.RiskRuleActionAlert || rule.Action == "" {
		return recordRuleAlert(rule.Metric, 0, "", ip, reason, evidence...)
	}
	var failures []error
	if operation_setting.RiskActionBansIp(rule.Action) {
		if _, err := EscalateIpBan(ip, reason, model.RiskBanSourceAutoRule, rule.BanMinutes, evidence...); err != nil {
			common.SysLog(fmt.Sprintf("risk control: failed to ban ip %s: %s", ip, err.Error()))
			failures = append(failures, err)
		}
	}
	if operation_setting.RiskActionDisablesUser(rule.Action) {
		if err := disableIpAssociatedUsers(ip, window, rule.BanMinutes, reason, evidence...); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}

// applyRealtimeGuardAction 执行实时防护(Probe / Error Guard)命中后的处置:
// 按动作封禁来源 IP、禁用账号或两者都做,banMinutes 为 0 时两者各自走累犯阶梯。
// 账号处置会跳过完全白名单与公开密钥账号,因此对共享密钥的场景可以配 ban_both
// —— IP 被封,账号主人不受影响。
func applyRealtimeGuardAction(setting *operation_setting.RiskControlSetting, source string,
	action string, banMinutes int, userId int, ip string, ua string, reason string, evidence ...*model.RiskRuleEvidence) {
	if operation_setting.RiskActionBansIp(action) {
		if _, err := EscalateIpBan(ip, reason, source, banMinutes, evidence...); err != nil {
			common.SysLog(fmt.Sprintf("%s: failed to ban ip %s: %s", source, ip, err.Error()))
		}
	}
	if operation_setting.RiskActionDisablesUser(action) && userId > 0 {
		if err := escalateUserBan(setting, userId, reason, source, banMinutes, ip, ua, evidence...); err != nil {
			common.SysLog(fmt.Sprintf("%s: failed to disable user %d: %s", source, userId, err.Error()))
		}
	}
}
