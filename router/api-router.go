package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/service/authz"

	// Import oauth package to register providers via init()
	_ "github.com/QuantumNous/new-api/oauth"

	"github.com/gin-contrib/gzip"
	"github.com/gin-gonic/gin"
)

func SetApiRouter(router *gin.Engine) {
	apiRouter := router.Group("/api")
	apiRouter.Use(middleware.RouteTag("api"))
	apiRouter.Use(gzip.Gzip(gzip.DefaultCompression))
	apiRouter.Use(middleware.BodyStorageCleanup()) // 清理请求体存储
	apiRouter.Use(middleware.GlobalAPIRateLimit())
	anonymousRequestBodyLimit := middleware.AnonymousRequestBodyLimit()
	{
		apiRouter.GET("/setup", controller.GetSetup)
		apiRouter.POST("/setup", anonymousRequestBodyLimit, controller.PostSetup)
		apiRouter.GET("/status", controller.GetStatus)
		apiRouter.GET("/uptime/status", controller.GetUptimeKumaStatus)
		apiRouter.GET("/models", middleware.UserAuth(), controller.DashboardListModels)
		apiRouter.GET("/model_icons", middleware.UserAuth(), controller.GetModelIcons)
		apiRouter.GET("/ip_info", middleware.UserAuth(), middleware.CriticalRateLimit(), controller.GetIpInfo)
		apiRouter.POST("/ip_info/reset", middleware.RootAuth(), controller.ResetIpInfo)
		apiRouter.GET("/status/test", middleware.AdminAuth(), controller.TestStatus)
		apiRouter.GET("/notice", controller.GetNotice)
		apiRouter.GET("/user-agreement", controller.GetUserAgreement)
		apiRouter.GET("/privacy-policy", controller.GetPrivacyPolicy)
		apiRouter.GET("/about", controller.GetAbout)
		//apiRouter.GET("/midjourney", controller.GetMidjourney)
		apiRouter.GET("/home_page_content", controller.GetHomePageContent)
		apiRouter.GET("/pricing", middleware.HeaderNavModuleAuth("pricing"), controller.GetPricing)
		perfMetricsRoute := apiRouter.Group("/perf-metrics")
		perfMetricsRoute.Use(middleware.HeaderNavModulePublicOrUserAuth("rankings"))
		{
			perfMetricsRoute.GET("/summary", controller.GetPerfMetricsSummary)
			perfMetricsRoute.GET("", controller.GetPerfMetrics)
		}
		apiRouter.GET("/rankings", middleware.HeaderNavModuleAuth("rankings"), controller.GetRankings)
		apiRouter.GET("/user-rankings", middleware.HeaderNavModuleAuth("rankings"), controller.GetUserRankings)
		apiRouter.GET("/verification", middleware.IpBanGuardApi(), middleware.EmailVerificationRateLimit(), middleware.TurnstileCheckPerRequest(), controller.SendEmailVerification)
		apiRouter.GET("/reset_password", middleware.CriticalRateLimit(), middleware.TurnstileCheckPerRequest(), controller.SendPasswordResetEmail)
		apiRouter.POST("/user/reset", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.ResetPassword)
		// OAuth routes - specific routes must come before :provider wildcard
		apiRouter.GET("/oauth/state", middleware.CriticalRateLimit(), controller.GenerateOAuthCode)
		// 补填邀请码，完成因缺少邀请码而中断的第三方注册（身份取自回调时暂存的 session）
		apiRouter.POST("/oauth/complete_registration", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.CompleteOAuthRegistration)
		apiRouter.POST("/oauth/email/bind", middleware.WebSocketUserAuth(), middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.EmailBind)
		// Non-standard OAuth (WeChat, Telegram) - keep original routes
		apiRouter.GET("/oauth/wechat", middleware.CriticalRateLimit(), controller.WeChatAuth)
		apiRouter.POST("/oauth/wechat/bind", middleware.WebSocketUserAuth(), middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.WeChatBind)
		apiRouter.GET("/oauth/telegram/login", middleware.CriticalRateLimit(), controller.TelegramLogin)
		apiRouter.GET("/oauth/telegram/bind", middleware.WebSocketUserAuth(), middleware.CriticalRateLimit(), controller.TelegramBind)
		// Standard OAuth providers (GitHub, Discord, OIDC, LinuxDO) - unified route
		apiRouter.GET("/oauth/:provider", middleware.CriticalRateLimit(), controller.HandleOAuth)
		apiRouter.GET("/ratio_config", middleware.CriticalRateLimit(), controller.GetRatioConfig)

		// Payment callbacks are unauthenticated by design and read the whole body
		// to verify its signature, so they get the same size cap as every other
		// anonymous POST.
		apiRouter.POST("/stripe/webhook", anonymousRequestBodyLimit, controller.StripeWebhook)
		apiRouter.POST("/creem/webhook", anonymousRequestBodyLimit, controller.CreemWebhook)
		apiRouter.POST("/waffo/webhook", anonymousRequestBodyLimit, controller.WaffoWebhook)
		apiRouter.POST("/waffo-pancake/webhook/:env", anonymousRequestBodyLimit, controller.WaffoPancakeWebhook)
		apiRouter.POST("/ethereum/webhook", anonymousRequestBodyLimit, controller.EthereumWebhook)
		apiRouter.POST("/epay/notify", anonymousRequestBodyLimit, controller.EpayUnifiedNotify)
		apiRouter.GET("/epay/notify", controller.EpayUnifiedNotify)

		// Universal secure verification routes
		apiRouter.GET("/verify/requirements", middleware.UserAuth(), middleware.DisableCache(), controller.SecurityVerificationRequirements)
		apiRouter.POST("/verify", middleware.UserAuth(), middleware.CriticalRateLimit(), middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.UniversalVerify)

		userRoute := apiRouter.Group("/user")
		{
			// 被封禁的地址不该还能继续刷号:注册与验证码是刷号链路的两个入口,
			// 登录与找回密码有意不挂,避免把管理员锁在控制台外面
			userRoute.POST("/register", middleware.IpBanGuardApi(), middleware.CriticalRateLimit(), anonymousRequestBodyLimit, middleware.TurnstileCheck(), controller.Register)
			userRoute.POST("/login", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, middleware.TurnstileCheck(), controller.Login)
			userRoute.POST("/login/2fa", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.Verify2FALogin)
			userRoute.POST("/passkey/login/begin", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.PasskeyLoginBegin)
			userRoute.POST("/passkey/login/finish", middleware.CriticalRateLimit(), anonymousRequestBodyLimit, controller.PasskeyLoginFinish)
			//userRoute.POST("/tokenlog", middleware.CriticalRateLimit(), controller.TokenLog)
			userRoute.GET("/logout", controller.Logout)
			userRoute.GET("/groups", controller.GetUserGroups)

			selfRoute := userRoute.Group("/")
			selfRoute.Use(middleware.UserAuth())
			{
				selfRoute.GET("/self/groups", controller.GetUserGroups)
				selfRoute.GET("/self", controller.GetSelf)
				selfRoute.GET("/models", controller.GetUserModels)
				selfRoute.GET("/models/availability", controller.GetModelAvailability)
				selfRoute.PUT("/self", controller.UpdateSelf)
				selfRoute.DELETE("/self", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.DeleteSelf)
				selfRoute.GET("/token", middleware.CriticalRateLimit(), middleware.UserCriticalRateLimit("access-token"), middleware.DisableCache(), controller.GenerateAccessToken)
				selfRoute.GET("/passkey", controller.PasskeyStatus)
				selfRoute.POST("/passkey/register/begin", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.PasskeyRegisterBegin)
				selfRoute.POST("/passkey/register/finish", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.PasskeyRegisterFinish)
				selfRoute.POST("/passkey/verify/begin", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.PasskeyVerifyBegin)
				selfRoute.POST("/passkey/verify/finish", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.PasskeyVerifyFinish)
				selfRoute.DELETE("/passkey", controller.PasskeyDelete)
				selfRoute.GET("/topup/info", controller.GetTopUpInfo)
				selfRoute.GET("/topup/self", controller.GetUserTopUps)
				selfRoute.POST("/topup", middleware.CriticalRateLimit(), controller.TopUp)
				selfRoute.POST("/pay", middleware.CriticalRateLimit(), controller.RequestEpay)
				selfRoute.POST("/amount", controller.RequestAmount)
				selfRoute.POST("/stripe/pay", middleware.CriticalRateLimit(), controller.RequestStripePay)
				selfRoute.POST("/stripe/amount", controller.RequestStripeAmount)
				selfRoute.POST("/creem/pay", middleware.CriticalRateLimit(), controller.RequestCreemPay)
				selfRoute.POST("/waffo/amount", controller.RequestWaffoAmount)
				selfRoute.POST("/waffo/pay", middleware.CriticalRateLimit(), controller.RequestWaffoPay)
				selfRoute.POST("/waffo-pancake/amount", controller.RequestWaffoPancakeAmount)
				selfRoute.POST("/waffo-pancake/pay", middleware.CriticalRateLimit(), controller.RequestWaffoPancakePay)
				selfRoute.POST("/ethereum/pay", middleware.CriticalRateLimit(), controller.RequestEthereumPay)
				selfRoute.PUT("/setting", controller.UpdateUserSetting)

				// 2FA routes
				selfRoute.GET("/2fa/status", controller.Get2FAStatus)
				selfRoute.POST("/2fa/setup", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.Setup2FA)
				selfRoute.POST("/2fa/enable", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.Enable2FA)
				selfRoute.POST("/2fa/disable", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.Disable2FA)
				selfRoute.POST("/2fa/backup_codes", middleware.UserCriticalRateLimit("security"), middleware.DisableCache(), controller.RegenerateBackupCodes)

				// Check-in routes
				selfRoute.GET("/checkin", controller.GetCheckinStatus)
				selfRoute.POST("/checkin", middleware.CheckinRateLimit(), middleware.TurnstileCheck(), controller.DoCheckin)

				// Custom OAuth bindings
				selfRoute.GET("/oauth/bindings", controller.GetUserOAuthBindings)
				selfRoute.DELETE("/oauth/bindings/:provider_id", controller.UnbindCustomOAuth)
			}

			adminRoute := userRoute.Group("/")
			adminRoute.Use(middleware.AdminAuth())
			{
				adminRoute.GET("/", controller.GetAllUsers)
				adminRoute.GET("/topup", controller.GetAllTopUps)
				adminRoute.POST("/topup/complete", controller.AdminCompleteTopUp)
				adminRoute.GET("/search", controller.SearchUsers)
				adminRoute.GET("/:id/oauth/bindings", controller.GetUserOAuthBindingsByAdmin)
				adminRoute.DELETE("/:id/oauth/bindings/:provider_id", controller.UnbindCustomOAuthByAdmin)
				adminRoute.DELETE("/:id/bindings/:binding_type", controller.AdminClearUserBinding)
				adminRoute.GET("/:id", controller.GetUser)
				adminRoute.POST("/", controller.CreateUser)
				adminRoute.POST("/manage", controller.ManageUser)
				adminRoute.PUT("/", controller.UpdateUser)
				adminRoute.DELETE("/:id", controller.DeleteUser)
				adminRoute.DELETE("/:id/reset_passkey", controller.AdminResetPasskey)

				// Admin 2FA routes
				adminRoute.GET("/2fa/stats", controller.Admin2FAStats)
				adminRoute.DELETE("/:id/2fa", controller.AdminDisable2FA)
			}
		}

		tradeRoute := apiRouter.Group("/trade")
		tradeRoute.Use(middleware.UserAuth(), middleware.IpBanGuardApi(), middleware.TradeRequestBodyLimit())
		{
			// 查询、撤单与转出在模拟盘关闭后仍然开放，用户随时能把钱拿出来。
			tradeRoute.GET("/self", controller.GetTradeSelf)
			tradeRoute.GET("/orders", controller.GetTradeOrders)
			tradeRoute.GET("/orders/:id/fills", controller.GetTradeOrderFills)
			tradeRoute.GET("/fills", controller.GetTradeFills)
			tradeRoute.GET("/ledger", controller.GetTradeLedger)
			tradeRoute.GET("/notices", controller.GetTradeNotices)
			tradeRoute.GET("/leaderboard", controller.GetTradeLeaderboard)
			tradeRoute.GET("/insights/:kind", middleware.TradeEnabled(), controller.GetTradeInsights)
			tradeRoute.GET("/assets/history", controller.GetTradeAssetHistory)
			tradeRoute.GET("/assets/daily", controller.GetTradeAssetDaily)
			tradeRoute.POST("/orders/:id/cancel", middleware.TradeOrderRateLimit(), controller.CancelTradeOrder)
			tradeRoute.POST("/transfer", middleware.UserCriticalRateLimit("trade-transfer"), controller.TransferTrade)
			tradeRoute.POST("/loss_order", middleware.UserCriticalRateLimit("trade-loss-order"), controller.SetTradeLossOrder)
			tradeRoute.POST("/bonus/claim", middleware.UserCriticalRateLimit("trade-bonus"), controller.ClaimTradeBonus)
			tradeRoute.POST("/bonus/forfeit", middleware.UserCriticalRateLimit("trade-bonus"), controller.ForfeitTradeBonus)
			tradeRoute.GET("/bonus/ranking", controller.GetTradeRankingBonus)
			tradeRoute.POST("/bonus/ranking/claim", middleware.UserCriticalRateLimit("trade-bonus"), controller.ClaimTradeRankingBonus)
			// 行情与 K 线是只读数据；停用新交易后仍须给已有持仓提供卖出入口。
			tradeRoute.GET("/market", controller.GetTradeMarket)
			tradeRoute.GET("/klines", controller.GetTradeKlines)
			tradeRoute.POST("/orders", middleware.TradeOrderRateLimit(), controller.PlaceTradeOrder)
			tradeRoute.POST("/spot/repay", middleware.TradeOrderRateLimit(), controller.RepayTradeSpotMargin)
			tradeRoute.POST("/spot/cover", middleware.TradeOrderRateLimit(), controller.CoverTradeSpotAsset)
			tradeRoute.GET("/prediction/market", controller.GetTradePredictionMarket)
			tradeRoute.GET("/prediction/live", controller.GetTradePredictionLive)
			tradeRoute.GET("/prediction/positions", controller.GetTradePredictionPositions)
			tradeRoute.GET("/prediction/rounds", controller.GetTradePredictionRounds)
			tradeRoute.POST("/prediction/orders", middleware.TradeOrderRateLimit(), controller.BuyTradePrediction)
			tradeRoute.POST("/prediction/positions/:id/sell", middleware.TradeOrderRateLimit(), controller.SellTradePrediction)
			tradeRoute.GET("/short/config", controller.GetTradeShortConfig)
			tradeRoute.GET("/short/rounds", controller.GetTradeShortRounds)
			tradeRoute.GET("/short/orders", controller.GetTradeShortOrders)
			tradeRoute.POST("/short/orders", middleware.TradeOrderRateLimit(), controller.PlaceTradeShortOrder)
			tradeRoute.GET("/sprints", controller.GetTradeSprints)
			tradeRoute.POST("/sprints/join", middleware.TradeOrderRateLimit(), controller.JoinTradeSprint)
			// 合约：开仓要合约开放(由下单接口判断)；平仓、撤单、调整保证金与止盈止损在合约关闭后照样可以，用户随时能把仓位平掉。
			tradeRoute.GET("/futures/market", controller.GetTradeFuturesMarket)
			tradeRoute.GET("/futures/klines", controller.GetTradeFuturesKlines)
			tradeRoute.GET("/futures/brackets", controller.GetTradeFuturesBrackets)
			tradeRoute.GET("/futures/positions", controller.GetTradeFuturesPositions)
			tradeRoute.GET("/futures/orders", controller.GetTradeFuturesOrders)
			tradeRoute.GET("/futures/orders/:id/fills", controller.GetTradeFuturesOrderFills)
			tradeRoute.GET("/futures/fills", controller.GetTradeFuturesFills)
			tradeRoute.GET("/futures/history", controller.GetTradeFuturesHistory)
			tradeRoute.POST("/futures/orders", middleware.TradeOrderRateLimit(), controller.PlaceTradeFuturesOrder)
			tradeRoute.POST("/futures/orders/:id/cancel", middleware.TradeOrderRateLimit(), controller.CancelTradeFuturesOrder)
			tradeRoute.POST("/futures/positions/margin", middleware.TradeOrderRateLimit(), controller.AdjustTradeFuturesMargin)
			tradeRoute.POST("/futures/positions/levels", middleware.TradeOrderRateLimit(), controller.SetTradeFuturesLevels)
			tradeRoute.POST("/futures/positions/close-all", middleware.TradeOrderRateLimit(), controller.CloseAllTradeFutures)
			tradeRoute.POST("/futures/positions/reverse", middleware.TradeOrderRateLimit(), controller.ReverseTradeFutures)
			tradeRoute.POST("/futures/leverage", middleware.TradeOrderRateLimit(), controller.AdjustTradeFuturesLeverage)
		}
		tradeAdminRoute := apiRouter.Group("/trade/admin")
		tradeAdminRoute.Use(middleware.RootAuth())
		{
			tradeAdminRoute.GET("/status", controller.GetTradeAdminStatus)
		}

		// 游戏中心：用户接口要求登录，被风控封禁的 IP 不能玩游戏、领奖励；管理端只给 root，关闭期间也能配置。
		// 游戏中心关闭时钱包接口一并关闭；游戏接口自己判断开放与否，押着游戏币、没结束的一局照样能玩完。
		gameRoute := apiRouter.Group("/game")
		gameRoute.Use(middleware.UserAuth(), middleware.IpBanGuardApi(), middleware.GameRequestBodyLimit(controller.GameRequestBodyMaxBytes))
		{
			gameRoute.GET("/self", controller.GetGameCenterSelf)
			gameRoute.GET("/logs", middleware.GameCenterEnabled(), controller.GetGameCoinLogs)
			gameRoute.GET("/withdrawals", middleware.GameCenterEnabled(), controller.GetGameCoinWithdrawals)
			gameRoute.POST("/deposit", middleware.GameCenterEnabled(), middleware.UserCriticalRateLimit("game-deposit"), controller.DepositGameCoins)
			gameRoute.POST("/convert", middleware.GameCenterEnabled(), middleware.UserCriticalRateLimit("game-convert"), controller.ConvertGameCoins)
			gameRoute.POST("/withdraw", middleware.GameCenterEnabled(), middleware.UserCriticalRateLimit("game-withdraw"), middleware.DisableCache(), controller.WithdrawGameCoins)
			gameRoute.PUT("/withdraw_address", middleware.GameCenterEnabled(), middleware.UserCriticalRateLimit("game-withdraw-address"), middleware.DisableCache(), controller.BindGameWithdrawAddress)
			// 各游戏的规则与玩法接口 /api/game/<key>/...，以及对战房间 /api/game/rooms/...。
			controller.RegisterGameRoutes(gameRoute)
		}
		gameAdminRoute := apiRouter.Group("/game/admin")
		gameAdminRoute.Use(middleware.RootAuth())
		{
			gameAdminRoute.GET("/setting", controller.GetGameAdminSetting)
			gameAdminRoute.PUT("/setting", controller.UpdateGameAdminSetting)
			gameAdminRoute.PUT("/hot_wallet", controller.UpdateGameAdminHotWallet)
			gameAdminRoute.DELETE("/hot_wallet", controller.ClearGameAdminHotWallet)
			gameAdminRoute.GET("/overview", controller.GetGameAdminOverview)
			gameAdminRoute.GET("/analytics", controller.GetGameAdminAnalytics)
			gameAdminRoute.GET("/diagnostics", controller.GetGameAdminDiagnostics)
			gameAdminRoute.GET("/withdrawals", controller.GetGameAdminWithdrawals)
			gameAdminRoute.GET("/accounts", controller.GetGameAdminAccounts)
			gameAdminRoute.POST("/adjust", controller.AdjustGameAdminCoins)
		}

		// Subscription billing (plans, purchase, admin management)
		subscriptionRoute := apiRouter.Group("/subscription")
		subscriptionRoute.Use(middleware.UserAuth())
		{
			subscriptionRoute.GET("/plans", controller.GetSubscriptionPlans)
			subscriptionRoute.GET("/self", controller.GetSubscriptionSelf)
			subscriptionRoute.GET("/orders/self", controller.GetSubscriptionOrdersSelf)
			subscriptionRoute.PUT("/self/preference", controller.UpdateSubscriptionPreference)
			subscriptionRoute.POST("/self/switch", middleware.CriticalRateLimit(), controller.SwitchSelfSubscription)
			subscriptionRoute.POST("/orders/:tradeNo/cancel", middleware.CriticalRateLimit(), controller.CancelSubscriptionOrderSelf)
			subscriptionRoute.POST("/balance/pay", middleware.CriticalRateLimit(), controller.SubscriptionRequestBalancePay)
			subscriptionRoute.POST("/game_coin/pay", middleware.IpBanGuardApi(), middleware.UserCriticalRateLimit("subscription-game-coin"), controller.SubscriptionRequestGameCoinPay)
			subscriptionRoute.POST("/epay/pay", middleware.CriticalRateLimit(), controller.SubscriptionRequestEpay)
			subscriptionRoute.POST("/stripe/pay", middleware.CriticalRateLimit(), controller.SubscriptionRequestStripePay)
			subscriptionRoute.POST("/creem/pay", middleware.CriticalRateLimit(), controller.SubscriptionRequestCreemPay)
			subscriptionRoute.POST("/waffo-pancake/pay", middleware.CriticalRateLimit(), controller.SubscriptionRequestWaffoPancakePay)
			subscriptionRoute.POST("/ethereum/pay", middleware.CriticalRateLimit(), controller.RequestEthereumSubscriptionPay)
		}
		subscriptionAdminRoute := apiRouter.Group("/subscription/admin")
		subscriptionAdminRoute.Use(middleware.AdminAuth())
		{
			subscriptionAdminRoute.GET("/plans", controller.AdminListSubscriptionPlans)
			subscriptionAdminRoute.POST("/plans", controller.AdminCreateSubscriptionPlan)
			subscriptionAdminRoute.PUT("/plans/:id", controller.AdminUpdateSubscriptionPlan)
			subscriptionAdminRoute.PATCH("/plans/:id", controller.AdminUpdateSubscriptionPlanStatus)
			subscriptionAdminRoute.POST("/bind", controller.AdminBindSubscription)
			subscriptionAdminRoute.POST("/plans/:id/subscriptions/reset", controller.AdminResetPlanSubscriptions)

			// User subscription management (admin)
			subscriptionAdminRoute.GET("/users/:id/subscriptions", controller.AdminListUserSubscriptions)
			subscriptionAdminRoute.POST("/users/:id/subscriptions", controller.AdminCreateUserSubscription)
			subscriptionAdminRoute.POST("/users/:id/subscriptions/reset", controller.AdminResetUserSubscriptionsByPlan)
			subscriptionAdminRoute.POST("/user_subscriptions/:id/invalidate", controller.AdminInvalidateUserSubscription)
			subscriptionAdminRoute.DELETE("/user_subscriptions/:id", controller.AdminDeleteUserSubscription)
		}

		// Subscription payment callbacks (no auth)
		apiRouter.POST("/user/epay/notify", anonymousRequestBodyLimit, controller.EpayUnifiedNotify)
		apiRouter.GET("/user/epay/notify", controller.EpayUnifiedNotify)
		apiRouter.POST("/subscription/epay/notify", anonymousRequestBodyLimit, controller.EpayUnifiedNotify)
		apiRouter.GET("/subscription/epay/notify", controller.EpayUnifiedNotify)
		apiRouter.GET("/subscription/epay/return", controller.SubscriptionEpayReturn)
		apiRouter.POST("/subscription/epay/return", anonymousRequestBodyLimit, controller.SubscriptionEpayReturn)
		// Invitation code routes
		invitationCodeRoute := apiRouter.Group("/invitation_code")
		{
			// User routes (need login)
			userInvRoute := invitationCodeRoute.Group("/")
			userInvRoute.Use(middleware.UserAuth())
			{
				userInvRoute.POST("/generate", middleware.CriticalRateLimit(), controller.GenerateInvitationCode)
				userInvRoute.GET("/mine", controller.GetMyInvitationCodes)
				userInvRoute.POST("/mine/delete_used", middleware.CriticalRateLimit(), controller.DeleteMyUsedInvitationCodes)
				userInvRoute.POST("/mine/batch_delete", middleware.CriticalRateLimit(), controller.BatchDeleteMyInvitationCodes)
			}
			// Admin routes
			adminInvRoute := invitationCodeRoute.Group("/")
			adminInvRoute.Use(middleware.AdminAuth())
			{
				adminInvRoute.GET("/", controller.GetAllInvitationCodes)
				adminInvRoute.GET("/search", controller.SearchInvitationCodes)
				adminInvRoute.POST("/", controller.AddInvitationCode)
				adminInvRoute.DELETE("/:id", controller.DeleteInvitationCode)
				adminInvRoute.PUT("/", controller.UpdateInvitationCode)
				adminInvRoute.POST("/delete_used", controller.DeleteUsedInvitationCodes)
			}
		}

		optionRoute := apiRouter.Group("/option")
		optionRoute.Use(middleware.RootAuth())
		{
			optionRoute.GET("/", controller.GetOptions)
			optionRoute.PUT("/", controller.UpdateOption)
			optionRoute.PUT("/risk", controller.UpdateRiskSettings)
			optionRoute.PUT("/pricing", controller.UpdateModelPricing)
			optionRoute.GET("/channel_affinity_cache", controller.GetChannelAffinityCacheStats)
			optionRoute.DELETE("/channel_affinity_cache", controller.ClearChannelAffinityCache)
			optionRoute.POST("/rest_model_ratio", controller.ResetModelRatio)
			optionRoute.POST("/migrate_console_setting", controller.MigrateConsoleSetting) // 用于迁移检测的旧键，下个版本会删除
			optionRoute.POST("/sync_group_pricing", controller.SyncGroupPricing)
			optionRoute.POST("/waffo-pancake/catalog", controller.ListWaffoPancakeCatalog)
			optionRoute.POST("/waffo-pancake/pair", controller.CreateWaffoPancakePair)
			optionRoute.POST("/waffo-pancake/save", controller.SaveWaffoPancake)
			optionRoute.POST("/waffo-pancake/subscription-product", controller.CreateWaffoPancakeSubscriptionProduct)
			optionRoute.POST("/waffo-pancake/subscription-product-options", controller.ListWaffoPancakeSubscriptionProductOptions)
		}

		// Custom OAuth provider management (root only)
		customOAuthRoute := apiRouter.Group("/custom-oauth-provider")
		customOAuthRoute.Use(middleware.RootAuth())
		{
			customOAuthRoute.POST("/discovery", controller.FetchCustomOAuthDiscovery)
			customOAuthRoute.GET("/", controller.GetCustomOAuthProviders)
			customOAuthRoute.GET("/:id", controller.GetCustomOAuthProvider)
			customOAuthRoute.POST("/", controller.CreateCustomOAuthProvider)
			customOAuthRoute.PUT("/:id", controller.UpdateCustomOAuthProvider)
			customOAuthRoute.DELETE("/:id", controller.DeleteCustomOAuthProvider)
		}
		performanceRoute := apiRouter.Group("/performance")
		performanceRoute.Use(middleware.RootAuth())
		{
			performanceRoute.GET("/stats", controller.GetPerformanceStats)
			performanceRoute.DELETE("/disk_cache", controller.ClearDiskCache)
			performanceRoute.POST("/reset_stats", controller.ResetPerformanceStats)
			performanceRoute.POST("/gc", controller.ForceGC)
			performanceRoute.GET("/logs", controller.GetLogFiles)
			performanceRoute.DELETE("/logs", controller.CleanupLogFiles)
		}
		taskPluginRoute := apiRouter.Group("/plugin/task")
		taskPluginRoute.Use(middleware.RootAuth())
		{
			taskPluginRoute.GET("", controller.ListTaskPlugins)
			taskPluginRoute.POST("", controller.UploadTaskPlugin)
			taskPluginRoute.PUT("", controller.UploadTaskPlugin)
			taskPluginRoute.GET("/runtime/status", controller.GetTaskPluginRuntime)
			taskPluginRoute.GET("/marketplace/sources", controller.GetTaskPluginMarketplaceSources)
			taskPluginRoute.PUT("/marketplace/sources", controller.UpdateTaskPluginMarketplaceSources)
			taskPluginRoute.GET("/:key", controller.GetTaskPlugin)
			taskPluginRoute.GET("/:key/icon", controller.GetTaskPluginIcon)
			taskPluginRoute.GET("/:key/versions", controller.GetTaskPluginVersions)
			taskPluginRoute.POST("/:key/activate", controller.ActivateTaskPlugin)
			taskPluginRoute.POST("/:key/status", controller.SetTaskPluginStatus)
			taskPluginRoute.POST("/:key/dryrun", controller.DryRunTaskPlugin)
			taskPluginRoute.DELETE("/:key/versions/:version", controller.DeleteTaskPluginVersion)
		}
		apiRouter.GET("/task_plugin_options", middleware.AdminAuth(), middleware.RequirePermission(authz.TaskPluginBind), controller.GetTaskPluginOptions)
		requestPluginRoute := apiRouter.Group("/request_plugin")
		{
			requestPluginRoute.GET("/instances", middleware.AdminAuth(), middleware.RequirePermission(authz.TaskPluginBind), controller.GetRequestPluginInstances)
			requestPluginRoute.PUT("/instances", middleware.RootAuth(), controller.UpdateRequestPluginInstances)
			requestPluginRoute.POST("/dry_run", middleware.RootAuth(), controller.DryRunRequestPlugin)
		}
		ratioSyncRoute := apiRouter.Group("/ratio_sync")
		ratioSyncRoute.Use(middleware.RootAuth())
		{
			ratioSyncRoute.POST("/fetch", controller.FetchUpstreamRatios)
		}
		registerChannelRoutes(apiRouter)
		tokenRoute := apiRouter.Group("/token")
		tokenRoute.Use(middleware.UserAuth())
		{
			tokenRoute.GET("/", controller.GetAllTokens)
			tokenRoute.GET("/search", middleware.SearchRateLimit(), controller.SearchTokens)
			tokenRoute.GET("/:id", controller.GetToken)
			tokenRoute.POST("/:id/key", middleware.CriticalRateLimit(), middleware.DisableCache(), controller.GetTokenKey)
			tokenRoute.POST("/", controller.AddToken)
			tokenRoute.PUT("/", controller.UpdateToken)
			tokenRoute.DELETE("/:id", controller.DeleteToken)
			tokenRoute.POST("/batch", controller.DeleteTokenBatch)
			tokenRoute.POST("/batch/keys", middleware.CriticalRateLimit(), middleware.DisableCache(), controller.GetTokenKeysBatch)
		}

		usageRoute := apiRouter.Group("/usage")
		usageRoute.Use(middleware.CORS(), middleware.CriticalRateLimit())
		{
			tokenUsageRoute := usageRoute.Group("/token")
			tokenUsageRoute.Use(middleware.TokenAuthReadOnly())
			{
				tokenUsageRoute.GET("/", controller.GetTokenUsage)
			}
		}

		redemptionRoute := apiRouter.Group("/redemption")
		redemptionRoute.Use(middleware.AdminAuth())
		{
			redemptionRoute.GET("/", controller.GetAllRedemptions)
			redemptionRoute.GET("/search", controller.SearchRedemptions)
			redemptionRoute.GET("/:id", controller.GetRedemption)
			redemptionRoute.POST("/", controller.AddRedemption)
			redemptionRoute.PUT("/", controller.UpdateRedemption)
			redemptionRoute.DELETE("/invalid", controller.DeleteInvalidRedemption)
			redemptionRoute.DELETE("/:id", controller.DeleteRedemption)
		}
		logRoute := apiRouter.Group("/log")
		logRoute.GET("/", middleware.AdminAuth(), controller.GetAllLogs)
		// Synchronous direct-delete route; asynchronous cleanup is available via /system-task/log-cleanup.
		logRoute.DELETE("/", middleware.RootAuth(), controller.DeleteHistoryLogs)
		logRoute.GET("/stat", middleware.AdminAuth(), controller.GetLogsStat)
		logRoute.GET("/self/stat", middleware.UserAuth(), controller.GetLogsSelfStat)
		logRoute.GET("/channel_affinity_usage_cache", middleware.AdminAuth(), controller.GetChannelAffinityUsageCacheStats)
		logRoute.GET("/search", middleware.AdminAuth(), controller.SearchAllLogs)
		logRoute.GET("/self", middleware.UserAuth(), controller.GetUserLogs)
		logRoute.GET("/self/search", middleware.UserAuth(), middleware.SearchRateLimit(), controller.SearchUserLogs)

		systemTaskRoute := apiRouter.Group("/system-task")
		systemTaskRoute.Use(middleware.RootAuth())
		{
			systemTaskRoute.POST("/log-cleanup", controller.CreateLogCleanupSystemTask)
			systemTaskRoute.GET("/list", controller.ListSystemTasks)
			systemTaskRoute.GET("/current", controller.GetCurrentSystemTask)
			systemTaskRoute.GET("/:task_id", controller.GetSystemTask)
		}
		systemInfoRoute := apiRouter.Group("/system-info")
		systemInfoRoute.Use(middleware.RootAuth())
		{
			systemInfoRoute.GET("/instances", controller.ListSystemInstances)
			systemInfoRoute.DELETE("/stale-instances", controller.DeleteStaleSystemInstances)
			systemInfoRoute.DELETE("/instances/:node_name", controller.DeleteStaleSystemInstance)
		}

		dataRoute := apiRouter.Group("/data")
		dataRoute.GET("/", middleware.AdminAuth(), controller.GetAllQuotaDates)
		dataRoute.GET("/users", middleware.AdminAuth(), controller.GetQuotaDatesByUser)
		dataRoute.GET("/self", middleware.UserAuth(), controller.GetUserQuotaDates)
		dataRoute.GET("/flow", middleware.AdminAuth(), controller.GetAllFlowQuotaDates)
		dataRoute.GET("/flow/self", middleware.UserAuth(), controller.GetUserFlowQuotaDates)

		riskRoute := apiRouter.Group("/risk")
		riskRoute.Use(middleware.AdminAuth())
		{
			riskRoute.GET("/rankings", controller.GetRiskRankings)
			riskRoute.GET("/detail", controller.GetRiskDetail)
			riskRoute.GET("/state", controller.GetRiskState)
			riskRoute.GET("/multi_account", controller.GetMultiAccountRanking)
			riskRoute.GET("/multi_account/detail", controller.GetMultiAccountDetail)
			riskRoute.GET("/shared_sessions", controller.GetSharedSessions)
			riskRoute.POST("/shared_sessions/ban_users", controller.BanSharedSessionUsers)
			riskRoute.POST("/probe_payload/preview", controller.PreviewProbePayloadText)
			riskRoute.GET("/probe_payload/users/:id", controller.GetProbePayloadUserState)
			riskRoute.POST("/probe_payload/users/:id/reset", controller.ResetProbePayloadUserState)
			riskRoute.POST("/github_age_ban", controller.ManageGitHubAgeBan)
			riskRoute.GET("/events", controller.GetRiskEvents)
			riskRoute.GET("/overview", controller.GetRiskOverview)
			riskRoute.POST("/batch", controller.ManageRiskBatch)
			riskRoute.GET("/rules", controller.GetRiskRules)
			riskRoute.POST("/rules/preview", controller.PreviewRiskRule)
			riskRoute.PUT("/events/:id/review", controller.ReviewRiskEvent)
			riskRoute.GET("/events/:id/reviews", controller.GetRiskEventReviews)
			riskRoute.GET("/disabled_users", controller.GetRiskDisabledUsers)
			riskRoute.GET("/assignees", controller.GetRiskAssignees)
			riskRoute.GET("/users", controller.GetRiskUsers)
			riskRoute.POST("/event_reviews", controller.ReviewRiskEventsBatch)
			riskRoute.GET("/ip_bans", controller.GetIpBans)
			riskRoute.POST("/ip_bans", controller.AddIpBan)
			riskRoute.POST("/ip_bans/batch_import", controller.BatchImportIpBans)
			riskRoute.PUT("/ip_bans/batch", controller.BatchUpdateIpBans)
			riskRoute.PUT("/ip_bans/:id", controller.UpdateIpBan)
			riskRoute.GET("/ip_bans/:id/users", controller.GetIpBanRelatedUsers)
			riskRoute.DELETE("/ip_bans/:id", controller.DeleteIpBan)
		}

		logRoute.Use(middleware.CORS(), middleware.CriticalRateLimit())
		{
			logRoute.GET("/token", middleware.TokenAuthReadOnly(), controller.GetLogByKey)
		}
		groupRoute := apiRouter.Group("/group")
		groupRoute.Use(middleware.AdminAuth())
		{
			groupRoute.GET("/", controller.GetGroups)
		}

		prefillGroupRoute := apiRouter.Group("/prefill_group")
		prefillGroupRoute.Use(middleware.AdminAuth())
		{
			prefillGroupRoute.GET("/", controller.GetPrefillGroups)
			prefillGroupRoute.POST("/", controller.CreatePrefillGroup)
			prefillGroupRoute.PUT("/", controller.UpdatePrefillGroup)
			prefillGroupRoute.DELETE("/:id", controller.DeletePrefillGroup)
		}

		mjRoute := apiRouter.Group("/mj")
		mjRoute.GET("/self", middleware.UserAuth(), controller.GetUserMidjourney)
		mjRoute.GET("/", middleware.AdminAuth(), controller.GetAllMidjourney)

		taskRoute := apiRouter.Group("/task")
		{
			taskRoute.GET("/self", middleware.UserAuth(), controller.GetUserTask)
			taskRoute.GET("/", middleware.AdminAuth(), controller.GetAllTask)
			taskRoute.GET("/:task_id/artifacts", middleware.UserAuth(), controller.GetDashboardTaskArtifacts)
		}

		vendorRoute := apiRouter.Group("/vendors")
		vendorRoute.Use(middleware.AdminAuth())
		{
			vendorRoute.GET("/", controller.GetAllVendors)
			vendorRoute.GET("/search", controller.SearchVendors)
			vendorRoute.GET("/:id", controller.GetVendorMeta)
			vendorRoute.POST("/", controller.CreateVendorMeta)
			vendorRoute.PUT("/", controller.UpdateVendorMeta)
			vendorRoute.DELETE("/:id", controller.DeleteVendorMeta)
		}

		modelsRoute := apiRouter.Group("/models")
		modelsRoute.Use(middleware.AdminAuth())
		{
			modelsRoute.GET("/sync_upstream/preview", controller.SyncUpstreamPreview)
			modelsRoute.POST("/sync_upstream", controller.SyncUpstreamModels)
			modelsRoute.GET("/missing", controller.GetMissingModels)
			modelsRoute.GET("/", controller.GetAllModelsMeta)
			modelsRoute.GET("/search", controller.SearchModelsMeta)
			modelsRoute.GET("/:id", controller.GetModelMeta)
			modelsRoute.POST("/", controller.CreateModelMeta)
			modelsRoute.PUT("/", controller.UpdateModelMeta)
			modelsRoute.DELETE("/:id", controller.DeleteModelMeta)
		}

		// Deployments (model deployment management)
		deploymentsRoute := apiRouter.Group("/deployments")
		deploymentsRoute.Use(middleware.AdminAuth())
		{
			deploymentsRoute.GET("/settings", controller.GetModelDeploymentSettings)
			deploymentsRoute.POST("/settings/test-connection", controller.TestIoNetConnection)
			deploymentsRoute.GET("/", controller.GetAllDeployments)
			deploymentsRoute.GET("/search", controller.SearchDeployments)
			deploymentsRoute.POST("/test-connection", controller.TestIoNetConnection)
			deploymentsRoute.GET("/hardware-types", controller.GetHardwareTypes)
			deploymentsRoute.GET("/locations", controller.GetLocations)
			deploymentsRoute.GET("/available-replicas", controller.GetAvailableReplicas)
			deploymentsRoute.POST("/price-estimation", controller.GetPriceEstimation)
			deploymentsRoute.GET("/check-name", controller.CheckClusterNameAvailability)
			deploymentsRoute.POST("/", controller.CreateDeployment)

			deploymentsRoute.GET("/:id", controller.GetDeployment)
			deploymentsRoute.GET("/:id/logs", controller.GetDeploymentLogs)
			deploymentsRoute.GET("/:id/containers", controller.ListDeploymentContainers)
			deploymentsRoute.GET("/:id/containers/:container_id", controller.GetContainerDetails)
			deploymentsRoute.PUT("/:id", controller.UpdateDeployment)
			deploymentsRoute.PUT("/:id/name", controller.UpdateDeploymentName)
			deploymentsRoute.POST("/:id/extend", controller.ExtendDeployment)
			deploymentsRoute.DELETE("/:id", controller.DeleteDeployment)
		}
	}
}
