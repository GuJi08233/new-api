package model

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"

	"gorm.io/gorm"
)

func applyExplicitLogTextFilter(tx *gorm.DB, column string, value string) (*gorm.DB, error) {
	if value == "" {
		return tx, nil
	}
	if strings.Contains(value, "%") {
		condition, pattern, err := buildLogLikeCondition(column, value)
		if err != nil {
			return nil, err
		}
		return tx.Where(condition, pattern), nil
	}
	return tx.Where(column+" = ?", value), nil
}

func buildLogLikeCondition(column string, value string) (string, string, error) {
	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		pattern, err := sanitizeClickHouseLikePattern(value)
		if err != nil {
			return "", "", err
		}
		return column + " LIKE ?", pattern, nil
	}

	pattern, err := sanitizeLikePattern(value)
	if err != nil {
		return "", "", err
	}
	return column + " LIKE ? ESCAPE '!'", pattern, nil
}

func sanitizeClickHouseLikePattern(input string) (string, error) {
	input = strings.ReplaceAll(input, `\`, `\\`)
	input = strings.ReplaceAll(input, `_`, `\_`)

	if err := validateLikePattern(input); err != nil {
		return "", err
	}
	return input, nil
}

type Log struct {
	Id                int    `json:"id" gorm:"index:idx_created_at_id,priority:1;index:idx_user_id_id,priority:2"`
	UserId            int    `json:"user_id" gorm:"index;index:idx_user_id_id,priority:1"`
	CreatedAt         int64  `json:"created_at" gorm:"bigint;index:idx_created_at_id,priority:2;index:idx_created_at_type;index:idx_logs_session_time,priority:2;index:idx_logs_cache_time,priority:2"`
	Type              int    `json:"type" gorm:"index:idx_created_at_type"`
	Content           string `json:"content"`
	Username          string `json:"username" gorm:"index;index:index_username_model_name,priority:2;default:''"`
	TokenName         string `json:"token_name" gorm:"index;default:''"`
	ModelName         string `json:"model_name" gorm:"index;index:index_username_model_name,priority:1;default:''"`
	Quota             int    `json:"quota" gorm:"default:0"`
	PromptTokens      int    `json:"prompt_tokens" gorm:"default:0"`
	CompletionTokens  int    `json:"completion_tokens" gorm:"default:0"`
	UseTime           int    `json:"use_time" gorm:"default:0"`
	IsStream          bool   `json:"is_stream"`
	ChannelId         int    `json:"channel" gorm:"index"`
	ChannelName       string `json:"channel_name" gorm:"->"`
	TokenId           int    `json:"token_id" gorm:"default:0;index"`
	Group             string `json:"group" gorm:"index"`
	Ip                string `json:"ip" gorm:"index;default:''"`
	Ua                string `json:"ua" gorm:"type:varchar(512);default:''"`
	RequestId         string `json:"request_id,omitempty" gorm:"type:varchar(64);index:idx_logs_request_id;default:''"`
	UpstreamRequestId string `json:"upstream_request_id,omitempty" gorm:"type:varchar(128);index:idx_logs_upstream_request_id;default:''"`
	SessionId         string `json:"session_id,omitempty" gorm:"type:text"`
	SessionSource     string `json:"session_source,omitempty" gorm:"type:varchar(64);default:''"`
	SessionHash       string `json:"-" gorm:"type:varchar(64);default:'';index:idx_logs_session_time,priority:1"`
	CacheKey          string `json:"cache_key,omitempty" gorm:"type:text"`
	CacheSource       string `json:"cache_source,omitempty" gorm:"type:varchar(64);default:''"`
	CacheHash         string `json:"-" gorm:"type:varchar(64);default:'';index:idx_logs_cache_time,priority:1"`
	Other             string `json:"other"`
}

// don't use iota, avoid change log type value
const (
	LogTypeUnknown = 0
	LogTypeTopup   = 1
	LogTypeConsume = 2
	LogTypeManage  = 3
	LogTypeSystem  = 4
	LogTypeError   = 5
	LogTypeRefund  = 6
	LogTypeLogin   = 7
	// LogTypeRegister 是账号注册。与登录一样从 system 里独立出来：注册是多账号
	// 关联最强的一条证据（同一地址注册出的号几乎必然同属一人），混在 system 里
	// 就没法和签到、两步验证分开统计。
	LogTypeRegister = 8
)

func ensureLogRequestId(log *Log) {
	if log != nil && log.RequestId == "" {
		log.RequestId = common.NewRequestId()
	}
}

func createLog(log *Log) error {
	ensureLogRequestId(log)
	// 所有日志写入都收敛到这里，统一兜底 UA 的列宽与编码：来源可能来自请求头、
	// 任务快照或历史数据，任何一条都不该因为超长或非法 UTF-8 让整条日志写不进去。
	log.Ua = truncateLogUa(log.Ua)
	return LOG_DB.Create(log).Error
}

func clickHouseLogOrder(prefix string) string {
	return prefix + "created_at desc, " + prefix + "request_id desc"
}

func assignDisplayLogIds(logs []*Log, startIdx int) {
	for i := range logs {
		logs[i].Id = startIdx + i + 1
	}
}

func formatUserLogs(logs []*Log, startIdx int) {
	hideModelMapping := common.IsHideModelMappingForUserEnabled()
	for i := range logs {
		logs[i].ChannelName = ""
		var otherMap map[string]interface{}
		otherMap, _ = common.StrToMap(logs[i].Other)
		if otherMap != nil {
			// Remove admin-only debug fields.
			delete(otherMap, "admin_info")
			// Remove operation-audit details (operator/route info), admin-only.
			delete(otherMap, "audit_info")
			// 同时隐藏历史版本写在顶层的管理员字段。
			delete(otherMap, "reject_reason")
			delete(otherMap, "channel_id")
			delete(otherMap, "channel_name")
			delete(otherMap, "channel_type")
			delete(otherMap, "stream_status")
			if hideModelMapping {
				hideLogModelMapping(logs[i], otherMap)
			}
		}
		logs[i].Other = common.MapToJsonStr(otherMap)
	}
	assignDisplayLogIds(logs, startIdx)
}

// hideLogModelMapping 抹掉一条日志里的模型重定向痕迹：other 中的重定向标记，
// 以及正文里出现的上游模型名（错误日志会把上游报错原样带进 Content）。
// 只作用于普通用户视角，管理员查询不经过 formatUserLogs。
func hideLogModelMapping(log *Log, otherMap map[string]interface{}) {
	upstreamModelName, _ := otherMap["upstream_model_name"].(string)
	delete(otherMap, "is_model_mapped")
	delete(otherMap, "upstream_model_name")
	log.Content = common.MaskModelNameInText(log.Content, upstreamModelName, log.ModelName)
}

func GetLogByTokenId(tokenId int) (logs []*Log, err error) {
	order := "id desc"
	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		order = clickHouseLogOrder("")
	}
	err = LOG_DB.Model(&Log{}).Where("token_id = ?", tokenId).Order(order).Limit(common.MaxRecentItems).Find(&logs).Error
	formatUserLogs(logs, 0)
	return logs, err
}

// LogSource 是一条日志的请求来源（IP / User-Agent）。
// 后台任务、定时扫描这类没有请求上下文的写入方传零值 LogSource{}。
//
// 来源有意不受 RecordIpLog / RecordUaLog 开关控制：那两个开关约束的是中转调用日志的
// 隐私口径（用户可自行关闭），而注册、签到、兑换、充值、安全设置这些是账号审计事件，
// 来源必须始终可溯源，否则一人多号与账号盗用都无从追查。
type LogSource struct {
	Ip string `json:"ip,omitempty"`
	Ua string `json:"ua,omitempty"`
}

// ClientLogSource 从请求上下文提取日志来源。c 为 nil 时返回零值，
// 因此后台路径可以安全地把可选的上下文直接透传进来。
func ClientLogSource(c *gin.Context) LogSource {
	if c == nil || c.Request == nil {
		return LogSource{}
	}
	return NewLogSource(c.ClientIP(), c.Request.UserAgent())
}

// NewLogSource 由已知的地址与 User-Agent 构造来源，UA 按 Log.Ua 的列宽截断。
// 供持有来源、但手上没有请求上下文的写入方使用（例如风控扫描规则处置账号时，
// 来源是命中的日志行而不是当前请求）。
func NewLogSource(ip string, ua string) LogSource {
	return LogSource{Ip: ip, Ua: truncateLogUa(ua)}
}

func RecordLog(source LogSource, userId int, logType int, content string) {
	if logType == LogTypeConsume && !common.LogConsumeEnabled {
		return
	}
	username, _ := GetUsernameById(userId, false)
	log := &Log{
		UserId:    userId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      logType,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
	}
	err := createLog(log)
	if err != nil {
		common.SysLog("failed to record log: " + err.Error())
	}
}

// RecordLogWithAdminInfo 记录操作日志，并将管理员相关信息存入 Other.admin_info，
func RecordLogWithAdminInfo(source LogSource, userId int, logType int, content string, adminInfo map[string]interface{}) {
	if logType == LogTypeConsume && !common.LogConsumeEnabled {
		return
	}
	username, _ := GetUsernameById(userId, false)
	log := &Log{
		UserId:    userId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      logType,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
	}
	if len(adminInfo) > 0 {
		other := map[string]interface{}{
			"admin_info": adminInfo,
		}
		log.Other = common.MapToJsonStr(other)
	}
	if err := createLog(log); err != nil {
		common.SysLog("failed to record log: " + err.Error())
	}
}

// buildOpField 构建语言无关的操作描述（写入 Other.op）。
// 前端依据 action(稳定操作标识) + params(结构化参数) 在渲染期用 i18n 本地化展示，
// 因此不在数据库中存储自然语言句子。
func buildOpField(action string, params map[string]interface{}) map[string]interface{} {
	op := map[string]interface{}{
		"action": action,
	}
	if len(params) > 0 {
		op["params"] = params
	}
	return op
}

// RecordLoginLog 记录用户登录成功的审计日志（type=LogTypeLogin）。
// username 由调用方传入（登录流程已持有用户对象），避免额外的数据库查询。
// content 为英文兜底文本（用于导出/经典前端）；action+params 供前端本地化渲染。
// extra 可携带 login_method 等附加信息（普通用户可见）；来源 IP / UA 走 LogSource
// 落到 Log 的独立列，便于按来源聚合排查异地登录与撞库。
func RecordLoginLog(source LogSource, userId int, username string, content string, action string, params map[string]interface{}, extra map[string]interface{}) {
	other := map[string]interface{}{}
	for k, v := range extra {
		other[k] = v
	}
	other["op"] = buildOpField(action, params)
	log := &Log{
		UserId:    userId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      LogTypeLogin,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
		Other:     common.MapToJsonStr(other),
	}
	if err := createLog(log); err != nil {
		common.SysLog("failed to record login log: " + err.Error())
	}
}

// RecordOperationAuditLog 记录管理/高危操作审计日志（type=LogTypeManage）。
// logUserId 为日志归属者，管理审计日志应归属实际操作者；目标资源/用户放入
// action params。username 内部按 logUserId 查询。content 为英文兜底文本（导出/经典前端用）。
// action+params 写入 Other.op，供前端本地化渲染（普通用户可见，不含敏感信息）。
// adminInfo 存放操作者身份（写入 Other.admin_info，普通用户查询时剥离）；
// auditInfo 存放路由/方法/结果等中间件兜底信息（写入 Other.audit_info，普通用户查询时剥离）。
func RecordOperationAuditLog(source LogSource, logUserId int, content string, action string, params map[string]interface{}, adminInfo map[string]interface{}, auditInfo map[string]interface{}) {
	username, _ := GetUsernameById(logUserId, false)
	other := map[string]interface{}{
		"op": buildOpField(action, params),
	}
	if len(adminInfo) > 0 {
		other["admin_info"] = adminInfo
	}
	if len(auditInfo) > 0 {
		other["audit_info"] = auditInfo
	}
	log := &Log{
		UserId:    logUserId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      LogTypeManage,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
		Other:     common.MapToJsonStr(other),
	}
	if err := createLog(log); err != nil {
		common.SysLog("failed to record operation audit log: " + err.Error())
	}
}

// RecordTopupLog 记录充值到账日志。source 是发起方来源：在线支付回调时是支付网关的
// 地址与 UA，管理员手工加额度时是管理员本人的。caller_ip 同时留在 admin_info 里，
// 保持既有的管理端展示不变。
func RecordTopupLog(source LogSource, userId int, content string, paymentMethod string, callbackPaymentMethod string) {
	username, _ := GetUsernameById(userId, false)
	adminInfo := map[string]interface{}{
		"server_ip":               common.GetIp(),
		"node_name":               common.NodeName,
		"caller_ip":               source.Ip,
		"payment_method":          paymentMethod,
		"callback_payment_method": callbackPaymentMethod,
		"version":                 common.Version,
	}
	other := map[string]interface{}{
		"admin_info": adminInfo,
	}
	log := &Log{
		UserId:    userId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      LogTypeTopup,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
		Other:     common.MapToJsonStr(other),
	}
	err := createLog(log)
	if err != nil {
		common.SysLog("failed to record topup log: " + err.Error())
	}
}

func shouldRecordRequestLogIp(userId int) bool {
	if common.IsGlobalRecordIpLogEnabled() {
		return true
	}
	settingMap, err := GetUserSetting(userId, false)
	return err == nil && settingMap.RecordIpLog
}

// maxLogUaLength 限制入库的 User-Agent 长度，与 Log.Ua 列宽保持一致
const maxLogUaLength = 512

// truncateLogUa 把 User-Agent 截断到 Log.Ua 的列宽，并保证入库内容是合法 UTF-8。
func truncateLogUa(ua string) string {
	end := 0
	for count := 0; count < maxLogUaLength && end < len(ua); count++ {
		_, size := utf8.DecodeRuneInString(ua[end:])
		end += size
	}
	ua = ua[:end]
	if !utf8.ValidString(ua) {
		ua = strings.ToValidUTF8(ua, string(utf8.RuneError))
	}
	return ua
}

func getRequestLogUa(c *gin.Context) string {
	if !common.IsGlobalRecordUaLogEnabled() {
		return ""
	}
	return truncateLogUa(c.Request.UserAgent())
}

func applyLogSessionIdentity(c *gin.Context, log *Log) {
	if c == nil || log == nil {
		return
	}
	setting := operation_setting.GetRiskControlSetting()
	if setting == nil || !setting.SessionRiskRecordingEnabled {
		return
	}
	value, ok := c.Get(common.RequestSessionIdentityKey)
	identity, valid := value.(common.RequestSessionIdentity)
	if !ok || !valid {
		return
	}
	log.SessionId, log.SessionSource = identity.SessionID, identity.SessionSource
	log.CacheKey, log.CacheSource = identity.CacheKey, identity.CacheSource
	log.SessionHash = common.SessionIdentifierHash(identity.SessionID)
	log.CacheHash = common.SessionIdentifierHash(identity.CacheKey)
}

// RecordAuditLog 记录一条账号审计日志（注册、签到等），比 RecordLog 多带
// 结构化的 other 字段。username 为空时按 userId 反查——注册流程已持有用户对象，
// 直接传入可省掉一次查询。other 写入 Other 字段，普通用户可见。
func RecordAuditLog(source LogSource, userId int, username string, logType int, content string, other map[string]interface{}) {
	if username == "" {
		username, _ = GetUsernameById(userId, false)
	}
	log := &Log{
		UserId:    userId,
		Username:  username,
		CreatedAt: common.GetTimestamp(),
		Type:      logType,
		Content:   content,
		Ip:        source.Ip,
		Ua:        source.Ua,
	}
	if len(other) > 0 {
		log.Other = common.MapToJsonStr(other)
	}
	if err := createLog(log); err != nil {
		common.SysLog("failed to record audit log: " + err.Error())
	}
}

func RecordErrorLog(c *gin.Context, userId int, channelId int, modelName string, tokenName string, content string, tokenId int, useTimeSeconds int,
	isStream bool, group string, other map[string]interface{}) {
	logger.LogInfo(c, fmt.Sprintf("record error log: userId=%d, channelId=%d, modelName=%s, tokenName=%s, content=%s", userId, channelId, modelName, tokenName, common.LocalLogPreview(content)))
	username := c.GetString("username")
	requestId := c.GetString(common.RequestIdKey)
	upstreamRequestId := c.GetString(common.UpstreamRequestIdKey)
	otherStr := common.MapToJsonStr(other)
	needRecordIp := shouldRecordRequestLogIp(userId)
	log := &Log{
		UserId:           userId,
		Username:         username,
		CreatedAt:        common.GetTimestamp(),
		Type:             LogTypeError,
		Content:          content,
		PromptTokens:     0,
		CompletionTokens: 0,
		TokenName:        tokenName,
		ModelName:        modelName,
		Quota:            0,
		ChannelId:        channelId,
		TokenId:          tokenId,
		UseTime:          useTimeSeconds,
		IsStream:         isStream,
		Group:            group,
		Ip: func() string {
			if needRecordIp {
				return c.ClientIP()
			}
			return ""
		}(),
		Ua:                getRequestLogUa(c),
		RequestId:         requestId,
		UpstreamRequestId: upstreamRequestId,
		Other:             otherStr,
	}
	applyLogSessionIdentity(c, log)
	err := createLog(log)
	if err != nil {
		logger.LogError(c, "failed to record log: "+err.Error())
	}
}

type RecordConsumeLogParams struct {
	ChannelId        int                    `json:"channel_id"`
	PromptTokens     int                    `json:"prompt_tokens"`
	CompletionTokens int                    `json:"completion_tokens"`
	ModelName        string                 `json:"model_name"`
	TokenName        string                 `json:"token_name"`
	Quota            int                    `json:"quota"`
	Content          string                 `json:"content"`
	TokenId          int                    `json:"token_id"`
	UseTimeSeconds   int                    `json:"use_time_seconds"`
	StartTime        time.Time              `json:"-"`
	IsStream         bool                   `json:"is_stream"`
	Group            string                 `json:"group"`
	Other            map[string]interface{} `json:"other"`
}

func RecordConsumeLog(c *gin.Context, userId int, params RecordConsumeLogParams) {
	// Request plugin report hooks read what the request settled, whether or
	// not consume logs are persisted.
	if c != nil {
		snapshot := params
		common.SetContextKey(c, constant.ContextKeyConsumeLog, &snapshot)
	}
	if !common.LogConsumeEnabled {
		return
	}
	if !params.StartTime.IsZero() {
		elapsedMilliseconds := max(time.Since(params.StartTime).Milliseconds(), 0)
		if params.Other == nil {
			params.Other = make(map[string]interface{})
		}
		params.Other["use_time_ms"] = elapsedMilliseconds
	}
	logger.LogInfo(c, fmt.Sprintf("record consume log: userId=%d, params=%s", userId, common.GetJsonString(params)))
	username := c.GetString("username")
	requestId := c.GetString(common.RequestIdKey)
	upstreamRequestId := c.GetString(common.UpstreamRequestIdKey)
	createdAt := common.GetTimestamp()
	otherStr := common.MapToJsonStr(params.Other)
	needRecordIp := shouldRecordRequestLogIp(userId)
	log := &Log{
		UserId:           userId,
		Username:         username,
		CreatedAt:        createdAt,
		Type:             LogTypeConsume,
		Content:          params.Content,
		PromptTokens:     params.PromptTokens,
		CompletionTokens: params.CompletionTokens,
		TokenName:        params.TokenName,
		ModelName:        params.ModelName,
		Quota:            params.Quota,
		ChannelId:        params.ChannelId,
		TokenId:          params.TokenId,
		UseTime:          params.UseTimeSeconds,
		IsStream:         params.IsStream,
		Group:            params.Group,
		Ip: func() string {
			if needRecordIp {
				return c.ClientIP()
			}
			return ""
		}(),
		Ua:                getRequestLogUa(c),
		RequestId:         requestId,
		UpstreamRequestId: upstreamRequestId,
		Other:             otherStr,
	}
	applyLogSessionIdentity(c, log)
	err := createLog(log)
	if err != nil {
		logger.LogError(c, "failed to record log: "+err.Error())
	}
	if common.DataExportEnabled {
		inputTokens, outputTokens := logTokenCounts(log.PromptTokens, log.CompletionTokens, log.Other)
		LogQuotaData(QuotaDataLogParams{
			UserID:    userId,
			Username:  username,
			ModelName: params.ModelName,
			Quota:     params.Quota,
			CreatedAt: createdAt,
			TokenUsed: inputTokens + outputTokens,
			UseGroup:  params.Group,
			TokenID:   params.TokenId,
			ChannelID: params.ChannelId,
			NodeName:  common.NodeName,
		})
	}
}

type RecordTaskBillingLogParams struct {
	UserId    int
	LogType   int
	Content   string
	ChannelId int
	ModelName string
	Quota     int
	TokenId   int
	Group     string
	Other     map[string]interface{}
	NodeName  string    // 任务发起节点；为空时回退当前节点
	Source    LogSource // 提交任务的来源；异步回调结算时为提交请求留下的来源
}

func RecordTaskBillingLog(params RecordTaskBillingLogParams) {
	if params.LogType == LogTypeConsume && !common.LogConsumeEnabled {
		return
	}
	username, _ := GetUsernameById(params.UserId, false)
	tokenName := ""
	if params.TokenId > 0 {
		if token, err := GetTokenById(params.TokenId); err == nil {
			tokenName = token.Name
		}
	}
	createdAt := common.GetTimestamp()
	log := &Log{
		UserId:    params.UserId,
		Username:  username,
		CreatedAt: createdAt,
		Type:      params.LogType,
		Content:   params.Content,
		TokenName: tokenName,
		ModelName: params.ModelName,
		Quota:     params.Quota,
		ChannelId: params.ChannelId,
		TokenId:   params.TokenId,
		Group:     params.Group,
		Ip:        params.Source.Ip,
		Ua:        params.Source.Ua,
		Other:     common.MapToJsonStr(params.Other),
	}
	err := createLog(log)
	if err != nil {
		common.SysLog("failed to record task billing log: " + err.Error())
	}
	if params.LogType == LogTypeConsume && common.DataExportEnabled {
		nodeName := params.NodeName
		if nodeName == "" {
			nodeName = common.NodeName
		}
		LogQuotaData(QuotaDataLogParams{
			UserID:    params.UserId,
			Username:  username,
			ModelName: params.ModelName,
			Quota:     params.Quota,
			CreatedAt: createdAt,
			UseGroup:  params.Group,
			TokenID:   params.TokenId,
			ChannelID: params.ChannelId,
			NodeName:  nodeName,
		})
	}
}

func GetAllLogs(logType int, startTimestamp int64, endTimestamp int64, modelName string, username string, tokenName string, startIdx int, num int, channel int, group string, requestId string, upstreamRequestId string, ip string) (logs []*Log, total int64, err error) {
	var tx *gorm.DB
	if logType == LogTypeUnknown {
		tx = LOG_DB
	} else {
		tx = LOG_DB.Where("logs.type = ?", logType)
	}

	if tx, err = applyExplicitLogTextFilter(tx, "logs.model_name", modelName); err != nil {
		return nil, 0, err
	}
	if tx, err = applyExplicitLogTextFilter(tx, "logs.username", username); err != nil {
		return nil, 0, err
	}
	if tokenName != "" {
		tx = tx.Where("logs.token_name = ?", tokenName)
	}
	if requestId != "" {
		tx = tx.Where("logs.request_id = ?", requestId)
	}
	if upstreamRequestId != "" {
		tx = tx.Where("logs.upstream_request_id = ?", upstreamRequestId)
	}
	if ip != "" {
		tx = tx.Where("logs.ip = ?", ip)
	}
	if startTimestamp != 0 {
		tx = tx.Where("logs.created_at >= ?", startTimestamp)
	}
	if endTimestamp != 0 {
		tx = tx.Where("logs.created_at <= ?", endTimestamp)
	}
	if channel != 0 {
		tx = tx.Where("logs.channel_id = ?", channel)
	}
	if group != "" {
		tx = tx.Where("logs."+logGroupCol+" = ?", group)
	}
	err = tx.Model(&Log{}).Count(&total).Error
	if err != nil {
		return nil, 0, err
	}
	order := "logs.created_at desc, logs.id desc"
	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		order = clickHouseLogOrder("logs.")
	}
	err = tx.Order(order).Limit(num).Offset(startIdx).Find(&logs).Error
	if err != nil {
		return nil, 0, err
	}
	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		assignDisplayLogIds(logs, startIdx)
	}

	channelIds := types.NewSet[int]()
	for _, log := range logs {
		if log.ChannelId != 0 {
			channelIds.Add(log.ChannelId)
		}
	}

	if channelIds.Len() > 0 {
		var channels []struct {
			Id   int    `gorm:"column:id"`
			Name string `gorm:"column:name"`
		}
		if common.MemoryCacheEnabled {
			// Cache get channel
			for _, channelId := range channelIds.Items() {
				if cacheChannel, err := CacheGetChannel(channelId); err == nil {
					channels = append(channels, struct {
						Id   int    `gorm:"column:id"`
						Name string `gorm:"column:name"`
					}{
						Id:   channelId,
						Name: cacheChannel.Name,
					})
				}
			}
		} else {
			// Bulk query channels from DB
			if err = ReadDB().Table("channels").Select("id, name").Where("id IN ?", channelIds.Items()).Find(&channels).Error; err != nil {
				return logs, total, err
			}
		}
		channelMap := make(map[int]string, len(channels))
		for _, channel := range channels {
			channelMap[channel.Id] = channel.Name
		}
		for i := range logs {
			logs[i].ChannelName = channelMap[logs[i].ChannelId]
		}
	}

	return logs, total, err
}

const logSearchCountLimit = 10000

func GetUserLogs(userId int, logType int, startTimestamp int64, endTimestamp int64, modelName string, tokenName string, startIdx int, num int, group string, requestId string, upstreamRequestId string, ip string) (logs []*Log, total int64, err error) {
	var tx *gorm.DB
	if logType == LogTypeUnknown {
		tx = LOG_DB.Where("logs.user_id = ?", userId)
	} else {
		tx = LOG_DB.Where("logs.user_id = ? and logs.type = ?", userId, logType)
	}

	if tx, err = applyExplicitLogTextFilter(tx, "logs.model_name", modelName); err != nil {
		return nil, 0, err
	}
	if tokenName != "" {
		tx = tx.Where("logs.token_name = ?", tokenName)
	}
	if requestId != "" {
		tx = tx.Where("logs.request_id = ?", requestId)
	}
	if upstreamRequestId != "" {
		tx = tx.Where("logs.upstream_request_id = ?", upstreamRequestId)
	}
	if ip != "" {
		tx = tx.Where("logs.ip = ?", ip)
	}
	if startTimestamp != 0 {
		tx = tx.Where("logs.created_at >= ?", startTimestamp)
	}
	if endTimestamp != 0 {
		tx = tx.Where("logs.created_at <= ?", endTimestamp)
	}
	if group != "" {
		tx = tx.Where("logs."+logGroupCol+" = ?", group)
	}
	err = tx.Model(&Log{}).Limit(logSearchCountLimit).Count(&total).Error
	if err != nil {
		common.SysError("failed to count user logs: " + err.Error())
		return nil, 0, errors.New("查询日志失败")
	}
	order := "logs.id desc"
	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		order = clickHouseLogOrder("logs.")
	}
	err = tx.Order(order).Limit(num).Offset(startIdx).Find(&logs).Error
	if err != nil {
		common.SysError("failed to search user logs: " + err.Error())
		return nil, 0, errors.New("查询日志失败")
	}

	formatUserLogs(logs, startIdx)
	return logs, total, err
}

type Stat struct {
	Quota          int     `json:"quota"`
	Rpm            int     `json:"rpm"`
	RpmTotal       int     `json:"rpm_total"`
	RpmSuccessRate float64 `json:"rpm_success_rate"`
	Tpm            int     `json:"tpm"`
	InputTpm       int     `json:"input_tpm"`
	OutputTpm      int     `json:"output_tpm"`
}

func SumUsedQuota(logType int, startTimestamp int64, endTimestamp int64, modelName string, username string, tokenName string, channel int, group string, ip string) (stat Stat, err error) {
	tx := LOG_DB.Table("logs").Select("COALESCE(sum(quota), 0) quota")

	// Read only the recent window and normalize cache counts in Go so SQLite,
	// MySQL, PostgreSQL, and ClickHouse share identical semantics without DB-specific JSON functions.
	rpmTpmQuery := LOG_DB.Table("logs").Select(
		"type, COALESCE(prompt_tokens, 0), COALESCE(completion_tokens, 0), COALESCE(other, '')",
	)

	if tx, err = applyExplicitLogTextFilter(tx, "username", username); err != nil {
		return stat, err
	}
	if rpmTpmQuery, err = applyExplicitLogTextFilter(rpmTpmQuery, "username", username); err != nil {
		return stat, err
	}
	if tokenName != "" {
		tx = tx.Where("token_name = ?", tokenName)
		rpmTpmQuery = rpmTpmQuery.Where("token_name = ?", tokenName)
	}
	if ip != "" {
		tx = tx.Where("ip = ?", ip)
		rpmTpmQuery = rpmTpmQuery.Where("ip = ?", ip)
	}
	if startTimestamp != 0 {
		tx = tx.Where("created_at >= ?", startTimestamp)
	}
	if endTimestamp != 0 {
		tx = tx.Where("created_at <= ?", endTimestamp)
	}
	if tx, err = applyExplicitLogTextFilter(tx, "model_name", modelName); err != nil {
		return stat, err
	}
	if rpmTpmQuery, err = applyExplicitLogTextFilter(rpmTpmQuery, "model_name", modelName); err != nil {
		return stat, err
	}
	if channel != 0 {
		tx = tx.Where("channel_id = ?", channel)
		rpmTpmQuery = rpmTpmQuery.Where("channel_id = ?", channel)
	}
	if group != "" {
		tx = tx.Where(logGroupCol+" = ?", group)
		rpmTpmQuery = rpmTpmQuery.Where(logGroupCol+" = ?", group)
	}

	tx = tx.Where("type = ?", LogTypeConsume)
	rpmTpmQuery = rpmTpmQuery.Where("type IN ?", []int{LogTypeConsume, LogTypeError})

	// 只统计最近60秒的rpm和tpm
	now := time.Now().Unix()
	rpmTpmQuery = rpmTpmQuery.Where("created_at >= ? AND created_at <= ?", now-60, now)

	// 执行查询
	if err := tx.Scan(&stat).Error; err != nil {
		common.SysError("failed to query log stat: " + err.Error())
		return stat, errors.New("查询统计数据失败")
	}
	rows, err := rpmTpmQuery.Rows()
	if err != nil {
		common.SysError("failed to query rpm/tpm stat: " + err.Error())
		return stat, errors.New("查询统计数据失败")
	}
	defer rows.Close()
	for rows.Next() {
		var rowLogType, promptTokens, completionTokens int
		var other string
		if err := rows.Scan(&rowLogType, &promptTokens, &completionTokens, &other); err != nil {
			common.SysError("failed to scan rpm/tpm stat: " + err.Error())
			return Stat{}, errors.New("查询统计数据失败")
		}
		stat.RpmTotal++
		if rowLogType == LogTypeConsume {
			stat.Rpm++
			input, output := logTokenCounts(promptTokens, completionTokens, other)
			stat.InputTpm += input
			stat.OutputTpm += output
		}
	}
	if err := rows.Err(); err != nil {
		common.SysError("failed to read rpm/tpm stat: " + err.Error())
		return Stat{}, errors.New("查询统计数据失败")
	}
	stat.Tpm = stat.InputTpm + stat.OutputTpm
	if stat.RpmTotal > 0 {
		stat.RpmSuccessRate = float64(stat.Rpm) / float64(stat.RpmTotal) * 100
	}

	return stat, nil
}

func SumUsedToken(logType int, startTimestamp int64, endTimestamp int64, modelName string, username string, tokenName string) (token int) {
	tx := LOG_DB.Table("logs").Select("COALESCE(sum(prompt_tokens), 0) + COALESCE(sum(completion_tokens), 0)")
	if username != "" {
		tx = tx.Where("username = ?", username)
	}
	if tokenName != "" {
		tx = tx.Where("token_name = ?", tokenName)
	}
	if startTimestamp != 0 {
		tx = tx.Where("created_at >= ?", startTimestamp)
	}
	if endTimestamp != 0 {
		tx = tx.Where("created_at <= ?", endTimestamp)
	}
	if modelName != "" {
		tx = tx.Where("model_name = ?", modelName)
	}
	tx.Where("type = ?", LogTypeConsume).Scan(&token)
	return token
}

func CountOldLog(ctx context.Context, targetTimestamp int64) (int64, error) {
	var total int64
	if err := LOG_DB.WithContext(ctx).Model(&Log{}).Where("created_at < ?", targetTimestamp).Count(&total).Error; err != nil {
		return 0, err
	}
	return total, nil
}

func DeleteOldLogBatch(ctx context.Context, targetTimestamp int64, limit int) (int64, error) {
	if limit <= 0 {
		limit = 100
	}
	if nil != ctx.Err() {
		return 0, ctx.Err()
	}

	if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
		// ClickHouse DELETE is a heavy mutation that rewrites data parts, so
		// per-batch mutations would be pathologically slow. Remove all matching
		// rows in a single synchronous mutation regardless of limit; the reported
		// count lets the caller's progress loop complete in one pass.
		total, err := CountOldLog(ctx, targetTimestamp)
		if err != nil {
			return 0, err
		}
		if total == 0 {
			return 0, nil
		}
		if err := LOG_DB.WithContext(ctx).Exec(
			"ALTER TABLE logs DELETE WHERE created_at < ? SETTINGS mutations_sync = 1",
			targetTimestamp,
		).Error; err != nil {
			return 0, err
		}
		return total, nil
	}

	result := LOG_DB.WithContext(ctx).Where("created_at < ?", targetTimestamp).Limit(limit).Delete(&Log{})
	if nil != result.Error {
		return 0, result.Error
	}
	return result.RowsAffected, nil
}

func DeleteOldLog(ctx context.Context, targetTimestamp int64, limit int) (int64, error) {
	if limit <= 0 {
		limit = 100
	}

	var total int64 = 0

	for {
		if nil != ctx.Err() {
			return total, ctx.Err()
		}

		rowsAffected, err := DeleteOldLogBatch(ctx, targetTimestamp, limit)
		if nil != err {
			return total, err
		}

		total += rowsAffected

		if rowsAffected < int64(limit) {
			break
		}
	}

	return total, nil
}

// 模型可用性状态
const (
	ModelAvailabilityStatusNormal  = "normal"  // 成功率 ≥ 95%
	ModelAvailabilityStatusWarning = "warning" // 成功率 80-95%
	ModelAvailabilityStatusError   = "error"   // 成功率 < 80%
	ModelAvailabilityStatusNoData  = "no_data" // 无请求数据
)

// 可用性统计的最大小时数，防止 hours 参数过大导致每个模型分配超大桶数组
const maxAvailabilityHours = 168

// ModelHourlyAvailability 单个小时桶的调用统计，Timestamp 为桶起始时间（unix 秒，整点对齐）
type ModelHourlyAvailability struct {
	Timestamp    int64 `json:"timestamp"`
	SuccessCount int   `json:"success_count"`
	ErrorCount   int   `json:"error_count"`
}

type ModelAvailability struct {
	ModelName    string                    `json:"model_name"`
	TotalCount   int                       `json:"total_count"`
	SuccessCount int                       `json:"success_count"`
	ErrorCount   int                       `json:"error_count"`
	SuccessRate  float64                   `json:"success_rate"`
	Reliability  float64                   `json:"reliability"`
	Status       string                    `json:"status"`
	Hourly       []ModelHourlyAvailability `json:"hourly,omitempty"`
}

// wilsonLowerBound 计算二项成功率的 Wilson 置信区间下界（95% 置信度），
// 用于综合成功率与样本量的可靠性排序：样本越少下界越低，
// 大样本的高成功率会排在小样本的 100% 之前
func wilsonLowerBound(success, total int) float64 {
	if total <= 0 {
		return 0
	}
	const z = 1.96
	n := float64(total)
	p := float64(success) / n
	z2 := z * z
	center := p + z2/(2*n)
	margin := z * math.Sqrt(p*(1-p)/n+z2/(4*n*n))
	return (center - margin) / (1 + z2/n)
}

// GetModelAvailabilityByGroup 统计指定分组最近 hours 个整点小时桶内的模型可用性，
// 每个模型附带逐小时的成功/失败计数（最后一个桶为当前进行中的小时）。
// 如果 group 为空，则统计所有分组；如果 hours <= 0，默认统计 24 小时
func GetModelAvailabilityByGroup(group string, hours int) ([]ModelAvailability, error) {
	if hours <= 0 {
		hours = 24
	}
	if hours > maxAvailabilityHours {
		hours = maxAvailabilityHours
	}
	endBucket := time.Now().Unix() / 3600
	startBucket := endBucket - int64(hours) + 1
	startTimestamp := startBucket * 3600

	// created_at 为正的 unix 秒，整数除法即向下取整；SQLite/PostgreSQL 的 / 对整数即整除，
	// MySQL 的 / 返回小数需用 DIV，ClickHouse 需用 intDiv
	hourBucketExpr := "created_at / 3600"
	switch {
	case common.UsingLogDatabase(common.DatabaseTypeMySQL):
		hourBucketExpr = "created_at DIV 3600"
	case common.UsingLogDatabase(common.DatabaseTypeClickHouse):
		hourBucketExpr = "intDiv(created_at, 3600)"
	}

	type ModelStat struct {
		ModelName  string `gorm:"column:model_name"`
		Type       int    `gorm:"column:type"`
		HourBucket int64  `gorm:"column:hour_bucket"`
		Count      int    `gorm:"column:count"`
	}

	var stats []ModelStat
	query := LOG_DB.Table("logs").
		Select("model_name, type, "+hourBucketExpr+" as hour_bucket, count(*) as count").
		Where("created_at >= ?", startTimestamp).
		Where("type IN ?", []int{LogTypeConsume, LogTypeError}).
		Group("model_name, type, " + hourBucketExpr)

	if group != "" {
		query = query.Where(logGroupCol+" = ?", group)
	}

	err := query.Find(&stats).Error
	if err != nil {
		return nil, err
	}

	// 合并统计结果，并把计数落入对应的小时桶
	modelStatsMap := make(map[string]*ModelAvailability)
	for _, stat := range stats {
		if stat.ModelName == "" {
			continue
		}
		bucketIdx := int(stat.HourBucket - startBucket)
		if bucketIdx < 0 || bucketIdx >= hours {
			// 查询期间跨过整点时可能出现窗口外的新桶，直接丢弃
			continue
		}
		entry, exists := modelStatsMap[stat.ModelName]
		if !exists {
			entry = &ModelAvailability{
				ModelName: stat.ModelName,
				Hourly:    make([]ModelHourlyAvailability, hours),
			}
			for i := range entry.Hourly {
				entry.Hourly[i].Timestamp = (startBucket + int64(i)) * 3600
			}
			modelStatsMap[stat.ModelName] = entry
		}
		if stat.Type == LogTypeConsume {
			entry.Hourly[bucketIdx].SuccessCount += stat.Count
			entry.SuccessCount += stat.Count
			entry.TotalCount += stat.Count
		} else if stat.Type == LogTypeError {
			entry.Hourly[bucketIdx].ErrorCount += stat.Count
			entry.ErrorCount += stat.Count
			entry.TotalCount += stat.Count
		}
	}

	// 计算成功率、可靠度和状态
	result := make([]ModelAvailability, 0, len(modelStatsMap))
	for _, stat := range modelStatsMap {
		if stat.TotalCount > 0 {
			stat.SuccessRate = float64(stat.SuccessCount) / float64(stat.TotalCount) * 100
		} else {
			stat.SuccessRate = 0
		}
		stat.Reliability = wilsonLowerBound(stat.SuccessCount, stat.TotalCount) * 100

		switch {
		case stat.TotalCount == 0:
			stat.Status = ModelAvailabilityStatusNoData
		case stat.SuccessRate >= 95:
			stat.Status = ModelAvailabilityStatusNormal
		case stat.SuccessRate >= 80:
			stat.Status = ModelAvailabilityStatusWarning
		default:
			stat.Status = ModelAvailabilityStatusError
		}
		result = append(result, *stat)
	}

	return result, nil
}

// GetUserModelAvailability 获取用户可用模型的可用性
// 【统计方式】：使用全局所有用户的调用记录，只按模型名聚合统计（不受分组影响）
// 【展示方式】：只返回该用户所在分组有权限使用的模型
func GetUserModelAvailability(userId int, hours int) ([]ModelAvailability, error) {
	// 获取用户分组
	userGroup, err := GetUserGroup(userId, false)
	if err != nil {
		return nil, err
	}

	// 获取该分组的所有可用模型
	enabledModels := GetGroupEnabledModels(userGroup)

	// 获取模型可用性统计（使用全局所有用户的调用记录统计）
	availabilityMap := make(map[string]ModelAvailability)
	stats, err := GetModelAvailabilityByGroup("", hours)
	if err != nil {
		return nil, err
	}

	for _, stat := range stats {
		availabilityMap[stat.ModelName] = stat
	}

	// 构建结果（包含所有可用模型，没有统计数据的显示无请求）
	result := make([]ModelAvailability, 0, len(enabledModels))
	for _, modelName := range enabledModels {
		if stat, exists := availabilityMap[modelName]; exists {
			result = append(result, stat)
		} else {
			result = append(result, ModelAvailability{
				ModelName:    modelName,
				TotalCount:   0,
				SuccessCount: 0,
				ErrorCount:   0,
				SuccessRate:  0,
				Status:       ModelAvailabilityStatusNoData,
			})
		}
	}

	// 可靠性榜单排序：有调用的模型按 Wilson 下界降序（成功率高且样本量大的在前），
	// 可靠度相同时按调用量降序；无数据的模型沉底；同档再按模型名升序保证稳定输出
	sort.Slice(result, func(i, j int) bool {
		a, b := result[i], result[j]
		aHasData := a.TotalCount > 0
		bHasData := b.TotalCount > 0
		if aHasData != bHasData {
			return aHasData
		}
		if a.Reliability != b.Reliability {
			return a.Reliability > b.Reliability
		}
		if a.TotalCount != b.TotalCount {
			return a.TotalCount > b.TotalCount
		}
		return a.ModelName < b.ModelName
	})

	return result, nil
}
