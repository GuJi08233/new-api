# 请求处理插件 API 规范（Request Processing Plugin v1）

本文档定义 `new-api` **请求处理插件（Request Processing Plugin）** 的完整开发契约、运行时沙箱、全部 6 个阶段钩子（`ingress`、`request`、`outbound`、`egress`、`reply`、`report`）、声明式 `effects`、宿主工具函数（`utils.*`）、`utils.fetch` 受控安全模型、插件市场安装规范、日志脱敏规则，以及官方 6 个插件的兼容性状态与上游 `QuantumNous/new-api v1.0.0-rc.52` 的差异对照。

> 本规范与异步任务插件规范（[`v1.md`](./v1.md)、[`v1.d.ts`](./v1.d.ts)、[`v1.schema.json`](./v1.schema.json)）**完全独立**。请求处理插件在中继请求与响应的完整生命周期中执行确定性的内容过滤、PII 脱敏、参数改写、图像无损/有损压缩、自动推理强度选择、受控外部内容审核与异步审计上报，并直接兼容上游 `QuantumNous/new-api-plugins` 全部 6 个官方请求处理插件以及 `liyw0205/newapi-history-guard v0.2.0`。

---

## 1. 概述与任务插件并存边界

请求处理插件与现有任务插件系统共享底层插件存储、市场与管理入口，但在路由、总开关、渠道绑定和执行链路上严格隔离，互不影响：

| 维度 | 任务插件（[`v1.md`](./v1.md)） | 请求处理插件（本文档） |
| :--- | :--- | :--- |
| **角色识别** | 导出 `buildSubmitRequest`（`HasTaskPart()`），无显式 `kind` 字段 | 导出 `ingress` / `request` / `outbound` / `egress` / `reply` / `report` 中任意一个或多个钩子（`HasTransformPart()`），无显式 `kind` 字段 |
| **存储与版本** | 复用 `task_plugins` 表与 `/api/plugin/task/*` 上传、市场安装、版本激活、启停接口，每 30 秒跨节点增量同步 | 复用同一存储、市场、版本与同步机制 |
| **总开关影响** | 受系统设置 `TaskPluginEnabled` 总开关控制 | **不受** `TaskPluginEnabled` 总开关影响（宿主独立读取已启用版本） |
| **渠道绑定** | 绑定到 type-61 任务插件渠道（`ChannelTypeTaskPlugin = 61`，`setting.task_plugin_key`） | 通过实例作用域（全局 / `plugin_scope` / 分组 / 模型）或渠道 `setting.request_plugins` 绑定到任意普通中继渠道；**纯请求处理插件不能绑定到 type-61 渠道**，也不会注册到任务模型或协议路由 |
| **manifest 限制** | 声明 `models`、`fetchMode`、`routes`、`protocols`、`usageSchema` 等任务字段 | 纯请求处理插件（未导出 `buildSubmitRequest`）**禁止**声明任何 task-only 字段（`routes`, `protocols`, `fetchMode`, `submitResponseTypes`, `usageSchema`, `usageExamples`, `usageProfiles`, `auth`, `channelTypes`, `upstreams`） |
| **任务渠道执行** | 在 type-61 任务插件渠道与 `RelayTask` 异步任务链路执行 | **type-61 任务插件渠道与 `RelayTask` 异步任务 / Midjourney / Realtime & Responses WebSocket 默认不执行请求处理插件** |

> **本地渠道类型说明**：本仓库中 `ChannelTypeOA2 = 58`（四合一多协议渠道）、`ChannelTypeTypeSafe = 60`（TypeSafe System One 同步 JSON 中继渠道，按普通中继路径支持请求处理插件）、`ChannelTypeTaskPlugin = 61`（任务插件渠道）。

### 关于异步任务与实时会话的边界

为保障现有任务插件渠道与实时会话路径零回归，`RelayTask`（如 `/v1/videos`、`/v1/tasks/*`）、type-61 任务插件渠道、Midjourney 代理接口以及 Realtime / Responses WebSocket 默认不调用请求处理插件。所有标准 HTTP 中继路径（含流式 SSE 与非流式）均完整覆盖 `ingress`、`request`、`outbound`、`egress`、`reply`、`report` 全生命周期。

---

## 2. 插件格式与运行时沙箱

请求处理插件与任务插件采用相同的模块封装与同步执行模型，并在网络、媒体与文档解析上施加严格隔离：

- **模块格式**：单文件、自包含的**同步 ECMAScript Module（ESM）**，源码上传大小上限为 **8 MiB**。
- **禁用语法与能力**：
  - 禁止 `async`、`await`、`import`、`export ... from`（编译期语法拒绝）；
  - 禁止动态代码编译：`eval`、`new Function` 抛出 `EvalError`（`DisableDynamicCode: true`）；
  - **无文件系统、无 `require`、无环境变量访问**。
- **资源与并发限制**：
  - **引擎与并发池**：复用宿主内置的 `moejs` 池化运行时，默认并发度 `DefaultConcurrency = 8`；
  - **JS 执行超时**：单次钩子 JS CPU 执行默认超时 **`5s`**（`DefaultCallTimeout = 5s`），超时后立即中断并丢弃该运行时实例；
  - **内存限制**：默认 **`512 MiB`**，可通过环境变量 `PLUGIN_MEMORY_LIMIT_MB` 覆盖；每次调用后执行 `ResetAllocation()` / `ReleaseCallData()` 回收内存，超限时归类为 `error_class: "memory"` 并丢弃该运行时实例；
  - **值遍历深度**：JS ↔ Go 边界值遍历深度上限为 `512`。
- **受控外联与槽位归还（`offSlot`）**：
  - `validateConfig`、`request`、`outbound` 阶段**完全禁用网络**，调用 `utils.fetch` 直接抛错；
  - `ingress`、`egress`、`reply`、`report` 阶段在实例未开启 `disable_fetch: true` 时允许通过 `utils.fetch` 发起受控 HTTPS 外联（完整安全模型见第 6.4 节）；
  - 当插件执行 `utils.fetch` 或 `utils.mediaText`（DOCX/PDF 解析）等阻塞 I/O 时，宿主通过 `offSlot` 暂时归还 JS 并发槽位并暂停 `5s` JS CPU 看门狗计时器，防止慢速外调拖垮并发池。

> **安全边界提示**：插件可检查请求与响应内容、提出补丁改写或在授权阶段发起受控 HTTPS 请求。上传、安装市场插件并创建实例属于 Root 管理员级别的信任决策，上线前应审查源码、SHA-256 哈希与外联域名（`allowedHosts` 及配置中的 URL 字段），切勿运行不受信任的插件。

---

## 3. `meta` 契约、`configSchema` 与 `validateConfig(config)`

每个请求处理插件必须导出 `meta` 对象，以及至少一个请求处理钩子（`ingress`、`request`、`outbound`、`egress`、`reply`、`report`）。

```js
export const meta = {
  apiVersion: 1,
  key: "example_guard",
  name: { en: "Example Guard", zh: "示例请求守卫" },
  version: "1.0.0",
  author: { name: "Author", url: "https://example.com" },
  description: {
    en: "Inspect and transform requests and replies",
    zh: "在请求与响应全链路执行检查与安全改写",
  },
  optional: false,
  configSchema: {
    type: "object",
    properties: {
      keywords: {
        type: "string",
        format: "keywords",
        title: { en: "Keyword list", zh: "关键词列表" },
        default: "",
        maxLength: 1048576,
      },
      replies: {
        type: "boolean",
        title: { en: "Check replies", zh: "检查模型回复" },
        default: false,
      },
    },
  },
  samples: [
    {
      name: { en: "Simple OpenAI request", zh: "基础 OpenAI 请求" },
      lang: "zh",
      format: "openai",
      body: {
        model: "gpt-4o",
        messages: [{ role: "user", content: "Hello" }],
      },
      reply: "This is a sample model reply.",
    },
  ],
};
```

### 3.1 `meta` 字段规范

未知的顶层 `meta` 字段将在编译/上传阶段被直接拒绝。

| 字段 | 类型 | 必填 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `apiVersion` | `1` | 是 | 固定为 `1` |
| `key` | `string` | 是 | 唯一插件标识，匹配 `^[a-z0-9][a-z0-9_-]*$`，长度 ≤ 30 字节，不可使用宿主保留 key |
| `name` | `string \| LocalizedText` | 是 | 展示名称；使用 `LocalizedText` 时必须包含 `en`，每语言 ≤ 128 runes |
| `version` | `string` | 是 | 语义化版本号（semver）；同一 `(key, version)` 不可提交不同源码 |
| `author` | `{ name: string, url?: string }` | 是 | `name` 必填；`url` 若填写必须是绝对 `http(s)` URL |
| `description` | `string \| LocalizedText` | 否 | 简介；`LocalizedText` 最多 16 种语言，每语言 ≤ 512 runes |
| `configSchema` | `ConfigSchema` | 否 | 实例配置 JSON Schema（仅请求处理插件允许声明） |
| `optional` | `boolean` | 否 | 默认 `false`；设为 `true` 时，运行时失败将被跳过而不中断请求（`report` 阶段忽略此字段） |
| `scope` | `{ models?: string[], channelTypes?: number[] }` | 否 | 插件声明的目标范围（详见 3.3 节） |
| `samples` | `Sample[]` | 否 | 控制台试运行（Dry Run）预设样本（详见 3.4 节） |
| `website` | `string` | 否 | 插件主页，需为有效 ASCII 主机名的绝对 HTTPS URL（无凭据、空白或反斜杠） |
| `icon` | `string` | 否 | LobeHub 图标名或 `text` / `text:<label>`（≤ 128 字符）；图片 Logo 通过上传接口独立 `icon` 字段提交 |
| `sortPriority` | `number` | 否 | 有符号 32 位整数，默认 `0`，仅用于 UI 排序展示 |
| `allowedHosts` | `string[]` | 否 | 允许 `utils.fetch` 访问的固定外联主机白名单（支持 `host` 或 `host:port`），与实例配置中的 `format: "url"` 主机取并集（详见 6.4 节） |
| `requiredCapabilities` | `string[]` | 否 | 可选能力声明（如 `json-clone@1`、`json-order@1`） |

### 3.2 `configSchema` 规范

无 `configSchema` 时，实例配置仅接受空对象 `{}`。声明 `configSchema` 时需遵循以下约束：

```ts
type ConfigSchema = {
  type: "object";
  properties: Record<string, ConfigField>;
  required?: string[];
};

type ConfigField = {
  type: "string" | "number" | "integer" | "boolean" | "array" | "object";
  title: LocalizedText;                  // 每语言 <= 256 runes（嵌套字段必填）
  description?: LocalizedText;           // 每语言 <= 512 runes
  default?: any;                         // 必须符合当前字段约束
  examples?: any[];                      // 每一项必须符合当前字段约束
  enum?: (string | number)[];            // 去重；string 对应字符串，number/integer 对应数值
  enumTitles?: LocalizedText[];          // 与 enum 一一对应
  minimum?: number;                      // 仅 number / integer
  maximum?: number;                      // 仅 number / integer
  unit?: "byte" | "pixel" | "character" | "second"; // 仅 number / integer（UI 单位提示）
  minLength?: number;                    // 仅 string
  maxLength?: number;                    // 仅 string
  pattern?: string;                      // 仅 string（RE2 正则表达式）
  format?: "textarea" | "regex" | "url" | "password" | "keywords" | "json";
                                         // string: textarea/regex/url/password/keywords; object: json
  items?: ConfigField;                   // 仅 array
  minItems?: number;                     // 仅 array
  maxItems?: number;                     // 仅 array
  uniqueItems?: boolean;                 // 仅 array
  properties?: Record<string, ConfigField>; // 仅 object（保留声明顺序）
  required?: string[];                   // 仅 object，须引用已声明的 properties
  visibleWhen?: Record<string, any | any[]>; // 仅属性字段，用于表单同级条件显隐
};
```

关键校验与运行时转换规则：

- **嵌套深度上限**：`4` 层（顶层 `properties` 中的字段为第 1 层，`items` 与嵌套 `properties` 各增加 1 层）。
- **整数精度**：`integer` 仅接受安全整数（`|n| <= 2^53`）。
- **`format: "url"`**：
  - 非空值（含 `default`）必须为不含 `userinfo` 与 `#fragment` 的绝对 `http(s)` URL；
  - 宿主通过 `ConfigURLHosts(config)` 递归提取所有非空 `format: "url"` 字段的主机，并入该实例的 `utils.fetch` 主机白名单（生产环境执行 `utils.fetch` 时进一步强制 HTTPS 与 SSRF 拦截）。
- **`format: "password"`**：UI 表单按密文输入展示，宿主按普通字符串校验保存；非 Root 管理员查询实例列表时整个 `config` 会被置空脱敏。
- **`format: "keywords"`**：
  - **仅允许声明在顶层 `properties` 上**（不可嵌套在子对象或数组中），按换行分隔非空去重词条（支持大词表，如 `maxLength: 1048576`）；
  - 宿主在 Go 侧预编译 Aho-Corasick 自动机并缓存，传入 `validateConfig` 和所有运行时钩子的 `ctx.config[field]` 会被替换为摘要对象 **`{ count: number, longest: number }`**（`count` 为去重词条数，`longest` 为最长词条的 UTF-16 码元长度），**原始词表绝不进入 JS 堆内存**，插件通过 `utils.keywords(field, text, options)` 执行高速匹配。
- **`visibleWhen`**：仅作为前端表单显隐提示；隐藏字段的值仍会保留并参与校验与默认值填充。API 返回时每个条件值统一规范化为数组形式。
- **默认值与未知字段**：
  - 保存实例时，宿主严格校验字段类型、范围、`enum`、`pattern`、`required`，并对定义了 `properties` 的对象**拒绝未知属性**；
  - 缺失字段自动深拷贝填充 `default`（包括已存在的嵌套对象和数组元素内部）；
  - **版本升级兼容**：若插件升级移除了旧配置字段，已保存的旧实例在下次通过 API 重新保存前需移除已废弃字段（或重置为 `{}` 由默认值补齐）。

### 3.3 `meta.scope`

`meta.scope` 允许插件声明自身适用的模型或渠道类型：

- `models`：最多 100 项，每项 1..128 字符，去重；匹配规则与实例 `models` 一致（去 `@...` 修饰符后精确匹配）。
- `channelTypes`：最多 64 个正整数渠道类型编号，去重。
- `models` 与 `channelTypes` **至少有一项非空**（插件不可声明匹配全部请求，全局生效只能由管理员显式配置）。
- 含 `meta.scope` 的插件不会自动生效，必须由 Root 管理员创建对应实例并确认 `plugin_scope`。运行时需同时满足管理员确认的 `plugin_scope` 与插件当前版本的 `meta.scope`。

### 3.4 `meta.samples`

`meta.samples` 为控制台 Dry Run 试运行提供预设请求与回复样本：

- 最多 **8** 条样本；同一 `lang` 最多 **3** 条（省略 `lang` 视作同一组）。
- `name`：`LocalizedText`，每语言 ≤ 64 字符；`lang`：2~3 位小写字母（可选）。
- `format`：仅限 `"openai"`、`"openai_responses"`、`"claude"`、`"gemini"`。
- `body`：序列化后 ≤ **16 KiB**；可选 `reply`：≤ **4 KiB**（用于试运行 `reply` 钩子）。
- **纯文本约束**：`body` 与 `reply` 中禁止出现 `data:` 前缀字符串、长度 ≥ 100 的纯 base64/URL-safe base64 串、完整 URL、`"[media:N]"` 占位符，以及 `inlineData`/`inline_data`/`fileData`/`file_data`/`type: "base64"` 等内联媒体结构。作为 `content` / `parts` 数组独立元素的 `"[sample-image]"` 允许用作示例图片占位。

### 3.5 `validateConfig(config)`

插件可选导出同步函数 `validateConfig(config)`，用于执行 JSON Schema 无法表达的跨字段校验（例如校验 JS 正则表达式合法性或跨字段上下限）：

```js
export function validateConfig(config) {
  for (let i = 0; i < config.rules.length; i++) {
    const rule = config.rules[i];
    if (rule.type === "regex") {
      new RegExp(rule.pattern);
    }
  }
}
```

- **调用时机**：管理员调用 `PUT /api/request_plugin/instances` 保存实例或执行 Dry Run 校验草稿实例时，在 `configSchema` 校验并补齐默认值之后执行（无 `configSchema` 时传入 `{}`；`format: "keywords"` 字段以 `{ count, longest }` 传入）。
- **沙箱约束**：无 stage、无网络，`utils.fetch` 与 `utils.paramOverride` 均会抛错。
- **返回值与报错**：返回值被忽略；抛出异常时拒绝保存，错误消息截断至 **256 runes** 返回给管理员。导出名为 `validateConfig` 但非函数时插件无法加载。

---

## 4. 全套 6 个阶段钩子契约

宿主按请求与响应生命周期依次调度以下 6 个钩子，所有钩子均为**同步函数**：

| 阶段钩子 | 触发时机 | 入参 | 允许的 `effects` / 动作 | `utils.fetch` | 失败/拦截影响 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`ingress`** | 请求入站校验与预扣费**之前**（以及渠道选定后的 **Late `ingress`**） | `(ctx, req)` | `json.patch`、`media.text` / `continue`、`reject` | 允许（受白名单与 `disable_fetch` 控制） | `reject` 返回 `400`，失败返回 `500`；入口拦截**零计费**且不重试 |
| **`request`** | 单次渠道尝试中，模型映射后、协议转换 `Convert*Request` **之前** | `(ctx, req)`（含 `req.summary`） | `reasoning.set` / `continue`、`reject` | **禁用** | 非 `optional` 失败/拦截终止本次请求并退还预扣费 |
| **`outbound`** | 协议转换完成、渠道 `ParamOverride` **之前** | `(ctx, req)` | `json.patch`、`header.patch`、`media.reencode`、`media.text` / `continue`、`reject` | **禁用** | 非 `optional` 失败/拦截终止本次请求并退还预扣费 |
| **`egress`** | 渠道 `ParamOverride` **之后**、实际发往上游**之前**（透传模式仍运行） | `(ctx, req)` | **严格只读**（仅允许空 `effects`）/ `continue`、`reject` | 允许（受白名单与 `disable_fetch` 控制） | 非 `optional` 失败/拦截终止本次请求并退还预扣费 |
| **`reply`** | 上游返回响应时（非流式整包 JSON 或流式 SSE 增量帧） | `(ctx, res)` | `continue`（含 `mask` / `hold`）、`pass`、`stop` | 允许（受白名单与 `disable_fetch` 控制） | `stop` 中止回复但**保留上游已产生用量的准确计费** |
| **`report`** | 响应结束、计费结算与日志落库**之后**（异步队列） | `(ctx, record)` | 返回值丢弃（只读上报） | 允许（受白名单与 `disable_fetch` 控制） | 永不阻塞或影响客户端响应与计费 |

### 4.1 通用上下文 `ctx` 与 `ctx.format` 协议矩阵

```ts
interface TransformContext {
  stage: "ingress" | "request" | "outbound" | "egress" | "reply" | "report";
  format: RelayFormat;                      // 当前阶段请求/响应体对应的协议格式
  path: string;                             // 客户端入站请求路径，例如 "/v1/responses"
  model: string;                            // 客户端原始请求模型名
  upstreamModel?: string;                   // 映射后的上游模型名（入口 ingress 阶段可能为空）
  group?: string;                           // 当前生效分组（auto 组结算后取实际分组）
  channel?: { id: number; type: number };   // 当前渠道 ID 与渠道类型编号（入口 ingress 阶段为空）
  attempt: number;                          // 当前重试序号，首次尝试为 0
  user?: { id: number; username: string };  // 发起请求的用户（dry_run 为当前管理员）
  token?: { id: number; name: string };     // 发起请求的 API 令牌（dry_run 时省略）
  instance: { id: string; name: string };   // 当前执行的插件实例信息
  config: Readonly<Record<string, any>>;    // 已应用默认值并完成 keywords 摘要替换的配置
}
```

#### `ctx.format` 精确取值矩阵

宿主不对中继格式做前置过滤，所有受支持的 HTTP 中继处理器均接入请求处理插件（无法解析的请求体自动记 `unchecked` 放行）。在 `outbound` / `egress` 阶段 `ctx.format` 为 **`info.GetFinalRequestRelayFormat()`**，精确描述当前 `req.body` 的协议结构；`ctx.path` 始终保持客户端入站路径。

| `ctx.format` 线值 | 典型入站路径（`ctx.path`） | 说明 |
| :--- | :--- | :--- |
| `"openai"` | `/v1/chat/completions`, `/v1/completions`, `/v1/moderations` | OpenAI Chat / Completions / Moderations 协议 |
| `"openai_responses"` | `/v1/responses`, `/v1/responses/input_tokens` | OpenAI Responses 协议（含 Input Tokens 预估接口） |
| `"openai_responses_compaction"` | `/v1/responses/compact` | OpenAI Responses Compaction 接口 |
| `"claude"` | `/v1/messages` | Anthropic Claude Messages 协议 |
| `"gemini"` | `/v1beta/models/*:generateContent`, `:streamGenerateContent`, `:embedContent` 等 | Google Gemini 原生协议 |
| `"embedding"` | `/v1/embeddings` | OpenAI 兼容 Embeddings 协议 |
| `"rerank"` | `/v1/rerank` | Rerank 协议 |
| `"openai_image"` | `/v1/images/generations`, `/v1/images/edits` | JSON 请求体及 `ingress` 阶段的 multipart 图像编辑表单 |
| `"openai_audio"` | `/v1/audio/speech`, `/v1/audio/transcriptions` | JSON 请求体（TTS）及 `ingress` 阶段的 multipart 音频表单 |
| `"typesafe"` | `/v1/systemone`, `/typesafe/v1/systemone` | 本地 TypeSafe System One 协议（`ChannelTypeTypeSafe = 60`） |
| `"openai_decisions"` | `/v1/decisions` | 本地 OpenAI Decisions 协议 |
| `"gemini_decisions"` | `/v1beta/decisions` | 本地 Gemini Decisions 协议 |

> **Chat → Responses 协议桥接说明**：当渠道开启 Chat Completions 经 Responses 桥接（`chatCompletionsViaResponses`）时，桥接前以 `ctx.format = "openai"` 运行 `outbound` 与渠道 `ParamOverride`，桥接转换为 Responses 请求体后再以 `ctx.format = "openai_responses"` 运行 `outbound` 与 `egress`。

#### 多协议渠道专项说明：Mistral 与 OA2

1. **Mistral 渠道（`ChannelTypeMistral = 42`）**：
   - 客户端请求 `/v1/messages`（Claude Messages 入站）时，`ctx.path` 保持 `"/v1/messages"`，但适配器会将请求体转换为 **OpenAI Responses**（默认）或 **OpenAI Chat**（携带 `stop_sequences` 且未强制 Responses 时），因此 `outbound`/`egress` 中 `ctx.format` 为 `"openai_responses"` 或 `"openai"`。
   - 读取 `req.body` 结构时应以 `ctx.format` 为准；若插件仅关心原生 Responses 入口，应同时判断 `ctx.format` 与 `ctx.path`。
2. **OA2 四合一渠道（`ChannelTypeOA2 = 58`）**：
   - OA2 依据入站协议动态分发至 OpenAI（`openai` / `openai_responses` / `openai_responses_compaction` / `openai_decisions`）、Anthropic（`claude`）与 Gemini（`gemini` / `gemini_decisions`）。
   - 绑定到 OA2 渠道的实例必须显式检查 `ctx.format`（及必要时的 `ctx.path`），对不关心的格式返回 `{ action: "continue" }`。

### 4.2 `ingress(ctx, req)` 与 Late `ingress`

`ingress` 面向**客户端原始入站请求**，适合执行前置违禁词过滤（`request-filter`）、PII 脱敏（`request-redact`）与外部内容审核（`content-moderation`）：

- **入站执行时机**：在 `controller/relay.go` 执行参数校验（`GetAndValidateRequest`）与预扣费（`PreConsumeBilling`）**之前**运行。
  - 若 `ingress` 返回 `reject` 或发生非 `optional` 失败，宿主直接返回 HTTP `400` / `500` 并记录错误日志（`channel_id = 0`），**未触发任何预扣费（零计费）且不进行渠道重试**；
  - 若 `ingress` 修改了请求体，宿主将新正文写回 `BodyStorage`（超过 `MAX_REQUEST_BODY_MB` 返回 HTTP `413`），后续请求解析、Token 估算、预扣费与重试均使用修改后的正文。
- **JSON 与 Multipart 表单支持（`req.form`）**：
  - 支持 `application/json*` / `*+json` 请求体，以及带有合法 boundary 的 `multipart/form-data` 请求体；其他无法解析的内容类型记 `unchecked: true` 放行。
  - 当请求为 `multipart/form-data` 时：
    - `req.form` 设为 `true`，`req.body` 为表单 UTF-8 文本字段构成的 JSON 对象（重复字段聚合成字符串数组，保持首次出现顺序，跳过非 `7bit`/`8bit`/`binary` 编码与文件 part）；
    - 所有文件 part 自动登记到附件表，可通过 `utils.attachments()`、`utils.media(ref)`、`utils.mediaText(ref)` 读取；
    - **表单改写约束**：仅允许对既有文本字段或数组元素执行 `json.patch` 的 `replace` 操作（新值须为字符串且不可包含原 boundary，键集合与数组长度不可变化），以及 `media.text`（对表单文件保持原样并记 `not_rewritable`）；宿主仅原地替换变动文本 part 的字节，**保留全部未改文件 part、原始 boundary 与行尾换行符（`\r\n` / `\n`）**。
- **入口 `ingress` 守卫**：禁止通过 `json.patch` 修改原始请求中的 `model`、`stream` 字段（违约判定 `guard` 失败）。
- **Late `ingress`（渠道选定后的延迟入站检查）**：
  - 在请求入口阶段，尚未选定渠道，也尚未结算 `auto` 分组，因此渠道绑定（`setting.request_plugins`）、`auto` 分组实例以及声明了 `channelTypes` 的 `plugin_scope` 实例尚未运行；
  - 宿主通过 `Plan.ingressRan` 记录入口已运行过的实例 ID；进入每次渠道尝试的 `Outbound` 阶段时，在执行 `outbound` 钩子之前，先对本次尝试**新纳入作用域**且尚未运行过 `ingress` 的实例补跑一次 `ingress`（`ctx.stage = "ingress"`，此时 `ctx.channel` 与 `ctx.upstreamModel` 均已就绪）；
  - Late `ingress` 除常规守卫外，还会额外强制 **`SameBillingFields` 计费字段保护**（详见 5.1 节）；
  - **透传模式**：开启全局或渠道透传时，Late `ingress` 与 `outbound` 均不执行并记 `unchecked: true`，但 `egress` 仍会对解压/模型改写后的实际 JSON 正文执行只读复核。

### 4.3 `request(ctx, req)`

`request` 在每次渠道尝试中、模型映射完成后且协议转换（`Convert*Request`）**之前**执行（透传模式跳过），用于基于请求结构摘要动态决定推理参数（例如 `auto-reasoning`）：

```ts
interface RequestHookInput {
  summary: {
    messageCount: number;        // 消息/轮次总数
    toolCount: number;           // 工具定义数量（Gemini 展开 functionDeclarations）
    lastUserTextLength: number;  // 最后一条用户消息的 UTF-8 字符数（rune 计数）
    totalTextLength: number;     // 含 system / instructions 在内的全部文本 UTF-8 字符数
    hasImages: boolean;          // 是否包含图片（image_url/input_image/image/inlineData image/* 等）
    reasoningEffort: string;     // 客户端已指定的推理强度（未指定时为 ""）
  };
}
```

- `req.summary` 统一兼容 OpenAI Chat（`messages`）、OpenAI Responses（`input` + `instructions`）、Claude（`messages` + `system`）与 Gemini（`contents` + `systemInstruction`/`system_instruction` + `functionDeclarations`）。
- `request` 阶段允许返回 `reasoning.set` effect（详见 5.3 节）或 `reject`，**禁用 `utils.fetch`**。

### 4.4 `outbound(ctx, req)` 与 `egress(ctx, req)`

- **`outbound(ctx, req)`**：在请求转换完成后、渠道 `ParamOverride` 之前执行。允许返回 `json.patch`、`header.patch`、`media.reencode`、`media.text` 或 `reject`；可使用 `utils.paramOverride`，**禁用 `utils.fetch`**。
- **`egress(ctx, req)`**：在渠道 `ParamOverride` 之后、实际发往上游之前执行（透传模式下亦会运行）。**严格只读**，返回任意非空 `effects` 均判定为 `invalid_effect` 失败；允许使用 `utils.fetch` 执行最终合规复核。

```ts
interface TransformRequest {
  body: any;                        // 解析后的 JSON 文档（保留键序；内联媒体已替换为 "[media:N]"）
  form?: boolean;                   // 仅 multipart/form-data 请求的 ingress 阶段为 true
  headers?: Record<string, string>; // 本次尝试中前面实例通过 header.patch 排队的业务头（绝不含渠道密钥）
  media?: Array<{
    index: number;                  // 与 "[media:N]" 中的 N 对应
    path: string;                   // 媒体字段在 body 中的 RFC 6901 JSON Pointer
    mimeType: string;               // MIME 类型（如 "image/png"）
    bytes: number;                  // 解码后的原始字节大小
    width?: number;                 // 图片宽度（像素，仅可解码图片提供）
    height?: number;                // 图片高度（像素，仅可解码图片提供）
  }>;
}
```

#### 通用请求阶段返回值（`ingress` / `request` / `outbound` / `egress`）

返回值执行**严格字段白名单校验**，出现未定义字段或非法类型判定为 `invalid_result`：

```ts
type TransformResult =
  | {
      action: "continue";
      effects?: Effect[];           // 最多 32 项；egress 阶段必须省略或为 []
      findings?: Finding[];         // 最多 64 项
      notice?: string | LocalizedText;
    }
  | {
      action: "reject";
      code: string;                 // 必填，匹配 ^[a-z0-9_.-]{1,64}$
      message?: string;             // <= 256 字符；缺省为 "Request rejected by policy"
      ruleId?: string;              // <= 256 字符；仅记入管理员日志，绝不暴露给普通用户
      findings?: Finding[];         // 最多 64 项
      notice?: string | LocalizedText;
    };

interface Finding {
  rule: string;                     // 必填，<= 256 字符
  category?: string;                // 可选，<= 256 字符
  path?: string;                    // 可选，<= 256 字符
  count: number;                    // 必填，非负整数
}
```

### 4.5 `reply(ctx, res)`（非流式与流式 SSE）

`reply` 钩子检查并可实时脱敏或阻断上游返回给客户端的模型文本回复，覆盖 **ChatCompletions（`openai`）、Responses（`openai_responses`）、Claude（`claude`）、Gemini（`gemini` `:generateContent` / `:streamGenerateContent`）** 四个端点，支持非流式 JSON 与流式 SSE，并允许使用 `utils.fetch`。

#### 入参与返回值契约

```ts
interface ReplyInput {
  stream: boolean;                  // 是否为流式 SSE 响应
  outputs: Array<{
    index: number;                  // OpenAI choice、Claude content block、Gemini candidate 或 Responses 文本序号
    text: string;                   // 上次保留（held）的尾部文本 + 本次新到达文本
    offset: number;                 // 本实例对该输出已放行的 UTF-16 码元偏移量
    final: boolean;                 // 该输出是否已结束（非流式恒为 true）
  }>;
}

type ReplyResult =
  | {
      action: "continue";
      mask?: Array<{
        index: number;              // 目标 output.index
        start: number;              // UTF-16 起始下标（0 <= start < end <= text.length）
        end: number;                // UTF-16 结束下标
        category?: string;          // 可选分类标签（用于日志统计）
      }>;                           // 单次最多 1024 段；重叠区间合并后统一替换为固定字符串 "***"
      hold?: number;                // 0..8192 UTF-16 码元（默认 0）；保留末尾字符待下轮检查（final=true 时忽略）
      findings?: Finding[];         // 最多 64 项
      notice?: string | LocalizedText;
    }
  | {
      action: "pass";               // 不允许附加其他字段；立即放行暂存文本，本回复后续不再调用此实例
    }
  | {
      action: "stop";               // 中止本次回复
      code: string;                 // 必填，匹配 ^[a-z0-9_.-]{1,64}$
      message?: string;             // <= 256 字符
      ruleId?: string;              // <= 256 字符（仅管理员可见）
      findings?: Finding[];         // 最多 64 项
      notice?: string | LocalizedText;
    };
```

#### 非流式处理（`replyWhole`）

- 仅拦截 `2xx`、未压缩（`Content-Encoding` 为空或 `identity`）且 `Content-Type` 为 `application/json` / `*+json` 的响应；非 2xx 响应原样透传；压缩体、非 JSON 或非常规结构直接透传并标记 `unchecked: true`。
- 按协议抽取文本输出（OpenAI `choices[].message.content`、Responses `output[].content[].text`、Claude `content[].text`、Gemini `candidates[].content.parts[].text` 排除 `thought: true`），所有输出 `final: true` 顺序通过各 `reply` 实例：
  - `continue`：应用 `mask`（替换为 `"***"`），写回原 JSON 并更新 `Content-Length` 后发送给客户端；
  - `pass`：跳过该实例；
  - `stop`（或非 `optional` 失败）：丢弃原响应体，改写为 HTTP **`400` `response_rejected`**（或 `500` `request_plugin_failed`）标准协议错误 JSON（OpenAI `{"error":...}` 或 Claude `{"type":"error","error":...}`）。

#### 流式 SSE 处理（`replyStream`）

- **透传控制帧**：SSE 注释行（`:...`）与 Claude `ping` 事件直接直通透传，保持长连接与保活（兼容本地 `streamKeepAliveWriter`）。
- **调用节奏**：当满足以下任一条件时触发 `reply` 实例管道：
  1. 某输出首段文本到达；
  2. 距上次调用累计新增 **≥ 32** UTF-16 码元；
  3. 输出结束标志到达（`finish_reason`、`content_block_stop`、`message_delta`/`message_stop`、`response.output_text.done`/`response.completed`、`[DONE]`）；
  4. 某非文本控制事件（如 `tool_calls`、`usage`）紧随未检文本到达。
- **滑动窗口保留（`hold`）与有序队列**：
  - 插件返回 `hold: 0..8192`（例如 `request-filter` 按最长关键词长度留尾防跨分片漏检、`request-redact` 留 128 码元匹配 PII、`content-moderation` 留 8192 码元攒 1000 字送审）：宿主扣留末尾 `hold` 个 UTF-16 码元暂不发给客户端（若 `mask` 跨越切分点则整体放行）；
  - 非文本事件在队列中等待其前序文本全部放行后再按原序发出，确保 SSE 帧顺序不被打乱；
  - 需要独立冲刷已放行文本时，宿主按目标协议合成原生 delta 帧；对 Responses 的全文汇总事件（`response.output_text.done`、`response.content_part.done`、`response.output_item.done`、`response.completed` 等）自动将文本字段覆写为**脱敏后的实际已放行文本**，杜绝被 `mask` 的敏感内容在收尾事件中泄漏；
  - **零开销快路径**：当全部 `reply` 实例均返回 `pass`（或 `optional` 失败跳过）且未发生任何 `mask` 时，冲刷队列并切换到零拷贝直通模式。
- **流式中途 `stop`**：
  - 丢弃队列中未发送帧，立即写出协议原生错误中断帧（Claude：`event: error\ndata: <json>\n\n`；OpenAI / Responses / Gemini：`data: <json>\n\ndata: [DONE]\n\n`）并 `Flush()`；
  - 立即取消上游请求子 context，中断上游流式读取；后续残留写入由 `replyWriter` 静默吞掉，保证已输出的 SSE 帧格式完整。

> [!IMPORTANT]
> **计费保真（Billing Preservation）与流式延迟说明（Latency Note）**
> - **计费保真**：无论非流式整包 `stop` 还是流式中途 `stop`，上游模型均已实际产生推理与输出 Token。宿主会确保 handler 正常收尾并将已累计的真实 `usage` 交由 `PostTextConsumeQuota` 完成准确计费与消费日志落库（**不会**将上游已消耗的 Token 误退为免费）。
> - **流式首字与分片延迟**：`reply` 的 `hold` 机制会在服务端缓冲最多 `hold` 个 UTF-16 码元后再向客户端释放。配置较大窗口（如 `content-moderation` 的 `hold: 8192` 攒满 1000 字符送审并等待外部审核 HTTP 响应）会显著增加流式首字延迟（TTFT）与分段吐字间隔；不需要检查回复时建议将插件配置中的 `replies` 保持为 `false`，或通过 `pass` 立即切入零拷贝直通路径。

### 4.6 `report(ctx, record)`（异步后置上报）

`report` 在每次请求完整结束、响应发完、计费结算且消费/错误日志落库后，通过 `defer` 异步触发，适合审计归档、外部告警与自定义可观测性上报：

- **异步执行池与容量上限**：
  - 懒启动固定 **8** 个后台 worker 协程；
  - 有界队列上限：**最多 256 条待处理任务**，且累计缓冲请求+响应数据不超过 **64 MiB**；
  - 队满时立即丢弃新任务并输出限频告警日志（每分钟最多 1 条），**绝不阻塞请求协程**；
  - 响应体采集上限为 **1 MiB**（超限截断并标记 `response.truncated = true`）；因为 `responseCapture` 位于 `replyWriter` 下层，`report` 采集到的是客户端实际收到的最终字节（含 `reply` 脱敏或中断结果）。
- **容错与返回值**：返回值被忽略，`optional` 无影响；执行出错、超时或超内存仅记录脱敏后的后端告警日志（`plugin`、`instance`、`error_class`），不影响任何业务指标。
- **`reportRecord` 结构**：

```ts
interface ReportRecord {
  requestId: string;
  user?: { id: number; username: string };
  token?: { id: number; name: string };
  startedAt: number;                     // 请求开始时间戳（Unix 毫秒）
  durationMs: number;                    // 总耗时（毫秒）
  firstResponseMs?: number;              // 首字/首包响应耗时（毫秒）
  request: {
    body: Record<string, any> | null;    // ingress 之后的 JSON 视图（内联媒体已替换为 "[media:N]"）
    media?: Array<{ index: number; path: string; mimeType: string; bytes: number }>;
  };
  response?: {
    status: number;
    contentType: string;
    stream: boolean;
    body?: any;                          // 非流式：解析后的 JSON 或 UTF-8 文本（二进制或截断时省略）
    events?: Array<{ event?: string; data: any }>; // 流式：解析后的 SSE 事件（已剔除注释与 [DONE]）
    bytes: number;
    truncated?: boolean;                 // 超过 1 MiB 采集上限时为 true
  };
  usage?: {
    promptTokens: number;
    completionTokens: number;
    cacheTokens?: number;
    cacheWriteTokens?: number;
    cacheCreationTokens?: number;
    cacheCreationTokens5m?: number;
    cacheCreationTokens1h?: number;
    cacheCreationTokens12h?: number;
    inputTokensTotal?: number;
    textInput?: number;
    textOutput?: number;
    audioInput?: number;
    audioOutput?: number;
    audioInputTokenCount?: number;
    imageOutput?: number;
    imageCacheTokens?: number;
    imageCount?: number;
  };
  cost: {
    quota: number;                       // 实际扣除配额（整数）
    usd: number;                         // 折合美元（quota / QuotaPerUnit）
  };
  error?: {
    status: number;
    code: string;
    type: string;
    message: string;
  };
  requestPlugins: Array<Record<string, any>>; // 截断后的公共插件动作摘要
}
```

---

## 5. 声明式 `effects` 与安全守卫

插件不直接返回改写后的完整请求体，而是通过声明式 `effects`（单次钩子最多 **32** 项）请求宿主安全执行变更。宿主支持全部 5 类 effect：

### 5.1 `json.patch`（RFC 6902 + Opaque Media 重建 + 计费字段保护）

适用阶段：`ingress`、`outbound`。

```ts
interface JSONPatchEffect {
  type: "json.patch";
  ops: Array<
    | { op: "add"; path: string; value: any }
    | { op: "remove"; path: string }
    | { op: "replace"; path: string; value: any }
    | { op: "move"; from: string; path: string }
    | { op: "copy"; from: string; path: string }
    | { op: "test"; path: string; value: any }
  >;
}
```

- **引擎与硬性边界（`pkg/requestpatch`）**：
  - 完整支持 RFC 6902 全部 6 种操作与 RFC 6901 JSON Pointer 转义（`~1` 表示 `/`，`~0` 表示 `~`）及数组末尾追加索引 `-`；
  - 保留原始 JSON 对象键序；单批 `effects` 中任意一条操作失败（含 `test` 不匹配）时整体回滚；
  - 单次钩子所有 `json.patch` 累计操作数上限 **512**（`MaxOperations = 512`），JSON 嵌套深度上限 **128**；
  - 变更后请求体受 `MAX_REQUEST_BODY_MB`（默认 **128 MiB**）限制，`copy` 深拷贝前实时累计估算字节增量以阻断放大攻击，超限返回 HTTP **`413`**。
- **Opaque Media 占位符与无损重建**：
  1. 宿主在构造 `req.body` 视图前，将内联媒体（`data:<mime>;base64,...`、Claude `type: "base64"` `data`、Gemini `inlineData`/`inline_data` `data`、OpenAI `input_audio` `data`）替换为占位符 `"[media:N]"`，并在 `req.media[N]` 记录元数据。**真实媒体字节绝不进入 JS 引擎**。
  2. `json.patch` 运行在**保留真实媒体字节的原始文档**上；`add` / `replace` / `test` 的 `value` 中禁止出现匹配 `\[media:\d+\]` 的字面量，否则判定 `invalid_effect` 失败。
  3. **原子 `add __scratch` + `copy` + `move` 无损重建范式**：需要重组包含内联媒体的数组（如 `history-guard v0.2.0` 压缩 `/input` 历史，或 `request-redact` 超过 512 ops 时折叠补丁）时：
     - `add` 到不冲突的临时顶层键（如 `/__scratch`），媒体位置先写 `""`；
     - 用 `copy` 从原始真实 Pointer 复制每个需保留的媒体到 `/__scratch/...`（宿主直接复制原始字节）；
     - 用 `move` 将 `/__scratch` 原子移动到目标路径（如 `/input`），同时移除临时键。
     - 扣除首尾 `add` 与 `move` 后，单次原子重建最多可无损复制 **510** 个媒体字段。
- **计费字段保护（`SameBillingFields`）**：
  - 在 `outbound` 以及 Late `ingress` 阶段，`json.patch` 应用前后宿主严格比对以下计费关键字段，**任何增删改均视为 `guard` 违规失败**：
    `model`、`stream`、`stream_options`、`n`、`generationConfig.candidateCount`、`size`、`quality`、`resolution`、`seconds`、`duration`、`service_tier`、`speed`、`reasoning.experimental`。
  - 在入口 `ingress` 阶段强制保护 `model`、`stream` 不被修改。

### 5.2 `header.patch` 与受保护请求头

适用阶段：仅 `outbound`。

```ts
interface HeaderPatchEffect {
  type: "header.patch";
  set?: Record<string, string>;
  remove?: string[];
}
```

- 单条 `header.patch` 修改的请求头总数上限 **64**，单值 ≤ **8192** 字节；
- **受保护请求头清单**（大小写不敏感，尝试 `set` 或 `remove` 均触发 `invalid_effect` 失败）：
  - 认证与帧头：`authorization`、`proxy-authorization`、`cookie`、`host`、`content-length`、`content-type`、`content-encoding`、`x-api-key`、`api-key`、`x-goog-api-key`；
  - RFC 9110 hop-by-hop 头：`connection`、`keep-alive`、`proxy-connection`、`proxy-authenticate`、`te`、`trailer`、`transfer-encoding`、`upgrade`；
  - 动态密钥保护：任何头值包含当前渠道 `info.ApiKey` 的请求头。
- **计费敏感 Beta Token 保护（`SameFastModeBetaTokens`）**：在 `outbound` 与 Late `ingress` 阶段，`header.patch` 对 `anthropic-beta` 的任何 `set` / `remove` 操作均不得增删或改写 `fast-mode-*` token（例如 `fast-mode-2026-02-01`），违约判定为 `guard` 失败；增删其他非 `fast-mode-*` token 不受影响。
- 渠道自身的 `HeadersOverride` 在插件 `header.patch` 之后生效，渠道覆盖胜出并在管理员日志中标记 `headers.overridden`。

### 5.3 `reasoning.set`

适用阶段：仅 `request`。

```ts
interface ReasoningSetEffect {
  type: "reasoning.set";
  effort: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  override?: boolean; // 默认 false；为 true 时覆盖客户端已指定的推理强度
}
```

- 仅当客户端原始请求未指定推理强度（`req.summary.reasoningEffort === ""`）或 `override === true` 时生效；多个实例连续生效时**后者覆盖前者**；
- 宿主按目标协议原生注入到对应请求 DTO（并同步记录到 `info.ReasoningEffort` 与日志中）：
  - **OpenAI Chat**：设置 `reasoning_effort`（含 `"none"`）；
  - **OpenAI Responses**：初始化/更新 `reasoning.effort`（若请求已携带 `reasoning.experimental.persistent`，宿主保持其原样，不注入 `effort` 也不改写为 `disabled`）；
  - **Claude**：`effort === "none"` 关闭 `thinking` 与 `output_config`；其他档位对自适应推理模型设置 `thinking: { type: "adaptive" }` + `output_config.effort`，其余模型设置 `thinking: { type: "enabled", budget_tokens }`；
  - **Gemini**：初始化 `generationConfig.thinkingConfig`，`effort === "none"` 置 `thinkingBudget = 0`，其余档位按模型类型设置 `thinkingLevel` / `thinkingBudget`。

### 5.4 `media.reencode`

适用阶段：仅 `outbound`。用于对请求中的内联图片执行纯 Go 压缩、格式转换与缩放（例如 `image-compress`）。

```ts
interface MediaReencodeEffect {
  type: "media.reencode";
  media: number;                                 // req.media 中的非负整数索引
  format: "auto" | "jpeg" | "png" | "webp";      // 目标输出格式
  quality?: number;                              // 整数 1..100；format === "webp" 时禁止设置！
  maxSide?: number;                              // 整数 16..16384；长边等比缩放上限（draw.CatmullRom）
}
```

- **输入与输出格式**：
  - 支持解码 JPEG、PNG、GIF、WebP；
  - `webp`：使用纯 Go 零 CGo 无损 WebP 编码器（`github.com/MoeForge/moego/webp`），**不允许指定 `quality`**（传 `quality` 判定 `invalid_effect`）；
  - `auto`：检测到透明通道（`!Opaque()`）时输出 `png`，否则输出 `jpeg`；
  - `jpeg`：存在透明通道时以纯白背景（`image.White`）合成；省略 `quality` 时默认 `75`；
  - `png`：标准无损 PNG 编码。
- **静默跳过条件（不报错，保持原图不变）**：
  - 解码前原始媒体字节数 **> 20 MiB**；
  - 图像总像素数 `width * height` **> 40MP（40,000,000 像素）**（对 WebP 同时校验 VP8/VP8L 帧尺寸与 VP8X 画布一致）；
  - **动画 GIF**（流式扫描 GIF 图像块，>1 帧即跳过，避免完整解码）。
- **严格变小才替换（Strictly-Smaller Replacement）**：仅当重编码后字节数**严格小于**原始字节数（`len(output) < len(raw)`）时替换媒体内容，并同步更新对应的 `data:<mime>;base64,...` 前缀或 Claude/Gemini 的兄弟 `mimeType`/`media_type` 字段。
- **并发控制**：同一批次中相邻的 `media.reencode` 并行执行，全局并发度通过环境变量 `IMAGE_REENCODE_CONCURRENCY` 控制（默认 `GOMAXPROCS`）。

### 5.5 `media.text`

适用阶段：`ingress`、`outbound`。用于写回经脱敏或改写的纯文本附件内容（例如 `request-redact` 脱敏上传的 `.txt`/`.md`/`.json` 文件）。

```ts
interface MediaTextEffect {
  type: "media.text";
  media: number;   // 媒体索引 N（对应 "[media:N]"）
  text: string;    // 改写后的 UTF-8 文本，最大 1 MiB（1,048,576 字节）
}
```

- **执行顺序**：在当前钩子返回的 `json.patch` 之前应用；
- **`rewritable` vs `not_rewritable`**：
  - 仅对 **JSON 内联纯文本附件**（`attachment.rewritable === true`）且先前经 `utils.mediaText` 读取时**未被截断**（`truncated === false`）的媒体生效——宿主将其按 UTF-8 编码为 base64 写回原位置（保留原 MIME 类型），附件日志标记 `status: "checked", rewritten: true`；
  - 若目标为**不可重写附件**（PDF、DOCX、图片、音频、视频、multipart 表单上传的文件 part，或已截断读取的文本文件），宿主**保持原文件不变、不判定为失败**，并在日志中记录 `status: "unchecked", reason: "not_rewritable"`；
  - 若 `media` 索引不存在或 `text` 超过 1 MiB，判定 `invalid_effect` 失败。

---

## 6. 宿主工具函数（`utils.*`）与 `utils.fetch` 安全模型

除基础同步工具（`utils.hasCapability`、`utils.json.clone`、`utils.unixNow`、`utils.uuid`、`utils.hmacSHA256`、`utils.jwtSignHS256`、`utils.base64`、`utils.base64URL`、`utils.base64URLDecode`）外，请求处理插件宿主提供以下 6 个专用工具函数：

### 6.0 各阶段可用性矩阵

| 工具函数 | `validateConfig` | `ingress` | `request` | `outbound` | `egress` | `reply` | `report` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `utils.paramOverride` | ✕ | ✕ | ✕ | ✓ | ✕ | ✕ | ✕ |
| `utils.keywords` | ✕ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `utils.attachments` | ✕ | ✓ | ✕ | ✓ | ✓ | ✕ | ✕ |
| `utils.media` | ✕ | ✓ | ✕ | ✓ | ✓ | ✕ | ✕ |
| `utils.mediaText` | ✕ | ✓ | ✕ | ✓ | ✓ | ✕ | ✕ |
| `utils.fetch` | ✕ | ✓\* | ✕ | ✕ | ✓\* | ✓\* | ✓\* |

> \* `utils.fetch` 受主机白名单、生产 HTTPS-only、无条件 SSRF 防护与实例级 `disable_fetch` 开关共同约束。

### 6.1 `utils.paramOverride(body, override)`

- **可用阶段**：仅 `outbound`（其他阶段调用直接抛错）。
- **语义**：在宿主 Go 侧执行与渠道 `ParamOverride` 相同的条件覆盖规则引擎（`body` 与 `override` 均须为非数组 JSON 对象），向条件表达式暴露 `model`、`upstream_model`、`original_model`、`using_group`、`request_path`、`format`、`retry_index`、`is_retry`、`retry`、`channel_id`、`channel_type`，但**刻意置空 `request_headers` 与 `header_override`，绝不暴露渠道密钥或敏感头**。
- **返回值**：
  ```ts
  type ParamOverrideResult =
    | {
        body: Record<string, any>;
        headers?: { set?: Record<string, string>; remove?: string[] };
      }
    | {
        reject: { code: string; message: string }; // 触发 DSL return_error 时返回
      };
  ```

### 6.2 `utils.keywords(field, text, options?)`

- **签名**：`utils.keywords(field: string, text: string, options?: { caseSensitive?: boolean }): string[]`
- **配合 `format: "keywords"` 使用**：
  - `field` 必须是插件顶层 `configSchema.properties` 中声明了 `format: "keywords"` 的配置字段名；
  - 插件内 `ctx.config[field]` 为脱敏摘要 **`{ count: number, longest: number }`**（原词表不进入 JS 内存）；
  - Go 侧基于 `github.com/anknown/ahocorasick` 惰性编译并缓存大小写敏感/不敏感两套自动机，按 **4096 runes** 分块重叠窗口（重叠 `longest - 1` runes）扫描 `text`；
  - 返回去重后的命中原词数组，按首次命中结束位置排序，单次最多返回 **32** 条（`maxKeywordMatches = 32`）。

### 6.3 `utils.attachments()`、`utils.media(ref)` 与 `utils.mediaText(ref, options?)`

#### `utils.attachments()`

按请求体顺序（及随后的 multipart 表单文件顺序）返回所有附件与媒体引用列表，**绝不主动下载远程 URL**：

```ts
interface AttachmentInfo {
  ref?: string;        // 本地内联媒体或表单文件的引用 "[media:N]"；远程 URL / file_id 无 ref
  kind: "image" | "document" | "audio" | "video" | "other";
  mime: string;        // MIME 类型
  size?: number;       // 原始字节大小（仅本地媒体）
  filename?: string;   // 文件名（若请求提供）
  url?: string;        // 远程 URL 引用（仅非内联 URL 引用，宿主不会抓取）
  path: string;        // 请求体中的 JSON Pointer 或表单字段路径
  rewritable?: true;   // 仅内联 JSON 纯文本文件为 true（PDF/DOCX/图片/表单文件不设此项）
}
```

#### `utils.media(ref)`

查询单个本地媒体引用（如 `"[media:0]"`）的元数据，不存在时返回 `null`：

```ts
interface MediaInfo {
  kind: "image" | "document" | "audio" | "video" | "other";
  mime: string;
  size: number;
  filename?: string;
  width?: number;      // 可解码图片的宽度（像素）
  height?: number;     // 可解码图片的高度（像素）
  rewritable?: true;
}
```

#### `utils.mediaText(ref, options?)`

从本地纯文本、DOCX 或 PDF 文档附件中提取可读文本（运行在 `offSlot` 下，不计入 5s JS CPU 超时）：

- **参数**：`options?: { maxChars?: number }`，范围 `1..131072`（默认 **131072**，即 **128 KiB** UTF-16 码元）。
- **缓存与预算**：同一请求内按内容哈希缓存提取结果，全请求累计文本提取预算上限为 **512 KiB** UTF-16 码元（`524,288`）。
- **支持的文档格式与硬化限制**：
  - **纯文本**（`text/*`、`*+json`、`*+xml` 及常见代码/配置文件 MIME 与扩展名）：流式解码 UTF-8（含 BOM）与 UTF-16 LE/BE（含 BOM）；检测到 NUL 字节视为二进制返回 `unreadable`。
  - **DOCX**（`application/vnd.openxmlformats-officedocument.wordprocessingml.document` / `.docx`）：使用标准库 `archive/zip` + `encoding/xml` 流式解析 `word/document.xml`（XML 上限 **32 MiB**、嵌套深度上限 **256**）。
  - **PDF**（`application/pdf` / `.pdf`）：使用纯 Go `github.com/ledongthuc/pdf` 配合硬化预检器与 `ToUnicode` CMap 解析器，限制 **≤ 100 页**、**≤ 200,000 对象**、**深度 ≤ 64**、**单流 ≤ 4 MiB / 累计 ≤ 32 MiB**；加密 PDF 返回 `unreadable`。
  - **PDF / DOCX 通用资源硬限制**：单文件 **≤ 10 MiB**、单文件解析超时 **3s**、进程级文档解析并发度 **2**、等待槽位超时 **5s**。
  - **不支持的格式**：`.doc`、`.xls`/`.xlsx`、`.ppt`/`.pptx`、`.odt`、`.rtf`、`.epub` 以及图片/音频/视频均返回 `{ unchecked: "unsupported" }`。
- **返回值与 `unchecked` 原因枚举**：

```ts
type MediaTextResult =
  | { text: string; truncated: boolean }
  | { unchecked: "unsupported" | "no_text" | "too_large" | "unreadable" | "limit" | "busy" }
  | null; // 未知 ref
```

| `unchecked` 原因 | 含义 |
| :--- | :--- |
| `"unsupported"` | 媒体类型不支持文本提取（如图片、音视频、旧版 `.doc`/`.xlsx` 等） |
| `"no_text"` | 文档解析成功但未提取到有效文本（如纯扫描件 PDF） |
| `"too_large"` | PDF / DOCX 文件大小超过 **10 MiB** 上限 |
| `"unreadable"` | 文件损坏、加密 PDF、含 NUL 字节的伪装文本或触发 PDF/DOCX 安全预检限制 |
| `"limit"` | 超出单请求 **512 KiB** UTF-16 文本提取总预算 |
| `"busy"` | 进程级文档解析并发池（2 槽位）等待超过 **5s** |
| `"reference"` | （仅日志摘要）非内联远程 URL / `file_id` 引用，宿主不下载远程文件 |
| `"not_rewritable"` | （仅日志摘要）对非纯文本、表单文件或已截断读取的附件下发了 `media.text` |

### 6.4 `utils.fetch(request)` 与纵深安全模型

`utils.fetch` 允许请求处理插件在授权阶段调用外部审核或审计服务（例如官方 `content-moderation` 插件调用 OpenAI Moderation API）。本宿主对 `utils.fetch` 实施**默认拒绝、纵深防御**的严格安全模型：

#### 函数签名

```ts
interface PluginFetchRequest {
  url: string;                          // 绝对 HTTPS URL，<= 64 KiB，不含 userinfo 与 #fragment
  method?: "GET" | "HEAD" | "POST";     // 默认 "GET"；请求处理钩子允许 POST
  headers?: Record<string, string>;     // 最多 64 个头，单值 <= 8192 字节
  body?: string;                        // 可选请求体（展开 [media:N] 前 <= 1 MiB）
  responseType?: "json" | "bytes";      // 默认 "json"（优先解析 JSON，否则返回文本）；"bytes" 返回 ArrayBuffer
}

interface PluginFetchResponse {
  status: number;
  headers: Record<string, string>;      // 规范化头名 -> 首值
  body: any | string | ArrayBuffer;
}
```

#### 安全约束与资源上限

1. **阶段门控与实例级开关（`disable_fetch`）**：
   - 仅在 `ingress`、`egress`、`reply`、`report` 阶段开放；`validateConfig`、`request`、`outbound` 强制禁用；
   - **实例级 `disable_fetch` 开关**：每个插件实例均提供 `disable_fetch` 布尔字段（默认 `false`）。Root 管理员将其设为 `true` 后，无论插件是否声明 `allowedHosts` 或配置了 `format: "url"` 字段，该实例在**所有阶段**均彻底禁用 `utils.fetch`。
2. **主机白名单（`meta.allowedHosts ∪ ConfigURLHosts`）**：
   - 目标 URL 的规范化主机（含非默认端口）必须位于 **`meta.allowedHosts` ∪ 该实例配置中所有非空 `format: "url"` 字段的主机**（例如 `content-moderation` 未声明 `meta.allowedHosts`，由 Root 管理员在 `config.url` 中显式指定并授权审核服务主机）；
   - 禁止 URL 包含 `userinfo`（`user:pass@`）与 `#fragment`，总长度 ≤ **64 KiB**，非白名单主机立即拒绝。
3. **生产环境强制 HTTPS**：
   - 生产运行时严格只允许 **`https://`**，拒绝明文 `http://` 及其他任意协议，防止凭据与用户内容在传输层被明文窃听或篡改。
4. **无条件 SSRF 与 DNS Rebinding 防护**：
   - 独立于系统全局 `EnableSSRFProtection` 开关，强制启用防 SSRF 专用拨号器（`AllowPrivateIp: false, ApplyIPFilterForDomain: true`）：
     - 解析域名全部 A / AAAA 记录并逐一校验，坚决拦截 IPv4/IPv6 私网、回环地址（`127.0.0.0/8`、`::1`）、链路本地与云厂商元数据地址（`169.254.169.254`、`fe80::/10`）、ULA（`fc00::/7`）、保留网段及 IPv4-mapped IPv6；
     - **直接拨号校验通过后的 IP 字面量**，彻底阻断 DNS Rebinding 攻击。
5. **禁止自动跟随重定向**：
   - 底层客户端配置 `CheckRedirect: http.ErrUseLastResponse`，将 `3xx` 响应原样交还插件，杜绝通过 302 跳转到内网或非白名单域名。
6. **凭据、代理与请求头隔离**：
   - 使用独立 HTTP 客户端，**绝不复用渠道代理，绝不自动附带上游渠道 `ApiKey`、用户网关令牌或客户端原始头**；
   - 拒绝插件设置 `host`、`content-length`、`accept-encoding` 及 RFC 9110 hop-by-hop 请求头；
   - 报错信息仅包含目标主机名，绝不向客户端或日志泄露 URL 路径、查询参数、`config.apiKey` 或响应正文。
7. **硬性资源预算与并发保护**：
   - 单次钩子调用最多 **4** 次请求；
   - 单次请求超时 **15s**，单次钩子调用累计网络耗时上限 **30s**；
   - 请求体（媒体展开前）上限 **1 MiB**；
   - 单次响应体上限 **4 MiB**，单次钩子调用累计响应体上限 **8 MiB**（含失败/部分读取字节）；
   - 等待网络 I/O 时自动让出并发槽位并暂停 5s JS CPU 看门狗。
8. **`[media:N]` 流式展开**：
   - 在携带媒体源的请求阶段（如 `ingress`、`egress`），若插件向 `utils.fetch` 传入 JSON 请求体并在**字符串值**（非对象键）中引用 `"[media:N]"`（例如 `content-moderation` 将图片占位符放入 OpenAI Moderation 请求体），宿主在发送 HTTP 请求时通过 `io.MultiReader` **直接将原始媒体流式展开为 `data:<mime>;base64,...`**；
   - 真实媒体字节始终不进入 JS 引擎；单次请求流式展开上限为 **8 个媒体引用** 且累计解码大小 **≤ 32 MiB**。

---

## 7. 实例作用域、渠道绑定与完整执行链路

### 7.1 插件实例配置

插件上传或从市场安装激活后不会自动介入流量，需由 Root 管理员创建**插件实例**。实例有序持久化在 `options` 表的 `request_plugin_setting.instances` 中（总大小上限 **3 MiB**，禁止通过通用 `PUT /api/option/` 接口改写）：

```json
{
  "id": "rp_a1b2c3d4",
  "name": "Content Moderation",
  "plugin": "content-moderation",
  "enabled": true,
  "global": true,
  "groups": [],
  "models": [],
  "disable_fetch": false,
  "config": {
    "url": "https://api.openai.com/v1/moderations",
    "apiKey": "sk-...",
    "model": "omni-moderation-latest",
    "scope": "last_user",
    "images": true,
    "categories": [],
    "replies": false
  }
}
```

| 字段 | 说明 |
| :--- | :--- |
| `id` | 实例唯一标识；新建留空时自动生成 `rp_<8位随机小写字母数字>` |
| `name` | 实例名称，1..64 runes，非空 |
| `plugin` | 关联插件的 `meta.key`，必须存在且具备请求处理能力 |
| `enabled` | 实例启用开关 |
| `global` | 是否全局生效，**默认 `false`** |
| `groups` | 分组作用域列表；匹配当前生效分组（`auto` 分组结算后按实际生效分组匹配） |
| `models` | 模型作用域列表，去重后最多 100 项（每项 ≤ 128 字符），空数组 `[]` 表示所有模型；按客户端原始模型名去除 `@...` 修饰符后**精确匹配** |
| `disable_fetch` | 可选布尔值，**默认 `false`**；设为 `true` 时彻底禁止该实例在所有阶段调用 `utils.fetch` |
| `config` | 经 `configSchema` 校验、默认值填充及 `validateConfig` 检查后的配置对象 |
| `plugin_scope` | 可选 `{ models?: string[], channel_types?: number[] }`；管理员确认的插件声明范围，与 `global` / `groups` / `models` **互斥**，不可手工绑定到渠道 |

### 7.2 渠道绑定与执行顺序

- **渠道绑定**：在渠道 `setting.request_plugins` 数组中按顺序引用实例 ID（禁止重复、禁止引用不存在的 ID、禁止引用 `plugin_scope != nil` 的实例）。
- **请求级快照**：请求进入 `controller/relay.go` 时立刻快照当前已启用实例、各插件编译版本与加载失败集合（`unloaded`），在整个请求及重试过程中保持一致。
- **确定性顺序与去重**：每个阶段严格按以下顺序收集候选实例并按 `instance.id` 去重：
  1. **全局实例（`global: true`）与 `plugin_scope` 实例**（按实例列表顺序）；
  2. **分组作用域实例**（`groups` 包含当前生效分组，按实例列表顺序）；
  3. **渠道绑定实例**（按渠道 `setting.request_plugins` 顺序）。
- **无匹配零开销**：无任何匹配实例的请求不进入 JS 运行时，也不安装 `replyWriter` / `responseCapture`。

### 7.3 完整 Relay 生命周期流程图

```mermaid
flowchart TD
    A["客户端 HTTP 请求进入 controller/relay.go"] --> B["快照 Plan + 执行 ingress（支持 JSON 与 multipart form；允许 utils.fetch）"]
    B -- "reject 400 / 失败 500 / 超限 413" --> E0["写错误日志（channel_id=0），零计费 + 不重试"]
    B -- "continue（可选写回 BodyStorage）" --> C["GetAndValidateRequest -> GenRelayInfo -> PreConsumeBilling"]
    C --> D["channelLoop 选中渠道 & InitChannelMeta 重置单次尝试状态"]
    D --> E["按需安装 responseCapture（report）+ replyWriter（reply）"]
    E --> F["模型映射 -> 执行 request 钩子（req.summary -> reasoning.set；透传跳过）"]
    F -- "reject / 非 optional 失败" --> ER["返回 HTTP 400/500 + SkipRetry；不惩罚渠道 + 全额退预扣费 + 写错误日志"]
    F -- "continue" --> G{"是否开启请求体透传？（全局或渠道 PassThroughBodyEnabled）"}

    G -- "否（标准转换路径）" --> H["DeepCopy -> Convert*Request -> Marshal -> RemoveDisabledFields"]
    H --> I["执行 Late ingress（新命中渠道/auto 组实例）-> outbound（json.patch / header.patch / media.reencode / media.text）"]
    I -- "reject / 非 optional 失败" --> ER
    I -- "continue" --> J["渠道 ParamOverride（渠道覆盖胜出）"]
    J --> K["执行 egress（严格只读；允许 utils.fetch）"]

    G -- "是（透传路径）" --> P["Late ingress 与 outbound 记 unchecked；读取解压/模型改写后的明文 JSON 体"]
    P --> K

    K -- "reject / 非 optional 失败" --> ER
    K -- "continue" --> L["DoRequest（应用 header.patch -> 渠道 HeadersOverride）"]
    L --> M["DoResponse（经 replyWriter 执行非流式/SSE reply 检查、mask/hold/stop）"]
    M --> N{"上游失败且满足换渠道重试条件?"}
    N -- "是" --> D
    N -- "否" --> O["finishReply -> PostTextConsumeQuota 计费结算 -> 写入消费/错误日志"]
    O --> Q["defer requestplugin.Report（8-worker 异步队列，上限 256 任务 / 64 MiB）"]
```

### 7.4 重试换渠道隔离与错误/计费语义

- **重试换渠道隔离**：每次重试都基于 `ingress` 之后的客户端正文重新 `DeepCopy` 并执行新渠道的协议转换与插件流水线；`InitChannelMeta` 每次换渠道时清空 `RequestPluginHeaders`、`RequestPluginRecord` 等单次尝试状态，绝不将上一渠道的变更带入下一渠道。
- **Reject 与运行时失败语义汇总**：

| 场景 | HTTP 状态码与错误码 | 返回给客户端的消息 | 换渠道重试 | 渠道健康度 | 计费与退款 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`ingress` / `request` / `outbound` / `egress` 返回 `reject`** | `400` / `request_rejected` | `<message 或 "Request rejected by policy"> (code: <code>)` | **否**（`SkipRetry`） | 不惩罚 | **不计费**（入口未预扣；中继阶段全额退还预扣额度） |
| **`ingress` / `request` / `outbound` / `egress` 非 `optional` 失败** | `500` / `request_plugin_failed`（超体积 `413`） | `"A request plugin failed"`（绝不泄露堆栈、配置或原文） | **否**（`SkipRetry`） | 不惩罚 | **不计费**（全额退还预扣额度） |
| **`reply` 返回 `stop`** | 非流式 `400` / `response_rejected`；流式写协议错误帧并中断 | `<message 或 "Response rejected by policy"> (code: <code>)` | **否** | 不惩罚 | **正常按上游实际用量计费** |
| **`reply` 非 `optional` 失败** | 非流式 `500` / `request_plugin_failed`；流式写错误帧并中断 | `"A request plugin failed"` | **否** | 不惩罚 | **正常按上游实际用量计费** |
| **`optional: true` 任意阶段失败** | 正常继续 | 无错误返回；后端记录脱敏告警与 `error_class` | 按正常流程 | 无影响 | 按正常流程 |
| **已启用但加载失败（`unavailable`）** | `500` / `request_plugin_failed`（fail-closed，除非 `optional: true`） | `"A request plugin failed"` | **否** | 不惩罚 | **不计费** |

---

## 8. 官方与第三方插件市场工作流

请求处理插件与任务插件统一接入插件市场，支持浏览、按类型筛选（全部 / 任务插件 / 请求处理插件）、一键安全安装与一键升级。

### 8.1 默认官方源与第三方源管理

- **默认预置官方市场源**（`TaskPluginMarketplaceSources`）：
  1. `https://www.newapi.ai/api/v1/plugins/index.json`（Official）
  2. `https://raw.githubusercontent.com/QuantumNous/new-api-plugins/main/index.json`（GitHub）
- **第三方源配置**：Root 管理员可通过管理界面或 `GET/PUT /api/plugin/task/marketplace/sources` 添加、编辑或移除自定义第三方市场索引源（要求绝对 `http(s)` URL）。

### 8.2 市场索引结构（`indexVersion: 1`）

```json
{
  "indexVersion": 1,
  "name": "New API Official Plugins",
  "plugins": [
    {
      "key": "content-moderation",
      "task": false,
      "provider": false,
      "transform": true,
      "name": { "en": "Content Moderation", "zh": "内容审核" },
      "description": { "en": "...", "zh": "..." },
      "iconFile": { "path": "plugins/tasks/content-moderation/icon.svg", "sha256": "<64-hex>" },
      "latest": "1.0.0",
      "versions": [
        {
          "version": "1.0.0",
          "path": "plugins/tasks/content-moderation/1.0.0/plugin.js",
          "sha256": "<64-hex>",
          "minApiVersion": 1,
          "kind": "task",
          "allowedHosts": [],
          "readme": { "path": "...", "sha256": "<64-hex>" },
          "changelog": { "path": "...", "sha256": "<64-hex>" }
        }
      ]
    }
  ],
  "revoked": [
    { "sha256": "<64-hex>", "key": "example", "reason": { "en": "Security advisory", "zh": "安全通告" } }
  ]
}
```

- **能力标识**：市场页根据 `task`、`provider`、`transform` 布尔标志准确区分任务插件与请求处理插件（官方索引中 6 个请求处理插件的 `transform` 均为 `true`），同时兼容第三方索引将 `versions[].kind` 标为 `"task"`、`"request"` 或 `"transform"`。
- **撤销黑名单（`revoked`）**：命中 `revoked[].sha256` 的版本将被市场前端直接拦截并展示安全警示，禁止安装。

### 8.3 同源下载、双重 SHA-256 校验与安装前安全审查

1. **同源解析**：插件源码 `versions[].path` 与图标 `iconFile.path` 均相对于索引 URL 解析，且**强制同源（`resolved.origin === indexUrl.origin`）**，防止索引指向不可信第三方主机。
2. **安装前安全审查弹窗**：Root 管理员点击安装或升级后，界面在提交前强制呈现完整审查信息：
   - 插件类型标签（任务插件 / 请求处理插件）与目标版本号；
   - **网络外联权限声明**：列出 `allowedHosts` 域名清单，若为空则明确提示无固定外联域名（或提示外部 URL 可能来自实例 `format: "url"` 配置，受 HTTPS、SSRF 拦截及实例 `disable_fetch` 管控）；
   - **SHA-256 完整性校验结果**：前端通过 WebCrypto 对下载的源码与 `iconFile` 分别计算 SHA-256 并与索引比对，**哈希不匹配时硬阻断安装**；
   - **可展开完整源码审查视图**：允许管理员在安装前通读完整 `plugin.js` 源码。
3. **服务端二次校验**：点击确认后将 `source`、`sourceSha256`、`icon` 提交至 `POST /api/plugin/task`，后端再次校验源码大小 ≤ 8 MiB、重算并比对 `sha256(source) == sourceSha256`、执行编译与 `ValidateV1Meta` 检查，通过后落库并立即触发同步。

---

## 9. 日志脱敏规范、Dry Run 与权限模型

### 9.1 日志分层与隐私红线

消费日志与错误日志的 `other` JSON 分为**公共安全摘要**与**管理员明细**两层：

1. **公共摘要 `other.request_plugins`**（用户与管理员均可见）：
   - 仅记录有实际动作的实例（产生变更、`findings`、`masked`、`reasoning_effort`、`media` 压缩、`attachments`、`reject`/`stop`、失败或 `unchecked`）；
   - 上限 **32 条**且总大小不超过 **8 KiB**，超出截断并在末尾追加 `{"truncated": n}`；
   - 字段包含：`plugin`、`name`（多语言映射）、`stage`、`findings`、`masked?`（脱敏次数）、`reasoning_effort?`、`media?`（`from/to` 字节与 MIME 摘要）、`attachments?`（checked/unchecked 脱敏摘要）、`rejected?: { code }`、`unchecked?`、`notice?`。

2. **管理员明细 `other.admin_info.request_plugins`**（仅管理员可见，`model.formatUserLogs` 对非管理员自动剥离整段 `admin_info`）：
   - 记录每个执行步骤的完整运维轨迹：`{ instance, name, plugin, version, stage, action, rule?, effects, findings?, changes?, headers?, media?, attachments?, reasoning_effort?, duration_ms, error_class? }`；
   - `changes` 仅记录操作类型、路径与脱敏值摘要（长字符串与敏感信息仅记 `{ type, length }`）；`headers` 仅记录头名称列表 `{ set, remove, overridden }`，不含头值。

> **隐私红线（强约束）**：
> - 无论公共日志、管理员日志还是后端运行日志，**绝不写入**：对话历史原文、模型回复原文、被脱敏或替换的旧值、附件提取正文、外部审核请求/响应正文、请求头值、渠道 API 密钥或实例 `config.apiKey`。
> - 公共日志与客户端错误响应**绝不暴露** `ruleId`、插件异常堆栈或原始抛错文本；服务端运行日志仅记录 `instance`、`plugin`、`stage` 与 `error_class`。

### 9.2 管理 API 与权限模型

| HTTP 接口 | 权限要求 | 说明 |
| :--- | :--- | :--- |
| `GET/POST/PUT /api/plugin/task/*`、`DELETE /api/plugin/task/:key/versions/:version` | `RootAuth()`（仅 Root） | 插件上传（含 `sourceSha256` 二次校验）、版本激活/回滚、启停、删除；返回 `task`、`transform`、`transform_hooks`、`config_schema`、`optional`、`scope`、`samples` |
| `GET/PUT /api/plugin/task/marketplace/sources` | `RootAuth()`（仅 Root） | 查询与配置官方及第三方插件市场源列表 |
| `GET /api/task_plugin_options` | `AdminAuth()` + `authz.TaskPluginBind` | 返回可供绑定的插件选项（请求处理插件不受 `TaskPluginEnabled` 隐藏） |
| `GET /api/request_plugin/instances` | `AdminAuth()` + `authz.TaskPluginBind` | 查询实例列表；**当 `role < RoleRootUser` 时自动将 `instance.config` 置空脱敏**，防止普通管理员读取 `apiKey` 等配置 |
| `PUT /api/request_plugin/instances` | `RootAuth()`（仅 Root） | 全量替换保存有序实例列表（含 `disable_fetch`），执行 `configSchema` 校验、默认值填充与 `validateConfig` |
| `POST /api/request_plugin/dry_run` | `RootAuth()`（仅 Root） | 沙箱试运行请求处理链路（支持可选样本 `reply` 预览 `reply` 钩子输出、`reasoning_effort`、`media` 与 `attachments`），不发上游、不计费 |
| `POST/PUT /api/channel/`（修改 `setting.request_plugins`） | `authz.ChannelSensitiveWrite` | 渠道敏感字段保护，无 `channel:sensitive_write` 权限的普通管理员无法修改渠道插件绑定 |

---

## 10. 官方 6 个插件及社区插件兼容性状态

以下官方插件（来自 `QuantumNous/new-api-plugins` / 上游 `v1.0.0-rc.52`）及社区代表性插件均**无需修改任何源码**即可直接通过市场或手动上传安装并完整运行：

| 插件 | 导出钩子 | 使用的宿主能力 | 兼容状态 | 运行说明 |
| :--- | :--- | :--- | :--- | :--- |
| **`param-override`**（官方） | `outbound` | `utils.paramOverride`、`json.patch`、`header.patch` | **完全兼容（未修改源码）** | 支持条件覆盖、数组头尾 diff 保留 `[media:N]`、`header.patch` 与 `return_error` 转为 `reject` |
| **`request-filter`**（官方） | `validateConfig`、`ingress`、`egress`、`reply` | `utils.keywords`（`format: "keywords"`）、`utils.attachments`、`utils.mediaText`、`reply` `hold`/`stop`/`pass` | **完全兼容（未修改源码）** | 支持大词表 Aho-Corasick、正则（含 `(?i)`）、纯文本/DOCX/PDF 附件扫描与流式回复截断 |
| **`request-redact`**（官方） | `validateConfig`、`ingress`、`egress`、`reply` | `utils.attachments`、`utils.mediaText`、`json.patch`（超 512 ops 折叠）、`media.text`、`reply` `mask` + `hold: 128` | **完全兼容（未修改源码）** | 支持 6 类内置 PII 脱敏、纯文本附件重写、PDF/DOCX `finalCheck` 拒绝或 `not_rewritable` 标记、流式回复实时打码 |
| **`image-compress`**（官方） | `outbound` | `req.media`（含 `width`/`height`）、`media.reencode`（`webp`/`auto`/`jpeg`/`png`）、`optional: true` | **完全兼容（未修改源码）** | 支持无损 WebP 与有损缩放压缩，严格变小时才替换，自动跳过 >20 MiB / >40MP / 动画 GIF |
| **`auto-reasoning`**（官方） | `request` | `req.summary`、`reasoning.set`、`optional: true` | **完全兼容（未修改源码）** | 按消息数、工具数、字符数、图片自动设定推理强度，适配 OpenAI / Responses / Claude / Gemini |
| **`content-moderation`**（官方） | `ingress`、`reply` | `utils.fetch`（`POST` + `[media:N]` 流式展开）、`utils.attachments`、`utils.mediaText`、`reply` `stop` + `hold: 8192` | **完全兼容（未修改源码）** | 生产环境审核地址须为公网可达 `https://`（受 SSRF 防护与实例 `disable_fetch` 开关约束）；内置 `/v1/moderations` 防自循环 |
| **`liyw0205/newapi-history-guard v0.2.0`**（社区） | `validateConfig`、`outbound`、`egress` | `json.patch`（`add __scratch` + `copy` + `move` 保留内联图片）、`SameBillingFields` | **完全兼容（未修改源码）** | 完整支持 Responses 历史压缩、透传模式 `egress` 复核与多协议渠道（含 Mistral / OA2） |

---

## 11. 与上游 `QuantumNous/new-api v1.0.0-rc.52` 的差异对照

本宿主已完整对齐上游 `QuantumNous/new-api v1.0.0-rc.52` 的 6 阶段钩子、`utils.*`、`effects` 与插件市场契约。下表仅列出本仓库**刻意保留**的差异项：

| 特性 / 维度 | 上游 `QuantumNous/new-api v1.0.0-rc.52` | 本宿主（当前实现） | 设计考量与兼容性说明 |
| :--- | :--- | :--- | :--- |
| **`utils.fetch` 传输与 SSRF 防护策略** | 允许 `http://` 与 `https://`，不强制阻断私网/回环/云元数据 IP（允许调用内网自建审核服务） | 生产环境**强制仅允许 `https://`**，并**无条件启用 SSRF 与 DNS Rebinding 防护**（拦截私网、回环、链路本地及云元数据 IP，禁止重定向） | 默认安全优先，阻断恶意或误配置插件探测内网与云元数据；官方云端 HTTPS 审核接口（如 `https://api.openai.com/v1/moderations`）开箱即用 |
| **实例级网络总开关（`disable_fetch`）** | 实例模型中无单实例禁用网络字段 | 在插件实例配置中新增可选字段 **`disable_fetch`**（默认 `false`），开启后禁止该实例在所有阶段调用 `utils.fetch` | 纯增量本地安全增强，带 `omitempty` 完全向后兼容上游配置结构 |
| **type-61 任务插件渠道与异步/实时会话** | 在 `/v1/tasks/*`、视频/Midjourney 提交及 Responses/Realtime WebSocket 上执行部分钩子 | **type-61 任务插件渠道、`RelayTask` 异步任务、Midjourney 代理与 Realtime / Responses WebSocket 默认不执行请求处理插件** | 保障现有任务插件渠道与实时会话零回归；标准 HTTP 中继全链路（流式与非流式）完整支持 |
| **本地扩展中继格式与渠道编号** | 标准上游格式；type-60 为 New API 聚合渠道，type-61 为任务插件渠道 | 额外支持本地格式 **`typesafe`**、**`openai_decisions`**、**`gemini_decisions`**；渠道编号为 `ChannelTypeOA2 = 58`、`ChannelTypeTypeSafe = 60`、`ChannelTypeTaskPlugin = 61` | 上游插件按自身关注的 `ctx.format` 处理、对未知格式返回 `continue` 即可无缝兼容；声明 `meta.scope.channelTypes` 时以本仓库 `constant/channel.go` 为准 |
