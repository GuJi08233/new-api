# new-api 文档索引

查现行玩法看[游戏中心](game-center.md)和[问道世界规则](../pkg/wendao/world.md)。接口、插件、风控、模拟盘和翻译约定见[规范与使用指南](#规范与使用指南)。

## 游戏中心与问道

| 文档 | 内容与代码入口 |
| --- | --- |
| [游戏中心](game-center.md) | 46 个独立入口（8 款支持真人房间）、弱网交互与恢复、统一入座扣币确认、五子棋友谊赛准备与同桌续局、首页恢复条、限流、游戏币钱包与模拟盘划转、提现对账、象棋/斗地主细则、引擎扩展与运营诊断。[前端目录](../web/classic/src/constants/game.constants.js) · [游戏设置](../setting/operation_setting/game_setting.go) |
| [问道世界规则](../pkg/wendao/world.md) | 现行 `SaveSchema = 22` 规则：五个主界面、即时斗法（[`pkg/doufa`](../pkg/doufa/)，含六大灵兽实战协战、守阵古尊与沧溟古鲲双阶首领、捆仙索/日月双轮/降魔禅杖与陨星坠/踏影连斩/万剑归宗/归墟星爆、星渊无尽塔周常词缀爬塔、镜像切磋、秘境神秘祭坛/0–3 劫挑战/20 项祝福）、本命法器四槽装备（+5 注灵/灵宝蜕仙/6 种灵纹附魔/灵韵继承/锁定洗练/五行套装/3 套战斗配装/一键批量熔炼）、万灵图鉴羁绊与灵兽洗髓/一键喂养、洞府 14 级上限/奇经八脉/灵脉聚宝盆/5 座仙府洞天主题/一键收丹、沧澜天地灵潮与四大地域山河奇遇、合体新境（`MaxRealm = 6`）与第六地域归墟海、归墟海 10 节点（含界外星门与太初星君）、免费 10 档月度通行证「问道路引」、48 项仙途图鉴与 41 项称号、风云榜七榜（含法器榜/星渊榜/渡劫榜）、万宝阁器魂交易、宗门苍穹远征/弟子佩印/护山大阵/执事/纪事碑/论剑赛季/下院/师承、仙盟周首领/合力绘阵/灵气相助/藏宝库、游戏币规则与 `DailyRewards=0` / `limited_by` 边界 |
| [问道剧情设定](../pkg/wendao/story.md) | 世界观、人物、五章主线、支线与四大地域奇遇（「药香」「剑庐旧事」「井底回灯」「残炉寻火」「冰碑听剑」「青狐问铃」「归墟海」）与美术方向 |
| 问道测试与演练工具 | [斗法数值模拟](../scripts/wendao-balance/README.md) · [存档表升级演练](../scripts/wendao-upgrade/README.md) · [整站升级演练](../scripts/wendao-site-upgrade/README.md) · [CI 工作流](../.github/workflows/game-check.yml) |

## 规范与使用指南

| 用途 | 文档 | 实现或适用范围 |
| --- | --- | --- |
| 任务插件规范 | [插件入口](plugin-api/README.md) · [Task v1](plugin-api/v1.md) · [类型声明](plugin-api/v1.d.ts) · [JSON Schema](plugin-api/v1.schema.json) | [插件运行时](../pkg/jsplugin/)与[任务路由](../router/task-router.go) |
| 请求处理插件规范 | [Request v1](plugin-api/request-v1.md) | [六阶段钩子与执行逻辑](../relay/requestplugin/)，与任务插件独立 |
| 渠道配置与协议 | [额外设置、透传和限额](channel/other_setting.md) · [Mistral 兼容范围](channel/mistral.md) | [配置字段](../dto/channel_settings.go) · [限额](../model/channel_request_limit.go) · [Mistral 适配器](../relay/channel/mistral/) |
| 接口快照（部分覆盖） | [管理 API](openapi/api.json) · [中转 API](openapi/relay.json) | 两份 OpenAPI 分别列出 131、35 个路径；完整当前路由见 [API](../router/api-router.go) 与 [Relay](../router/relay-router.go) |
| 翻译规范 | [中英术语](i18n/translation-glossary.md) · [法语](i18n/translation-glossary.fr.md) · [俄语](i18n/translation-glossary.ru.md) | 贡献者用词参考，界面译文见[语言包](../web/classic/src/i18n/locales/) |
| 中转接口 | [Gemini 与 OpenAI Decisions](decisions-api.md) | [处理器](../relay/decisions_handler.go) · [路由测试](../router/decisions_test.go) |
| 登录与部署 | [自定义 OAuth PKCE](custom-oauth-pkce.md) · [IO.NET 部署重命名](ionet-client.md) | [OAuth](../controller/oauth.go) · [部署管理](../controller/deployment.go) |
| 管理与风控 | [风控管理](risk-control.md) | [接口](../controller/risk_control.go) · [管理界面](../web/classic/src/pages/RiskControl/) |
| 模拟盘与市场资讯 | [模拟盘钱包、通知与市场资讯](trade-market-data.md) · [游戏币](game-center.md#游戏币与模拟盘) | [划转](../model/trade_transfer.go) · [通知](../service/trade_notify.go) · [资讯](../service/trade_insights.go) |
| 安装与资源 | [宝塔面板部署](installation/BT.md) · [图片资源](images/) | 部署教程与仓库 README 引用的图片 |
