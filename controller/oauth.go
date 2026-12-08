package controller

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/oauth"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-contrib/sessions"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// providerParams returns map with Provider key for i18n templates
func providerParams(name string) map[string]any {
	return map[string]any{"Provider": name}
}

type oauthFlowPayload struct {
	UniversalVerifyRequest
	CodeVerifier string `json:"code_verifier,omitempty"`
}

type oauthPKCEStart struct {
	State            string `json:"state"`
	AuthorizationURL string `json:"authorization_url"`
}

// GenerateOAuthCode generates a state code for OAuth CSRF protection
func GenerateOAuthCode(c *gin.Context) {
	session := sessions.Default(c)
	slug := c.Query("provider")
	mode := "login"
	identity := model.SecurityIdentity{}
	if session.Get("id") != nil {
		current, err := middleware.CurrentCookieUser(c)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"success": false, "message": err.Error()})
			return
		}
		identity, err = middleware.CookieSecurityIdentity(c)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		if c.Query("verification") == "true" {
			mode = "verify"
			if !validVerificationScope(c.Query("scope"), c.Query("context_hash")) {
				common.ApiErrorMsg(c, "无效的安全验证操作")
				return
			}
			var factors int64
			if err := model.DB.Model(&model.TwoFA{}).Where("user_id = ? AND is_enabled = ?", current.Id, true).Count(&factors).Error; err != nil {
				common.ApiError(c, err)
				return
			}
			var passkeys int64
			if err := model.DB.Model(&model.PasskeyCredential{}).Where("user_id = ?", current.Id).Count(&passkeys).Error; err != nil {
				common.ApiError(c, err)
				return
			}
			if factors > 0 || (passkeys > 0 && system_setting.GetPasskeySettings().Enabled) {
				common.ApiErrorMsg(c, "请使用已绑定的安全验证方式")
				return
			}
		} else {
			mode = "bind"
			if !middleware.RequireSecurityProof(c, "account.bind.oauth", slug) {
				return
			}
		}
	}
	provider := oauth.GetProvider(slug)
	if slug == "" || provider == nil {
		common.ApiErrorMsg(c, "无效的 OAuth 提供商")
		return
	}
	flowPayload := oauthFlowPayload{UniversalVerifyRequest: UniversalVerifyRequest{
		Scope: c.Query("scope"), ContextHash: c.Query("context_hash"),
	}}
	generic, isCustom := provider.(*oauth.GenericOAuthProvider)
	enablePKCE := isCustom && generic.GetConfig().EnablePKCE
	var challenge string
	if enablePKCE {
		verifier, generatedChallenge, err := common.GeneratePKCEPair()
		if err != nil {
			common.ApiError(c, err)
			return
		}
		flowPayload.CodeVerifier = verifier
		challenge = generatedChallenge
	}
	payload, err := common.Marshal(flowPayload)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	state, err := model.CreateSecurityFlow(model.SecurityFlow{UserID: identity.UserID, Version: identity.Version, SessionID: identity.SessionID, Kind: "oauth", Scope: mode, ContextHash: slug, Payload: string(payload), ExpiresAt: time.Now().Add(5 * time.Minute).Unix()})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var response any = state // Keep the existing response contract for non-PKCE clients.
	if enablePKCE {
		authURL, err := generic.PKCEAuthorizationURL(state, challenge, mode == "verify")
		if err != nil {
			common.ApiError(c, err)
			return
		}
		response = oauthPKCEStart{State: state, AuthorizationURL: authURL}
	}
	if code := c.Query("invitation_code"); code != "" {
		session.Set("invitation_code", code)
	}
	session.Set("oauth_state", state)
	if err := session.Save(); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, response)
}

// HandleOAuth handles OAuth callback for all standard OAuth providers
func HandleOAuth(c *gin.Context) {
	providerName := c.Param("provider")
	provider := oauth.GetProvider(providerName)
	if provider == nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": i18n.T(c, i18n.MsgOAuthUnknownProvider),
		})
		return
	}

	session := sessions.Default(c)

	state := c.Query("state")
	if state == "" || state != session.Get("oauth_state") {
		common.ApiErrorMsg(c, "OAuth 状态无效，请重试")
		return
	}
	flow, err := model.GetSecurityFlow(state, "oauth")
	if err != nil {
		common.ApiError(c, err)
		return
	}
	identity := model.SecurityIdentity{}
	if flow.UserID > 0 {
		identity, err = middleware.CookieSecurityIdentity(c)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		if _, err := model.ReadSecurityIdentity(identity); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	flow, err = model.ConsumeSecurityFlow(state, "oauth", identity, flow.Scope, providerName)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	session.Delete("oauth_state")
	if err := session.Save(); err != nil {
		common.ApiError(c, err)
		return
	}
	var payload oauthFlowPayload
	if _, isCustom := provider.(*oauth.GenericOAuthProvider); isCustom || flow.Scope == "verify" {
		if err := common.UnmarshalJsonStr(flow.Payload, &payload); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	if flow.Scope == "bind" {
		handleOAuthBind(c, provider, payload.CodeVerifier)
		return
	}
	// 3. Check if provider is enabled
	if !provider.IsEnabled() {
		common.ApiErrorI18n(c, i18n.MsgOAuthNotEnabled, providerParams(provider.GetName()))
		return
	}

	// 4. Handle error from provider
	errorCode := c.Query("error")
	if errorCode != "" {
		errorDescription := c.Query("error_description")
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": errorDescription,
		})
		return
	}

	// 5. Exchange code for token
	token, err := exchangeOAuthToken(c, provider, payload.CodeVerifier)
	if err != nil {
		handleOAuthError(c, err)
		return
	}

	// 6. Get user info
	oauthUser, err := provider.GetUserInfo(c.Request.Context(), token)
	if err != nil {
		handleOAuthError(c, err)
		return
	}

	if flow.Scope == "verify" {
		var bound int64
		var bindErr error
		if generic, ok := provider.(*oauth.GenericOAuthProvider); ok {
			bindErr = model.DB.Model(&model.UserOAuthBinding{}).Where("user_id = ? AND provider_id = ? AND provider_user_id = ?", identity.UserID, generic.GetProviderId(), oauthUser.ProviderUserID).Count(&bound).Error
		} else if column := oauthBindingColumn(providerName); column != "" {
			bindErr = model.DB.Model(&model.User{}).Where("id = ? AND "+column+" = ?", identity.UserID, oauthUser.ProviderUserID).Count(&bound).Error
		}
		if bindErr != nil {
			common.ApiError(c, bindErr)
			return
		}
		if bound != 1 {
			common.ApiErrorMsg(c, "请验证当前账户已绑定的登录方式")
			return
		}
		writeSecurityProof(c, identity, payload.Scope, payload.ContextHash)
		return
	}
	// 7. Find or create user
	user, err := findOrCreateOAuthUser(c, provider, oauthUser, session, false)
	if err != nil {
		// 邀请码缺失/无效时暂存已验证的 OAuth 身份，前端补填邀请码后经
		// CompleteOAuthRegistration 免二次授权完成注册
		var invitationErr *OAuthInvitationCodeError
		if errors.As(err, &invitationErr) {
			pending := pendingOAuthRegistration{Provider: providerName, User: oauthUser}
			if saveErr := savePendingOAuthRegistration(session, pending, time.Now().Add(5*time.Minute).Unix()); saveErr != nil {
				common.ApiError(c, saveErr)
				return
			}
		}
		respondOAuthUserError(c, err)
		return
	}

	// 8. Check user status
	if user.Status != common.UserStatusEnabled {
		common.ApiErrorI18n(c, i18n.MsgOAuthUserBanned)
		return
	}

	// 9. Setup login
	setupLogin(user, c)
}

func exchangeOAuthToken(c *gin.Context, provider oauth.Provider, verifier string) (*oauth.OAuthToken, error) {
	ctx, code := c.Request.Context(), c.Query("code")
	if generic, ok := provider.(*oauth.GenericOAuthProvider); ok {
		return generic.ExchangeTokenWithVerifier(ctx, code, verifier)
	}
	return provider.ExchangeToken(ctx, code, c)
}

// handleOAuthBind handles binding OAuth account to existing user
func handleOAuthBind(c *gin.Context, provider oauth.Provider, verifier string) {
	if !provider.IsEnabled() {
		common.ApiErrorI18n(c, i18n.MsgOAuthNotEnabled, providerParams(provider.GetName()))
		return
	}

	// Exchange code for token
	token, err := exchangeOAuthToken(c, provider, verifier)
	if err != nil {
		handleOAuthError(c, err)
		return
	}

	// Get user info
	oauthUser, err := provider.GetUserInfo(c.Request.Context(), token)
	if err != nil {
		handleOAuthError(c, err)
		return
	}

	// Check if this OAuth account is already bound (check both new ID and legacy ID)
	if provider.IsUserIDTaken(oauthUser.ProviderUserID) {
		common.ApiErrorI18n(c, i18n.MsgOAuthAlreadyBound, providerParams(provider.GetName()))
		return
	}
	// Also check legacy ID to prevent duplicate bindings during migration period
	if legacyID, ok := oauthUser.Extra["legacy_id"].(string); ok && legacyID != "" {
		if provider.IsUserIDTaken(legacyID) {
			common.ApiErrorI18n(c, i18n.MsgOAuthAlreadyBound, providerParams(provider.GetName()))
			return
		}
	}

	if err := validateOAuthAccountAgeForNewAssociation(c, provider, oauthUser, time.Now(), true); err != nil {
		respondOAuthUserError(c, err)
		return
	}

	_, err = middleware.CurrentCookieUser(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	identity, err := middleware.CookieSecurityIdentity(c)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var version int64
	if generic, ok := provider.(*oauth.GenericOAuthProvider); ok {
		version, err = model.BindAccountOAuth(identity, generic.GetProviderId(), oauthUser.ProviderUserID)
	} else {
		version, err = model.BindAccountColumn(identity, oauthBindingColumn(c.Param("provider")), oauthUser.ProviderUserID)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err := saveSecurityVersion(c, version); err != nil {
		common.ApiError(c, err)
		return
	}

	common.ApiSuccessI18n(c, i18n.MsgOAuthBindSuccess, gin.H{
		"action": "bind",
	})
}

// findOrCreateOAuthUser finds existing user or creates new user
// registrationOnly 限制补填凭证只能注册新号，不能恢复已注册身份的登录。
func findOrCreateOAuthUser(c *gin.Context, provider oauth.Provider, oauthUser *oauth.OAuthUser, session sessions.Session, registrationOnly bool) (*model.User, error) {
	user := &model.User{}

	// Check if user already exists with new ID
	if provider.IsUserIDTaken(oauthUser.ProviderUserID) {
		if registrationOnly {
			return nil, model.ErrSecurityProof
		}
		err := provider.FillUserByProviderID(user, oauthUser.ProviderUserID)
		if err != nil {
			return nil, err
		}
		// Check if user has been deleted
		if user.Id == 0 {
			return nil, &OAuthUserDeletedError{}
		}
		return user, nil
	}

	// Try to find user with legacy ID (for GitHub migration from login to numeric ID)
	if legacyID, ok := oauthUser.Extra["legacy_id"].(string); ok && legacyID != "" {
		if provider.IsUserIDTaken(legacyID) {
			if registrationOnly {
				return nil, model.ErrSecurityProof
			}
			err := provider.FillUserByProviderID(user, legacyID)
			if err != nil {
				return nil, err
			}
			if user.Id != 0 {
				// Found user with legacy ID, migrate to new ID
				common.SysLog(fmt.Sprintf("[OAuth] Migrating user %d from legacy_id=%s to new_id=%s",
					user.Id, legacyID, oauthUser.ProviderUserID))
				if err := user.UpdateGitHubId(oauthUser.ProviderUserID); err != nil {
					common.SysError(fmt.Sprintf("[OAuth] Failed to migrate user %d: %s", user.Id, err.Error()))
					// Continue with login even if migration fails
				}
				return user, nil
			}
		}
	}

	// User doesn't exist, create new user if registration is enabled
	if !common.RegisterEnabled {
		return nil, &OAuthRegistrationDisabledError{}
	}

	if err := validateOAuthAccountAgeForNewAssociation(c, provider, oauthUser, time.Now(), false); err != nil {
		return nil, err
	}

	// 邀请码验证（OAuth 注册也需要邀请码）
	var invitationCodeRecord *model.InvitationCode
	if common.InvitationCodeEnabled {
		invCode, _ := session.Get("invitation_code").(string)
		if invCode == "" {
			return nil, &OAuthInvitationCodeError{MsgKey: i18n.MsgInvitationCodeRequired}
		}
		var icErr error
		invitationCodeRecord, icErr = model.GetInvitationCodeByCode(invCode)
		if icErr != nil || invitationCodeRecord == nil {
			return nil, &OAuthInvitationCodeError{MsgKey: i18n.MsgInvitationCodeInvalid}
		}
		if invitationCodeRecord.Status != common.InvitationCodeStatusEnabled {
			return nil, &OAuthInvitationCodeError{MsgKey: i18n.MsgInvitationCodeUsed}
		}
	}

	// Set up new user
	user.Username = provider.GetProviderPrefix() + strconv.Itoa(model.GetMaxUserId()+1)

	if oauthUser.Username != "" {
		if exists, err := model.CheckUserExistOrDeleted(oauthUser.Username, ""); err == nil && !exists {
			// 防止索引退化
			if len(oauthUser.Username) <= model.UserNameMaxLength {
				user.Username = oauthUser.Username
			}
		}
	}

	if oauthUser.DisplayName != "" {
		user.DisplayName = oauthUser.DisplayName
	} else if oauthUser.Username != "" {
		user.DisplayName = oauthUser.Username
	} else {
		user.DisplayName = provider.GetName() + " User"
	}
	if oauthUser.Email != "" {
		user.Email = model.NormalizeEmail(oauthUser.Email)
		if err := model.EnsureEmailAvailable(user.Email, 0); err != nil {
			if errors.Is(err, model.ErrEmailAlreadyTaken) {
				return nil, &OAuthEmailAlreadyTakenError{}
			}
			return nil, err
		}
	}
	user.Role = common.RoleCommonUser
	user.Status = common.UserStatusEnabled

	// Handle inviter: 仅支持邀请码生成者
	inviterId := 0
	if common.InvitationCodeEnabled && invitationCodeRecord != nil {
		// 原子占用邀请码，防止并发注册用同一个码同时通过校验
		reserved, reserveErr := model.ReserveInvitationCode(invitationCodeRecord.Code)
		if reserveErr != nil {
			if errors.Is(reserveErr, model.ErrInvitationCodeNotUsable) {
				return nil, &OAuthInvitationCodeError{MsgKey: i18n.MsgInvitationCodeUsed}
			}
			return nil, &OAuthInvitationCodeError{MsgKey: i18n.MsgInvitationCodeInvalid}
		}
		invitationCodeRecord = reserved
		inviterId = invitationCodeRecord.UserId
	}
	// Insert 的 inviterId 参数只负责发放邀请奖励，邀请人字段必须显式落库
	user.InviterId = inviterId

	// Use transaction to ensure user creation and OAuth binding are atomic
	if genericProvider, ok := provider.(*oauth.GenericOAuthProvider); ok {
		// Custom provider: create user and binding in a transaction
		err := model.DB.Transaction(func(tx *gorm.DB) error {
			// Create user
			if err := user.InsertWithTx(tx, inviterId); err != nil {
				return err
			}

			// Create OAuth binding
			binding := &model.UserOAuthBinding{
				UserId:         user.Id,
				ProviderId:     genericProvider.GetProviderId(),
				ProviderUserId: oauthUser.ProviderUserID,
				IsRegistration: true, // 账号由此登录方式注册,用户不可自行解绑
			}
			if err := model.CreateUserOAuthBindingWithTx(tx, binding); err != nil {
				return err
			}

			return nil
		})
		if err != nil {
			model.ReleaseInvitationCode(invitationCodeRecord)
			return nil, err
		}

		// Perform post-transaction tasks (logs, sidebar config, inviter rewards)
		user.FinalizeOAuthUserCreation(model.ClientLogSource(c), inviterId)
		// 将邀请码归属到新用户并发放奖励
		if common.InvitationCodeEnabled && invitationCodeRecord != nil {
			_ = model.FinalizeInvitationCodeUsage(invitationCodeRecord, user.Id)
		}
	} else {
		// Built-in provider: create user and update provider ID in a transaction
		err := model.DB.Transaction(func(tx *gorm.DB) error {
			// Create user
			if err := user.InsertWithTx(tx, inviterId); err != nil {
				return err
			}

			// Set the provider user ID on the user model and update
			provider.SetProviderUserID(user, oauthUser.ProviderUserID)
			if err := tx.Model(user).Updates(map[string]interface{}{
				"github_id":    user.GitHubId,
				"discord_id":   user.DiscordId,
				"oidc_id":      user.OidcId,
				"linux_do_id":  user.LinuxDOId,
				"steam_openid": user.SteamOpenId,
				"wechat_id":    user.WeChatId,
				"telegram_id":  user.TelegramId,
			}).Error; err != nil {
				return err
			}

			return nil
		})
		if err != nil {
			model.ReleaseInvitationCode(invitationCodeRecord)
			return nil, err
		}

		// Perform post-transaction tasks
		user.FinalizeOAuthUserCreation(model.ClientLogSource(c), inviterId)
		// 将邀请码归属到新用户并发放奖励
		if common.InvitationCodeEnabled && invitationCodeRecord != nil {
			_ = model.FinalizeInvitationCodeUsage(invitationCodeRecord, user.Id)
		}
	}

	// 只有走到这里才是真正建了新号；上面命中已有身份的分支是登录，不记注册日志
	registerInfo := map[string]interface{}{
		"register_method": strings.TrimSuffix(provider.GetProviderPrefix(), "_"),
	}
	if common.InvitationCodeEnabled && invitationCodeRecord != nil {
		registerInfo["invitation_code"] = invitationCodeRecord.Code
	}
	model.RecordAuditLog(model.ClientLogSource(c), user.Id, user.Username, model.LogTypeRegister,
		fmt.Sprintf("用户注册（%s）", provider.GetName()), registerInfo)

	return user, nil
}

// Error types for OAuth
type OAuthUserDeletedError struct{}

func (e *OAuthUserDeletedError) Error() string {
	return "user has been deleted"
}

type OAuthRegistrationDisabledError struct{}

func (e *OAuthRegistrationDisabledError) Error() string {
	return "registration is disabled"
}

type OAuthEmailAlreadyTakenError struct{}

func (e *OAuthEmailAlreadyTakenError) Error() string {
	return "email is already in use"
}

type OAuthAccountAgeTooLowError struct{}

func (e *OAuthAccountAgeTooLowError) Error() string {
	return "oauth account age too low"
}

func validateOAuthAccountAgeForNewAssociation(c *gin.Context, provider oauth.Provider, oauthUser *oauth.OAuthUser, now time.Time, isBind bool) error {
	if _, ok := provider.(*oauth.GitHubProvider); !ok {
		return nil
	}
	minAgeSeconds := operation_setting.GetRiskControlSetting().ResolvedGitHubMinAccountAgeSeconds()
	if minAgeSeconds <= 0 {
		return nil
	}
	ip := ""
	if c != nil {
		ip = c.ClientIP()
	}
	if oauthUser == nil || oauthUser.AccountCreatedAt == nil {
		service.RecordGitHubAgeGateAlert(ip, "", "", 0, minAgeSeconds, isBind)
		return &OAuthAccountAgeTooLowError{}
	}
	ageSeconds := now.Unix() - oauthUser.AccountCreatedAt.Unix()
	if ageSeconds <= minAgeSeconds {
		service.RecordGitHubAgeGateAlert(ip, oauthUser.Username, oauthUser.ProviderUserID, max(0, ageSeconds), minAgeSeconds, isBind)
		return &OAuthAccountAgeTooLowError{}
	}
	return nil
}

// OAuthInvitationCodeError 表示注册被邀请码问题（缺失/无效/已使用）阻断。
// 响应会附带 reason=invitation_code_required，前端据此引导补填邀请码而不是终止流程。
type OAuthInvitationCodeError struct {
	MsgKey string
}

func (e *OAuthInvitationCodeError) Error() string {
	return e.MsgKey
}

// 前端识别的失败原因标记：账号未注册且需要补填邀请码
const oauthReasonInvitationCodeRequired = "invitation_code_required"

const (
	sessionKeyPendingOAuthRegistration = "pending_oauth_registration"
	pendingOAuthRegistrationKind       = "oauth_registration"
)

type pendingOAuthRegistration struct {
	Provider string           `json:"provider,omitempty"`
	User     *oauth.OAuthUser `json:"user,omitempty"`
	WeChatID string           `json:"wechat_id,omitempty"`
}

// 待注册身份保存在服务端，Cookie 只持有短时一次性令牌。
func savePendingOAuthRegistration(session sessions.Session, pending pendingOAuthRegistration, expiresAt int64) error {
	payload, err := common.Marshal(pending)
	if err != nil {
		return err
	}
	token, err := model.CreateSecurityFlow(model.SecurityFlow{
		Kind: pendingOAuthRegistrationKind, Payload: string(payload), ExpiresAt: expiresAt,
	})
	if err != nil {
		return err
	}
	session.Set(sessionKeyPendingOAuthRegistration, token)
	return session.Save()
}

// respondOAuthUserError 统一输出第三方注册/登录失败响应（findOrCreateOAuthUser、
// registerWeChatUser 共用）。邀请码类失败附带 reason，供前端进入补填邀请码流程。
func respondOAuthUserError(c *gin.Context, err error) {
	if errors.Is(err, model.ErrEmailAlreadyTaken) {
		common.ApiErrorI18n(c, i18n.MsgUserEmailAlreadyTaken)
		return
	}
	switch e := err.(type) {
	case *OAuthUserDeletedError:
		common.ApiErrorI18n(c, i18n.MsgOAuthUserDeleted)
	case *OAuthRegistrationDisabledError:
		common.ApiErrorI18n(c, i18n.MsgUserRegisterDisabled)
	case *OAuthEmailAlreadyTakenError:
		common.ApiErrorI18n(c, i18n.MsgUserEmailAlreadyTaken)
	case *OAuthAccountAgeTooLowError:
		common.ApiErrorI18n(c, i18n.MsgOAuthGitHubAccountAgeLow)
	case *OAuthInvitationCodeError:
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": i18n.T(c, e.MsgKey),
			"data":    gin.H{"reason": oauthReasonInvitationCodeRequired},
		})
	default:
		common.ApiError(c, err)
	}
}

// CompleteOAuthRegistration 用邀请码完成此前因邀请码问题中断的第三方注册。
// 服务端凭证在注册前原子核销，旧 Cookie 无法重放注册或恢复登录。
func CompleteOAuthRegistration(c *gin.Context) {
	var req struct {
		InvitationCode string `json:"invitation_code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	req.InvitationCode = strings.TrimSpace(req.InvitationCode)
	if req.InvitationCode == "" {
		common.ApiErrorI18n(c, i18n.MsgInvitationCodeRequired)
		return
	}
	session := sessions.Default(c)
	// 已登录会话不允许消费残留的暂存身份建新号
	if session.Get("username") != nil {
		common.ApiErrorI18n(c, i18n.MsgOAuthPendingNotFound)
		return
	}

	token, _ := session.Get(sessionKeyPendingOAuthRegistration).(string)
	flow, err := model.GetSecurityFlow(token, pendingOAuthRegistrationKind)
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgOAuthPendingNotFound)
		return
	}
	var pending pendingOAuthRegistration
	if err := common.UnmarshalJsonStr(flow.Payload, &pending); err != nil {
		common.ApiErrorI18n(c, i18n.MsgOAuthPendingNotFound)
		return
	}
	var provider oauth.Provider
	if pending.WeChatID != "" {
		if !common.WeChatAuthEnabled {
			common.ApiErrorI18n(c, i18n.MsgOAuthNotEnabled, providerParams("WeChat"))
			return
		}
	} else {
		if pending.User == nil || pending.User.ProviderUserID == "" {
			common.ApiErrorI18n(c, i18n.MsgOAuthPendingNotFound)
			return
		}
		provider = oauth.GetProvider(pending.Provider)
		if provider == nil {
			common.ApiErrorI18n(c, i18n.MsgOAuthUnknownProvider)
			return
		}
		if !provider.IsEnabled() {
			common.ApiErrorI18n(c, i18n.MsgOAuthNotEnabled, providerParams(provider.GetName()))
			return
		}
	}
	if _, err := model.ConsumeSecurityFlow(token, pendingOAuthRegistrationKind, model.SecurityIdentity{}, "", ""); err != nil {
		common.ApiErrorI18n(c, i18n.MsgOAuthPendingNotFound)
		return
	}
	session.Set("invitation_code", req.InvitationCode)
	var user *model.User
	if pending.WeChatID != "" {
		user, err = registerWeChatUser(c, pending.WeChatID, req.InvitationCode)
	} else {
		user, err = findOrCreateOAuthUser(c, provider, pending.User, session, true)
	}
	if err != nil {
		// 仅邀请码失败允许换码重试；签发新令牌且保留原到期时间，不恢复旧证明。
		var invitationErr *OAuthInvitationCodeError
		if errors.As(err, &invitationErr) {
			if saveErr := savePendingOAuthRegistration(session, pending, flow.ExpiresAt); saveErr != nil {
				common.ApiError(c, saveErr)
				return
			}
		}
		respondOAuthUserError(c, err)
		return
	}
	if user.Status != common.UserStatusEnabled {
		common.ApiErrorI18n(c, i18n.MsgOAuthUserBanned)
		return
	}
	session.Delete(sessionKeyPendingOAuthRegistration)
	session.Delete("invitation_code")
	setupLogin(user, c)
}

// handleOAuthError handles OAuth errors and returns translated message
func handleOAuthError(c *gin.Context, err error) {
	switch e := err.(type) {
	case *oauth.OAuthError:
		if e.Params != nil {
			common.ApiErrorI18n(c, e.MsgKey, e.Params)
		} else {
			common.ApiErrorI18n(c, e.MsgKey)
		}
	case *oauth.AccessDeniedError:
		common.ApiErrorMsg(c, e.Message)
	case *oauth.TrustLevelError:
		common.ApiErrorI18n(c, i18n.MsgOAuthTrustLevelLow)
	default:
		common.ApiError(c, err)
	}
}
