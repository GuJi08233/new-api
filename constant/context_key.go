package constant

type ContextKey string

const (
	ContextKeyTokenCountMeta  ContextKey = "token_count_meta"
	ContextKeyPromptTokens    ContextKey = "prompt_tokens"
	ContextKeyEstimatedTokens ContextKey = "estimated_tokens"
	// ContextKeyEstimatedDocs records the top-level document/input count for
	// rerank and embedding requests so channel routes can split batch sizes.
	ContextKeyEstimatedDocs ContextKey = "estimated_docs"
	// ContextKeyChannelRouteNeedsReroute marks a provisional route selected
	// before every tier metric was available.
	ContextKeyChannelRouteNeedsReroute ContextKey = "channel_route_needs_reroute"

	ContextKeyOriginalModel    ContextKey = "original_model"
	ContextKeyRequestStartTime ContextKey = "request_start_time"
	// ContextKeyResponseModelName is the model ID observed in the raw upstream
	// response, before format conversion or response model rewriting.
	ContextKeyResponseModelName ContextKey = "response_model_name"
	// ContextKeyModelRewrite records the model redirect that actually took effect
	// for the selected channel, so response bodies and user-facing error messages
	// can be mapped back to the model name the client asked for.
	ContextKeyModelRewrite ContextKey = "model_rewrite"
	// ContextKeyRiskBlocked marks a request rejected by risk control itself, so the
	// error-rate guard does not count its own rejections and extend the ban forever.
	ContextKeyRiskBlocked ContextKey = "risk_blocked"
	// ContextKeyOriginTasks carries the public tasks a task plugin request depends on.
	ContextKeyOriginTasks ContextKey = "origin_tasks"
	// ContextKeyChannelConstraints carries channel pins and filters for selection.
	ContextKeyChannelConstraints ContextKey = "channel_constraints"

	/* token related keys */
	ContextKeyTokenUnlimited         ContextKey = "token_unlimited_quota"
	ContextKeyTokenKey               ContextKey = "token_key"
	ContextKeyTokenId                ContextKey = "token_id"
	ContextKeyTokenGroup             ContextKey = "token_group"
	ContextKeyTokenSpecificChannelId ContextKey = "specific_channel_id"
	ContextKeyTokenModelLimitEnabled ContextKey = "token_model_limit_enabled"
	ContextKeyTokenModelLimit        ContextKey = "token_model_limit"
	ContextKeyTokenCrossGroupRetry   ContextKey = "token_cross_group_retry"

	// ContextKeyModelRateLimitAdmission follows one request across channel selections.
	ContextKeyModelRateLimitAdmission ContextKey = "model_rate_limit_admission"
	// ContextKeyModelRateLimitTokenTarget carries the resolved rate-limit subject
	// and window duration for recording post-request TPM usage.
	ContextKeyModelRateLimitTokenTarget ContextKey = "model_rate_limit_token_target"
	// ContextKeyChannelTokenSettler carries the active channel attempt's token
	// settlement callback so post-request billing replaces the estimated reservation
	// with actual token usage in the admission-time period window.
	ContextKeyChannelTokenSettler ContextKey = "channel_token_settler"

	/* channel related keys */
	ContextKeyChannelId                ContextKey = "channel_id"
	ContextKeyChannelName              ContextKey = "channel_name"
	ContextKeyChannelCreateTime        ContextKey = "channel_create_time"
	ContextKeyChannelBaseUrl           ContextKey = "base_url"
	ContextKeyChannelType              ContextKey = "channel_type"
	ContextKeyChannelSetting           ContextKey = "channel_setting"
	ContextKeyChannelOtherSetting      ContextKey = "channel_other_setting"
	ContextKeyChannelParamOverride     ContextKey = "param_override"
	ContextKeyChannelHeaderOverride    ContextKey = "header_override"
	ContextKeyChannelOrganization      ContextKey = "channel_organization"
	ContextKeyChannelAutoBan           ContextKey = "auto_ban"
	ContextKeyChannelModelMapping      ContextKey = "model_mapping"
	ContextKeyChannelStatusCodeMapping ContextKey = "status_code_mapping"
	ContextKeyChannelIsMultiKey        ContextKey = "channel_is_multi_key"
	ContextKeyChannelMultiKeyIndex     ContextKey = "channel_multi_key_index"
	ContextKeyChannelKey               ContextKey = "channel_key"

	ContextKeyAutoGroup           ContextKey = "auto_group"
	ContextKeyAutoGroupIndex      ContextKey = "auto_group_index"
	ContextKeyAutoGroupRetryIndex ContextKey = "auto_group_retry_index"

	/* user related keys */
	ContextKeyUserId      ContextKey = "id"
	ContextKeyUserSetting ContextKey = "user_setting"
	ContextKeyUserQuota   ContextKey = "user_quota"
	ContextKeyUserStatus  ContextKey = "user_status"
	ContextKeyUserEmail   ContextKey = "user_email"
	ContextKeyUserGroup   ContextKey = "user_group"
	ContextKeyUsingGroup  ContextKey = "group"
	ContextKeyUserName    ContextKey = "username"

	ContextKeyLocalCountTokens ContextKey = "local_count_tokens"

	ContextKeySystemPromptOverride ContextKey = "system_prompt_override"

	// ContextKeyFileSourcesToCleanup stores file sources that need cleanup when request ends
	ContextKeyFileSourcesToCleanup ContextKey = "file_sources_to_cleanup"

	// ContextKeyAdminRejectReason stores an admin-only reject/block reason extracted from upstream responses.
	// It is not returned to end users, but can be persisted into consume/error logs for debugging.
	ContextKeyAdminRejectReason ContextKey = "admin_reject_reason"

	// ContextKeyLanguage stores the user's language preference for i18n
	ContextKeyLanguage ContextKey = "language"
	ContextKeyIsStream ContextKey = "is_stream"

	// ContextKeyAuditLogged marks that the current request has already recorded
	// a manage/operation audit log inside the handler. When set, the admin-audit
	// fallback in authHelper (finishAdminAudit) skips its record to avoid
	// duplicate entries.
	ContextKeyAuditLogged ContextKey = "audit_logged"

	// ContextKeyConsumeLog carries the settled consume log parameters so
	// request-plugin report hooks can read usage and cost even when consume
	// log persistence is disabled.
	ContextKeyConsumeLog ContextKey = "consume_log"
)
