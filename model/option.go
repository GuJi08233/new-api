package model

import (
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/performance_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Option struct {
	Key   string `json:"key" gorm:"primaryKey"`
	Value string `json:"value"`
}

func isRemovedOptionKey(key string) bool {
	// QuotaForInviter: aff 推广返利已下线，仅保留邀请码体系
	// theme.frontend: default 主题已删除，classic 是唯一前端，不再有主题切换
	return strings.HasPrefix(key, "payment_setting.compliance_") ||
		key == "QuotaForInviter" ||
		key == "theme.frontend"
}

func AllOption() ([]*Option, error) {
	var options []*Option
	var err error
	err = ReadDB().Find(&options).Error
	return options, err
}

// ReadOptionValue 直接从主库读一个配置项，库里没有这一项时返回空字符串。多节点部署时，别的节点刚改的配置
// 要等下一次同步才进到本节点的内存；签名这类必须用最新值的操作要现读。
func ReadOptionValue(key string) (string, error) {
	var options []Option
	if err := DB.Where(&Option{Key: key}).Limit(1).Find(&options).Error; err != nil {
		return "", err
	}
	if len(options) == 0 {
		return "", nil
	}
	return options[0].Value, nil
}

func InitOptionMap() {
	common.OptionMapRWMutex.Lock()
	common.OptionMap = make(map[string]string)

	// 添加原有的系统配置
	common.OptionMap["FileUploadPermission"] = strconv.Itoa(common.FileUploadPermission)
	common.OptionMap["FileDownloadPermission"] = strconv.Itoa(common.FileDownloadPermission)
	common.OptionMap["ImageUploadPermission"] = strconv.Itoa(common.ImageUploadPermission)
	common.OptionMap["ImageDownloadPermission"] = strconv.Itoa(common.ImageDownloadPermission)
	common.OptionMap["PasswordLoginEnabled"] = strconv.FormatBool(common.PasswordLoginEnabled)
	common.OptionMap["PasswordRegisterEnabled"] = strconv.FormatBool(common.PasswordRegisterEnabled)
	common.OptionMap["EmailVerificationEnabled"] = strconv.FormatBool(common.EmailVerificationEnabled)
	common.OptionMap["GitHubOAuthEnabled"] = strconv.FormatBool(common.GitHubOAuthEnabled)
	common.OptionMap["LinuxDOOAuthEnabled"] = strconv.FormatBool(common.LinuxDOOAuthEnabled)
	common.OptionMap["TelegramOAuthEnabled"] = strconv.FormatBool(common.TelegramOAuthEnabled)
	common.OptionMap["WeChatAuthEnabled"] = strconv.FormatBool(common.WeChatAuthEnabled)
	common.OptionMap["TurnstileCheckEnabled"] = strconv.FormatBool(common.TurnstileCheckEnabled)
	common.OptionMap["RegisterEnabled"] = strconv.FormatBool(common.RegisterEnabled)
	common.OptionMap["AutomaticDisableChannelEnabled"] = strconv.FormatBool(common.AutomaticDisableChannelEnabled)
	common.OptionMap["AutomaticEnableChannelEnabled"] = strconv.FormatBool(common.AutomaticEnableChannelEnabled)
	common.OptionMap["LogConsumeEnabled"] = strconv.FormatBool(common.LogConsumeEnabled)
	common.OptionMap["GlobalRecordIpLogEnabled"] = strconv.FormatBool(common.IsGlobalRecordIpLogEnabled())
	common.OptionMap["GlobalRecordUaLogEnabled"] = strconv.FormatBool(common.IsGlobalRecordUaLogEnabled())
	common.OptionMap["HideModelMappingForUser"] = strconv.FormatBool(common.IsHideModelMappingForUserEnabled())
	common.OptionMap["DisplayInCurrencyEnabled"] = strconv.FormatBool(common.DisplayInCurrencyEnabled)
	common.OptionMap["DisplayTokenStatEnabled"] = strconv.FormatBool(common.DisplayTokenStatEnabled)
	common.OptionMap["DrawingEnabled"] = strconv.FormatBool(common.DrawingEnabled)
	common.OptionMap["TaskEnabled"] = strconv.FormatBool(common.TaskEnabled)
	common.OptionMap["DataExportEnabled"] = strconv.FormatBool(common.DataExportEnabled)
	common.OptionMap["ChannelDisableThreshold"] = strconv.FormatFloat(common.ChannelDisableThreshold, 'f', -1, 64)
	common.OptionMap["EmailDomainRestrictionEnabled"] = strconv.FormatBool(common.EmailDomainRestrictionEnabled)
	common.OptionMap["EmailAliasRestrictionEnabled"] = strconv.FormatBool(common.EmailAliasRestrictionEnabled)
	common.OptionMap["EmailDomainWhitelist"] = strings.Join(common.EmailDomainWhitelist, ",")
	common.OptionMap["SMTPServer"] = ""
	common.OptionMap["SMTPFrom"] = ""
	common.OptionMap["SMTPPort"] = strconv.Itoa(common.SMTPPort)
	common.OptionMap["SMTPAccount"] = ""
	common.OptionMap["SMTPToken"] = ""
	common.OptionMap["SMTPSSLEnabled"] = strconv.FormatBool(common.SMTPSSLEnabled)
	common.OptionMap["SMTPStartTLSEnabled"] = strconv.FormatBool(common.SMTPStartTLSEnabled)
	common.OptionMap["SMTPInsecureSkipVerify"] = strconv.FormatBool(common.SMTPInsecureSkipVerify)
	common.OptionMap["SMTPForceAuthLogin"] = strconv.FormatBool(common.SMTPForceAuthLogin)
	common.OptionMap["Notice"] = ""
	common.OptionMap["About"] = ""
	common.OptionMap["HomePageContent"] = ""
	common.OptionMap["Footer"] = common.Footer
	common.OptionMap["SystemName"] = common.SystemName
	common.OptionMap["Logo"] = common.Logo
	common.OptionMap["ServerAddress"] = ""
	common.OptionMap["TaskPublicAddress"] = system_setting.TaskPublicAddress
	common.OptionMap["TaskPluginEnabled"] = strconv.FormatBool(constant.TaskPluginEnabled)
	jsplugin.DefaultRegistry.SetEnabled(constant.TaskPluginEnabled)
	common.OptionMap[setting.TaskPluginMarketplaceSourcesKey] = setting.TaskPluginMarketplaceSources2JsonString()
	common.OptionMap[setting.TaskPluginDisabledFactoryKeysKey] = "[]"
	jsplugin.DefaultRegistry.SetDisabledFactoryKeys(nil)
	common.OptionMap["WorkerUrl"] = system_setting.WorkerUrl
	common.OptionMap["WorkerValidKey"] = system_setting.WorkerValidKey
	common.OptionMap["WorkerAllowHttpImageRequestEnabled"] = strconv.FormatBool(system_setting.WorkerAllowHttpImageRequestEnabled)
	common.OptionMap["PayAddress"] = ""
	common.OptionMap["CustomCallbackAddress"] = ""
	common.OptionMap["EpayId"] = ""
	common.OptionMap["EpayKey"] = ""
	common.OptionMap["Price"] = strconv.FormatFloat(operation_setting.Price, 'f', -1, 64)
	common.OptionMap["USDExchangeRate"] = strconv.FormatFloat(operation_setting.USDExchangeRate, 'f', -1, 64)
	common.OptionMap["MinTopUp"] = strconv.Itoa(operation_setting.MinTopUp)
	common.OptionMap["StripeMinTopUp"] = strconv.Itoa(setting.StripeMinTopUp)
	common.OptionMap["StripeApiSecret"] = setting.StripeApiSecret
	common.OptionMap["StripeWebhookSecret"] = setting.StripeWebhookSecret
	common.OptionMap["StripePriceId"] = setting.StripePriceId
	common.OptionMap["StripeUnitPrice"] = strconv.FormatFloat(setting.StripeUnitPrice, 'f', -1, 64)
	common.OptionMap["StripePromotionCodesEnabled"] = strconv.FormatBool(setting.StripePromotionCodesEnabled)
	common.OptionMap["CreemApiKey"] = setting.CreemApiKey
	common.OptionMap["CreemProducts"] = setting.CreemProducts
	common.OptionMap["CreemTestMode"] = strconv.FormatBool(setting.CreemTestMode)
	common.OptionMap["CreemWebhookSecret"] = setting.CreemWebhookSecret
	common.OptionMap["WaffoEnabled"] = strconv.FormatBool(setting.WaffoEnabled)
	common.OptionMap["WaffoApiKey"] = setting.WaffoApiKey
	common.OptionMap["WaffoPrivateKey"] = setting.WaffoPrivateKey
	common.OptionMap["WaffoPublicCert"] = setting.WaffoPublicCert
	common.OptionMap["WaffoSandboxPublicCert"] = setting.WaffoSandboxPublicCert
	common.OptionMap["WaffoSandboxApiKey"] = setting.WaffoSandboxApiKey
	common.OptionMap["WaffoSandboxPrivateKey"] = setting.WaffoSandboxPrivateKey
	common.OptionMap["WaffoSandbox"] = strconv.FormatBool(setting.WaffoSandbox)
	common.OptionMap["WaffoMerchantId"] = setting.WaffoMerchantId
	common.OptionMap["WaffoNotifyUrl"] = setting.WaffoNotifyUrl
	common.OptionMap["WaffoReturnUrl"] = setting.WaffoReturnUrl
	common.OptionMap["WaffoSubscriptionReturnUrl"] = setting.WaffoSubscriptionReturnUrl
	common.OptionMap["WaffoCurrency"] = setting.WaffoCurrency
	common.OptionMap["WaffoUnitPrice"] = strconv.FormatFloat(setting.WaffoUnitPrice, 'f', -1, 64)
	common.OptionMap["WaffoMinTopUp"] = strconv.Itoa(setting.WaffoMinTopUp)
	common.OptionMap["WaffoPayMethods"] = setting.WaffoPayMethods2JsonString()
	common.OptionMap["WaffoPancakeMerchantID"] = setting.WaffoPancakeMerchantID
	common.OptionMap["WaffoPancakePrivateKey"] = setting.WaffoPancakePrivateKey
	common.OptionMap["WaffoPancakeStoreID"] = setting.WaffoPancakeStoreID
	common.OptionMap["WaffoPancakeProductID"] = setting.WaffoPancakeProductID
	common.OptionMap["WaffoPancakeReturnURL"] = setting.WaffoPancakeReturnURL
	common.OptionMap["WaffoPancakeUnitPrice"] = strconv.FormatFloat(setting.WaffoPancakeUnitPrice, 'f', -1, 64)
	common.OptionMap["WaffoPancakeMinTopUp"] = strconv.Itoa(setting.WaffoPancakeMinTopUp)
	common.OptionMap["EthereumEnabled"] = strconv.FormatBool(setting.EthereumEnabled)
	common.OptionMap["EthereumChainId"] = strconv.FormatInt(setting.EthereumChainId, 10)
	common.OptionMap["EthereumContractAddress"] = setting.EthereumContractAddress
	common.OptionMap["EthereumAlchemyWebhookSigningKey"] = setting.EthereumAlchemyWebhookSigningKey
	common.OptionMap["EthereumMinTopUp"] = strconv.Itoa(setting.EthereumMinTopUp)
	common.OptionMap["EthereumRpcUrl"] = setting.EthereumRpcUrl
	common.OptionMap["EthereumConfirmations"] = strconv.Itoa(setting.EthereumConfirmations)
	common.OptionMap["EthereumWalletConnectProjectID"] = setting.EthereumWalletConnectProjectID
	common.OptionMap["EthereumWalletConnectAppName"] = setting.EthereumWalletConnectAppName
	common.OptionMap["EthereumWalletConnectAppDescription"] = setting.EthereumWalletConnectAppDescription
	common.OptionMap["EthereumWalletConnectAppURL"] = setting.EthereumWalletConnectAppURL
	common.OptionMap["EthereumWalletConnectAppIcon"] = setting.EthereumWalletConnectAppIcon
	common.OptionMap["EthereumWalletConnectRelayProxyEnabled"] = strconv.FormatBool(setting.EthereumWalletConnectRelayProxyEnabled)
	common.OptionMap["EthereumWalletConnectPrimaryRelayURL"] = setting.EthereumWalletConnectPrimaryRelayURL
	common.OptionMap["EthereumWalletConnectBackupRelayURL"] = setting.EthereumWalletConnectBackupRelayURL
	common.OptionMap["EthereumSupportedTokens"] = setting.EthereumTokens2JsonString()
	common.OptionMap["TopupGroupRatio"] = common.TopupGroupRatio2JSONString()
	common.OptionMap["Chats"] = setting.Chats2JsonString()
	common.OptionMap["AutoGroups"] = setting.AutoGroups2JsonString()
	common.OptionMap["DefaultUseAutoGroup"] = strconv.FormatBool(setting.DefaultUseAutoGroup)
	common.OptionMap["PayMethods"] = operation_setting.PayMethods2JsonString()
	common.OptionMap["GitHubClientId"] = ""
	common.OptionMap["GitHubClientSecret"] = ""
	common.OptionMap["TelegramBotToken"] = ""
	common.OptionMap["TelegramBotName"] = ""
	common.OptionMap["WeChatServerAddress"] = ""
	common.OptionMap["WeChatServerToken"] = ""
	common.OptionMap["WeChatAccountQRCodeImageURL"] = ""
	common.OptionMap["TurnstileSiteKey"] = ""
	common.OptionMap["TurnstileSecretKey"] = ""
	common.OptionMap["QuotaForNewUser"] = strconv.Itoa(common.QuotaForNewUser)
	common.OptionMap["QuotaForInvitee"] = strconv.Itoa(common.QuotaForInvitee)
	common.OptionMap["InvitationCodeEnabled"] = strconv.FormatBool(common.InvitationCodeEnabled)
	common.OptionMap["InvitationCodePrice"] = strconv.Itoa(common.InvitationCodePrice)
	common.OptionMap["InvitationCodeRewardRatio"] = strconv.Itoa(common.InvitationCodeRewardRatio)
	common.OptionMap["QuotaRemindThreshold"] = strconv.Itoa(common.QuotaRemindThreshold)
	common.OptionMap["PreConsumedQuota"] = strconv.Itoa(common.PreConsumedQuota)
	common.OptionMap["ModelRequestRateLimitCount"] = strconv.Itoa(setting.ModelRequestRateLimitCount)
	common.OptionMap["ModelRequestRateLimitDurationMinutes"] = strconv.Itoa(setting.ModelRequestRateLimitDurationMinutes)
	common.OptionMap["ModelRequestRateLimitSuccessCount"] = strconv.Itoa(setting.ModelRequestRateLimitSuccessCount)
	common.OptionMap["ModelRequestRateLimitTokenCount"] = strconv.FormatInt(setting.ModelRequestRateLimitTokenCount, 10)
	common.OptionMap["ModelRequestRateLimitConcurrency"] = strconv.Itoa(setting.ModelRequestRateLimitConcurrency)
	common.OptionMap["ModelRequestRateLimitGroup"] = setting.ModelRequestRateLimitGroup2JSONString()
	common.OptionMap["ModelRatio"] = ratio_setting.ModelRatio2JSONString()
	common.OptionMap["ModelPrice"] = ratio_setting.ModelPrice2JSONString()
	common.OptionMap["CacheRatio"] = ratio_setting.CacheRatio2JSONString()
	common.OptionMap["CreateCacheRatio"] = ratio_setting.CreateCacheRatio2JSONString()
	common.OptionMap["GroupRatio"] = ratio_setting.GroupRatio2JSONString()
	common.OptionMap["GroupGroupRatio"] = ratio_setting.GroupGroupRatio2JSONString()
	common.OptionMap["UserUsableGroups"] = setting.UserUsableGroups2JSONString()
	common.OptionMap["GroupDescriptions"] = setting.GroupDescriptions2JSONString()
	common.OptionMap["CompletionRatio"] = ratio_setting.CompletionRatio2JSONString()
	common.OptionMap["ImageRatio"] = ratio_setting.ImageRatio2JSONString()
	common.OptionMap["AudioRatio"] = ratio_setting.AudioRatio2JSONString()
	common.OptionMap["AudioCompletionRatio"] = ratio_setting.AudioCompletionRatio2JSONString()
	// 分组级别定价配置
	common.OptionMap["GroupModelPrice"] = ratio_setting.GroupModelPrice2JSONString()
	common.OptionMap["GroupModelRatio"] = ratio_setting.GroupModelRatio2JSONString()
	common.OptionMap["GroupCompletionRatio"] = ratio_setting.GroupCompletionRatio2JSONString()
	common.OptionMap["GroupCacheRatio"] = ratio_setting.GroupCacheRatio2JSONString()
	common.OptionMap["GroupCreateCacheRatio"] = ratio_setting.GroupCreateCacheRatio2JSONString()
	common.OptionMap["GroupImageRatio"] = ratio_setting.GroupImageRatio2JSONString()
	common.OptionMap["GroupAudioRatio"] = ratio_setting.GroupAudioRatio2JSONString()
	common.OptionMap["GroupAudioCompletionRatio"] = ratio_setting.GroupAudioCompletionRatio2JSONString()
	common.OptionMap["GroupBillingMode"] = ratio_setting.GroupBillingMode2JSONString()
	common.OptionMap["GroupBillingExpr"] = ratio_setting.GroupBillingExpr2JSONString()
	common.OptionMap["TopUpLink"] = common.TopUpLink
	//common.OptionMap["ChatLink"] = common.ChatLink
	//common.OptionMap["ChatLink2"] = common.ChatLink2
	common.OptionMap["QuotaPerUnit"] = strconv.FormatFloat(common.QuotaPerUnit, 'f', -1, 64)
	common.OptionMap["RetryTimes"] = strconv.Itoa(common.RetryTimes)
	common.OptionMap["DataExportInterval"] = strconv.Itoa(common.DataExportInterval)
	common.OptionMap["DataExportDefaultTime"] = common.DataExportDefaultTime
	common.OptionMap["DefaultCollapseSidebar"] = strconv.FormatBool(common.DefaultCollapseSidebar)
	common.OptionMap["MjNotifyEnabled"] = strconv.FormatBool(setting.MjNotifyEnabled)
	common.OptionMap["MjAccountFilterEnabled"] = strconv.FormatBool(setting.MjAccountFilterEnabled)
	common.OptionMap["MjModeClearEnabled"] = strconv.FormatBool(setting.MjModeClearEnabled)
	common.OptionMap["MjForwardUrlEnabled"] = strconv.FormatBool(setting.MjForwardUrlEnabled)
	common.OptionMap["MjActionCheckSuccessEnabled"] = strconv.FormatBool(setting.MjActionCheckSuccessEnabled)
	common.OptionMap["CheckSensitiveEnabled"] = strconv.FormatBool(setting.CheckSensitiveEnabled)
	common.OptionMap["DemoSiteEnabled"] = strconv.FormatBool(operation_setting.DemoSiteEnabled)
	common.OptionMap["SelfUseModeEnabled"] = strconv.FormatBool(operation_setting.SelfUseModeEnabled)
	common.OptionMap["ModelRequestRateLimitEnabled"] = strconv.FormatBool(setting.ModelRequestRateLimitEnabled)
	common.OptionMap["CheckSensitiveOnPromptEnabled"] = strconv.FormatBool(setting.CheckSensitiveOnPromptEnabled)
	common.OptionMap["StopOnSensitiveEnabled"] = strconv.FormatBool(setting.StopOnSensitiveEnabled)
	common.OptionMap["SensitiveWords"] = setting.SensitiveWordsToString()
	common.OptionMap["StreamCacheQueueLength"] = strconv.Itoa(setting.StreamCacheQueueLength)
	common.OptionMap["AutomaticDisableKeywords"] = operation_setting.AutomaticDisableKeywordsToString()
	common.OptionMap["AutomaticDisableStatusCodes"] = operation_setting.AutomaticDisableStatusCodesToString()
	common.OptionMap["AutomaticRetryStatusCodes"] = operation_setting.AutomaticRetryStatusCodesToString()
	common.OptionMap["ExposeRatioEnabled"] = strconv.FormatBool(ratio_setting.IsExposeRatioEnabled())

	// 自动添加所有注册的模型配置
	modelConfigs := config.GlobalConfig.ExportAllConfigs()
	for k, v := range modelConfigs {
		common.OptionMap[k] = v
	}

	common.OptionMapRWMutex.Unlock()
	loadOptionsFromDatabase()
}

// loadOptionsFromDatabase 从读取快照开始就持有写入锁，
// 否则回放旧快照会覆盖并发写入刚发布的配置，随后的一致性校验会基于错误状态放行。
func loadOptionsFromDatabase() {
	optionWriteMu.Lock()
	defer optionWriteMu.Unlock()
	options, err := AllOption()
	if err != nil {
		common.SysLog("failed to load options: " + err.Error())
		return
	}
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	// 模拟盘与游戏中心的配置等所有项回放完再整份发布，读取方不会看到新旧混杂的配置。
	defer operation_setting.SyncTradeSetting()
	defer operation_setting.SyncGameSetting()
	defer operation_setting.SyncRiskControlSetting()
	defer operation_setting.SyncIpLocationSetting()
	for _, option := range options {
		value := option.Value
		if option.Key == "ModelRequestRateLimitGroup" {
			if normalized, changed, normErr := setting.NormalizeModelRequestRateLimitGroupJSON(option.Value); normErr == nil && changed {
				// Another instance may have saved new limits since AllOption.
				result := DB.Model(&Option{}).Where(&Option{Key: option.Key, Value: option.Value}).Update("value", normalized)
				if result.Error != nil {
					common.SysLog("failed to upgrade ModelRequestRateLimitGroup option: " + result.Error.Error())
				}
				value = normalized
				if result.RowsAffected == 0 {
					current, readErr := ReadOptionValue(option.Key)
					if readErr != nil || current == "" {
						continue
					}
					value = current
				}
			}
		}
		err := applyOptionToRuntime(option.Key, value)
		if err != nil {
			common.SysLog("failed to update option map: " + err.Error())
		}
	}
}

func SyncOptions(frequency int) {
	for {
		time.Sleep(time.Duration(frequency) * time.Second)
		common.SysLog("syncing options from database")
		loadOptionsFromDatabase()
	}
}

// optionWriteMu 串行化"校验 → 落库 → 发布到运行时"的完整写入过程。
// 一致性校验依赖运行时配置，若两次写入交错，后者可能基于前者尚未发布的状态通过校验。
var optionWriteMu sync.Mutex

func UpdateOption(key string, value string) error {
	if isRemovedOptionKey(key) {
		return nil
	}
	if strings.HasPrefix(key, operation_setting.GameSettingPrefix) {
		return UpdateOptionsBulk(map[string]string{key: value})
	}
	optionWriteMu.Lock()
	defer optionWriteMu.Unlock()
	var err error
	value, err = operation_setting.NormalizeRiskControlOption(key, value)
	if err != nil {
		return err
	}
	if err := operation_setting.ValidateRiskControlOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateIpLocationOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateClientUaRuleOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateTradeOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateGameOption(key, value); err != nil {
		return err
	}
	if err := validateTieredBillingOption(key, value); err != nil {
		return err
	}
	if err := validateQuotaGrantOption(key, value); err != nil {
		return err
	}
	if err := validateBillingModeConsistency(map[string]string{key: value}); err != nil {
		return err
	}
	if key == "ModelRequestRateLimitGroup" {
		if normalized, changed, normErr := setting.NormalizeModelRequestRateLimitGroupJSON(value); normErr == nil && changed {
			value = normalized
		}
	}
	// Save to database first
	option := Option{
		Key: key,
	}
	// https://gorm.io/docs/update.html#Save-All-Fields
	if err := DB.FirstOrCreate(&option, Option{Key: key}).Error; err != nil {
		return err
	}
	option.Value = value
	// Save is a combination function.
	// If save value does not contain primary key, it will execute Create,
	// otherwise it will execute Update (with all fields).
	if err := DB.Save(&option).Error; err != nil {
		return err
	}
	// Update OptionMap
	return updateOptionMap(key, value)
}

// UpdateOptionsBulk persists multiple key/value pairs in a single database
// transaction, then dispatches them through updateOptionMap in one pass. If
// any DB write fails the whole transaction rolls back and no in-memory state
// is touched — safe for callers that must commit a set of related options
// atomically (e.g. payment gateway binding).
func UpdateOptionsBulk(values map[string]string) error {
	optionWriteMu.Lock()
	defer optionWriteMu.Unlock()
	return updateOptionsBulkLocked(values)
}

// UpdateGameSettingFields 保存管理员在游戏管理页改动的几项游戏中心配置。apply 拿到的底稿是数据库里现在的完整配置
// (默认值加上库里存的项)，它把改动合并进去、整理并整份校验，返回要写回的配置项；返回错误时什么都不写。
// 数据库锁覆盖读底稿、合并、校验与落库，多个节点修改同一游戏的不同子字段也不会互相覆盖。
// optionWriteMu 另外保证本节点的提交与运行时发布按顺序执行。
func UpdateGameSettingFields(apply func(setting *operation_setting.GameSetting) (map[string]string, error)) error {
	optionWriteMu.Lock()
	defer optionWriteMu.Unlock()
	var runtimeOptions map[string]string
	err := DB.Transaction(func(tx *gorm.DB) error {
		setting, err := loadGameSettingForUpdate(tx)
		if err != nil {
			return err
		}
		options, err := apply(setting)
		if err != nil {
			return err
		}
		for key := range options {
			if !strings.HasPrefix(key, operation_setting.GameSettingPrefix) {
				return fmt.Errorf("unknown game setting option: %s", key)
			}
		}
		runtimeOptions, err = mergeGameSettingOptions(setting, options)
		if err != nil {
			return err
		}
		return saveOptionsTx(tx, options)
	})
	if err != nil {
		return err
	}
	return publishOptions(runtimeOptions)
}

// loadGameSettingForUpdate 用总开关这一稳定行串行化所有游戏配置写入，再读取数据库里的完整配置。
// 首次保存时也先创建锁行；SQLite 的 INSERT 先取得写锁，MySQL/PostgreSQL 使用共享的行锁工具。
func loadGameSettingForUpdate(tx *gorm.DB) (*operation_setting.GameSetting, error) {
	setting := operation_setting.DefaultGameSetting()
	key := operation_setting.GameSettingPrefix + "enabled"
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Option{
		Key: key, Value: strconv.FormatBool(setting.Enabled),
	}).Error; err != nil {
		return nil, err
	}
	var guard Option
	if err := lockForUpdate(tx).Where(&Option{Key: key}).First(&guard).Error; err != nil {
		return nil, err
	}
	var stored []Option
	if err := tx.Find(&stored).Error; err != nil {
		return nil, err
	}
	current := make(map[string]string)
	for _, option := range stored {
		if field, ok := strings.CutPrefix(option.Key, operation_setting.GameSettingPrefix); ok {
			current[field] = option.Value
		}
	}
	if err := config.UpdateConfigFromMap(setting, current); err != nil {
		return nil, err
	}
	return setting, nil
}

// mergeGameSettingOptions 对数据库底稿合并序列化配置并做完整校验，返回提交后应发布的整份游戏配置。
// 同时发布未修改的字段，避免本节点尚未同步的旧值与刚保存的新值组成无效的提现区间或链配置。
func mergeGameSettingOptions(setting *operation_setting.GameSetting, options map[string]string) (map[string]string, error) {
	changes := make(map[string]string)
	for key, value := range options {
		if field, ok := strings.CutPrefix(key, operation_setting.GameSettingPrefix); ok {
			var err error
			value, err = operation_setting.NormalizeGameOption(key, value)
			if err != nil {
				return nil, err
			}
			if err := operation_setting.ValidateGameOption(key, value); err != nil {
				return nil, err
			}
			options[key] = value
			changes[field] = value
		}
	}
	if err := config.UpdateConfigFromMap(setting, changes); err != nil {
		return nil, err
	}
	if err := operation_setting.ValidateGameSetting(setting); err != nil {
		return nil, err
	}
	values, err := config.ConfigToMap(setting)
	if err != nil {
		return nil, err
	}
	runtimeOptions := make(map[string]string, len(values))
	for key, value := range values {
		runtimeOptions[operation_setting.GameSettingPrefix+key] = value
	}
	return runtimeOptions, nil
}

// updateOptionsBulkLocked 的调用方必须持有 optionWriteMu。
func updateOptionsBulkLocked(values map[string]string) error {
	if len(values) == 0 {
		return nil
	}
	activeValues := make(map[string]string, len(values))
	hasGameSettings := false
	for key, value := range values {
		if isRemovedOptionKey(key) {
			continue
		}
		var err error
		value, err = operation_setting.NormalizeRiskControlOption(key, value)
		if err != nil {
			return err
		}
		if err := operation_setting.ValidateRiskControlOption(key, value); err != nil {
			return err
		}
		if err := operation_setting.ValidateIpLocationOption(key, value); err != nil {
			return err
		}
		if err := operation_setting.ValidateClientUaRuleOption(key, value); err != nil {
			return err
		}
		if err := operation_setting.ValidateTradeOption(key, value); err != nil {
			return err
		}
		if err := operation_setting.ValidateGameOption(key, value); err != nil {
			return err
		}
		if err := validateTieredBillingOption(key, value); err != nil {
			return err
		}
		if err := validateQuotaGrantOption(key, value); err != nil {
			return err
		}
		activeValues[key] = value
		hasGameSettings = hasGameSettings || strings.HasPrefix(key, operation_setting.GameSettingPrefix)
	}
	if len(activeValues) == 0 {
		return nil
	}
	if err := validateBillingModeConsistency(activeValues); err != nil {
		return err
	}
	runtimeOptions := make(map[string]string, len(activeValues))
	for key, value := range activeValues {
		runtimeOptions[key] = value
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if hasGameSettings {
			setting, err := loadGameSettingForUpdate(tx)
			if err != nil {
				return err
			}
			gameOptions, err := mergeGameSettingOptions(setting, activeValues)
			if err != nil {
				return err
			}
			for key, value := range gameOptions {
				runtimeOptions[key] = value
			}
		}
		return saveOptionsTx(tx, activeValues)
	})
	if err != nil {
		return err
	}
	return publishOptions(runtimeOptions)
}

// saveOptionsTx 将一批配置写进调用方的事务；运行时配置必须等提交成功后才能发布。
func saveOptionsTx(tx *gorm.DB, values map[string]string) error {
	for key, value := range values {
		option := Option{Key: key}
		if err := tx.FirstOrCreate(&option, Option{Key: key}).Error; err != nil {
			return err
		}
		option.Value = value
		if err := tx.Save(&option).Error; err != nil {
			return err
		}
	}
	return nil
}

// publishOptions 的调用方持有 optionWriteMu；整批配置提交后才一次发布，读取方不会看到新旧混杂的游戏配置。
func publishOptions(values map[string]string) error {
	var hasRiskSettings, hasIpLocationSettings bool
	for key := range values {
		hasRiskSettings = hasRiskSettings || strings.HasPrefix(key, operation_setting.RiskControlSettingPrefix)
		hasIpLocationSettings = hasIpLocationSettings || strings.HasPrefix(key, operation_setting.IpLocationSettingPrefix)
	}
	// 相关配置在同一写锁内发布，计费读取不会看见新模式配旧表达式。
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	// 模拟盘与游戏中心的配置等这一批全部写完再整份发布：它们的读取方不经过这把锁，逐项发布的话，行情连接可能拿到新地址配旧代理，
	// 提现 worker 可能读到新的链和 RPC 配着旧的代币合约。
	defer operation_setting.SyncTradeSetting()
	defer operation_setting.SyncGameSetting()
	if hasRiskSettings {
		defer operation_setting.SyncRiskControlSetting()
	}
	if hasIpLocationSettings {
		defer operation_setting.SyncIpLocationSetting()
	}
	for k, v := range values {
		if err := applyOptionToRuntime(k, v); err != nil {
			return err
		}
	}
	return nil
}

func updateOptionMap(key string, value string) (err error) {
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	if strings.HasPrefix(key, operation_setting.TradeSettingPrefix) {
		defer operation_setting.SyncTradeSetting()
	}
	if strings.HasPrefix(key, operation_setting.GameSettingPrefix) {
		defer operation_setting.SyncGameSetting()
	}
	if strings.HasPrefix(key, operation_setting.RiskControlSettingPrefix) {
		defer operation_setting.SyncRiskControlSetting()
	}
	if strings.HasPrefix(key, operation_setting.IpLocationSettingPrefix) {
		defer operation_setting.SyncIpLocationSetting()
	}
	return applyOptionToRuntime(key, value)
}

// applyOptionToRuntime 的调用方必须持有 OptionMapRWMutex 写锁。
// 单项更新、批量提交和数据库回放共用相同的运行时发布逻辑。
func applyOptionToRuntime(key string, value string) (err error) {
	if isRemovedOptionKey(key) {
		return nil
	}
	value, err = operation_setting.NormalizeGameOption(key, value)
	if err != nil {
		return err
	}
	if err := operation_setting.ValidateRiskControlOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateIpLocationOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateTradeOption(key, value); err != nil {
		return err
	}
	if err := operation_setting.ValidateGameOption(key, value); err != nil {
		return err
	}
	// 注意：此处不做阶梯计费表达式与客户端 UA 规则的校验。updateOptionMap 同时服务于写入路径
	// （UpdateOption / UpdateOptionsBulk，二者已在入口校验）和 loadOptionsFromDatabase
	// 的加载回放路径。在加载路径上拒绝一个已存在于库中的值，只会让整张表达式 map
	// 静默不载入内存，导致所有 tiered_expr 模型退化为"无表达式"而全部请求失败。
	// 运行期已有 billingexpr.ValidateCost 在预扣费与结算两端兜底，不依赖加载期校验。
	// 客户端 UA 规则同理：整组拒绝会让全部规则失效，改由 SyncClientUaRuleSetting 逐条跳过坏规则。
	common.OptionMap[key] = value

	// 检查是否是模型配置 - 使用更规范的方式处理
	if handleConfigUpdate(key, value) {
		return nil // 已由配置系统处理
	}

	// 处理传统配置项...
	if strings.HasSuffix(key, "Permission") {
		intValue, _ := strconv.Atoi(value)
		switch key {
		case "FileUploadPermission":
			common.FileUploadPermission = intValue
		case "FileDownloadPermission":
			common.FileDownloadPermission = intValue
		case "ImageUploadPermission":
			common.ImageUploadPermission = intValue
		case "ImageDownloadPermission":
			common.ImageDownloadPermission = intValue
		}
	}
	// 注意：不以 Enabled 结尾的布尔开关必须在这里列出，否则下面的 case 永远不会执行，
	// 值只会存进数据库而内存标志保持默认值。
	if strings.HasSuffix(key, "Enabled") || key == "DefaultCollapseSidebar" || key == "DefaultUseAutoGroup" || key == "SMTPForceAuthLogin" || key == "SMTPInsecureSkipVerify" || key == "HideModelMappingForUser" {
		boolValue := value == "true"
		switch key {
		case "PasswordRegisterEnabled":
			common.PasswordRegisterEnabled = boolValue
		case "PasswordLoginEnabled":
			common.PasswordLoginEnabled = boolValue
		case "EmailVerificationEnabled":
			common.EmailVerificationEnabled = boolValue
		case "GitHubOAuthEnabled":
			common.GitHubOAuthEnabled = boolValue
		case "LinuxDOOAuthEnabled":
			common.LinuxDOOAuthEnabled = boolValue
		case "SteamOAuthEnabled":
			common.SteamOAuthEnabled = boolValue
		case "WeChatAuthEnabled":
			common.WeChatAuthEnabled = boolValue
		case "TelegramOAuthEnabled":
			common.TelegramOAuthEnabled = boolValue
		case "TurnstileCheckEnabled":
			common.TurnstileCheckEnabled = boolValue
		case "RegisterEnabled":
			common.RegisterEnabled = boolValue
		case "EmailDomainRestrictionEnabled":
			common.EmailDomainRestrictionEnabled = boolValue
		case "EmailAliasRestrictionEnabled":
			common.EmailAliasRestrictionEnabled = boolValue
		case "AutomaticDisableChannelEnabled":
			common.AutomaticDisableChannelEnabled = boolValue
		case "AutomaticEnableChannelEnabled":
			common.AutomaticEnableChannelEnabled = boolValue
		case "LogConsumeEnabled":
			common.LogConsumeEnabled = boolValue
		case "GlobalRecordIpLogEnabled":
			common.SetGlobalRecordIpLogEnabled(boolValue)
			common.OptionMap[key] = strconv.FormatBool(common.IsGlobalRecordIpLogEnabled())
		case "GlobalRecordUaLogEnabled":
			common.SetGlobalRecordUaLogEnabled(boolValue)
			common.OptionMap[key] = strconv.FormatBool(common.IsGlobalRecordUaLogEnabled())
		case "HideModelMappingForUser":
			common.SetHideModelMappingForUser(boolValue)
		case "DisplayInCurrencyEnabled":
			// 兼容旧字段：同步到新配置 general_setting.quota_display_type（运行时生效）
			// true -> USD, false -> TOKENS
			newVal := "USD"
			if !boolValue {
				newVal = "TOKENS"
			}
			if cfg := config.GlobalConfig.Get("general_setting"); cfg != nil {
				_ = config.UpdateConfigFromMap(cfg, map[string]string{"quota_display_type": newVal})
			}
		case "DisplayTokenStatEnabled":
			common.DisplayTokenStatEnabled = boolValue
		case "DrawingEnabled":
			common.DrawingEnabled = boolValue
		case "TaskEnabled":
			common.TaskEnabled = boolValue
		case "TaskPluginEnabled":
			constant.TaskPluginEnabled = boolValue
			jsplugin.DefaultRegistry.SetEnabled(boolValue)
		case "DataExportEnabled":
			common.DataExportEnabled = boolValue
		case "DefaultCollapseSidebar":
			common.DefaultCollapseSidebar = boolValue
		case "MjNotifyEnabled":
			setting.MjNotifyEnabled = boolValue
		case "MjAccountFilterEnabled":
			setting.MjAccountFilterEnabled = boolValue
		case "MjModeClearEnabled":
			setting.MjModeClearEnabled = boolValue
		case "MjForwardUrlEnabled":
			setting.MjForwardUrlEnabled = boolValue
		case "MjActionCheckSuccessEnabled":
			setting.MjActionCheckSuccessEnabled = boolValue
		case "CheckSensitiveEnabled":
			setting.CheckSensitiveEnabled = boolValue
		case "DemoSiteEnabled":
			operation_setting.DemoSiteEnabled = boolValue
		case "SelfUseModeEnabled":
			operation_setting.SelfUseModeEnabled = boolValue
		case "CheckSensitiveOnPromptEnabled":
			setting.CheckSensitiveOnPromptEnabled = boolValue
		case "ModelRequestRateLimitEnabled":
			setting.ModelRequestRateLimitEnabled = boolValue
		case "StopOnSensitiveEnabled":
			setting.StopOnSensitiveEnabled = boolValue
		case "SMTPSSLEnabled":
			common.SMTPSSLEnabled = boolValue
		case "SMTPStartTLSEnabled":
			common.SMTPStartTLSEnabled = boolValue
		case "SMTPInsecureSkipVerify":
			common.SMTPInsecureSkipVerify = boolValue
		case "SMTPForceAuthLogin":
			common.SMTPForceAuthLogin = boolValue
		case "WorkerAllowHttpImageRequestEnabled":
			system_setting.WorkerAllowHttpImageRequestEnabled = boolValue
		case "DefaultUseAutoGroup":
			setting.DefaultUseAutoGroup = boolValue
		case "ExposeRatioEnabled":
			ratio_setting.SetExposeRatioEnabled(boolValue)
		case "InvitationCodeEnabled":
			common.InvitationCodeEnabled = boolValue
		}
	}
	switch key {
	case "EmailDomainWhitelist":
		common.EmailDomainWhitelist = strings.Split(value, ",")
	case "SMTPServer":
		common.SMTPServer = value
	case "SMTPPort":
		intValue, _ := strconv.Atoi(value)
		common.SMTPPort = intValue
	case "SMTPAccount":
		common.SMTPAccount = value
	case "SMTPFrom":
		common.SMTPFrom = value
	case "SMTPToken":
		common.SMTPToken = value
	case "ServerAddress":
		system_setting.ServerAddress = value
	case "TaskPublicAddress":
		system_setting.TaskPublicAddress = value
	case setting.TaskPluginDisabledFactoryKeysKey:
		jsplugin.DefaultRegistry.SetDisabledFactoryKeys(setting.ParseTaskPluginDisabledFactoryKeys(value))
	case "WorkerUrl":
		system_setting.WorkerUrl = value
	case "WorkerValidKey":
		system_setting.WorkerValidKey = value
	case "PayAddress":
		operation_setting.PayAddress = value
	case "Chats":
		err = setting.UpdateChatsByJsonString(value)
	case "AutoGroups":
		err = setting.UpdateAutoGroupsByJsonString(value)
	case "CustomCallbackAddress":
		operation_setting.CustomCallbackAddress = value
	case "EpayId":
		operation_setting.EpayId = value
	case "EpayKey":
		operation_setting.EpayKey = value
	case "Price":
		operation_setting.Price, _ = strconv.ParseFloat(value, 64)
	case "USDExchangeRate":
		operation_setting.USDExchangeRate, _ = strconv.ParseFloat(value, 64)
	case "MinTopUp":
		operation_setting.MinTopUp, _ = strconv.Atoi(value)
	case "StripeApiSecret":
		setting.StripeApiSecret = value
	case "StripeWebhookSecret":
		setting.StripeWebhookSecret = value
	case "StripePriceId":
		setting.StripePriceId = value
	case "StripeUnitPrice":
		setting.StripeUnitPrice, _ = strconv.ParseFloat(value, 64)
	case "StripeMinTopUp":
		setting.StripeMinTopUp, _ = strconv.Atoi(value)
	case "StripePromotionCodesEnabled":
		setting.StripePromotionCodesEnabled = value == "true"
	case "CreemApiKey":
		setting.CreemApiKey = value
	case "CreemProducts":
		setting.CreemProducts = value
	case "CreemTestMode":
		setting.CreemTestMode = value == "true"
	case "CreemWebhookSecret":
		setting.CreemWebhookSecret = value
	case "WaffoEnabled":
		setting.WaffoEnabled = value == "true"
	case "WaffoApiKey":
		setting.WaffoApiKey = value
	case "WaffoPrivateKey":
		setting.WaffoPrivateKey = value
	case "WaffoPublicCert":
		setting.WaffoPublicCert = value
	case "WaffoSandboxPublicCert":
		setting.WaffoSandboxPublicCert = value
	case "WaffoSandboxApiKey":
		setting.WaffoSandboxApiKey = value
	case "WaffoSandboxPrivateKey":
		setting.WaffoSandboxPrivateKey = value
	case "WaffoSandbox":
		setting.WaffoSandbox = value == "true"
	case "WaffoMerchantId":
		setting.WaffoMerchantId = value
	case "WaffoNotifyUrl":
		setting.WaffoNotifyUrl = value
	case "WaffoReturnUrl":
		setting.WaffoReturnUrl = value
	case "WaffoSubscriptionReturnUrl":
		setting.WaffoSubscriptionReturnUrl = value
	case "WaffoCurrency":
		setting.WaffoCurrency = value
	case "WaffoUnitPrice":
		setting.WaffoUnitPrice, _ = strconv.ParseFloat(value, 64)
	case "WaffoMinTopUp":
		setting.WaffoMinTopUp, _ = strconv.Atoi(value)
	case "WaffoPancakeMerchantID":
		setting.WaffoPancakeMerchantID = value
	case "WaffoPancakePrivateKey":
		setting.WaffoPancakePrivateKey = value
	case "WaffoPancakeReturnURL":
		setting.WaffoPancakeReturnURL = value
	case "WaffoPancakeStoreID":
		setting.WaffoPancakeStoreID = value
	case "WaffoPancakeProductID":
		setting.WaffoPancakeProductID = value
	case "WaffoPancakeUnitPrice":
		setting.WaffoPancakeUnitPrice, _ = strconv.ParseFloat(value, 64)
	case "WaffoPancakeMinTopUp":
		setting.WaffoPancakeMinTopUp, _ = strconv.Atoi(value)
	case "EthereumEnabled":
		setting.EthereumEnabled = value == "true"
	case "EthereumChainId":
		setting.EthereumChainId, _ = strconv.ParseInt(value, 10, 64)
	case "EthereumContractAddress":
		setting.EthereumContractAddress = value
	case "EthereumAlchemyWebhookSigningKey":
		setting.EthereumAlchemyWebhookSigningKey = value
	case operation_setting.GameHotWalletPrivateKeyOption:
		operation_setting.SetGameHotWalletPrivateKey(value)
	case "EthereumMinTopUp":
		setting.EthereumMinTopUp, _ = strconv.Atoi(value)
	case "EthereumRpcUrl":
		setting.EthereumRpcUrl = strings.TrimSpace(value)
	case "EthereumConfirmations":
		setting.EthereumConfirmations, _ = strconv.Atoi(value)
		if setting.EthereumConfirmations < 0 {
			setting.EthereumConfirmations = 0
		}
		// Beyond finality depth a bigger number only delays crediting; a typo
		// here would make every callback answer 503 until Alchemy gives up.
		if setting.EthereumConfirmations > setting.EthereumMaxConfirmations {
			setting.EthereumConfirmations = setting.EthereumMaxConfirmations
		}
	case "EthereumWalletConnectProjectID":
		setting.EthereumWalletConnectProjectID = value
	case "EthereumWalletConnectAppName":
		setting.EthereumWalletConnectAppName = value
	case "EthereumWalletConnectAppDescription":
		setting.EthereumWalletConnectAppDescription = value
	case "EthereumWalletConnectAppURL":
		setting.EthereumWalletConnectAppURL = value
	case "EthereumWalletConnectAppIcon":
		setting.EthereumWalletConnectAppIcon = value
	case "EthereumWalletConnectRelayProxyEnabled":
		setting.EthereumWalletConnectRelayProxyEnabled = value == "true"
	case "EthereumWalletConnectPrimaryRelayURL":
		setting.EthereumWalletConnectPrimaryRelayURL = value
	case "EthereumWalletConnectBackupRelayURL":
		setting.EthereumWalletConnectBackupRelayURL = value
	case "EthereumSupportedTokens":
		// validated lazily via GetEthereumTokens(), just store in OptionMap
	case "TopupGroupRatio":
		err = common.UpdateTopupGroupRatioByJSONString(value)
	case "GitHubClientId":
		common.GitHubClientId = value
	case "GitHubClientSecret":
		common.GitHubClientSecret = value
	case "LinuxDOClientId":
		common.LinuxDOClientId = value
	case "LinuxDOClientSecret":
		common.LinuxDOClientSecret = value
	case "LinuxDOMinimumTrustLevel":
		common.LinuxDOMinimumTrustLevel, _ = strconv.Atoi(value)
	case "SteamWebApiKey":
		common.SteamWebApiKey = value
	case "Footer":
		common.Footer = value
	case "SystemName":
		common.SystemName = value
	case "Logo":
		common.Logo = value
	case "WeChatServerAddress":
		common.WeChatServerAddress = value
	case "WeChatServerToken":
		common.WeChatServerToken = value
	case "WeChatAccountQRCodeImageURL":
		common.WeChatAccountQRCodeImageURL = value
	case "TelegramBotToken":
		common.TelegramBotToken = value
	case "TelegramBotName":
		common.TelegramBotName = value
	case "TurnstileSiteKey":
		common.TurnstileSiteKey = value
	case "TurnstileSecretKey":
		common.TurnstileSecretKey = value
	case "QuotaForNewUser":
		common.QuotaForNewUser, _ = strconv.Atoi(value)
	case "QuotaForInvitee":
		common.QuotaForInvitee, _ = strconv.Atoi(value)
	case "InvitationCodeEnabled":
		common.InvitationCodeEnabled = value == "true"
	case "InvitationCodePrice":
		common.InvitationCodePrice, _ = strconv.Atoi(value)
	case "InvitationCodeRewardRatio":
		common.InvitationCodeRewardRatio, _ = strconv.Atoi(value)
	case "QuotaRemindThreshold":
		common.QuotaRemindThreshold, _ = strconv.Atoi(value)
	case "PreConsumedQuota":
		common.PreConsumedQuota, _ = strconv.Atoi(value)
	case "ModelRequestRateLimitCount":
		setting.ModelRequestRateLimitCount, _ = strconv.Atoi(value)
	case "ModelRequestRateLimitDurationMinutes":
		setting.ModelRequestRateLimitDurationMinutes, _ = strconv.Atoi(value)
	case "ModelRequestRateLimitSuccessCount":
		setting.ModelRequestRateLimitSuccessCount, _ = strconv.Atoi(value)
	case "ModelRequestRateLimitTokenCount":
		if parsed, parseErr := strconv.ParseInt(strings.TrimSpace(value), 10, 64); parseErr == nil && parsed >= 0 {
			setting.ModelRequestRateLimitTokenCount = parsed
		} else {
			setting.ModelRequestRateLimitTokenCount = 0
		}
	case "ModelRequestRateLimitConcurrency":
		if parsed, parseErr := strconv.Atoi(strings.TrimSpace(value)); parseErr == nil && parsed >= 0 {
			setting.ModelRequestRateLimitConcurrency = parsed
		} else {
			setting.ModelRequestRateLimitConcurrency = 0
		}
	case "ModelRequestRateLimitGroup":
		err = setting.UpdateModelRequestRateLimitGroupByJSONString(value)
	case "RetryTimes":
		common.RetryTimes, _ = strconv.Atoi(value)
	case "DataExportInterval":
		common.DataExportInterval, _ = strconv.Atoi(value)
	case "DataExportDefaultTime":
		common.DataExportDefaultTime = value
	case "ModelRatio":
		err = ratio_setting.UpdateModelRatioByJSONString(value)
	case "GroupRatio":
		err = ratio_setting.UpdateGroupRatioByJSONString(value)
	case "GroupGroupRatio":
		err = ratio_setting.UpdateGroupGroupRatioByJSONString(value)
	case "UserUsableGroups":
		err = setting.UpdateUserUsableGroupsByJSONString(value)
	case "GroupDescriptions":
		err = setting.UpdateGroupDescriptionsByJSONString(value)
	case "CompletionRatio":
		err = ratio_setting.UpdateCompletionRatioByJSONString(value)
	case "ModelPrice":
		err = ratio_setting.UpdateModelPriceByJSONString(value)
	case "CacheRatio":
		err = ratio_setting.UpdateCacheRatioByJSONString(value)
	case "CreateCacheRatio":
		err = ratio_setting.UpdateCreateCacheRatioByJSONString(value)
	case "ImageRatio":
		err = ratio_setting.UpdateImageRatioByJSONString(value)
	case "AudioRatio":
		err = ratio_setting.UpdateAudioRatioByJSONString(value)
	case "AudioCompletionRatio":
		err = ratio_setting.UpdateAudioCompletionRatioByJSONString(value)
	case "GroupModelPrice":
		err = ratio_setting.UpdateGroupModelPriceByJSONString(value)
	case "GroupModelRatio":
		err = ratio_setting.UpdateGroupModelRatioByJSONString(value)
	case "GroupCompletionRatio":
		err = ratio_setting.UpdateGroupCompletionRatioByJSONString(value)
	case "GroupCacheRatio":
		err = ratio_setting.UpdateGroupCacheRatioByJSONString(value)
	case "GroupCreateCacheRatio":
		err = ratio_setting.UpdateGroupCreateCacheRatioByJSONString(value)
	case "GroupImageRatio":
		err = ratio_setting.UpdateGroupImageRatioByJSONString(value)
	case "GroupAudioRatio":
		err = ratio_setting.UpdateGroupAudioRatioByJSONString(value)
	case "GroupAudioCompletionRatio":
		err = ratio_setting.UpdateGroupAudioCompletionRatioByJSONString(value)
	case "GroupBillingMode":
		err = ratio_setting.UpdateGroupBillingModeByJSONString(value)
	case "GroupBillingExpr":
		err = ratio_setting.UpdateGroupBillingExprByJSONString(value)
	case "TopUpLink":
		common.TopUpLink = value
	//case "ChatLink":
	//	common.ChatLink = value
	//case "ChatLink2":
	//	common.ChatLink2 = value
	case "ChannelDisableThreshold":
		common.ChannelDisableThreshold, _ = strconv.ParseFloat(value, 64)
	case "QuotaPerUnit":
		common.QuotaPerUnit, _ = strconv.ParseFloat(value, 64)
	case "SensitiveWords":
		setting.SensitiveWordsFromString(value)
	case "AutomaticDisableKeywords":
		operation_setting.AutomaticDisableKeywordsFromString(value)
	case "AutomaticDisableStatusCodes":
		err = operation_setting.AutomaticDisableStatusCodesFromString(value)
	case "AutomaticRetryStatusCodes":
		err = operation_setting.AutomaticRetryStatusCodesFromString(value)
	case "StreamCacheQueueLength":
		setting.StreamCacheQueueLength, _ = strconv.Atoi(value)
	case "PayMethods":
		err = operation_setting.UpdatePayMethodsByJsonString(value)
	case "WaffoPayMethods":
		// WaffoPayMethods is read directly from OptionMap via setting.GetWaffoPayMethods().
		// The value is already stored in OptionMap at the top of this function (line: common.OptionMap[key] = value).
		// No additional in-memory variable to update.
	}
	return err
}

func validateTieredBillingOption(key, value string) error {
	switch key {
	case billing_setting.BillingExprOptionKey:
		return billing_setting.ValidateExprMapJSONString(value)
	case billing_setting.PluginBillingExprOption:
		return billing_setting.ValidatePluginExprMapJSONString(value)
	case "GroupBillingExpr":
		return ratio_setting.ValidateGroupBillingExprJSONString(value)
	default:
		return nil
	}
}

// validateQuotaGrantOption 守住会直接写入钱包的赠送额度配置。QuotaForNewUser
// 在注册时被直接赋给 user.Quota，不经过 applyUserQuotaDelta 的 CAS 条件，越界
// 值会绕过所有增量守卫落进 quota 列。签到奖励区间同理：它是每日发放的直接入账，
// 负数会把签到变成扣费，越界值会让入账在 CAS 处整笔失败。
func validateQuotaGrantOption(key, value string) error {
	switch key {
	case "QuotaForNewUser", "QuotaForInvitee",
		"checkin_setting.min_quota", "checkin_setting.max_quota", "checkin_setting.special_quota":
		quota, err := strconv.Atoi(value)
		if err != nil {
			return fmt.Errorf("%s 必须是整数", key)
		}
		if ValidateWalletQuota(quota) != nil {
			return fmt.Errorf("%s 超出额度有效范围", key)
		}
		return nil
	case "checkin_setting.special_weekday":
		day, err := strconv.Atoi(value)
		if err != nil || day < 1 || day > 7 {
			return fmt.Errorf("%s 必须为 1 到 7", key)
		}
		return nil
	default:
		return nil
	}
}

// handleConfigUpdate 处理分层配置更新，返回是否已处理
func handleConfigUpdate(key, value string) bool {
	parts := strings.SplitN(key, ".", 2)
	if len(parts) != 2 {
		return false // 不是分层配置
	}

	configName := parts[0]
	configKey := parts[1]

	// 获取配置对象
	cfg := config.GlobalConfig.Get(configName)
	if cfg == nil {
		return false // 未注册的配置
	}

	// 更新配置
	configMap := map[string]string{
		configKey: value,
	}
	config.UpdateConfigFromMap(cfg, configMap)

	// 特定配置的后处理
	if configName == "performance_setting" {
		performance_setting.UpdateAndSync()
	} else if configName == "tool_price_setting" {
		operation_setting.RebuildToolPriceIndex()
	} else if configName == "billing_setting" {
		billing_setting.RebuildSpeedTierRatioIndex()
		InvalidatePricingCache()
		ratio_setting.InvalidateExposedDataCache()
	} else if configName == "channel_route_setting" {
		operation_setting.SyncChannelRouteSetting()
	} else if configName == "client_ua_rule_setting" {
		operation_setting.SyncClientUaRuleSetting()
	}
	// 游戏、风控与 IP 归属地配置不在这里逐项发布快照，由配置写入与回放入口
	// 在写完之后整份发布。

	return true // 已处理
}
