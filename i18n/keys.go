package i18n

// Message keys for i18n translations
// Use these constants instead of hardcoded strings

// Common error messages
const (
	MsgInvalidParams     = "common.invalid_params"
	MsgDatabaseError     = "common.database_error"
	MsgRetryLater        = "common.retry_later"
	MsgGenerateFailed    = "common.generate_failed"
	MsgNotFound          = "common.not_found"
	MsgUnauthorized      = "common.unauthorized"
	MsgForbidden         = "common.forbidden"
	MsgInvalidId         = "common.invalid_id"
	MsgIdEmpty           = "common.id_empty"
	MsgFeatureDisabled   = "common.feature_disabled"
	MsgOperationSuccess  = "common.operation_success"
	MsgOperationFailed   = "common.operation_failed"
	MsgUpdateSuccess     = "common.update_success"
	MsgUpdateFailed      = "common.update_failed"
	MsgCreateSuccess     = "common.create_success"
	MsgCreateFailed      = "common.create_failed"
	MsgDeleteSuccess     = "common.delete_success"
	MsgDeleteFailed      = "common.delete_failed"
	MsgAlreadyExists     = "common.already_exists"
	MsgNameCannotBeEmpty = "common.name_cannot_be_empty"
	MsgBatchTooMany      = "common.batch_too_many"
)

// Auth middleware messages
const (
	MsgAuthNotLoggedIn           = "auth.not_logged_in"
	MsgAuthAccessTokenInvalid    = "auth.access_token_invalid"
	MsgAuthUserInfoInvalid       = "auth.user_info_invalid"
	MsgAuthUserIdNotProvided     = "auth.user_id_not_provided"
	MsgAuthUserIdFormatError     = "auth.user_id_format_error"
	MsgAuthUserIdMismatch        = "auth.user_id_mismatch"
	MsgAuthUserBanned            = "auth.user_banned"
	MsgAuthInsufficientPrivilege = "auth.insufficient_privilege"
)

// Token related messages
const (
	MsgTokenNameTooLong          = "token.name_too_long"
	MsgTokenQuotaNegative        = "token.quota_negative"
	MsgTokenQuotaExceedMax       = "token.quota_exceed_max"
	MsgTokenGenerateFailed       = "token.generate_failed"
	MsgTokenGetInfoFailed        = "token.get_info_failed"
	MsgTokenExpiredCannotEnable  = "token.expired_cannot_enable"
	MsgTokenExhaustedCannotEable = "token.exhausted_cannot_enable"
	MsgTokenInvalid              = "token.invalid"
	MsgTokenNotProvided          = "token.not_provided"
	MsgTokenExpired              = "token.expired"
	MsgTokenExhausted            = "token.exhausted"
	MsgTokenStatusUnavailable    = "token.status_unavailable"
	MsgTokenDbError              = "token.db_error"
)

// Redemption related messages
const (
	MsgRedemptionNameLength        = "redemption.name_length"
	MsgRedemptionCountPositive     = "redemption.count_positive"
	MsgRedemptionCountMax          = "redemption.count_max"
	MsgRedemptionCreateFailed      = "redemption.create_failed"
	MsgRedemptionInvalid           = "redemption.invalid"
	MsgRedemptionUsed              = "redemption.used"
	MsgRedemptionExpired           = "redemption.expired"
	MsgRedemptionFailed            = "redemption.failed"
	MsgRedemptionNotProvided       = "redemption.not_provided"
	MsgRedemptionExpireTimeInvalid = "redemption.expire_time_invalid"
	MsgCodeMaxUsesInvalid          = "code.max_uses_invalid"
	MsgCodeMaxUsesBelowUsed        = "code.max_uses_below_used"
)

// User related messages
const (
	MsgUserPasswordLoginDisabled     = "user.password_login_disabled"
	MsgUserRegisterDisabled          = "user.register_disabled"
	MsgUserPasswordRegisterDisabled  = "user.password_register_disabled"
	MsgUserUsernameOrPasswordEmpty   = "user.username_or_password_empty"
	MsgUserUsernameOrPasswordError   = "user.username_or_password_error"
	MsgUserEmailOrPasswordEmpty      = "user.email_or_password_empty"
	MsgUserExists                    = "user.exists"
	MsgUserNotExists                 = "user.not_exists"
	MsgUserDisabled                  = "user.disabled"
	MsgUserSessionSaveFailed         = "user.session_save_failed"
	MsgUserRequire2FA                = "user.require_2fa"
	MsgUserEmailVerificationRequired = "user.email_verification_required"
	MsgUserVerificationCodeError     = "user.verification_code_error"
	MsgUserEmailAlreadyTaken         = "user.email_already_taken"
	MsgUserPasswordUnset             = "user.password_unset"
	MsgUserPasswordResetLinkInvalid  = "user.password_reset_link_invalid"
	MsgUserInputInvalid              = "user.input_invalid"
	MsgUserNoPermissionSameLevel     = "user.no_permission_same_level"
	MsgUserNoPermissionHigherLevel   = "user.no_permission_higher_level"
	MsgUserCannotCreateHigherLevel   = "user.cannot_create_higher_level"
	MsgUserCannotDeleteRootUser      = "user.cannot_delete_root_user"
	MsgUserCannotDisableRootUser     = "user.cannot_disable_root_user"
	MsgUserCannotDemoteRootUser      = "user.cannot_demote_root_user"
	MsgUserAlreadyAdmin              = "user.already_admin"
	MsgUserAlreadyCommon             = "user.already_common"
	MsgUserAdminCannotPromote        = "user.admin_cannot_promote"
	MsgUserRoleChanged               = "user.role_changed"
	MsgUserOriginalPasswordError     = "user.original_password_error"
	MsgUserTopUpProcessing           = "user.topup_processing"
	MsgUserRegisterFailed            = "user.register_failed"
	MsgUserDefaultTokenFailed        = "user.default_token_failed"
	MsgUserEmailEmpty                = "user.email_empty"
	MsgUserGitHubIdEmpty             = "user.github_id_empty"
	MsgUserDiscordIdEmpty            = "user.discord_id_empty"
	MsgUserOidcIdEmpty               = "user.oidc_id_empty"
	MsgUserWeChatIdEmpty             = "user.wechat_id_empty"
	MsgUserTelegramIdEmpty           = "user.telegram_id_empty"
	MsgUserTelegramNotBound          = "user.telegram_not_bound"
	MsgUserLinuxDOIdEmpty            = "user.linux_do_id_empty"
	MsgUserQuotaChangeZero           = "user.quota_change_zero"
)

// Invitation code related messages
const (
	MsgInvitationCodeRequired          = "invitation_code.required"
	MsgInvitationCodeInvalid           = "invitation_code.invalid"
	MsgInvitationCodeUsed              = "invitation_code.used"
	MsgInvitationCodeDisabled          = "invitation_code.disabled"
	MsgInvitationCodeQuotaInsufficient = "invitation_code.quota_insufficient"
	MsgInvitationCodeCreateFailed      = "invitation_code.create_failed"
	MsgInvitationCodeCountPositive     = "invitation_code.count_positive"
	MsgInvitationCodeCountMax          = "invitation_code.count_max"
)

// Quota related messages
const (
	MsgQuotaNegative        = "quota.negative"
	MsgQuotaExceedMax       = "quota.exceed_max"
	MsgQuotaInsufficient    = "quota.insufficient"
	MsgQuotaWarningInvalid  = "quota.warning_invalid"
	MsgQuotaThresholdGtZero = "quota.threshold_gt_zero"
)

// Subscription related messages
const (
	MsgSubscriptionNotEnabled       = "subscription.not_enabled"
	MsgSubscriptionTitleEmpty       = "subscription.title_empty"
	MsgSubscriptionPriceNegative    = "subscription.price_negative"
	MsgSubscriptionPriceMax         = "subscription.price_max"
	MsgSubscriptionPurchaseLimitNeg = "subscription.purchase_limit_negative"
	MsgSubscriptionQuotaNegative    = "subscription.quota_negative"
	MsgSubscriptionGroupNotExists   = "subscription.group_not_exists"
	MsgSubscriptionResetCycleGtZero = "subscription.reset_cycle_gt_zero"
	MsgSubscriptionPurchaseMax      = "subscription.purchase_max"
	MsgSubscriptionInvalidId        = "subscription.invalid_id"
	MsgSubscriptionInvalidUserId    = "subscription.invalid_user_id"
)

// Payment related messages
const (
	MsgPaymentNotConfigured    = "payment.not_configured"
	MsgPaymentMethodNotExists  = "payment.method_not_exists"
	MsgPaymentCallbackError    = "payment.callback_error"
	MsgPaymentCreateFailed     = "payment.create_failed"
	MsgPaymentStartFailed      = "payment.start_failed"
	MsgPaymentAmountTooLow     = "payment.amount_too_low"
	MsgPaymentStripeNotConfig  = "payment.stripe_not_configured"
	MsgPaymentWebhookNotConfig = "payment.webhook_not_configured"
	MsgPaymentPriceIdNotConfig = "payment.price_id_not_configured"
	MsgPaymentCreemNotConfig   = "payment.creem_not_configured"
)

// Topup related messages
const (
	MsgTopupNotProvided    = "topup.not_provided"
	MsgTopupOrderNotExists = "topup.order_not_exists"
	MsgTopupOrderStatus    = "topup.order_status"
	MsgTopupFailed         = "topup.failed"
	MsgTopupInvalidQuota   = "topup.invalid_quota"
)

// Channel related messages
const (
	MsgChannelNotExists          = "channel.not_exists"
	MsgChannelIdFormatError      = "channel.id_format_error"
	MsgChannelNoAvailableKey     = "channel.no_available_key"
	MsgChannelGetListFailed      = "channel.get_list_failed"
	MsgChannelGetTagsFailed      = "channel.get_tags_failed"
	MsgChannelGetKeyFailed       = "channel.get_key_failed"
	MsgChannelGetOllamaFailed    = "channel.get_ollama_failed"
	MsgChannelQueryFailed        = "channel.query_failed"
	MsgChannelNoValidUpstream    = "channel.no_valid_upstream"
	MsgChannelUpstreamSaturated  = "channel.upstream_saturated"
	MsgChannelGetAvailableFailed = "channel.get_available_failed"
)

// Model related messages
const (
	MsgModelNameEmpty     = "model.name_empty"
	MsgModelNameExists    = "model.name_exists"
	MsgModelIdMissing     = "model.id_missing"
	MsgModelGetListFailed = "model.get_list_failed"
	MsgModelGetFailed     = "model.get_failed"
	MsgModelResetSuccess  = "model.reset_success"
)

// Vendor related messages
const (
	MsgVendorNameEmpty  = "vendor.name_empty"
	MsgVendorNameExists = "vendor.name_exists"
	MsgVendorIdMissing  = "vendor.id_missing"
)

// Group related messages
const (
	MsgGroupNameTypeEmpty = "group.name_type_empty"
	MsgGroupNameExists    = "group.name_exists"
	MsgGroupIdMissing     = "group.id_missing"
)

// Checkin related messages
const (
	MsgCheckinDisabled     = "checkin.disabled"
	MsgCheckinAlreadyToday = "checkin.already_today"
	MsgCheckinFailed       = "checkin.failed"
	MsgCheckinQuotaFailed  = "checkin.quota_failed"
)

// Game center related messages
const (
	MsgGameCenterDisabled            = "game.disabled"
	MsgGameCoinAmountInvalid            = "game.amount_invalid"
	MsgGameCoinInsufficient             = "game.insufficient"
	MsgGameCoinQuotaInsufficient        = "game.quota_insufficient"
	MsgGameCoinDepositDisabled          = "game.deposit_disabled"
	MsgGameCoinConvertDisabled          = "game.convert_disabled"
	MsgGameCoinLockedWager              = "game.locked_wager"
	MsgGameCoinWithdrawableInsufficient = "game.withdrawable_insufficient"
	MsgGameCoinConvertFailed            = "game.convert_failed"
	MsgGameCoinConvertDailyLimit        = "game.convert_daily_limit"
	MsgGameWithdrawDisabled          = "game.withdraw_disabled"
	MsgGameWithdrawUnavailable       = "game.withdraw_unavailable"
	MsgGameWithdrawBelowMin          = "game.withdraw_below_min"
	MsgGameWithdrawAboveMax          = "game.withdraw_above_max"
	MsgGameWithdrawDailyLimit        = "game.withdraw_daily_limit"
	MsgGameWithdrawAddressInvalid    = "game.withdraw_address_invalid"
	MsgGameWithdrawFailed            = "game.withdraw_failed"
	MsgGameWithdrawInteger           = "game.withdraw_integer"
	MsgGameWithdrawAddressRequired   = "game.withdraw_address_required"
	MsgGameWithdrawAddressLocked     = "game.withdraw_address_locked"
	MsgGameWithdrawAddressChanged    = "game.withdraw_address_changed"
	MsgGameWithdrawAddressBindFailed = "game.withdraw_address_bind_failed"
	MsgGameAdjustFailed              = "game.adjust_failed"
	MsgGamePlayDisabled              = "game.play_disabled"
	MsgGameStartFailed               = "game.start_failed"
	MsgGameSessionNotFound           = "game.session_not_found"
	MsgGameSessionExpired            = "game.session_expired"
	MsgGameReplayInvalid             = "game.replay_invalid"
	MsgGameFinishFailed              = "game.finish_failed"
	MsgGameTurnstileRequired         = "game.turnstile_required"
	MsgGameTurnstileFailed           = "game.turnstile_failed"
	MsgGameBetInvalid                = "game.bet_invalid"
	MsgGameBetStepInvalid            = "game.bet_step_invalid"
	MsgGamePlayFailed                = "game.play_failed"
	MsgGameFreePlayUsed              = "game.free_play_used"
	MsgGameIpFreePlayUsed            = "game.ip_free_play_used"
	MsgGameRoundOpen                 = "game.round_open"
	MsgGameRoundNotFound             = "game.round_not_found"
	MsgGameRoundChanged              = "game.round_changed"
	MsgGameMoveInvalid               = "game.move_invalid"
	MsgWordleInvalid                    = "games.wordle.invalid"
	MsgWordleGreen                      = "games.wordle.greenRequired"
	MsgWordlePresent                    = "games.wordle.lettersRequired"
	MsgSpellingBeeTooShort              = "games.spellingbee.tooShort"
	MsgSpellingBeeMissingCenter         = "games.spellingbee.missingCenter"
	MsgSpellingBeeInvalidLetter         = "games.spellingbee.invalidLetter"
	MsgSpellingBeeDuplicate             = "games.spellingbee.duplicate"
	MsgSpellingBeeNotInWordList         = "games.spellingbee.notInWordList"
	MsgSpellingBeeGameOver              = "games.spellingbee.gameOver"
	MsgGameDungeonLocked             = "game.dungeon_locked"
	MsgGameDungeonCrystals           = "game.dungeon_crystals"
	MsgGameDungeonMaxed              = "game.dungeon_maxed"
	MsgGameDungeonOutdated           = "game.dungeon_outdated"
	MsgGameSectResources             = "game.sect_resources"
	MsgGameOutpostLevelChanged       = "game.outpost_level_changed"
	MsgGameSectUnavailable           = "game.sect_unavailable"
	MsgGameWendaoNewerSave           = "game.wendao_newer_save"
	MsgGameWendaoRequestReused       = "game.wendao_request_reused"
	MsgGameRequestReused             = "game.request_reused"
	MsgGameWendaoTideChanged         = "game.wendao_tide_changed"
	MsgGameWendaoElixirFull          = "game.wendao_elixir_full"
	MsgGameWendaoStaleState          = "game.wendao_stale_state"
	MsgGameWendaoBattleMoved         = "game.wendao_battle_moved"
	MsgGameWendaoBoardChanged        = "game.wendao_board_changed"
	MsgGameWendaoDuelVersion         = "game.wendao_duel_version"
	MsgGameShopDisabled              = "game.shop_disabled"
	MsgGameShopNoItem                = "game.shop_no_item"
	MsgGameShopItemLimit             = "game.shop_item_limit"
	MsgGameAllianceJoined            = "game.alliance_joined"
	MsgGameAllianceNotMember         = "game.alliance_not_member"
	MsgGameAllianceNotLeader         = "game.alliance_not_leader"
	MsgGameAllianceFull              = "game.alliance_full"
	MsgGameAllianceName              = "game.alliance_name"
	MsgGameAllianceFunds             = "game.alliance_funds"
	MsgGameAllianceAttacked          = "game.alliance_attacked"
	MsgGameAllianceNothing           = "game.alliance_nothing"
	MsgGameMarketTooMany             = "game.market_too_many"
	MsgGameMarketGone                = "game.market_gone"
	MsgGameMarketOwn                 = "game.market_own"
	MsgGameMarketHall                = "game.market_hall"
	MsgGameRoomNotFound              = "game.room_not_found"
	MsgGameRoomActive                = "game.room_active"
	MsgGameRoomChanged               = "game.room_changed"
	MsgGameRoomStarted               = "game.room_started"
	MsgGameRoomSelf                  = "game.room_self"
	MsgGameRoomSameIp                = "game.room_same_ip"
	MsgGameRoomPassword              = "game.room_password"
	MsgGameJackpotSameIp             = "game.jackpot_same_ip"
	MsgGameRoomStakeInvalid          = "game.room_stake_invalid"
	MsgGameRoomNotPlayer             = "game.room_not_player"
	MsgGameRoomNotYourTurn           = "game.room_not_your_turn"
	MsgGameRoomNotHost               = "game.room_not_host"
	MsgGameRoomResignTeam            = "game.room_resign_team"
	MsgGameRoomAutoUnsupported       = "game.room_auto_unsupported"
	MsgGameUndoUnsupported           = "game.undo_unsupported"
	MsgGameUndoUnavailable           = "game.undo_unavailable"
	MsgGameUndoPending               = "game.undo_pending"
	MsgGameUndoNoRequest             = "game.undo_no_request"
	MsgGameUndoDeclined              = "game.undo_declined"
	MsgGameDrawUnsupported           = "game.draw_unsupported"
	MsgGameDrawUnavailable           = "game.draw_unavailable"
	MsgGameDrawPending               = "game.draw_pending"
	MsgGameDrawNoRequest             = "game.draw_no_request"
	MsgGameHintUnsupported           = "game.hint_unsupported"
	MsgGameHintUnavailable           = "game.hint_unavailable"
	MsgGameAiDisabled                = "game.ai_disabled"
	MsgGameAiLevelInvalid            = "game.ai_level_invalid"
	MsgGameJackpotClosed             = "game.jackpot_closed"
	MsgGameJackpotLimit              = "game.jackpot_limit"
)

// Passkey related messages
const (
	MsgPasskeyCreateFailed  = "passkey.create_failed"
	MsgPasskeyLoginAbnormal = "passkey.login_abnormal"
	MsgPasskeyUpdateFailed  = "passkey.update_failed"
	MsgPasskeyInvalidUserId = "passkey.invalid_user_id"
	MsgPasskeyVerifyFailed  = "passkey.verify_failed"
)

// 2FA related messages
const (
	MsgTwoFANotEnabled    = "twofa.not_enabled"
	MsgTwoFAUserIdEmpty   = "twofa.user_id_empty"
	MsgTwoFAAlreadyExists = "twofa.already_exists"
	MsgTwoFARecordIdEmpty = "twofa.record_id_empty"
	MsgTwoFACodeInvalid   = "twofa.code_invalid"
)

// Rate limit related messages
const (
	MsgRateLimitReached      = "rate_limit.reached"
	MsgRateLimitTotalReached = "rate_limit.total_reached"
)

// Setting related messages
const (
	MsgSettingInvalidType      = "setting.invalid_type"
	MsgSettingWebhookEmpty     = "setting.webhook_empty"
	MsgSettingWebhookInvalid   = "setting.webhook_invalid"
	MsgSettingEmailInvalid     = "setting.email_invalid"
	MsgSettingBarkUrlEmpty     = "setting.bark_url_empty"
	MsgSettingBarkUrlInvalid   = "setting.bark_url_invalid"
	MsgSettingGotifyUrlEmpty   = "setting.gotify_url_empty"
	MsgSettingGotifyTokenEmpty = "setting.gotify_token_empty"
	MsgSettingGotifyUrlInvalid = "setting.gotify_url_invalid"
	MsgSettingUrlMustHttp      = "setting.url_must_http"
	MsgSettingSaved            = "setting.saved"
)

// Deployment related messages (io.net)
const (
	MsgDeploymentNotEnabled     = "deployment.not_enabled"
	MsgDeploymentIdRequired     = "deployment.id_required"
	MsgDeploymentContainerIdReq = "deployment.container_id_required"
	MsgDeploymentNameEmpty      = "deployment.name_empty"
	MsgDeploymentNameTaken      = "deployment.name_taken"
	MsgDeploymentHardwareIdReq  = "deployment.hardware_id_required"
	MsgDeploymentHardwareInvId  = "deployment.hardware_invalid_id"
	MsgDeploymentApiKeyRequired = "deployment.api_key_required"
	MsgDeploymentInvalidPayload = "deployment.invalid_payload"
	MsgDeploymentNotFound       = "deployment.not_found"
)

// Performance related messages
const (
	MsgPerfDiskCacheCleared = "performance.disk_cache_cleared"
	MsgPerfStatsReset       = "performance.stats_reset"
	MsgPerfGcExecuted       = "performance.gc_executed"
)

// Ability related messages
const (
	MsgAbilityDbCorrupted   = "ability.db_corrupted"
	MsgAbilityRepairRunning = "ability.repair_running"
)

// OAuth related messages
const (
	MsgOAuthInvalidCode     = "oauth.invalid_code"
	MsgOAuthGetUserErr      = "oauth.get_user_error"
	MsgOAuthAccountUsed     = "oauth.account_used"
	MsgOAuthUnknownProvider = "oauth.unknown_provider"
	MsgOAuthStateInvalid    = "oauth.state_invalid"
	MsgOAuthNotEnabled      = "oauth.not_enabled"
	MsgOAuthUserDeleted     = "oauth.user_deleted"
	MsgOAuthUserBanned      = "oauth.user_banned"
	MsgOAuthBindSuccess     = "oauth.bind_success"
	MsgOAuthAlreadyBound    = "oauth.already_bound"
	MsgOAuthConnectFailed   = "oauth.connect_failed"
	MsgOAuthTokenFailed     = "oauth.token_failed"
	MsgOAuthUserInfoEmpty   = "oauth.user_info_empty"
	MsgOAuthTrustLevelLow         = "oauth.trust_level_low"
	MsgOAuthGitHubAccountAgeLow   = "oauth.github_account_age_low"
	MsgOAuthPendingNotFound       = "oauth.pending_registration_not_found"
)

// Model layer error messages (for translation in controller)
const (
	MsgRedeemFailed          = "redeem.failed"
	MsgCreateDefaultTokenErr = "user.create_default_token_error"
	MsgUuidDuplicate         = "common.uuid_duplicate"
	MsgInvalidInput          = "common.invalid_input"
)

// Distributor related messages
const (
	MsgDistributorInvalidRequest               = "distributor.invalid_request"
	MsgDistributorInvalidChannelId             = "distributor.invalid_channel_id"
	MsgDistributorChannelDisabled              = "distributor.channel_disabled"
	MsgDistributorAffinityChannelDisabled      = "distributor.affinity_channel_disabled"
	MsgDistributorTokenNoModelAccess           = "distributor.token_no_model_access"
	MsgDistributorTokenModelForbidden          = "distributor.token_model_forbidden"
	MsgDistributorModelNameRequired            = "distributor.model_name_required"
	MsgDistributorInvalidPlayground            = "distributor.invalid_playground_request"
	MsgDistributorGroupAccessDenied            = "distributor.group_access_denied"
	MsgDistributorGetChannelFailed             = "distributor.get_channel_failed"
	MsgDistributorNoAvailableChannel           = "distributor.no_available_channel"
	MsgDistributorChannelRequestLimited        = "distributor.channel_request_limited"
	MsgDistributorChannelAdmissionFailed       = "distributor.channel_admission_failed"
	MsgDistributorNoAvailableChannelTaskPlugin = "distributor.no_available_channel_task_plugin"
	MsgDistributorRuleRejected                 = "distributor.rule_rejected"
	MsgDistributorClientUaRejected             = "distributor.client_ua_rejected"
	MsgDistributorInvalidMidjourney            = "distributor.invalid_midjourney_request"
	MsgDistributorInvalidParseModel            = "distributor.invalid_request_parse_model"
)

// Risk control related messages
const (
	MsgRiskControlBlocked         = "risk_control.blocked"
	MsgRiskProbeGuardBlocked      = "risk_control.probe_guard_blocked"
	MsgIPBanPageTitle             = "risk_control.ip_ban_page.title"
	MsgIPBanPageHeading           = "risk_control.ip_ban_page.heading"
	MsgIPBanPageDescription       = "risk_control.ip_ban_page.description"
	MsgIPBanPageCurrentIP         = "risk_control.ip_ban_page.current_ip"
	MsgIPBanPageReason            = "risk_control.ip_ban_page.reason"
	MsgIPBanPageRestrictionPeriod = "risk_control.ip_ban_page.restriction_period"
	MsgIPBanPageUnblocksAt        = "risk_control.ip_ban_page.unblocks_at"
	MsgIPBanPagePermanent         = "risk_control.ip_ban_page.permanent"
	MsgIPBanPageContactAdmin      = "risk_control.ip_ban_page.contact_admin"
	MsgAuthUserBannedReason  = "auth.user_banned_reason"
)

// Custom OAuth provider related messages
const (
	MsgCustomOAuthNotFound          = "custom_oauth.not_found"
	MsgCustomOAuthSlugEmpty         = "custom_oauth.slug_empty"
	MsgCustomOAuthSlugExists        = "custom_oauth.slug_exists"
	MsgCustomOAuthNameEmpty         = "custom_oauth.name_empty"
	MsgCustomOAuthHasBindings       = "custom_oauth.has_bindings"
	MsgCustomOAuthBindingNotFound   = "custom_oauth.binding_not_found"
	MsgCustomOAuthProviderIdInvalid = "custom_oauth.provider_id_field_invalid"
)

// Paper trading related messages
const (
	MsgTradeDisabled             = "trade.disabled"
	MsgTradeSymbolClosed         = "trade.symbol_closed"
	MsgTradeMarketUnavailable    = "trade.market_unavailable"
	MsgTradeMarketStale          = "trade.market_stale"
	MsgTradeOrderInvalid         = "trade.order_invalid"
	MsgTradeSpotFinancingInvalid = "trade.spot_financing_invalid"
	MsgTradeSpotMarginLevel      = "trade.spot_margin_level"
	MsgTradePredictionTooSmall   = "trade.prediction_too_small"
	MsgTradePredictionNoFill     = "trade.prediction_no_fill"
	MsgTradeShortDisabled         = "trade.short_disabled"
	MsgTradeShortRoundClosed      = "trade.short_round_closed"
	MsgTradeShortLimitReached     = "trade.short_limit_reached"
	MsgTradeShortBonusNotAllowed  = "trade.short_bonus_not_allowed"
	MsgTradeShortHedgeForbidden   = "trade.short_hedge_forbidden"
	MsgTradeShortModeNotAllowed   = "trade.short_mode_not_allowed"
	MsgTradeShortSpreadTooWide    = "trade.short_spread_too_wide"
	MsgTradeShortFundingWindow    = "trade.short_funding_window"
	MsgTradeSprintDisabled        = "trade.sprint_disabled"
	MsgTradeSprintAlreadyJoined   = "trade.sprint_already_joined"
	MsgTradeSprintClosed          = "trade.sprint_closed"
	MsgTradeSprintEquityTooLow    = "trade.sprint_equity_too_low"
	MsgTradeSprintBonusNotAllowed = "trade.sprint_bonus_not_allowed"
	MsgTradeQtyTooSmall          = "trade.qty_too_small"
	MsgTradeNotionalTooSmall     = "trade.notional_too_small"
	MsgTradeOrderTooLarge        = "trade.order_too_large"
	MsgTradePriceInvalid         = "trade.price_invalid"
	MsgTradeNoLiquidity          = "trade.no_liquidity"
	MsgTradeCashInsufficient     = "trade.cash_insufficient"
	MsgTradePositionInsufficient = "trade.position_insufficient"
	MsgTradePositionLimit        = "trade.position_limit"
	MsgTradeOpenOrderLimit       = "trade.open_order_limit"
	MsgTradeOrderNotOpen         = "trade.order_not_open"
	MsgTradeOrderFailed          = "trade.order_failed"
	MsgTradeAmountInvalid        = "trade.amount_invalid"
	MsgTradeQuotaInsufficient    = "trade.quota_insufficient"
	MsgTradeGameCoinInsufficient = "trade.game_coin_insufficient"
	MsgTradeGameCoinInteger      = "trade.game_coin_integer"
	MsgTradeWithdrawExceeded     = "trade.withdraw_exceeded"
	MsgTradeProfitOutLimit       = "trade.profit_out_limit"
	MsgTradeCoinPrincipal            = "trade.coin_principal"
	MsgTradeQuotaOutExceedsPrincipal = "trade.quota_out_exceeds_principal"
	MsgTradeBonusDisabled            = "trade.bonus_disabled"
	MsgTradeBonusPoolExhausted       = "trade.bonus_pool_exhausted"
	MsgTradeBonusAlreadyClaimed      = "trade.bonus_already_claimed"
	MsgTradeBonusIpLimit             = "trade.bonus_ip_limit"
	MsgTradeBonusAccountNotEmpty     = "trade.bonus_account_not_empty"
	MsgTradeBonusInactiveUser        = "trade.bonus_inactive_user"
	MsgTradeBonusTaskIncomplete      = "trade.bonus_task_incomplete"
	MsgTradeBonusActiveExists        = "trade.bonus_active_exists"
	MsgTradeBonusClosePositionsFirst = "trade.bonus_close_positions_first"
	MsgTradeBonusProfitCap           = "trade.bonus_profit_cap"
	MsgTradeBonusNotRanked           = "trade.bonus_not_ranked"
	MsgTradeLossOrderInvalid     = "trade.loss_order_invalid"
	MsgTradeTransferFailed       = "trade.transfer_failed"
	MsgTradeLeaderboardDisabled  = "trade.leaderboard_disabled"

	MsgTradeFuturesDisabled         = "trade.futures_disabled"
	MsgTradeLeverageInvalid         = "trade.leverage_invalid"
	MsgTradeTpSlInvalid             = "trade.tpsl_invalid"
	MsgTradeFuturesNoPosition       = "trade.futures_no_position"
	MsgTradeFuturesLeverageMismatch = "trade.futures_leverage_mismatch"
	MsgTradeFuturesMarginTooLow     = "trade.futures_margin_too_low"
	MsgTradeFuturesPriceInvalid     = "trade.futures_price_invalid"
	MsgTradeFuturesQtyTooLarge      = "trade.futures_qty_too_large"
	MsgTradeFuturesPositionLimit    = "trade.futures_position_limit"
	MsgTradeFuturesModeMismatch     = "trade.futures_mode_mismatch"
	MsgTradeFuturesLeverageTooHigh  = "trade.futures_leverage_too_high"
	MsgTradeFuturesLeverageDown     = "trade.futures_leverage_down"
	MsgTradeFuturesOpenOrders       = "trade.futures_open_orders"
	MsgTradeFuturesCrossMargin      = "trade.futures_cross_margin"
	MsgTradeFuturesLevelsInvalid    = "trade.futures_levels_invalid"
)

// Request processing plugin messages
const (
	MsgRelayRequestRejected     = "relay.request_rejected"
	MsgRelayResponseRejected    = "relay.response_rejected"
	MsgRelayRequestPluginFailed = "relay.request_plugin_failed"
)
