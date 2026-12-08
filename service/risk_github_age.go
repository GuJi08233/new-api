package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
)

const githubAgeBanPreviewLimit = 200

type GitHubAgeBanRequest struct {
	MinimumAgeSeconds int64  `json:"minimum_age_seconds"`
	ExpireMinutes     int    `json:"expire_minutes"` // 0 表示永久禁用
	Reason            string `json:"reason"`
	DryRun            bool   `json:"dry_run"`
	UserIds           []int  `json:"user_ids,omitempty"`
	UserIdStart       int    `json:"user_id_start,omitempty"`
	UserIdEnd         int    `json:"user_id_end,omitempty"`
}

type GitHubAgeBanUser struct {
	Id                     int    `json:"id"`
	Username               string `json:"username"`
	DisplayName            string `json:"display_name,omitempty"`
	Email                  string `json:"email,omitempty"`
	GitHubId               string `json:"github_id"`
	GitHubLogin            string `json:"github_login,omitempty"`
	GitHubAccountCreatedAt string `json:"github_account_created_at"`
	GitHubAccountAge       int64  `json:"github_account_age_seconds"`
}

type GitHubAgeBanSkippedUser struct {
	Id       int    `json:"id"`
	Username string `json:"username"`
	GitHubId string `json:"github_id,omitempty"`
	Reason   string `json:"reason"`
}

type GitHubAgeBanFailure struct {
	Id       int    `json:"id"`
	Username string `json:"username"`
	GitHubId string `json:"github_id,omitempty"`
	Message  string `json:"message"`
}

type GitHubAgeBanResult struct {
	MinimumAgeSeconds int64                     `json:"minimum_age_seconds"`
	DryRun            bool                      `json:"dry_run"`
	UserIdStart       int                       `json:"user_id_start,omitempty"`
	UserIdEnd         int                       `json:"user_id_end,omitempty"`
	TotalCandidates   int                       `json:"total_candidates"`
	Checked           int                       `json:"checked"`
	Matched           int                       `json:"matched"`
	Banned            int                       `json:"banned"`
	Skipped           int                       `json:"skipped"`
	Failures          int                       `json:"failures"`
	RateLimited       bool                      `json:"rate_limited"`
	RateLimitReset    int64                     `json:"rate_limit_reset,omitempty"`
	MatchedUsers      []GitHubAgeBanUser        `json:"matched_users"`
	SkippedUsers      []GitHubAgeBanSkippedUser `json:"skipped_users,omitempty"`
	FailureUsers      []GitHubAgeBanFailure     `json:"failure_users,omitempty"`
}

type githubAgeLookupInfo struct {
	Id        int64
	Login     string
	CreatedAt time.Time
}

type githubAgeRateLimit struct {
	Limited bool
	Reset   int64
}

type githubAgeUserResponse struct {
	Id        int64  `json:"id"`
	Login     string `json:"login"`
	CreatedAt string `json:"created_at"`
}

var (
	githubAgeAPIBaseURL = "https://api.github.com"
	githubAgeHTTPClient = &http.Client{Timeout: 20 * time.Second}
	githubAgeNow        = time.Now
	githubAgeLookupFunc = lookupGitHubAccountAge
)

// RecordGitHubAgeGateAlert 记录一次 GitHub OAuth 账号注册时长准入拦截事件。
func RecordGitHubAgeGateAlert(ip, githubLogin, githubID string, ageSeconds, minSeconds int64, isBind bool) {
	actionLabel := "新注册"
	if isBind {
		actionLabel = "新绑定"
	}
	reason := fmt.Sprintf("GitHub 账号 %s(%s) %s被拒：账号注册时长 %d 秒，低于最低要求 %d 秒",
		githubLogin, githubID, actionLabel, ageSeconds, minSeconds)
	evidence := &model.RiskRuleEvidence{
		RuleId:     "github_age_gate",
		Name:       "GitHub 账号注册时长准入",
		Metric:     "github_age_gate",
		Threshold:  int(minSeconds),
		Observed:   int(ageSeconds),
		Comparison: "<=",
		Action:     operation_setting.RiskRuleActionAlert,
	}
	_ = recordRuleAlert("github_age_gate", 0, githubLogin, ip, reason, evidence)
}

// BatchBanYoungGitHubUsers 扫描存量已启用且绑定了 GitHub 的普通用户，
// 支持先 Dry-Run 预览，再按指定 ID 或全量执行临时/永久封禁；遇 GitHub 限流时优雅中止不半截封号。
func BatchBanYoungGitHubUsers(ctx context.Context, req GitHubAgeBanRequest, operatorId int) (GitHubAgeBanResult, error) {
	result := GitHubAgeBanResult{
		MinimumAgeSeconds: req.MinimumAgeSeconds,
		DryRun:            req.DryRun,
		UserIdStart:       req.UserIdStart,
		UserIdEnd:         req.UserIdEnd,
		MatchedUsers:      []GitHubAgeBanUser{},
	}
	if req.MinimumAgeSeconds <= 0 || req.MinimumAgeSeconds > operation_setting.RiskMaxGitHubMinAccountAgeSeconds {
		return result, fmt.Errorf("最小注册时长必须为 1 到 %d 秒", operation_setting.RiskMaxGitHubMinAccountAgeSeconds)
	}
	if req.ExpireMinutes < 0 || req.ExpireMinutes > operation_setting.RiskMaxIpBanMinutes {
		return result, fmt.Errorf("封禁时长必须为 0 到 %d 分钟", operation_setting.RiskMaxIpBanMinutes)
	}
	if req.UserIdStart < 0 || req.UserIdEnd < 0 || (req.UserIdStart > 0 && req.UserIdEnd > 0 && req.UserIdEnd < req.UserIdStart) {
		return result, errors.New("用户 ID 范围无效")
	}

	reason := strings.TrimSpace(req.Reason)
	if utf8.RuneCountInString(reason) > 255 {
		return result, errors.New("封禁原因不能超过 255 个字符")
	}
	if reason == "" {
		reason = fmt.Sprintf("GitHub 账号注册时长不足 %d 秒", req.MinimumAgeSeconds)
	}

	selectedIDs := normalizePositiveUserIDs(req.UserIds)
	if !req.DryRun && req.UserIds != nil && len(selectedIDs) == 0 {
		return result, errors.New("所选用户列表不能为空")
	}

	setting := operation_setting.GetRiskControlSetting()

	var candidates []model.User
	query := model.DB.Omit("password").
		Where("role = ? AND status = ? AND github_id <> ?", common.RoleCommonUser, common.UserStatusEnabled, "").
		Order("id ASC")
	if req.UserIdStart > 0 {
		query = query.Where("id >= ?", req.UserIdStart)
	}
	if req.UserIdEnd > 0 {
		query = query.Where("id <= ?", req.UserIdEnd)
	}
	if len(selectedIDs) > 0 {
		query = query.Where("id IN ?", selectedIDs)
	}
	if err := query.Find(&candidates).Error; err != nil {
		return result, err
	}
	result.TotalCandidates = len(candidates)

	now := githubAgeNow()
	matchedIDs := make([]int, 0)
	matchedUsersByID := make(map[int]model.User)
	for _, user := range candidates {
		if user.Id == operatorId {
			appendGitHubAgeSkipped(&result, user, "当前操作人受保护")
			continue
		}
		if isAccountBanExempt(setting, user.Id) {
			appendGitHubAgeSkipped(&result, user, "账号在风控白名单或公开密钥豁免名单内")
			continue
		}
		githubID := strings.TrimSpace(user.GitHubId)
		if !isValidGitHubRef(githubID) {
			appendGitHubAgeSkipped(&result, user, "无效的 GitHub 绑定标识")
			continue
		}

		result.Checked++
		info, rl, err := githubAgeLookupFunc(ctx, githubID)
		if rl.Limited {
			result.RateLimited = true
			result.RateLimitReset = rl.Reset
			break
		}
		if err != nil {
			appendGitHubAgeFailure(&result, user, err.Error())
			continue
		}

		ageSeconds := int64(now.Sub(info.CreatedAt).Seconds())
		if ageSeconds > req.MinimumAgeSeconds {
			continue
		}

		result.Matched++
		matchedIDs = append(matchedIDs, user.Id)
		matchedUsersByID[user.Id] = user
		result.MatchedUsers = append(result.MatchedUsers, GitHubAgeBanUser{
			Id:                     user.Id,
			Username:               user.Username,
			DisplayName:            user.DisplayName,
			Email:                  user.Email,
			GitHubId:               githubID,
			GitHubLogin:            info.Login,
			GitHubAccountCreatedAt: info.CreatedAt.Format(time.RFC3339),
			GitHubAccountAge:       ageSeconds,
		})
	}

	if req.DryRun || result.RateLimited || len(matchedIDs) == 0 {
		return result, nil
	}

	var expiresAt int64
	if req.ExpireMinutes > 0 {
		expiresAt = now.Add(time.Duration(req.ExpireMinutes) * time.Minute).Unix()
	}

	bannedIDs := make([]int, 0, len(matchedIDs))
	err := model.DB.Transaction(func(tx *gorm.DB) error {
		for _, userID := range matchedIDs {
			res := tx.Model(&model.User{}).
				Where("id = ? AND role = ? AND status = ?", userID, common.RoleCommonUser, common.UserStatusEnabled).
				Updates(map[string]interface{}{
					"status":             common.UserStatusDisabled,
					"disable_reason":     reason,
					"disable_expires_at": expiresAt,
				})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 {
				if user, ok := matchedUsersByID[userID]; ok {
					appendGitHubAgeFailure(&result, user, "执行封禁时账号已非启用状态")
				}
				continue
			}
			bannedIDs = append(bannedIDs, userID)
		}
		return nil
	})
	if err != nil {
		return result, err
	}
	result.Banned = len(bannedIDs)

	for _, userID := range bannedIDs {
		_ = model.InvalidateUserCache(userID)
		_ = model.InvalidateUserTokensCache(userID)
		user := matchedUsersByID[userID]
		_ = insertRiskEventLogged(model.RiskEvent{
			EventType:  model.RiskEventBanManual,
			UserId:     userID,
			Username:   user.Username,
			Rule:       "github_age_ban",
			Reason:     reason,
			OperatorId: operatorId,
			Evidence: &model.RiskRuleEvidence{
				RuleId:     "github_age_ban",
				Name:       "GitHub 幼龄账号批量封禁",
				Metric:     "github_age_ban",
				Threshold:  int(req.MinimumAgeSeconds),
				Action:     operation_setting.RiskRuleActionDisableUser,
				BanMinutes: req.ExpireMinutes,
				ExpiresAt:  expiresAt,
			},
		})
	}
	return result, nil
}

func normalizePositiveUserIDs(ids []int) []int {
	seen := make(map[int]bool, len(ids))
	out := make([]int, 0, len(ids))
	for _, id := range ids {
		if id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

func appendGitHubAgeSkipped(result *GitHubAgeBanResult, user model.User, reason string) {
	result.Skipped++
	if len(result.SkippedUsers) >= githubAgeBanPreviewLimit {
		return
	}
	result.SkippedUsers = append(result.SkippedUsers, GitHubAgeBanSkippedUser{
		Id:       user.Id,
		Username: user.Username,
		GitHubId: strings.TrimSpace(user.GitHubId),
		Reason:   reason,
	})
}

func appendGitHubAgeFailure(result *GitHubAgeBanResult, user model.User, message string) {
	result.Failures++
	if len(result.FailureUsers) >= githubAgeBanPreviewLimit {
		return
	}
	result.FailureUsers = append(result.FailureUsers, GitHubAgeBanFailure{
		Id:       user.Id,
		Username: user.Username,
		GitHubId: strings.TrimSpace(user.GitHubId),
		Message:  message,
	})
}

func isValidGitHubRef(value string) bool {
	if value == "" {
		return false
	}
	if numericID, err := strconv.ParseInt(value, 10, 64); err == nil {
		return numericID > 0
	}
	if len(value) > 39 || value[0] == '-' || value[len(value)-1] == '-' {
		return false
	}
	prevHyphen := false
	for i := 0; i < len(value); i++ {
		ch := value[i]
		if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') {
			prevHyphen = false
			continue
		}
		if ch == '-' && !prevHyphen {
			prevHyphen = true
			continue
		}
		return false
	}
	return true
}

func lookupGitHubAccountAge(ctx context.Context, accountRef string) (githubAgeLookupInfo, githubAgeRateLimit, error) {
	endpoint := strings.TrimRight(githubAgeAPIBaseURL, "/")
	if numericID, err := strconv.ParseInt(accountRef, 10, 64); err == nil && numericID > 0 {
		endpoint += "/user/" + strconv.FormatInt(numericID, 10)
	} else {
		endpoint += "/users/" + url.PathEscape(accountRef)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return githubAgeLookupInfo{}, githubAgeRateLimit{}, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "new-api-risk-github-age-ban")
	if common.GitHubClientId != "" && common.GitHubClientSecret != "" {
		req.SetBasicAuth(common.GitHubClientId, common.GitHubClientSecret)
	}

	res, err := githubAgeHTTPClient.Do(req)
	if err != nil {
		return githubAgeLookupInfo{}, githubAgeRateLimit{}, err
	}
	defer res.Body.Close()

	resetAt, _ := strconv.ParseInt(strings.TrimSpace(res.Header.Get("X-RateLimit-Reset")), 10, 64)
	rl := githubAgeRateLimit{Reset: resetAt}
	if res.StatusCode == http.StatusTooManyRequests ||
		(res.StatusCode == http.StatusForbidden && strings.TrimSpace(res.Header.Get("X-RateLimit-Remaining")) == "0") {
		rl.Limited = true
		return githubAgeLookupInfo{}, rl, nil
	}
	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(res.Body, 500))
		msg := strings.TrimSpace(string(body))
		if msg == "" {
			msg = http.StatusText(res.StatusCode)
		}
		return githubAgeLookupInfo{}, rl, fmt.Errorf("github lookup failed: status %d: %s", res.StatusCode, msg)
	}

	var payload githubAgeUserResponse
	if err := common.DecodeJson(res.Body, &payload); err != nil {
		return githubAgeLookupInfo{}, rl, err
	}
	if payload.CreatedAt == "" {
		return githubAgeLookupInfo{}, rl, errors.New("github created_at is empty")
	}
	createdAt, err := time.Parse(time.RFC3339, payload.CreatedAt)
	if err != nil {
		return githubAgeLookupInfo{}, rl, fmt.Errorf("invalid github created_at: %w", err)
	}
	return githubAgeLookupInfo{
		Id:        payload.Id,
		Login:     payload.Login,
		CreatedAt: createdAt,
	}, rl, nil
}
