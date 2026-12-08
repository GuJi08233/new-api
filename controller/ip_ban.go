package controller

import (
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

// riskBanHitsWindow 是封禁列表附带的近期拦截次数的统计窗口。
const riskBanHitsWindow = 24 * time.Hour

// GetIpBans 分页查询动态 IP 封禁列表,每条附带近 24 小时被它拦截的请求次数。
// query: keyword, status(active|expired|permanent), source, p, page_size
func GetIpBans(c *gin.Context) {
	pageInfo, pageErr := riskPageQuery(c)
	if pageErr != nil {
		common.ApiError(c, pageErr)
		return
	}
	filter := model.IpBanQuery{Keyword: c.Query("keyword"), Status: c.Query("status"), Source: c.Query("source")}
	switch filter.Status {
	case "", model.IpBanStatusActive, model.IpBanStatusExpired, model.IpBanStatusPermanent:
	default:
		common.ApiErrorMsg(c, "封禁状态筛选无效")
		return
	}
	bans, total, err := model.GetIpBans(filter, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	targets := make([]string, 0, len(bans))
	banIds := make([]int, 0, len(bans))
	for _, ban := range bans {
		targets = append(targets, ban.Target)
		banIds = append(banIds, ban.Id)
	}
	if hits, err := model.GetRecentBanBlockHits(targets, time.Now().Add(-riskBanHitsWindow).Unix()); err != nil {
		common.SysError("risk control: failed to load ip ban hits: " + err.Error())
	} else {
		for _, ban := range bans {
			ban.RecentHits = hits[ban.Target]
		}
	}
	if counts, err := model.GetIpBanRelatedUserCounts(banIds); err != nil {
		common.SysError("risk control: failed to load ip ban related user counts: " + err.Error())
	} else {
		for _, ban := range bans {
			ban.RelatedUsers = counts[ban.Id]
		}
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(bans)
	common.ApiSuccess(c, pageInfo)
}

type addIpBanRequest struct {
	Target        string `json:"target"`
	Reason        string `json:"reason"`
	ExpireMinutes int    `json:"expire_minutes"` // 0 表示永久
	AutoBanUser   bool   `json:"auto_ban_user"`
}

// AddIpBan 手动添加一条 IP 封禁,立即生效并写入 ban_ip 风控事件。
func AddIpBan(c *gin.Context) {
	var req addIpBanRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorMsg(c, "invalid request")
		return
	}
	target, err := model.NormalizeIpBanTarget(req.Target)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if req.ExpireMinutes < 0 || req.ExpireMinutes > operation_setting.RiskMaxIpBanMinutes {
		common.ApiErrorMsg(c, "封禁时长无效")
		return
	}
	// 防呆:禁止封禁当前请求来源 IP,避免管理员把自己锁在门外。
	if model.IpBanTargetCovers(target, c.ClientIP()) {
		common.ApiErrorMsg(c, "不能封禁当前请求来源的 IP")
		return
	}

	var expiresAt int64
	if req.ExpireMinutes > 0 {
		expiresAt = time.Now().Add(time.Duration(req.ExpireMinutes) * time.Minute).Unix()
	}
	reason := strings.TrimSpace(req.Reason)
	operatorId := c.GetInt("id")

	ban, changed, err := model.UpsertIpBan(target, reason, expiresAt, model.RiskBanSourceManual, operatorId, req.AutoBanUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if changed {
		if err := model.InsertRiskEvent(&model.RiskEvent{
			EventType:  model.RiskEventBanIp,
			Ip:         target,
			Rule:       model.RiskBanSourceManual,
			Reason:     reason,
			OperatorId: operatorId,
		}); err != nil {
			common.SysLog("failed to record ip ban event: " + err.Error())
		}
	}
	common.ApiSuccess(c, ban)
}

type updateIpBanRequest struct {
	Reason        string `json:"reason"`
	ExpireMinutes int    `json:"expire_minutes"` // 0 表示永久
	AutoBanUser   bool   `json:"auto_ban_user"`
}

// UpdateIpBan 编辑已有 IP 封禁的原因、期限与连带封号开关。
func UpdateIpBan(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid ban id")
		return
	}
	var req updateIpBanRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorMsg(c, "invalid request")
		return
	}
	if req.ExpireMinutes < 0 || req.ExpireMinutes > operation_setting.RiskMaxIpBanMinutes {
		common.ApiErrorMsg(c, "封禁时长无效")
		return
	}
	var expiresAt int64
	if req.ExpireMinutes > 0 {
		expiresAt = time.Now().Add(time.Duration(req.ExpireMinutes) * time.Minute).Unix()
	}
	ban, err := model.UpdateIpBanById(id, req.Reason, expiresAt, req.AutoBanUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "risk.ip_ban.update", map[string]interface{}{
		"ban_id":        ban.Id,
		"target":        ban.Target,
		"expires_at":    ban.ExpiresAt,
		"auto_ban_user": ban.AutoBanUser,
		"reason":        ban.Reason,
	})
	common.ApiSuccess(c, ban)
}

// GetIpBanRelatedUsers 列出某条 IP 封禁规则连带禁用的账号及当前主库状态。
func GetIpBanRelatedUsers(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid ban id")
		return
	}
	ban, err := model.GetIpBanById(id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	items, err := model.GetIpBanRelatedUsers(id, limit)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	userIds := make([]int, 0, len(items))
	for _, item := range items {
		if item.UserId > 0 {
			userIds = append(userIds, item.UserId)
		}
	}
	states, stateErr := riskUserStates(userIds, c.GetInt("role"))
	if stateErr != nil {
		common.SysError("risk control: failed to load ip ban related user states: " + stateErr.Error())
	}
	common.ApiSuccess(c, gin.H{
		"ban":             ban,
		"items":           items,
		"user_states":     states,
		"state_available": stateErr == nil,
	})
}

// DeleteIpBan 解除一条 IP 封禁并写入 unban_ip 风控事件。
func DeleteIpBan(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid ban id")
		return
	}
	if _, err := model.ReleaseRiskIpBan(id, c.GetInt("id"), ""); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

type batchImportIpBansRequest struct {
	Lines         string `json:"lines"`
	DefaultReason string `json:"default_reason"`
	ExpireMinutes int    `json:"expire_minutes"` // 0 表示永久
	AutoBanUser   bool   `json:"auto_ban_user"`
}

type ipBanBatchEntry struct {
	LineNumber int    `json:"line_number"`
	Target     string `json:"target"`
	Reason     string `json:"reason"`
}

type ipBanBatchInvalidLine struct {
	LineNumber int    `json:"line_number"`
	Content    string `json:"content"`
	Message    string `json:"message"`
}

const maxIpBanBatchImportLines = 500

// BatchImportIpBans 按行批量文本导入 IP/CIDR 封禁规则（格式：每行 "IP/CIDR [原因]"）。
func BatchImportIpBans(c *gin.Context) {
	var req batchImportIpBansRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorMsg(c, "invalid request")
		return
	}
	if req.ExpireMinutes < 0 || req.ExpireMinutes > operation_setting.RiskMaxIpBanMinutes {
		common.ApiErrorMsg(c, "封禁时长无效")
		return
	}
	defaultReason := strings.TrimSpace(req.DefaultReason)
	if utf8.RuneCountInString(defaultReason) > 512 {
		common.ApiErrorMsg(c, "默认原因不能超过 512 个字符")
		return
	}

	rawLines := strings.Split(req.Lines, "\n")
	if len(rawLines) > maxIpBanBatchImportLines {
		common.ApiErrorMsg(c, "单次批量导入最多支持 500 行")
		return
	}

	clientIP := c.ClientIP()
	entries := make([]ipBanBatchEntry, 0)
	invalidLines := make([]ipBanBatchInvalidLine, 0)
	seenTargets := make(map[string]struct{})
	for idx, raw := range rawLines {
		lineNumber := idx + 1
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		targetRaw, reason := splitIpBanImportLine(line)
		if reason == "" {
			reason = defaultReason
		}
		if utf8.RuneCountInString(reason) > 512 {
			invalidLines = append(invalidLines, ipBanBatchInvalidLine{
				LineNumber: lineNumber, Content: line, Message: "封禁原因不能超过 512 个字符",
			})
			continue
		}
		normalized, err := model.NormalizeIpBanTarget(targetRaw)
		if err != nil {
			invalidLines = append(invalidLines, ipBanBatchInvalidLine{
				LineNumber: lineNumber, Content: line, Message: err.Error(),
			})
			continue
		}
		if model.IpBanTargetCovers(normalized, clientIP) {
			invalidLines = append(invalidLines, ipBanBatchInvalidLine{
				LineNumber: lineNumber, Content: line, Message: "不能封禁当前请求来源的 IP",
			})
			continue
		}
		if _, dup := seenTargets[normalized]; dup {
			continue
		}
		seenTargets[normalized] = struct{}{}
		entries = append(entries, ipBanBatchEntry{
			LineNumber: lineNumber, Target: normalized, Reason: reason,
		})
	}

	var expiresAt int64
	if req.ExpireMinutes > 0 {
		expiresAt = time.Now().Add(time.Duration(req.ExpireMinutes) * time.Minute).Unix()
	}
	operatorId := c.GetInt("id")
	created := make([]*model.IpBan, 0, len(entries))
	skipped := make([]ipBanBatchEntry, 0)
	for _, entry := range entries {
		ban, changed, err := model.UpsertIpBan(entry.Target, entry.Reason, expiresAt, model.RiskBanSourceManual, operatorId, req.AutoBanUser)
		if err != nil {
			invalidLines = append(invalidLines, ipBanBatchInvalidLine{
				LineNumber: entry.LineNumber, Content: entry.Target, Message: err.Error(),
			})
			continue
		}
		if !changed {
			skipped = append(skipped, entry)
			continue
		}
		created = append(created, ban)
		if err := model.InsertRiskEvent(&model.RiskEvent{
			EventType:  model.RiskEventBanIp,
			Ip:         entry.Target,
			Rule:       model.RiskBanSourceManual,
			Reason:     entry.Reason,
			OperatorId: operatorId,
		}); err != nil {
			common.SysLog("failed to record batch ip ban event: " + err.Error())
		}
	}
	if len(created) > 0 {
		recordManageAudit(c, "risk.ip_ban.batch_import", map[string]interface{}{
			"created":        len(created),
			"skipped":        len(skipped),
			"invalid":        len(invalidLines),
			"expire_minutes": req.ExpireMinutes,
			"auto_ban_user":  req.AutoBanUser,
		})
	}
	common.ApiSuccess(c, gin.H{
		"created":       len(created),
		"skipped":       len(skipped),
		"invalid":       invalidLines,
		"created_items": created,
		"skipped_items": skipped,
	})
}

func splitIpBanImportLine(line string) (string, string) {
	line = strings.TrimSpace(line)
	sep := strings.IndexFunc(line, unicode.IsSpace)
	if sep < 0 {
		return line, ""
	}
	return strings.TrimSpace(line[:sep]), strings.TrimSpace(line[sep:])
}

type batchUpdateIpBansRequest struct {
	Ids           []int   `json:"ids"`
	Reason        *string `json:"reason,omitempty"`
	ExpireMinutes *int    `json:"expire_minutes,omitempty"` // 0 表示转永久，>0 表示临时时长
	AutoBanUser   *bool   `json:"auto_ban_user,omitempty"`
}

// BatchUpdateIpBans 批量编辑多条 IP 封禁的原因、期限或连带封号开关。
func BatchUpdateIpBans(c *gin.Context) {
	var req batchUpdateIpBansRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorMsg(c, "invalid request")
		return
	}
	seen := make(map[int]bool, len(req.Ids))
	ids := make([]int, 0, len(req.Ids))
	for _, id := range req.Ids {
		if id > 0 && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 || len(ids) > 100 {
		common.ApiErrorMsg(c, "请选择 1 到 100 条要修改的封禁记录")
		return
	}
	if req.Reason == nil && req.ExpireMinutes == nil && req.AutoBanUser == nil {
		common.ApiErrorMsg(c, "请至少指定一个要修改的字段")
		return
	}
	if req.Reason != nil && utf8.RuneCountInString(strings.TrimSpace(*req.Reason)) > 512 {
		common.ApiErrorMsg(c, "封禁原因不能超过 512 个字符")
		return
	}
	var expiresAt *int64
	if req.ExpireMinutes != nil {
		if *req.ExpireMinutes < 0 || *req.ExpireMinutes > operation_setting.RiskMaxIpBanMinutes {
			common.ApiErrorMsg(c, "封禁时长无效")
			return
		}
		var ts int64
		if *req.ExpireMinutes > 0 {
			ts = time.Now().Add(time.Duration(*req.ExpireMinutes) * time.Minute).Unix()
		}
		expiresAt = &ts
	}
	existing, err := model.GetIpBansByIds(ids)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	clientIP := c.ClientIP()
	for _, ban := range existing {
		if model.IpBanTargetCovers(ban.Target, clientIP) {
			common.ApiErrorMsg(c, "所选记录包含当前请求来源 IP，已中止修改")
			return
		}
	}
	affected, err := model.BatchUpdateIpBans(ids, req.Reason, expiresAt, req.AutoBanUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "risk.ip_ban.batch_update", map[string]interface{}{
		"ids":     ids,
		"updated": affected,
	})
	common.ApiSuccess(c, gin.H{"updated": affected, "ids": ids})
}
