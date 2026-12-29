# new-api 游戏中心

游戏中心默认关闭，管理员可在 root 游戏管理中逐个开放游戏。前端仅在 `web/classic/`。

[首页玩法分区](../web/classic/src/constants/game.constants.js)与[前端注册表 `GAME_PAGES`](../web/classic/src/pages/Games/registry.js)共列出 **161 个独立入口**，其中技巧游戏占 139 个，下注游戏占 13 个，对战游戏占 8 个，多人奖池占 1 个。[后端配置](../setting/operation_setting/game_setting.go)的 `gameRuleSpecs` 有 **162 条游戏规则**，与前端配置顺序 `GAME_ORDER` 中的 162 个标识一一对应。问道的九幽秘境 `wendao` 和宗门大比 `wendao_tournament` 分开结算，共用问道入口。

按[免费领奖规则测试](../setting/operation_setting/game_setting_test.go)统计，**147 款免费游戏 = 140 款技巧游戏 + 7 款人机对战**。技巧游戏按领奖规则计数，问道的两项玩法各计一款。8 款对战游戏中，只有石头剪刀布（`rps`）不提供人机对战。

第 77–84 款游戏的题目生成器和问道部分存档视图的性能实测见[微审报告](perf-sync-w18.md)。

## 首页、大厅与游玩体验

- **首页恢复条**：[游戏中心首页](../web/classic/src/pages/Games/index.jsx)在搜索、最近游玩和收藏之前，仅在存在可操作项目时展示紧凑恢复条：优先列出仍在计时的真人对战房间（复用 `GET /api/game/lobby` 的 `active_rooms` 及倒计时字段），其次展示本设备待提交街机录像（`usePendingReplay`）和进行中的秘境探索状态，避免逐款发起请求。
- **发现与奖励筛选**：[首页目录](../web/classic/src/pages/Games/GameHubCatalog.jsx)支持按名称、说明或标识搜索，与结算方式及「今日可领」筛选组合，顶部汇总当日剩余免费领奖次数，卡片标注可领次数或已领满，「随机一款」优先挑仍可领奖的游戏。收藏与最近 8 款记录按账号保存在浏览器，仅展示服务端开放的游戏。
- **联机大厅**：`/games/lobby` 与 `GET /api/game/lobby` 返回公开等待房 `rooms` 与本人未结束房 `active_rooms`（支持 `game` 筛选）。关闭游戏和私密房间仅对参与者提供恢复入口；游戏中心关闭后已有对局仍可继续。
- **反馈与辅助**：`common/sound.js` 现场合成短音效（顶栏统一开关，象棋保留独立落子录音）；`common/effects.jsx` 提供大赢/大奖/奖励到账横幅与余额滚动，尊重 `prefers-reduced-motion`；解谜游戏在浏览器按账号记录本机最佳；骰子、老虎机、Plinko、轮盘、付费大转盘、百家乐、基诺、赛马支持自动连玩（异常、余额不足、切页或命中大奖自动停止）。
- **单人达日上限说明**：免费技巧与人机结算在达到 `daily`、`ip` 或 `total` 限额时，结果提示明确区分本局达标成绩档与实际到账游戏币。

## 网页请求限流

游戏、模拟盘和控制台接口按 IP 共用 `GLOBAL_API_RATE_LIMIT`（默认每 180 秒 3,000 次），静态资源另计 `GLOBAL_WEB_RATE_LIMIT`（默认每 180 秒 1,200 次），普通搜索按用户限制 `SEARCH_RATE_LIMIT`（默认每 60 秒 120 次），环境变量修改后需重启生效。

游戏操作按用户和操作类型分别计数。挖宝、火箭、高低牌开局和 21 点发牌属于多步下注开局，每项每分钟限 60 次。老虎机旋转、Plinko 投球等单次下注每项每分钟限 120 次。普通开局与结算每项每分钟限 20 次。逐步操作、AI 搜索、轮询及钱包敏感操作另有独立限流，与模型调用限流完全隔离。

## 技巧与解谜游戏

技巧游戏由服务端核验成绩与奖励，并记录有效游玩时长。

- **待结算录像与答案**可在 117 款游戏中恢复。其中 111 款见[卫生守卫清单](#小游戏卫生守卫)，另 6 款为俄罗斯方块（`tetris`）、`2048`、贪吃蛇（`snake`）、像素鸟（`flappy`）、打砖块（`breakout`）和[恐龙快跑](../controller/game_dino.go)（`dino`）。[本机存储](../web/classic/src/pages/Games/common/gameStorage.js)按账号、游戏、对局隔离，记录有效期为 2 小时。多数游戏使用 [usePendingReplay](../web/classic/src/pages/Games/common/usePendingReplay.js) 或 [usePuzzleStorage](../web/classic/src/pages/Games/common/usePuzzleStorage.js)，部分游戏直接管理提交记录。断网或遇到 503 时保留待提交内容，确认结算或明确拒绝后清理。
- **[熄灯谜题](../controller/game_lightsout.go)**（`lightsout`）沿用原有键名与领奖配置。开局与恢复只公开会话编号和初始灯盘（`grid`、`size`、`par`）。浏览器保存点击序列，通关时提交到 `/api/game/lightsout/finish`。服务端从初始灯盘回放，接受所有在步数和用时限制内将灯全部熄灭的解法。旧版按步保存的未完成对局需要重新开局。
- **[汉诺塔](../controller/game_hanoi.go)**（`hanoi`）有 4、5、6 层，最少需要 15、31、63 步。默认关闭，启用后从 5 层起奖，每日累计有效时长达到 180 秒可领 1 币。最优解另得「最简步数大师」徽章。浏览器按账号保存步序，刷新后由 `GET /state` 核对对局。通关时 `POST /finish` 提交 `session_id`、`difficulty` 和最多 512 对从 0 开始编号的 `moves`（每对为 `[起点, 终点]`）。服务端回放整局，要求总耗时至少为步数乘以 250 毫秒，计奖时长最多为最优步数乘以 6 秒。重试须提交首次结算的相同步序。旧版 `/action` 已停用，升级前按步提交的旧对局需重新开局。
- **逐步解谜类**：24 点（`twentyfour`）、猜数字（`bulls`）、数织（`nonogram`）、倒水排序（`watersort`）、一笔画（`onestroke`）、宝石消除（`match3`）、接水管（`pipes`）、[华容道](../controller/game_klotski.go)（`klotski`），以及扫雷（`minesweeper`）、数独（`sudoku`）、记忆翻牌（`memory`）、数字华容道（`puzzle15`）、连连看（`pairlink`）、[每日推箱子](../pkg/sokoban/sokoban.go)（`sokoban`，8 套经可解校验的模板）。
- **弱网连续操作反馈**：记忆翻牌点击后立即进入翻牌等待态并标注目标牌，失败时收起未确认牌面并重新同步；数织通过[逐步解谜队列](../web/classic/src/pages/Games/common/useStepPuzzle.js)支持拖动即时预览与按版本顺序提交，队列未清空前阻止撤销/重置越过待确认步，失败时停止后续队列并回滚到服务端局面。
- **自然超时与存储降级**：扫雷、数独、数字华容道对浏览器存储异常安全降级；数独撤销同步恢复候选笔记；连连看自然超时由 `timeout` 交服务端核实，`finish` 仅用于主动放弃；色块漫染（`flood`）生成时校验贪心可解性。

### 逻辑谜题与多解判定

下表九款游戏都在 `/api/game/{游戏标识}` 下提供 `POST /start`、`GET /state` 和 `POST /finish`。开局和恢复只给出公开题面与对局信息，生成种子、示例解留在服务端。验收时按原题逐条验证约束，**任何满足条件的解都可通关**，无需与生成器的解相同。首次结算还要核对所属对局、难度或关卡、有效期和实际用时。下表中的边长按三档难度排列，用时下限与计入免费奖励进度的时长上限分别计算。

| 游戏与校验器 | 核心玩法 | 首次结算的最低用时 |
| --- | --- | --- |
| [数字涂色](../pkg/mosaic/mosaic.go) `mosaic` · 5/7/9 | 每个数字等于以自身为中心的 3×3 范围内黑格数，边角只数盘内格，0 也是线索 | 全盘格数除以 4，向上取整到秒 |
| [数一谜题](../pkg/hitori/hitori.go) `hitori` · 5/6/7 | 涂黑后行列内白格数字不重复，黑格不能共边，白格须上下左右连成一片 | 全盘格数除以 4，向上取整到秒 |
| [彩区皇后](../pkg/queens/queens.go) `queens` · 6/7/8 | 每行、列、彩区各一枚皇冠，八邻域内不得相邻，允许相隔多格的皇冠处在同一对角线 | 每枚皇冠 1 秒 |
| [蓄水池谜题](../pkg/aquarium/aquarium.go) `aquarium` · 5/6/7 | 满足行列水格数，同一水箱由下往上填水，同一高度被隔开的部分也要同步 | 每格 0.25 秒 |
| [双色数独](../pkg/takuzu/takuzu.go) `takuzu` · 6/8/10 | 保留给定格，每行每列两色等量、无同色三连，任意两行或两列都不能完全相同 | 每个待填格 0.5 秒 |
| [帐篷与树](../pkg/tents/tents.go) `tents` · 6/7/8 | 满足行列数量，帐篷不能共边或碰角。用二分图匹配确认每棵树都能独占一顶正交相邻的帐篷 | 10 秒与树数乘以 2 秒取较大值 |
| [星战谜题](../pkg/starbattle/starbattle.go) `starbattle` · 6/7/9 | 每行、列和彩区各放 1/1/2 颗星，星与星不能共边或碰角 | 每颗星 1 秒 |
| [摩天楼数独](../pkg/skyscrapers/skyscrapers.go) `skyscrapers` · 4/5/6 | 每行列楼高 1 至 N 各一次，保留给定楼高，从四边复算非零视野线索，高楼遮住后方矮楼 | 待填格数除以 2，向上取整到秒 |
| [美术馆照明](../pkg/akari/akari.go) `akari` · 7/8/9 | 灯泡只能放在白格，光沿行列传播至墙，白格须全亮，灯泡不能互照，数字墙四邻灯数要吻合 | 全局 1 秒，计时最多 9 分钟 |

[彩区皇后](../controller/game_queens.go)、[蓄水池](../controller/game_aquarium.go)、[帐篷与树](../controller/game_tents.go)、[星战](../controller/game_starbattle.go)、[美术馆照明](../controller/game_akari.go)也接受 `POST /submit`。例如彩区皇后与星战可提交二值矩阵或从 0 起算的坐标对，服务端检查数量、范围与重复坐标。重交同一对局不会再次发奖。

### 新增逻辑益智游戏

下列 75 款均为三档难度的免费技巧游戏。编号沿用开发记录中的免费游戏序号，中英文名称取自首页使用的[简体中文](../web/classic/src/i18n/locales/zh-CN.json)和[英文](../web/classic/src/i18n/locales/en.json)词条。点击游戏名可查看服务端校验器。

各款在 `/api/game/{游戏标识}` 下提供 `POST /start`、`GET /state`，结算可用 `POST /finish` 或 `POST /submit`。服务端按公开题面验证提交的解，重交同一对局不会重复发奖。按[默认规则](../setting/operation_setting/game_setting.go)启用后，从第 2 档难度起奖，当天在该游戏累计有效游玩 180 秒可领 1 币，每日限领一次。

#### #73–#84

| 编号 | 游戏与标识 | 核心玩法与服务端校验 |
| --- | --- | --- |
| #73 | [海战舰队谜题](../pkg/battleship/battleship.go) · Solitaire Battleships（`battleship`） | 按行列数量与已知舰段摆放整支舰队。不同舰船不能共边或碰角。 |
| #74 | [多米诺骨牌谜题](../pkg/dominosa/dominosa.go) · Dominosa（`dominosa`） | 用骨牌覆盖所有数字，每种无序点数组合恰好出现一次。 |
| #75 | [磁铁谜题](../pkg/magnets/magnets.go) · Magnets（`magnets`） | 每对格子放一块磁铁或留空。各行列的正负极数量须符合线索，同极不能共边。 |
| #76 | [珍珠项链](../pkg/masyu/masyu.go) · Pearl Necklace（`masyu`） | 一条闭环穿过所有珍珠。白珠处直行，前后相邻格中至少一格转弯。黑珠处转弯，前后相邻格都直行。 |
| #77 | [对称星系](../pkg/galaxies/galaxies.go) · Galaxies（`galaxies`） | 沿格边分隔棋盘，每个连通区域恰好包含一颗星，绕星心旋转 180° 后完全重合。 |
| #78 | [填数分格](../pkg/fillomino/fillomino.go) · Fillomino（`fillomino`） | 上下左右相连的同数格组成区域，区域格数等于格内数字，同数区域不能共边。 |
| #79 | [斜线网格](../pkg/slant/slant.go) · Slant（`slant`） | 每格放一条对角线，交点的斜线数须匹配线索，所有斜线不得形成闭环。 |
| #80 | [矩形分割](../pkg/shikaku/shikaku.go) · Shikaku（`shikaku`） | 用不重叠的矩形铺满棋盘，每个矩形恰好包含一个数字，面积等于该数字。 |
| #81 | [三角折纸](../pkg/shakashaka/shakashaka.go) · Origami Triangles（`shakashaka`） | 在白格放置三角形，黑格数字匹配上下左右相邻三角形数，每片白色区域都要成为正放或倾斜 45° 的矩形。 |
| #82 | [房间分格](../pkg/heyawake/heyawake.go) · Heyawake（`heyawake`） | 按房间数字涂黑，黑格不能共边。白格须连通，横竖连续的白格不能跨越两道房间边界。 |
| #83 | [黑点视界](../pkg/kurodoko/kurodoko.go) · Kurodoko（`kurodoko`） | 黑格不能共边，所有白格须连通。数字格沿四个方向看到的白格总数含自身，须与数字相符。 |
| #84 | [箭林回路](../pkg/yajilin/yajilin.go) · Yajilin（`yajilin`） | 箭头射线上的黑格数须匹配线索，黑格不能共边。用一条正交回路贯通箭头和黑格以外的格子。 |

#### #85–#98

| 编号 | 游戏与标识 | 核心玩法与服务端校验 |
| --- | --- | --- |
| #85 | [温度计](../pkg/thermometers/thermometers.go) · Thermometers（`thermometers`） | 从每支温度计的球端连续充液，使每行每列的充液格数符合线索。 |
| #86 | [连线成对](../pkg/numberlink/numberlink.go) · Numberlink（`numberlink`） | 用互不交叉的路径连接相同数字，所有路径恰好覆盖全盘。 |
| #87 | [黑壁线索](../pkg/tapa/tapa.go) · Black Wall Clues（`tapa`） | 数字表示周围八格中各段连续黑格的长度。黑格须连通，不能出现全黑的 2×2 方块。 |
| #88 | [蛇形连数](../pkg/hidato/hidato.go) · Hidato（`hidato`） | 保留已知数字，按顺序填满棋盘。相邻两数可横、竖或斜向相接。 |
| #89 | [双格骨牌](../pkg/norinori/norinori.go) · Norinori（`norinori`） | 每区恰好涂黑两格。每个黑格只与一个黑格共边，两格可以分属不同区域。 |
| #90 | [四连方阵](../pkg/lits/lits.go) · LITS（`lits`） | 每区涂出一个 L、I、T 或 S 形四连块。黑格须连通，同形块不能共边，也不能出现全黑的 2×2 方块。 |
| #91 | [缝线配对](../pkg/stitches/stitches.go) · Stitches（`stitches`） | 每对共边布片之间恰好缝一针，每格至多一个针孔，行列针孔数须符合线索。 |
| #92 | [加权和谜](../pkg/kakurasu/kakurasu.go) · Kakurasu（`kakurasu`） | 每个黑格把列号计入行总和、行号计入列总和。所有加权和须达到目标。 |
| #93 | [黑白点数独](../pkg/kropki/kropki.go) · Kropki Sudoku（`kropki`） | 行列填数不重复。白点两侧相差 1，黑点两侧成两倍关系，无点处两种关系都不成立。 |
| #94 | [溪流连白](../pkg/creek/creek.go) · Creek（`creek`） | 交点数字等于相邻黑格数，所有白格须上下左右连通。 |
| #95 | [涟漪效应](../pkg/ripple/ripple.go) · Ripple Effect（`ripple`） | 每区从 1 填到区域格数。同一行或列中，两个相同的数之间至少隔开该数指定的格数。 |
| #96 | [阴阳太极](../pkg/yinyang/yinyang.go) · Yin-Yang（`yinyang`） | 黑白两色各自连成一片，不能出现同色的 2×2 方块。 |
| #97 | [信号环路](../pkg/shingoki/shingoki.go) · Shingoki（`shingoki`） | 画一条经过所有信号珠的闭环。白珠直行，黑珠转弯，两侧到首次转弯的长度之和等于珠上数字。 |
| #98 | [涂岬](../pkg/nurimisaki/nurimisaki.go) · Nurimisaki（`nurimisaki`） | 白格须连通，只有圆圈格恰好有一个白邻格。带数字的白岬沿开口直数白格，计入自身。 |

#### #99–#112

| 编号 | 游戏与标识 | 核心玩法与服务端校验 |
| --- | --- | --- |
| #99 | [乡间小路](../pkg/countryroad/countryroad.go) · Country Road（`countryroad`） | 一条闭环在每个村庄各进出一次，经过的格数须符合村内数字。村界两侧共边的格子至少有一格在路上。 |
| #100 | [围栏视线](../pkg/corral/corral.go) · Corral（`corral`） | 用一道闭合围栏圈住所有数字，从每个数字沿四向数到围栏，含自身的可见格数须与数字相符。 |
| #101 | [字母视线](../pkg/easyasabc/easyasabc.go) · Easy As ABC（`easyasabc`） | 每行每列各用一次所有字母，另留两格空白。从边缘看到的首个字母须匹配线索。 |
| #102 | [城堡围墙](../pkg/castlewall/castlewall.go) · Castle Wall（`castlewall`） | 画一条闭环，白堡在内、黑堡在外。沿箭头方向数到边界，只计与箭头平行的单位线段。 |
| #103 | [群岛连珠](../pkg/aquapelago/aquapelago.go) · Aquapelago（`aquapelago`） | 黑岛不能共边，沿斜角相连的群岛大小须符合数字。白格须连通，不能有全白的 2×2 方块。 |
| #104 | [箭数消格](../pkg/yajikazu/yajikazu.go) · Yajikazu（`yajikazu`） | 黑格不能共边，白格须连通。只检查留白箭头指向的黑格数。 |
| #105 | [数块邻避](../pkg/suguru/suguru.go) · Suguru（`suguru`） | 每区从 1 填到区域格数。相同数字不能共边或碰角。 |
| #106 | [四联骨牌分区](../pkg/tetrominous/tetrominous.go) · Tetrominous（`tetrominous`） | 用四格骨牌铺满棋盘。字母标明五种可用形状，同形骨牌不能共边。 |
| #107 | [黑连数](../pkg/kurotto/kurotto.go) · Kurotto（`kurotto`） | 圆圈数字等于与它共边的各片黑岛的面积之和，同一片黑岛只计一次。 |
| #108 | [罗盘分区](../pkg/compass/compass.go) · Compass（`compass`） | 划出各含一个罗盘的连通区域，核对区内位于罗盘上、下、左、右各方向的格数。 |
| #109 | [轨道拼图](../pkg/tracks/tracks.go) · Train Tracks（`tracks`） | 从 A 到 B 铺一条不分叉的铁路，保留已知轨道，沿途行列格数须符合线索。 |
| #110 | [镜影迷宫](../pkg/undead/undead.go) · Undead（`undead`） | 按总数放置三种生物。沿每扇窗的直视和镜面反射路径核对可见数量。 |
| #111 | [雕像公园](../pkg/statuepark/statuepark.go) · Statue Park（`statuepark`） | 摆齐指定形状，雕像不能共边。覆盖所有黑点，避开白点，剩余步道须连通。 |
| #112 | [巧克方阵](../pkg/chocona/chocona.go) · Chocona（`chocona`） | 按区域数字涂黑，每片连通黑格都须填满一个矩形。 |

#### #113–#147

| 编号 | 游戏与标识 | 核心玩法与服务端校验 |
| --- | --- | --- |
| #113 | [灵蛇行径](../pkg/snakegrid/snakegrid.go) · Serpent Path（`snakegrid`） | 连接指定蛇头与蛇尾，满足行列计数。蛇身不能分叉、成环或在转角以外斜向自触。 |
| #114 | [岛国双拼](../pkg/shimaguni/shimaguni.go) · Shimaguni（`shimaguni`） | 每国恰有一座连通岛，面积符合已知数字。隔着国界共边的岛屿面积必须不同。 |
| #115 | [榻榻米分格](../pkg/tatamibari/tatamibari.go) · Tatamibari（`tatamibari`） | 用矩形铺满棋盘，每块恰含一个与长宽形状相符的符号，四块不能在同一点相交。 |
| #116 | [平衡环路](../pkg/balanceloop/balanceloop.go) · Balance Loop（`balanceloop`） | 单环穿过所有珍珠。白珠两臂等长，黑珠两臂不等长，有数字时还须核对臂长之和。 |
| #117 | [麻糬连方](../pkg/mochikoro/mochikoro.go) · Mochikoro（`mochikoro`） | 白岛均为矩形，沿对角线相接成片。每岛至多一个面积数字，不能出现全黑的 2×2 方块。 |
| #118 | [中点环路](../pkg/midloop/midloop.go) · Mid-loop（`midloop`） | 画一条闭环，让每个星点都处于所在直线段的正中间，星点可在顶点或边上。 |
| #119 | [黑条岛](../pkg/nuribou/nuribou.go) · Nuribou（`nuribou`） | 用笔直的黑条分隔白岛，斜角相接的黑条长度不同。每座白岛的面积须与岛上数字相符。 |
| #120 | [连通三限](../pkg/aqre/aqre.go) · Aqre（`aqre`） | 按区域线索涂黑。黑格须连通，行列中同色格最多连续三格。 |
| #121 | [巧克香蕉](../pkg/chocobanana/chocobanana.go) · Choco Banana（`chocobanana`） | 每片黑格均为实心矩形，每片白格均不能是矩形。数字给出所在同色连通块的面积。 |
| #122 | [涂黑迷宫](../pkg/nurimaze/nurimaze.go) · Nurimaze（`nurimaze`） | 按宫区整体涂色，不能出现同色的 2×2 方块。白道连通且无环，从 S 到 G 的路径经过所有圆圈、避开三角。 |
| #123 | [双进双出](../pkg/doubleback/doubleback.go) · Double Back（`doubleback`） | 用一条闭环恰好走过每格一次，每个宫区恰好进入两次、离开两次。 |
| #124 | [异区同数](../pkg/nanro/nanro.go) · Nanro（`nanro`） | 每区只填一种数，出现次数等于该数。跨区共边的数字须不同，数字格须连通且不能填满 2×2 方块。 |
| #125 | [日月同辉](../pkg/moonsun/moonsun.go) · Moon or Sun（`moonsun`） | 用一条闭环穿过所有宫区。每宫选月或日，跨宫时日月交替。 |
| #126 | [五格分域](../pkg/fivecells/fivecells.go) · Five Cells（`fivecells`） | 沿格边画墙，每区恰好五格。数字告诉你这一格有几条边是边界。 |
| #127 | [曲尺折域](../pkg/sashigane/sashigane.go) · Sashigane（`sashigane`） | 沿格边画墙，把棋盘分成一个个 L 形。让圆点落在拐角，让箭头指向拐角。 |
| #128 | [直弯等距](../pkg/geradeweg/geradeweg.go) · Geradeweg（`geradeweg`） | 画一条经过所有数字的闭环，让直段长度和拐角两臂的长度符合数字。 |
| #129 | [沉浮气球](../pkg/dosunfuwari/dosunfuwari.go) · Dosun-Fuwari（`dosunfuwari`） | 白气球上浮，黑铁球下沉。让每个宫区各有一对。 |
| #130 | [萤火连束](../pkg/hotaru/hotaru.go) · Hotaru Beam（`hotaru`） | 从每盏萤火灯的箭头出发，按数字转弯，让所有灯连成一张光网。 |
| #131 | [块漆涂格](../pkg/tilepaint/tilepaint.go) · Tilepaint（`tilepaint`） | 沿粗线整块涂黑，让每行每列的黑格数与提示相符。 |
| #132 | [田格方黑](../pkg/tasquare/tasquare.go) · Tasquare（`tasquare`） | 涂出黑色正方形，让每个数字等于与它共边的黑方块面积之和。 |
| #133 | [望空方阵](../pkg/lookair/lookair.go) · Look-Air（`lookair`） | 把黑格拼成实心正方形，满足数字提示，别让同样大的方块彼此看见。 |
| #134 | [黑白拐角](../pkg/kuroshiro/kuroshiro.go) · Kuroshiro（`kuroshiro`） | 画一条穿过所有圆圈的闭环。相邻两圆同色直连，异色只拐一次。 |
| #135 | [折镜闭环](../pkg/reflectlink/reflectlink.go) · Reflect Link（`reflectlink`） | 让线在每面角镜处转弯，按数字确定两臂长度，连成一个闭环。 |
| #136 | [黑跳定格](../pkg/kuroshuto/kuroshuto.go) · Kuroshuto（`kuroshuto`） | 从每个数字向四方跳出指定距离，让落点中恰好有 1 个黑格。 |
| #137 | [双色巧克](../pkg/dbchoco/dbchoco.go) · Double Choco（`dbchoco`） | 用墙分出各含一个白连通块与一个灰连通块的区域，两者可旋转或翻转后重合。 |
| #138 | [折洞推杆](../pkg/herugolf/herugolf.go) · Herugolf（`herugolf`） | 让每颗球沿直线逐杆缩短距离，避开其他球轨，打进不同的洞。 |
| #139 | [矩形填数](../pkg/fillmat/fillmat.go) · Fillmat（`fillmat`） | 填入 1 到 4，让每个同数矩形的面积等于格内数字。 |
| #140 | [区域矢印](../pkg/regionalyajilin/regionalyajilin.go) · Regional Yajilin（`regionalyajilin`） | 按区域提示涂黑格子，用一条闭环连接所有白格。 |
| #141 | [五格骨牌](../pkg/pentominous/pentominous.go) · Pentominous（`pentominous`） | 沿格线分出五格骨牌，让每个字母都与所在骨牌的形状相符。 |
| #142 | [连号组数独](../pkg/renban/renban.go) · Renban Sudoku（`renban`） | 按数独规则填数，让每条虚线组内的数字构成连续不重复的一串。 |
| #143 | [三明治数独](../pkg/sandwich/sandwich.go) · Sandwich Sudoku（`sandwich`） | 每行每列填入不重复数字，让 1 与最大数之间的数字之和等于线索。 |
| #144 | [杀手数独](../pkg/killer/killer.go) · Killer Sudoku（`killer`） | 按数独规则填数，让每个虚线笼内数字互不重复且总和等于提示数。 |
| #145 | [骑士禁数独](../pkg/antiknight/antiknight.go) · Anti-Knight Sudoku（`antiknight`） | 填满棋盘，让每个数字都避开同数的骑士跳步位置。 |
| #146 | [灯塔照船](../pkg/lighthouses/lighthouses.go) · Lighthouses（`lighthouses`） | 在海上放船，让每座灯塔沿行列看到的船数恰好等于它的数字。 |
| #147 | [四风引路](../pkg/fourwinds/fourwinds.go) · Four Winds（`fourwinds`） | 从数字向四方引出互不交叉的直线，让每个空格恰好被一条射线覆盖。 |

### 纸牌、棋盘与骰子

- **[四A消牌](../controller/game_acesup.go)（`acesup`）**按[三档牌局](../pkg/acesup/acesup.go)分 8、11、13 轮发牌。四列顶牌有同花色时可消掉较小牌，也可移牌到空列。发完后每列只留一张 A 才算获胜。服务端从原始牌局回放发牌、消牌和移牌，限制动作数与速度。收据绑定解码后的动作摘要，重试不能换成另一条通关路线。
- **[高尔夫纸牌](../pkg/golf/golf.go)（`golf`）**从七列顶牌中取与废牌相差一点的牌，或翻底牌。前两档允许 K 与 A 相接，第三档禁用首尾相接。[金字塔纸牌](../pkg/pyramid/pyramid.go)消去点数和为 13 的组合，K 可单消。[三峰纸牌](../pkg/tripeaks/tripeaks.go)从露出的牌中连续接相邻点数。三者都回放实际操作核验清台。
- **[骑士周游](../controller/game_knightstour.go)（`knightstour`）**从指定起点用马步走遍 5×5、6×6 或 8×8 棋盘，每格恰好一次。末格与起点相隔一步马步时另记闭合周游。服务端重建起点并回放路径，每整秒最多两步。[孔明棋](../pkg/pegsolitaire/pegsolitaire.go)逐跳吃子，剩一子即可，中心收官另作区分。
- **[快艇骰子](../controller/game_yahtzee.go)（`yahtzee`）**共 13 个记分栏，每回合首掷后可锁骰并再掷至多两次。服务端生成骰面、计算候选分与 Joker 规则，按会话版本推进 `/roll` 和 `/score`，只累计有效操作间隔。

### 小游戏卫生守卫

[CI 卫生守卫](../web/classic/src/pages/Games/wendao/ci_hygiene.test.js)的 `gamesToCheck` 覆盖 **117 款小游戏**，要求每款都有测试与样式文件，无 DOM 测试的静态依赖链不能引入 Semi UI，无限动画须响应系统减弱动效设置。其中 `lightweightGames` 的 **111 款**还禁止非测试 JS/JSX 直接引入 Semi UI。另 6 款为 `suika`、`blockblast`、`ballz`、`triplematch`、`solitaire`、`wordle`。守卫和待结算恢复各覆盖 117 款，两份清单有 111 款重合。下表按首页分区列出守卫检查的全部游戏。在 `web/classic/` 运行 `bun test ./src/pages/Games/wendao/ci_hygiene.test.js` 可复查守卫。

| 分区 | 支持恢复待结算内容 | 其他检查对象 |
| --- | --- | --- |
| 街机挑战（6 款） | 合成大西瓜 · 仙果合成（`suika`）、弹珠消块（`ballz`）、星轨弹珠台（`pegball`）、灵阵塔防（`towerdefense`）、星海割草（`survivor`）、泡泡龙（`bubble`） | — |
| 益智解谜（103 款） | [九款逻辑谜题](#逻辑谜题与多解判定)、[第 73–147 款逻辑益智游戏](#新增逻辑益智游戏)、六边形 2048（`hex2048`）、方块大作战 · Block Blast（`blockblast`）、五子连珠（`colorlines`）、熄灯谜题（`lightsout`）、汉诺塔（`hanoi`）、数回（`slitherlink`）、数和（`kakuro`）、海岛谜题（`nurikabe`）、不等号数独（`futoshiki`）、三消叠叠乐（`triplematch`）、数桥（`bridges`）、四川省麻将连连看（`shisen`）、孔明棋（`pegsolitaire`）、骑士周游（`knightstour`） | 算独（`kenken`）、猜词达人 · Wordle（`wordle`）、蜂巢组词 · Spelling Bee（`spellingbee`）、上海麻将叠牌（`mahjong`）、快艇骰子（`yahtzee`） |
| 卡牌与手势（8 款） | 空当接龙（`freecell`）、蜘蛛纸牌（`spider`）、秘境尖塔（`spire`）、金字塔纸牌（`pyramid`）、三峰纸牌（`tripeaks`）、高尔夫纸牌（`golf`）、四A消牌（`acesup`） | 纸牌接龙（`solitaire`） |

## 下注游戏、奖池与幂等重放

- **即开即结幂等（9 款）**：老虎机（`slots`）、大转盘（`wheel`）、Plinko（`plinko`）、骰子（`dice`）、轮盘（`roulette`）、刮刮乐（`scratch`）、百家乐（`baccarat`）、基诺（`keno`）、赛马（`horserace`）与 `SettleGameWager`/`SettleGameFreePlay` 均支持可选 `request_id` 唯一键与请求哈希校验。前端通过 `gamePostOnce` 在网络异常时以相同 `request_id` 安全重试，同参数原样重放结果、换参拒绝而不重复扣币或开奖。
- **状态化下注（4 款）**：21 点（`blackjack`）、挖宝（`mines`）、高低牌（`hilo`）、火箭（`crash`）按局保存服务端版本与暗牌/雷位，支持关闭续局、上限封顶展示与断线恢复；Plinko 锁住恢复中的操作并尊重减少动态效果。
- **夺宝奖池与大转盘边界**：夺宝奖池（`jackpot`）投入必须携带 `round_id`（`0` 仅允许尚无开放轮时的首笔投入），扣币事务内核对轮次，已开奖或被抢建时拒绝且不转投下一轮，轮询与投入按请求代次隔离；大转盘按服务端 `day`/`server_time`/`day_ends_at` 切日刷新免费次数，过期日请求在扣费前拒绝，免费失败不自动改为付费。

## 免费奖励的游玩时长

连连看主动放弃或超时、人机对战认输时，只结算此前有效操作已保存的游玩时长，不把结束前的空等追加进去；连连看零消除计 0 秒，人机开局 AI 自动走棋不计玩家时长。正常结束仍计入该步有效时间，有效游玩未获胜的对局可继续补足此前达标留下的待发奖励。

## 游戏币与模拟盘

[游戏币钱包](../model/game_coin.go)支持平台额度转入和解锁后兑换回主额度，两个方向分别受开关控制，1 币对应 1 美元额度。兑换前须完成有效流水，每人每日兑换上限由 `convert_daily_limit` 控制（[默认](../setting/operation_setting/game_setting.go) 50，设为 0 不限额）。

[转入模拟盘](../model/trade_transfer.go)不占用上述兑换额度。扣除亏损后剩余的游戏币本金只能退回游戏币钱包，已实现盈利只能转出到平台额度。可用资金与盈利限额见[模拟盘资金规则](trade-market-data.md#资金规则)。

## 提现对账

签好的提现交易先落库再广播；节点暂时查不到交易时只跟进，不直接退款。只有确认链上转账失败、没有完成代币转账，或交易被其他交易占用 nonce 后，才退回扣下的游戏币并释放每日额度。对 nonce 已被占用却查不到回执的交易，持续观察十分钟后再核对所有签名哈希；观察状态持久化在任务结果与下次参数中，跨节点执行不会反复重置计时。

## 对战房间、确认与续局

框架支持 2～8 座。五子棋（`gomoku`）、四子棋（`connect4`）、黑白棋（`reversi`）、中国象棋（`xiangqi`）、石头剪刀布（`rps`）、点格棋（`dots`）、播棋（`mancala`）为双人桌，斗地主（`landlord`）为三人桌。

- **统一入座与预扣确认**：无密码零押注友谊赛保留一键加入；密码房与涉及游戏币的房间在建房、快速匹配、大厅加入、邀请加入四个入口统一通过确认弹窗展示游戏、人数、押注/底注、本人预扣（双人 1 倍、斗地主 2 倍）、最大损失、抽成规则与余额差额（快速匹配另说明无匹配时将公开建房并预扣）。请求携带 `expected` 条款，条款变动时返回 `room_terms_changed` 及最新 `details` 要求重新确认；确认后网络无响应时先核对 `active_rooms`，结果未明时给出「核对入座状态」防止重复提交。
- **五子棋友谊赛满员准备**：零押注五子棋满员后进入 15 秒准备窗口，服务端记录 `ready_seats` 与截止时间，成员通过 `POST /api/game/rooms/:id/ready` 幂等确认，刷新可恢复；任一成员离开或超时将干净关闭未开局房间并提示原因与重新匹配，不影响已有房间或押注局。
- **连接状态与断线恢复**：[房间同步](../web/classic/src/pages/Games/common/pvp/usePvpRoom.js)在启用 Redis 时通过 `game:room:notify` Pub/Sub 跨节点唤醒长轮询并保留 DB 轮询兜底。界面明确区分「等待对手」「网络中断，正在重连」「正在同步最新局面」与终局/离座状态（附图标与非纯颜色提示），离线时暂停提交操作，恢复联网后拉取完整权威局面校准时钟、座位、版本和托管状态。
- **托管与结算**：双人桌超时或认输判负；多人桌不可认输，超时转为托管（2 秒后 AI 代打，自行操作或取消托管恢复，不重置计时）。结算按座位输赢倍率退款与抽成，余额越界整局回滚。
- **同桌续局**：已结束房间支持「邀请再玩一局」（`POST /api/game/rooms/:id/rematch`）；全员同意后创建新房（零押注自动入座，押注房逐人走 `POST /api/game/rooms/:id/rematch/join` 确认预扣并带 `expected`）；有人离座则提示并提供快速匹配。
- **邀请预览与扩展接口**：`GET /api/game/rooms/invite?code=…` 仅预览条款不占座不扣币。规则引擎实现 `pvpEngine` 加 `pvpDuel` 或 `pvpMultiplayer`，可选实现 `pvpUndoable`、`pvpDrawable`、`pvpDrawAi`、`pvpHintAi` 与支持请求取消的 `AiMoveContext`（全部 7 个含 AI 的对战控制器均已支持）。

## 中国象棋与斗地主细则

- **中国象棋**：标准九路十横线与中文消歧记谱（红一至九、黑 1 至 9），支持逐回合棋谱、吃子记录、棋谱回看（滑条/方向键/手动翻转，回看期间锁定落子且计时继续）、求和（`draw`/`draw/answer`，人机按局面分数 `aiDrawMargin=250` 决策）、人机付费提示分析（每局前 3 次免费，之后 1 币，分析随状态同事务持久化供响应丢失恢复，对战房禁用）。落子音效使用 `web/classic/public/sounds/xiangqi/` 下的 Kenney CC0 录音。五子棋、四子棋、黑白棋、点格棋、播棋亦共用 `boardAssist` 悔棋与人机提示。
- **斗地主**：54 张牌、叫分抢地主（最多重发三次）、完整牌型与 2:1 团队计分（入座预扣 2 倍底注，农民胜退还 1 倍，叫分/炸弹不加倍）。叫分期隐藏底牌，对局仅返回本人手牌与各家剩余张数及公开 `played` 记牌器；三档 AI 仅读本座可见信息并支持 `AiMoveContext` 取消；前端实时校验手选牌型与压牌关系并展示人机连续公开动作。

## 问道（长期修仙）

问道的[五个主界面](../web/classic/src/pages/Games/wendao/store.jsx)为历练、洞府、世界、宗门、九幽秘境，共用 `wendao` 长期存档（当前 [`SaveSchema = 23`](../pkg/wendao/save.go)）。详细设定、奖励与 `DailyRewards=0` / `limited_by` 边界见 [world.md](../pkg/wendao/world.md)，剧情与美术方向见 [story.md](../pkg/wendao/story.md)。

- **创角与入门体验**：创角页支持在不创建存档、不消耗道具、不发奖励的前提下，于同一全屏层内试玩任意流派的起手斗法（「试一试」），结束后可换流派再试或正式确认创角（`gamePostOnce` 幂等防重）。拜师为可选建议，散修、门派弟子与掌门均可完成入门引导与主线；后山首战提供可跳过操作提示，首胜后可直达落枫镇；角色突破面板清晰展示修为缺口、机缘来源与破境丹成功率/失败代价。
- **斗法深化、神兵绝学、沧溟古鲲与星渊无尽塔**：五章历练、50 级问心阶、周天试炼、**星渊无尽塔**与世界契约均使用即时斗法（`pkg/doufa`），服务端逐帧重放核对；支持参悟解锁并携带神兵法宝 `whip`（捆仙索）、**`chakram`（日月双轮）**、**`staff`（降魔禅杖）**与绝学法术 `meteor_fall`（陨星坠）、`shadow_step`（踏影连斩）、**`sword_rain`（万剑归宗）**、**`void_nova`（归墟星爆）**进入历练与契约（不带入九幽秘境），并实装双阶段首领 `array_warden`（守阵古尊）与深海巨兽首领 **`leviathan`（沧溟古鲲）**。通关第五章尾声或登问心阶 ≥ 10 级后解锁「星渊无尽塔」，每周轮换 2 项星渊词缀，每 5 层轮换强敌/首领并掉落本命法器与灵药（零游戏币）。历练出战灵兽现会在战场绕身协战释放六大灵兽主动技，并与同五行套装触发「五行共鸣」；试剑台支持自由搭配流派/法宝/法术挑战守阵古尊、沧溟古鲲与历代首领；落败复盘提供无消耗「去试剑」与安全「回到本关」。问心阶登顶后，顶栏与目标面板共用推荐顺序（进行中活动 → 周天试炼 → 支线 → 悬赏 → 回顾/世界）。
- **试剑台三靶复盘（Round 8A、10L）**可选玄铁木桩、玄甲魔将、群妖试阵。本次会话按靶各留最近 5 轮，支持切换 A/B 基准，对比秒伤、总伤、连击和法宝、法术、灵兽的伤害占比。同帧同目标的飘字合并显示，结算与统计不变。
- **Round 8B 灵兽觉醒**在兽苑开放。灵兽进化至圣兽后可从 0 阶逐阶觉醒至 3 阶，力道总增幅依次为 +12%、+25%、+40%。消耗灵石、器魂与灵药，零游戏币，觉醒效果不带入九幽秘境。首次觉醒与觉醒满阶分别解锁图鉴里程碑，放生不影响历史进度。
- **宗门秘卷快照**在派遣出发时锁定修为、成功率和受伤时长加成，在丹室开炉时锁定品质加分。途中研习只影响后续派遣和新炉。
- 本周尚未通层时，可用**星枢跃层（Round 8D）**直达低于历史最高层的最近一座星枢（每 5 层一座，最高跃至 45 层），补领灵石与器魂。**洞府灵树（8E）**每半小时回复 1 滴灵露，最多 12 滴，随摇树次数升至 10 级，10 摇保底金枝。**九重天劫（8F）**从筑基至合体六境各渡三雷，每枚永久道印为历练斗法增加 15 生命和 2% 伤害。
- **九幽四系流派羁绊（Round 8G）**按本轮祝福分为剑意、雷法、丹体、身法，同系 2 件激活、3 件升级，结束后可复制构筑战报。游戏币仍按打通重数结算。
- **仙盟周首领战报（Round 8C）**按盟累计，成员离开保留绘阵进度。**仙盟周悬赏（8H）**分捐献、相助、讨伐三项，各满 6 次后本周出力者可领赏。**仙门论道宴（11N）**每日首次举杯领茶礼，满 3、5、8 人可补领祥瑞。换盟沿用个人周、日领取记录。
- **新手引路（Round 9D）**从已有进度推导创角、首胜、初探洞府、丹器入门、广开山门 5 步，散修完成每日功课也能毕业。历练胜利、摇树等操作可点亮三选一的**灵光奇遇卡（9C）**，每日最多 6 张，每张保留 30 分钟。
- 历练「法宝与行囊」中的**流派构筑工作台（Round 10E）**可预览散搭或 3 套预设的评分、属性、套装与灵兽共鸣差异，再去试剑或应用。**剑诀秘录（12P）**按五种流派做本地体检，列出达成度与优先补齐项。
- 世界页的**每日问卦求签（Round 10I）**可获与灵潮叠加的祝福，未抽到上上签可花灵石焚香改运一次。**聚宝奇珍阁（10J）**每天上架 4 格折扣货物，可用灵石刷新 3 次。兽苑的**灵兽寻宝巡游（10K）**可同时派出 2 只闲置灵兽，三处目的地分别耗时 2、4、8 小时。
- 风云榜的**修仙道牒（Round 10G）**可查看、复制本人或道友的境界、称号、道印、法器、灵兽与图鉴等进度。`GET /api/game/wendao/dao-card?user_id=…` 查看他人时只读榜单投影，仙盟名与贡献仅本人可见。
- 宗门每日功课面板中的**仙途日课（Round 12O）**按当天行为计算活跃度，满 30/60/100 分可分档领礼盒。掌门每日可汲取**宗门灵泉（12R）**，有弟子时随机一人顿悟，连续第 7 日紫气降临，资源翻倍。
- **本命法器与灵宝蜕仙、仙府洞天 5 主题、奇经八脉、万灵图鉴与灵脉聚宝盆**：洞府器室提供兵印/道袍/玉佩/步履四槽装备锻造（可选灵药催化）、`+0 → +5` 器魂注灵强化、**「灵宝蜕仙」**（`+5` 灵宝消耗器魂/灵石/七彩莲直接蜕变为仙器并保留强化、灵纹与词条）、6 种**灵纹附魔**、同槽高强**灵韵继承**、单条副词条锁定重铸、分解熔炼、**一键批量熔炼低品法器**（自动保护已穿戴与配装方案法器）、灵力评分与历练掉落，支持五品阶随机词条、五行 2/4 件套效果与 **3 套战斗配装方案**一键原子切换（联动四槽法器、法宝/法术与出战灵兽）；洞府新增 **5 座水墨「仙府洞天」画境主题**（每解锁额外主题提升聚宝盆产率 +3%，最高 +12%），丹室支持**一键收取全部丹炉**，兽苑支持**一键喂满今日次数**；洞府屋子总等级 ≥ 4 级开启**灵脉聚宝盆**（24 小时自动凝聚灵石、灵草、玄铁与器魂，满 10 分钟即可一键收取，零游戏币）；兽苑新增**万灵图鉴与 4 项永久灵兽羁绊**（历史拥有自动回填）及「灵兽洗髓」资质提升；洞府「经脉」开放八条奇经八脉星图（0–3 重，消耗灵石与器魂，支持散功重修全返器魂），在属性明细、闭关/灵兽/锻造与历练斗法中生效（严格隔离于发游戏币的九幽秘境）。
- **合体新境、归墟星宫第二幕、四大地域奇遇、问道路引与 50 项仙途图鉴**：最高境界拓展至**合体境（`MaxRealm = 6`）**与洞府 **14 级**上限；除苏青禾「药香」、林牧「剑庐旧事」外，青岚山「井底回灯」、赤霞原「残炉寻火」、北冥寒渊「冰碑听剑」、万妖林「青狐问铃」四大地域山河奇遇解谜线全数开放，第五章尾声后向全身份开放 **10 节点**终局新篇「归墟海」（含守阵古尊掉落 `guixu_core`、双结局界碑、炼虚深海三关与沧溟古鲲、`gx_throne` 掉落合体机缘 `star_jade`，以及合体星宫第二幕**界外星门 `gx_void_gate`**与**太初星君 `gx_star_emperor`**，首通赐器魂与必得灵宝/仙器），同步开放世界第六地域「归墟海」（游历产器魂、归墟星脉 +95% 打坐、第五座下院）以及每日轮换的六大「沧澜天地灵潮」与配套山河奇遇。九幽秘境新增「神秘祭坛」奇遇房、0–3 级可选劫数挑战（+20%/劫道韵与宗门带回材料，游戏币规则不变）与 4 项新祝福（共 20 项）。顶栏新增 100% 免费零游戏币的 10 档月度通行证**「问道路引」**（自动累计道行点，支持一键领取，满档掉落灵宝或仙器，无法入袋时须先确认熔炼），「仙途图鉴」扩展至 **50 项**服务端校验里程碑与 **43 个**可佩戴称号（仅发修仙资源与称号，不发游戏币）。
- **宗门苍穹远征、弟子佩印、护山大阵、多维风云榜与仙盟协作**：世界页支持游历（固定出发实力，单次上限 12 小时）与灵脉打坐（提高自然闭关倍率，与游历/斗法互斥）；主殿三级后可在异地建 1–3 级[下院](../pkg/wendao/outpost.go)派驻 2–4 名筑基弟子，开启 `0–5` 级五行**护山大阵**（金/木/水/火/土五阵切换，分别增益战力、灵田、修炼、炼丹与矿产），并派遣 2–3 名弟子开展三阶段交互式**「苍穹远征」**（焚天古墟、北冥冰宫、归墟星岛，强攻/稳健/撤离抉择）；掌门可赐予弟子专属**佩印**（青锋剑印/玄铁甲印/灵玉符印）；金丹师长可收亲传弟子（自然修为 +15%）；宗门提供四大执事任职、三条永久弟子奇遇与山门纪事碑、论剑 6 段位与月度四档赛季里程碑、风云榜七榜并行（修为榜、**法器榜**、**星渊榜**、九幽秘境榜、**渡劫榜**、宗门论剑榜、仙盟榜，附「我的战帖概况卡」与「切磋」异步镜像斗法）、万宝阁分类筛选/排序/快捷定价与**器魂交易**，以及仙盟三套 ISO 周轮换首领、12 笔「合力绘阵」八卦星阵画卷、每日同门「灵气相助」与个人贡献每周限兑的「仙盟藏宝库」（跨盟共享周上限）。
- **Round 13–14** 在试剑台新增剑心试炼，宗门开放山门景致、师徒传功、游商议价坊、丹炉控火温养和论道台每日一问。九幽战记与本周仙报可回顾进度，万灵羁绊谱、法宝幻化衣橱、词条图鉴、九州风物图鉴和成就碑道号各有独立的收集条件。
- **Round 15–16** 将药园节气与灵植图鉴、仙盟同心祈愿、周天经脉共鸣、灵树晨露和器魂共鸣纳入日常修行。心魔镜、仙途手札、藏经楼焚香温书、星渊塔锦囊与周箱、灵兽抚灵、青云奇匣和仙盟周天星盘分别提供挑战、回顾和周期奖励。
- **Round 17–18** 在世界与洞府新增九州奇闻志、灵脉聚宝树、论道名局拆解、静心香炉、五行校阵和灵兽嗅踪寻宝。宗门新增功德碑、弟子结伴游学、每日巡山悬赏令和仙盟互赠礼盒。法器构筑评分、同槽装备对比与五行共鸣预览、问道博物总览均可直接查看。
- **Round 19BF 渡劫预演**按硬抗成功率给出评级与备战建议，只读且不消耗资源。**19BG 药园护园**每天选一块畦田驱虫，选对克制手段可多得资源。**19BH 演武三招悬赏**先展示征兆，玩家一次提交三招后揭晓战报。护园与演武每个 UTC 日各限一次，以 `expected_day` 核对日期，按 `request_id` 防止重复结算。
- **Round 19BI** 通过 `WendaoClockContext` 独立发布 1 秒本地心跳，`React.memo` 让未订阅时钟且属性不变的面板跳过重绘。卡片用 `contain: layout style` 隔离布局。[CI 卫生守卫](../web/classic/src/pages/Games/wendao/ci_hygiene.test.js)检查问道与宗门的轻量组件、无 DOM 测试和减弱动效，并覆盖[117 款小游戏](#小游戏卫生守卫)。

### 问道近期玩法与顾问

以下系统沿用 23 版存档。每日挑战和周考只发修仙资源，图鉴和顾问可免费预览。下表概述 Round 20–24 的日课、周考与图鉴，详细规则见[每日玩法与周考](../pkg/wendao/world.md#每日玩法与周考)和[图鉴与策略顾问](../pkg/wendao/world.md#图鉴与策略顾问)。查找具体玩法或面板可直接跳到[每日小玩法收据归档](#每日小玩法收据归档)与[问道顾问面板](#问道顾问面板)。

| 轮次 | 每日与每周玩法 | 图鉴、策略与导航 |
| --- | --- | --- |
| Round 20 | 世界「灵脉共鸣采集」从五个节点依次选三个，兼顾丰度和相生连段。宗门周考按五项事务计分，30/60/100 分分档领奖 | 丹室预览丹方、火候、品质概率和材料缺口。试剑台的[灵兽协同战技顾问](../web/classic/src/pages/Games/wendao/doufa/BeastSynergyGuide.jsx)按登塔、爆发、续航推荐出战灵兽 |
| Round 21 | 洞府「灵兽三路五行演阵」逐路克制。仙盟同门传功每日可发帖、参悟各一次，五行相生时加成 35% | 顶栏和历练的仙途日程罗盘汇总日课、周课并支持跳转。器室淬灵图录预览催化和保底，弟子堂顾问比较执事、派遣和师承人选 |
| Round 22 | 世界古碑铭文破译从五行中选四个不同元素排序，最多四次，根据元素与位置命中数缩小范围 | 世界法宝图鉴比较祭炼、神兵与绝学参悟条件。宗门经济总览拆解产率和升级瓶颈，仙盟[藏宝库周限兑顾问](../web/classic/src/pages/Games/sect/AllianceVaultGuide.jsx)核对贡献缺口，星渊塔顾问对照下一层敌人与配装 |
| Round 23 | 历练「探幽罗盘」在 4×4 盘上根据方向和距离找主秘宝，途中可发现两处灵泉 | 洞府法器套装图鉴预览五行两件、四件效果与锁词条重铸区间。宗门大总管晨报「宗门执事巡检」按即时、今日、长期整理待办 |
| Round 24 | 宗门灵田调和五行灵丹，万宝阁开放灵石鉴宝。洞府器室可控火淬锋，世界天机观星台可寻星 | 奇经八脉星图与[经脉冲关规划](../web/classic/src/pages/Games/wendao/cave/MeridianCodexPanel.jsx)列出冲关增益和共鸣成本。下院顾问最多推荐三项调防，兽苑可比较灵兽养成与羁绊 |

仙盟同门传功走 `POST /api/game/wendao/alliance/action`。它与灵脉共鸣采集、灵兽演阵等日常玩法各自记录进度，均不占用下表的每日收据归档。

**R36-GW [问道游艺录](../web/classic/src/pages/Games/wendao/DailyGamesHubPanel.jsx)** 是问道每日小游戏目录的只读汇总入口。从顶栏点「游艺录」，可按板块筛选、仅看今日未完成的玩法或跳转到对应卡片。只有现有快照能核实的当日进度才计入统计，标为「待查看」的项目单列。详见[游艺录的进度规则](../pkg/wendao/world.md#问道游艺录)。

#### 每日小玩法收据归档

Wave 36 新增群峰观澜、灵畦阴阳和玉算归元，[收据目录](../pkg/wendao/receipt.go)的 `dailyReceiptArchives()` 与 `archiveDailyReceipt` 现覆盖 **30 款每日小游戏**。这些玩法共用问道入口，不另计入首页游戏数。

通用窗口保留最近 32 张、未满 24 小时的收据。因容量或时限移出窗口的每日玩法收据，仍按 UTC 保留当日和前一日的记录。重试沿用原 `request_id`、`expected_day` 和操作参数，同号换参会被拒绝。逐步重放的反馈与当前盘面分开，详见[零泄密视图与均匀容量检查](../pkg/wendao/world.md#零泄密视图与均匀容量检查)。

下表按轮次排列。[存档](../pkg/wendao/save.go)中的归档字段在收据字段后加 `_archive`，例如八卦轮转的 `array_align_archive` 和灵灯照殿的 `lantern_hall_archive`。提交均用 `POST`，路径省略 [`/api/game/wendao`](../controller/game_wendao.go) 前缀。走[主角动作](../controller/game_wendao_hero.go)或[宗门动作](../controller/game_sect.go)时，`action` 填表中的收据字段名。

| 轮次 | 玩法与收据字段 | 提交路径 | 操作要点 |
| --- | --- | --- | --- |
| R22-BS | 世界 · [沧澜古碑 · 铭文破译](../pkg/wendao/stele_cipher.go)（`stele_cipher`） | `/hero/action` | 从五行中选出四个排序，按元素和位置命中数推断铭文，最多猜四次。 |
| R23-BX | 历练 · [秘境灵脉 · 探幽罗盘](../pkg/wendao/realm_compass.go)（`realm_compass`） | `/hero/action` | 在 4×4 盘上根据方向与距离找主秘宝，途中可发现两处灵泉。 |
| R24-CA | 宗门灵田 · [五行灵丹调和](../pkg/wendao/garden_brew.go)（`garden_brew`） | `/sect/action` | 将十份材料分给三味，按火候反馈调整比例。 |
| R24-CC | 洞府器室 · [灵火淬锋试炼](../pkg/wendao/forge_temper.go)（`forge_temper`） | `/cave/forge/temper` | 用三步调节温度、杂质和纯度。 |
| R24-CD | 世界 · [天机观星台](../pkg/wendao/star_observatory.go)（`star_observatory`） | `/world/star-observatory` | 根据行列线索，在九宫中寻找三颗主星。 |
| R24-CF | 宗门万宝阁 · [灵石鉴宝](../pkg/wendao/market_appraise.go)（`market_appraise`） | `/sect/market/appraise` | 从三枚原石中选一枚切开，可先探查两次。 |
| R25-CH | 宗门论剑 · [演武破招阵](../pkg/wendao/arena_drill.go)（`arena_drill`） | `/arena-drill/probe`、`/arena-drill/settle` | 最多试招两次，按三式的正克数结算。 |
| R25-CI | 历练 · [古修遗府 · 九宫灵脉探宝](../pkg/wendao/relic_dig.go)（`relic_dig`） | `/relic-dig/probe`、`/relic-dig/settle` | 最多探查三次，根据核心距离和相邻暗雷数选一室启宝。 |
| R25-CJ | 洞府丹室 · [九转丹诀 · 阴阳火候配伍](../pkg/wendao/pill_refine.go)（`pill_refine`） | `/pill-refine/probe`、`/pill-refine/settle` | 每次选三味不同灵药和一种火候，最多试丹两次，再开炉。 |
| R25-CK | 世界斗法配置 · [灵符连印 · 九宫破阵](../pkg/wendao/talisman_seal.go)（`talisman_seal`） | `/talisman-seal/settle` | 点击灵符翻转自身及上下左右相邻符，目标是九符全亮。 |
| R26-CO | 世界 · [周天引气 · 五行灵脉调和](../pkg/wendao/vein_breath.go)（`vein_breath`） | `/vein-breath/settle` | 沿五行环联动调节窍位，使五窍归衡。 |
| R27-CT | 洞府经脉 · [周天贯脉 · 奇经一笔画](../pkg/wendao/meridian_flow.go)（`meridian_flow`） | `/meridian-flow/settle` | 从指定起点走遍八脉，各经过一次，途经灵潮通道增加灵韵。 |
| R27-CV | 洞府灵树 · [灵树接枝 · 九格灵脉导流](../pkg/wendao/spirit_graft.go)（`spirit_graft`） | `/spirit-graft/settle` | 顺时针旋转枝节，让灵泉流经九格并接通三枚灵果。 |
| R28-DD | 世界 · [心灯破障](../pkg/wendao/heart_lamp.go)（`heart_lamp`） | `/heart-lamp/probe`、`/heart-lamp/settle` | 十字翻灯使九灯全亮，最多照影三次获取提示。 |
| R28-DH | 洞府灵兽 · [御兽引契](../pkg/wendao/beast_lure.go)（`beast_lure`） | `/beast-lure/probe`、`/beast-lure/settle` | 从五味中选四味排序，定契前可试投至多三次。 |
| R29-DM | 历练渡劫 · [四象护阵](../pkg/wendao/tribulation_ward.go)（`tribulation_ward`） | `/tribulation-ward/settle` | 催动镇印，使相连雷门的相位按四档轮转，目标是四门归零。 |
| R29-DV | 历练星渊塔 · [锁妖塔 · 九宫封印](../pkg/wendao/tower_seal.go)（`tower_seal`） | `/tower-seal/settle` | 对调符牌，使三行、三列及两条对角线的和均为 15。 |
| R30-EE | 宗门概览 · [宗门护山大阵·八卦轮转](../pkg/wendao/array_align.go)（`array_align`） | `/array-align/solve`、`/array-align` | 操纵三个阵眼联动旋转三环，让三个乾卦同时对准顶部。 |
| R31-EM | 宗门概览 · [宗门晨钟·五音调律](../pkg/wendao/bell_chime.go)（`bell_chime`） | `/bell-chime/solve`、`/bell-chime` | 按三元五音联动调钟，使五口晨钟归于宫音。 |
| R32-ET | 试剑台 · [剑意辨势](../pkg/wendao/sword_stance.go)（`sword_stance`） | `/sword-stance/solve`、`/sword-stance` | 按五行相克连续破招五回合，五轮全中才结算修为，未全中可重试。 |
| R33-EY | 历练 · [四宫道阵](../pkg/wendao/four_palace.go)（`four_palace`） | `/four-palace/solve`、`/four-palace` | 在 4×4 盘面每行、每列、每个 2×2 宫填入 1 至 4 各一次，固定符印不可更改。 |
| R33-FF | 洞府 · [阴阳斜翻](../pkg/wendao/yin_yang_flip.go)（`yin_yang_flip`） | `/yin-yang-flip/solve`、`/yin-yang-flip` | 在 4×4 盘面点格翻转自身及斜邻格，提交时格号不可重复，目标为十六格全阳。 |
| R33-FG | 洞府屋子 · [玉简归序](../pkg/wendao/jade_sort.go)（`jade_sort`） | `/jade-sort/solve`、`/jade-sort` | 交换相邻玉简，以最少步数从左到右排成 1 至 5。 |
| R34-GB | 世界 · [玉盘归位](../pkg/wendao/qi_slide.go)（`qi_slide`） | `/qi-slide/solve`、`/qi-slide` | 每步将一枚正交相邻的玉片滑入空格，须恰用最短的 4–8 步排成 `[1..8, 0]`，每日可得 10 点修为。 |
| R34-GC | 洞府丹室 · [丹秤鉴真](../pkg/wendao/pill_balance.go)（`pill_balance`） | `/pill-balance/probe`、`/pill-balance/settle` | 最多称两次，在九枚灵丹中找出唯一偏重的伪丹，每个 UTC 日可揭晓一次。 |
| R34-GD | 宗门概览 · [灵符数织](../pkg/wendao/rune_nonogram.go)（`rune_nonogram`） | `/rune-nonogram/solve`、`/rune-nonogram` | 按行列线索点亮 4×4 符盘，连续亮格段之间至少留一格。任一符合线索的解均可，每日首次通过得 10 点修为。 |
| R35-GS | 世界 · [灵灯照殿](../pkg/wendao/lantern_hall.go)（`lantern_hall`） | `/lantern-hall/solve`、`/lantern-hall` | 在 4×4 盘面放灯，照亮所有空格。两灯不能互照，数字墙上下左右紧邻的灯数须与数字相符。每个 UTC 日首次通过得 10 点修为。 |
| R36-GT | 历练 · [群峰观澜](../pkg/wendao/peak_sight.go)（`peak_sight`） | `/peak-sight/solve`、`/peak-sight` | 每行每列各填一次 1–4。高峰遮住后方的矮峰，从四边望去的可见峰数须符合线索。 |
| R36-GU | 宗门灵田 · [灵畦阴阳](../pkg/wendao/lotus_balance.go)（`lotus_balance`） | `/lotus-balance/solve`、`/lotus-balance` | 保留六枚固定符，每行每列各放两阴两阳。四行互不相同，四列也互不相同。 |
| R36-GV | 洞府 · [玉算归元](../pkg/wendao/rune_sum.go)（`rune_sum`） | `/rune-sum/solve`、`/rune-sum` | 每行每列各填一次 1–4，按算笼标记核对单格定值、各格之和或两数之差的绝对值。 |

三款新题都提交完整的 4×4 矩阵 `grid`。服务端接受符合公开规则的任意解，每款游戏在每个 UTC 日首次通过时奖励 10 点修为。三款游戏的[收据归档字段](../pkg/wendao/world.md#saveschema-23-的向前兼容)依次为 `peak_sight_archive`、`lotus_balance_archive`、`rune_sum_archive`。

[器室淬锋](../controller/game_wendao_cave.go)与[观星](../controller/game_wendao_world.go)各有独立路径。主角动作 `forge_temper` 仍用于[温炉共鸣](../pkg/wendao/forge_pity.go)。[八卦轮转](../web/classic/src/pages/Games/sect/ArrayAlignCard.jsx)使用 `/array-align/solve`，服务端也接受 `/array-align`。

#### 问道顾问面板

[问道](../web/classic/src/pages/Games/wendao/index.jsx)与[宗门](../web/classic/src/pages/Games/sect/index.jsx)共有 **93 个非测试 `*Advisor*.jsx` 文件**，包括 92 个 `*AdvisorPanel.jsx` 和星渊塔的 `TowerClimbAdvisor.jsx`。其中 [Round 29](#round-29-顾问) 新增 15 个，[Round 30](#round-30-顾问) 新增 7 个，[Round 31](#round-31-顾问) 新增 5 个，[Round 32](#round-32-顾问) 新增 4 个，[Round 33](#round-33-顾问) 新增 25 个，[Round 34](#round-34-顾问) 新增 11 个，[Round 35](#round-35-顾问) 新增 1 个。顾问使用现有快照提供建议和试算，实际派遣、兑换或领奖仍需另行操作。

上面的灵兽协同、藏宝库周限兑和经脉冲关规划属于 `Guide` 或 `Codex` 面板，单独列在 Round 20–24 表中。历练页的[剑诀秘录](../web/classic/src/pages/Games/wendao/doufa/BuildGuidePanel.jsx)可检查流派构筑，R25-CM 九幽秘境的[九幽灾劫推演与祝福图鉴](../web/classic/src/pages/Games/wendao/doufa/RiftCodexPanel.jsx)可试算劫数收益、比较祝福搭配。

##### Round 21–27 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R21-BR | 宗门弟子堂 | [弟子养成与传承顾问](../web/classic/src/pages/Games/sect/DiscipleAdvisorPanel.jsx) | 比较执事、派遣和师承人选 |
| R22-BW | 历练星渊塔 | [冲层复盘与配装对照](../web/classic/src/pages/Games/wendao/journey/TowerClimbAdvisor.jsx) | 对照下一层敌人与随行阵容 |
| R24-CE | 宗门下院 | [下院调防与收成顾问](../web/classic/src/pages/Games/sect/OutpostAdvisorPanel.jsx) | 比较驻守增收与主宗减产 |
| R24-CG | 洞府灵兽 | [灵兽养成与羁绊顾问](../web/classic/src/pages/Games/wendao/cave/BeastAdvisorPanel.jsx) | 对照养成消耗与羁绊进度 |
| R25-CL | 仙盟战备 | [仙盟星阵与周首领战备顾问](../web/classic/src/pages/Games/sect/AllianceAdvisorPanel.jsx) | 汇总绘阵、首领机制与阶段奖励 |
| R25-CN | 洞府概览 | [仙府洞天与灵脉聚宝盆扩建统筹顾问](../web/classic/src/pages/Games/wendao/cave/CaveAdvisorPanel.jsx) | 比较扩建顺序、资源缺口与聚宝盆产率 |
| R26-CP | 历练周天试炼 | [周天试炼 · 天象克制与三关备战](../web/classic/src/pages/Games/wendao/journey/TrialsAdvisorPanel.jsx) | 比较三关风险与助战人选 |
| R26-CQ | 历练问心阶 | [问心阶 · 心魔路线与收益](../web/classic/src/pages/Games/wendao/journey/StepsAdvisorPanel.jsx) | 估算到首领或登顶的首通收益 |
| R26-CR | 宗门大比 | [宗门大比排阵与五行克制推演顾问](../web/classic/src/pages/Games/sect/TournamentAdvisorPanel.jsx) | 对照对手推演阵序与出招 |
| R26-CS | 宗门派遣 | [宗门悬赏 · 派遣与编队顾问](../web/classic/src/pages/Games/sect/MissionAdvisorPanel.jsx) | 比较派遣成功率与每小时期望收益 |
| R27-CU | 历练地图 | [突破材料与节点掉落速查](../web/classic/src/pages/Games/wendao/journey/MapAdvisorPanel.jsx) | 按突破材料查找掉落节点 |
| R27-CW | 宗门执事 | [宗门长老任免收益与最优人选顾问](../web/classic/src/pages/Games/sect/OfficersAdvisorPanel.jsx) | 比较四席人选与换任增益 |
| R27-CX | 历练 · 功法 | [图鉴收集进度与套装加成速查](../web/classic/src/pages/Games/wendao/journey/CollectionAdvisorPanel.jsx) | 查找未收集项与斗法加成来源 |
| R27-CY | 历练或世界的斗法配置 | [神兵与神通流派搭配与解锁优先级顾问](../web/classic/src/pages/Games/wendao/world/ArmsAdvisorPanel.jsx) | 比较流派搭配与参悟条件 |
| R27-CZ | 宗门护山大阵 | [护山大阵 · 五行阵势与升阶收益顾问](../web/classic/src/pages/Games/sect/SectArrayAdvisorPanel.jsx) | 比较阵势加成和升阶成本 |

##### Round 28 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R28-DA | 宗门丹房 | [宗门丹房折扣构成与满炼收益规划顾问](../web/classic/src/pages/Games/sect/SectAlchemyAdvisorPanel.jsx) | 核对折扣来源与批量炼丹收益 |
| R28-DB | 宗门灵田 | [宗门药圃 · 种植收益与轮作规划](../web/classic/src/pages/Games/sect/SectGardenAdvisorPanel.jsx) | 比较作物收益与轮作方案 |
| R28-DC | 宗门论剑 | [宗门论剑擂台克制与出战阵容顾问](../web/classic/src/pages/Games/sect/SectArenaAdvisorPanel.jsx) | 按对手和五行选择出战人选 |
| R28-DE | 宗门万宝阁 | [宗门坊市·奇货行情、税率与买卖收益顾问](../web/classic/src/pages/Games/sect/SectMarketAdvisorPanel.jsx) | 估算报价、税费与成交收益 |
| R28-DF | 历练 · 法宝与行囊 | [装备提升顾问](../web/classic/src/pages/Games/wendao/journey/GearAdvisorPanel.jsx) | 排列强化与升阶优先级 |
| R28-DG | 宗门藏经楼 | [宗门功法藏经研习顾问](../web/classic/src/pages/Games/sect/SectManualAdvisorPanel.jsx) | 对照功法研习路线与被动加成 |
| R28-DI | 世界打坐 | [灵气潮汐、打坐吐纳效率与破境时长顾问](../web/classic/src/pages/Games/wendao/world/MeditationAdvisorPanel.jsx) | 比较修炼效率与预计破境时间 |
| R28-DJ | 洞府灵树 | [灵树培养与收益顾问](../web/classic/src/pages/Games/wendao/cave/SpiritTreeAdvisorPanel.jsx) | 估算摇树收益、保底与升级进度 |
| R28-DK | 世界游历 | [游历路线与风物顾问](../web/classic/src/pages/Games/wendao/world/TravelAdvisorPanel.jsx) | 比较路线产出与集齐风物所需次数 |
| R28-DL | 宗门商店 | [珍宝阁 · 兑换优先级与预算](../web/classic/src/pages/Games/sect/SectShopAdvisorPanel.jsx) | 核对可兑换目标与各类资源缺口 |

##### Round 29 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R29-DN | 宗门派遣 · 苍穹远征 | [远征路线与编队顾问](../web/classic/src/pages/Games/sect/ExpeditionAdvisorPanel.jsx) | 比较路线、队伍与单次期望收益 |
| R29-DO | 宗门身份 | [道途顾问 · 契约与切磋](../web/classic/src/pages/Games/sect/SectPathAdvisorPanel.jsx) | 核对晋升贡献缺口与契约奖励 |
| R29-DQ | 洞府丹室 | [丹炉筹策](../web/classic/src/pages/Games/wendao/cave/FurnaceAdvisorPanel.jsx) | 按当前库存比较丹方的可炼炉数、材料缺口与单炉收益 |
| R29-DR | 世界聚宝奇珍阁 | [珍宝阁奇珍顾问](../web/classic/src/pages/Games/wendao/world/TreasurePavilionAdvisorPanel.jsx) | 查看法宝与套装加成，按灵石预算比较货架折扣和兑换后余额 |
| R29-DS | 洞府器室 | [炼器顾问 · 保底与备料](../web/classic/src/pages/Games/wendao/cave/ForgeAdvisorPanel.jsx) | 估算保底所需材料，比较直接锻造和升级器室后的可锻炉数与高品期望件数 |
| R29-DT | 洞府经脉 | [冲穴问策 · 周天路线](../web/classic/src/pages/Games/wendao/cave/MeridianAdvisorPanel.jsx) | 按现有库存安排冲穴顺序 |
| R29-DU | 宗门概览 | [营造司 · 建筑升级与回本](../web/classic/src/pages/Games/sect/SectBuildAdvisorPanel.jsx) | 比较升级材料缺口与回本时间 |
| R29-DW | 历练角色属性 | [战力拆解与突破诊断](../web/classic/src/pages/Games/wendao/journey/StatAdvisorPanel.jsx) | 拆分战力来源，提示属性上限与突破条件 |
| R29-DX | 宗门每日功课 | [功课顾问 · 今日收益与顺序](../web/classic/src/pages/Games/sect/SectDailyAdvisorPanel.jsx) | 安排功课、贡献与俸禄领取顺序 |
| R29-DY | 仙盟周首领 | [镇魔出击顾问](../web/classic/src/pages/Games/sect/AllianceBossAdvisorPanel.jsx) | 试算阵容伤害与阶段奖进度 |
| R29-DZ | 宗门万宝阁 | [游商议价参谋](../web/classic/src/pages/Games/sect/HaggleAdvisorPanel.jsx) | 比较各摊再议一轮的成交价与期望节省 |
| R29-EA | 宗门弟子 · 师徒传功 | [每日授业顾问](../web/classic/src/pages/Games/sect/MentorAdvisorPanel.jsx) | 按实得修为与悟性推荐传功对象和课程 |
| R29-EB | 宗门每日功课 · 仙途活跃度 | [活跃宝箱顾问](../web/classic/src/pages/Games/wendao/journey/ActivityAdvisorPanel.jsx) | 对照各档活跃缺口与未领宝箱收益 |
| R29-EC | 法宝与行囊 · 流派构筑工作台 | [流派配装顾问](../web/classic/src/pages/Games/wendao/journey/BuildAdvisorPanel.jsx) | 比较属性分、流派契合度与套装效果 |
| R29-ED | 仙盟周天星盘 | [星盘顾问 · 本周星辉](../web/classic/src/pages/Games/sect/AstrolabeAdvisorPanel.jsx) | 核对注灵余次、星辉档位与待领奖励 |

##### Round 30 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R30-EF | 仙门论道宴 | [仙盟灵宴收益顾问](../web/classic/src/pages/Games/sect/BanquetAdvisorPanel.jsx) | 查看举杯状态、人数门槛与可补领的祥瑞 |
| R30-EG | 仙盟周悬赏 | [仙盟悬赏顾问](../web/classic/src/pages/Games/sect/BountyAdvisorPanel.jsx) | 比较捐献、互助和讨伐的进度与成本 |
| R30-EH | 仙盟同心祈愿 | [仙盟祈愿池顾问](../web/classic/src/pages/Games/sect/WishAdvisorPanel.jsx) | 按库存比较祈愿礼，查看助力回报 |
| R30-EI | 仙盟同门灵礼匣 | [灵礼互助与捐献顾问](../web/classic/src/pages/Games/sect/GiftAdvisorPanel.jsx) | 核对投赠与领取余次，估算资源和盟贡 |
| R30-EJ | 仙盟同门传功演武台 | [仙盟传道顾问](../web/classic/src/pages/Games/sect/AllianceMentorAdvisorPanel.jsx) | 查看发帖和参悟机会，比较五行相生加成 |
| R30-EK | 宗门灵田的灵植图鉴 | [药圃黄历 · 播种吉时与收成倍率](../web/classic/src/pages/Games/sect/AlmanacAdvisorPanel.jsx) | 比较今日和明日采收的节气加成与预计收成，同日各时辰倍率相同 |
| R30-EL | 宗门藏经楼温书 | [藏经楼 · 典籍研读与补全顾问](../web/classic/src/pages/Games/sect/TomeAdvisorPanel.jsx) | 对照各卷进度、温书收益与藏经印缺口 |

##### Round 31 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R31-EN | 试剑台 · 剑心试炼 | [剑心试炼进度顾问](../web/classic/src/pages/Games/wendao/doufa/MasteryAdvisorPanel.jsx) | 核对四项试炼的首通奖励和结业礼，提示下一项挑战 |
| R31-EO | 法宝与行囊 · 法宝幻化衣橱 | [幻形收集与解锁顾问](../web/classic/src/pages/Games/wendao/journey/TransmogAdvisorPanel.jsx) | 查看已解锁和可免费解锁的外观、下个目标缺口与可省灵石 |
| R31-EP | 世界九州风物图鉴 | [图鉴探索与里程碑顾问](../web/classic/src/pages/Games/wendao/world/TravelAtlasAdvisorPanel.jsx) | 查看风物收录进度与下一里程碑奖励 |
| R31-EQ | 宗门概览 · 山门纪事碑 | [宗门纪年 · 事件回顾与里程碑顾问](../web/classic/src/pages/Games/sect/ChronicleAdvisorPanel.jsx) | 按日期梳理宗门大事件与成长里程碑 |
| R31-ES | 世界每日问卦 | [卦象宜忌与收益顾问](../web/classic/src/pages/Games/wendao/world/DivinationAdvisorPanel.jsx) | 按服务器记账日校验签礼到期并比较改运收益 |

##### Round 32 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R32-EU | 历练或世界的斗法配置 · 法宝与神兵 | [灵符收集与研习顾问](../web/classic/src/pages/Games/wendao/world/TalismanCodexAdvisorPanel.jsx) | 核对各卷法宝收录缺口、首通来源和下一阶祭炼条件 |
| R32-EV | 洞府经脉共鸣 | [经脉共鸣与冲关顾问](../web/classic/src/pages/Games/wendao/cave/MeridianResonanceAdvisorPanel.jsx) | 查看共鸣档位、八脉贡献与推荐补齐顺序 |
| R32-EW | 洞府灵兽巡游 | [灵兽巡游与收益顾问](../web/classic/src/pages/Games/wendao/cave/BeastPatrolAdvisorPanel.jsx) | 核对双槽状态、到期收益、跨日刷新与策略 |
| R32-EX | 历练渡劫面板 | [渡劫筹备与风险顾问](../web/classic/src/pages/Games/wendao/journey/TribulationAdvisorPanel.jsx) | 汇总雷次成功率、护阵缺口与筹备优先级 |

##### Round 33 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R33-EZ | 洞府器室 · 五行套装图鉴 | [套装收集与激活顾问](../web/classic/src/pages/Games/wendao/cave/GearSetCodexAdvisorPanel.jsx) | 统计套装收集缺口、已激活套数与加成合计 |
| R33-FA | 洞府丹室 · 丹方图录与炼丹火候 | [丹方收集与炼制顾问](../web/classic/src/pages/Games/wendao/cave/AlchemyCodexAdvisorPanel.jsx) | 对照丹方收录状态、材料缺口与炼制建议 |
| R33-FB | 洞府器室 · 淬灵图录 | [器谱收集与锻造顾问](../web/classic/src/pages/Games/wendao/cave/ForgeCodexAdvisorPanel.jsx) | 按部位和品阶统计行囊缺项，按下一炉补缺概率推荐锻造部位 |
| R33-FC | 仙途图鉴 · 道号 | [道号解锁与佩戴顾问](../web/classic/src/pages/Games/wendao/DaoTitleAdvisorPanel.jsx) | 查看当前佩戴的称号、已解锁的道号与按差额排列的解锁建议 |
| R33-FD | 宗门经济总览 | [宗门收支与盈余顾问](../web/classic/src/pages/Games/sect/SectEconomyAdvisorPanel.jsx) | 按本宗与下院灵石产率试算升级预算、结余和缺口 |
| R33-FE | 宗门执事巡检 | [执事简报与待办优先级顾问](../web/classic/src/pages/Games/sect/SectStewardAdvisorPanel.jsx) | 按紧急度排列执事简报待办与巡检建议 |
| R33-FH | 法宝与行囊 · 法宝五行共鸣模拟器 | [法宝对比与换装收益顾问](../web/classic/src/pages/Games/wendao/journey/ArtifactCompareAdvisorPanel.jsx) | 对比同槽换装前后的主副属性、套装共鸣与实际斗法加成 |
| R33-FI | 历练星渊塔情报 | [爬塔层情与破关准备顾问](../web/classic/src/pages/Games/wendao/journey/TowerIntelAdvisorPanel.jsx) | 对照紧邻已过层倍率与下层词缀威胁，提示破关准备 |
| R33-FJ | 九幽战记（只读） | [秘境历史复盘顾问](../web/classic/src/pages/Games/wendao/doufa/RiftHistoryAdvisorPanel.jsx) | 只读回顾九幽历史战绩与流派表现，不改动秘境状态 |
| R33-FK | 仙途图鉴 | [总图鉴收集统筹顾问](../web/classic/src/pages/Games/wendao/CodexOverviewAdvisorPanel.jsx) | 按分类统计图鉴达成率，优先推荐差距最小的未完成条目 |
| R33-FL | 风云榜 | [榜单冲刺与差距顾问](../web/classic/src/pages/Games/wendao/RankingsAdvisorPanel.jsx) | 计算各榜距下一名次的战力/进度差距 |
| R33-FM | 问道路引 | [大道之路 · 节点与里程碑顾问](../web/classic/src/pages/Games/wendao/RoadAdvisorPanel.jsx) | 核对路引节点进度、待领档位与差额 |
| R33-FN | 宗门山门景致 | [宗门风物主题解锁与搭配顾问](../web/classic/src/pages/Games/sect/SectThemeAdvisorPanel.jsx) | 按主殿等级、灵石和声望缺口排列解锁顺序，提示可免费切换的景致 |
| R33-FO | 仙盟藏宝库 | [仙盟宝库配额与兑换顾问](../web/classic/src/pages/Games/sect/AllianceVaultAdvisorPanel.jsx) | 核对本周限兑配额、贡献缺口与兑换顺序 |
| R33-FP | 宗门弟子 · 师徒传承 | [师徒传承谱系与授业顾问](../web/classic/src/pages/Games/sect/LineageAdvisorPanel.jsx) | 查看师承代数、授业状态、亲传空位和收徒人选 |
| R33-FQ | 试剑台灵兽协同 | [灵兽羁绊搭配与增益顾问](../web/classic/src/pages/Games/wendao/doufa/BeastSynergyAdvisorPanel.jsx) | 比较灵兽羁绊激活情况与出战搭配增益 |
| R33-FR | 试剑台伤害拆解 | [伤害构成与短板诊断](../web/classic/src/pages/Games/wendao/doufa/DamageBreakdownAdvisorPanel.jsx) | 拆解各来源伤害占比并定位输出短板 |
| R33-FS | 历练落败复盘 | [战败归因与整改清单](../web/classic/src/pages/Games/wendao/journey/DefeatReviewAdvisorPanel.jsx) | 归纳落败原因并列出优先提升项 |
| R33-FT | 新手引路 | [新手里程碑与卡点](../web/classic/src/pages/Games/wendao/NewbieTrackAdvisorPanel.jsx) | 定位入门五步当前卡点与下一步建议 |
| R33-FU | 本周仙报 | [周报复盘与下周规划顾问](../web/classic/src/pages/Games/wendao/WeeklyDigestAdvisorPanel.jsx) | 汇总本周关键进度并给出下周规划重点 |
| R33-FV | 仙途手札 | [修行纪要与里程碑盘点顾问](../web/classic/src/pages/Games/wendao/JourneyMemoirAdvisorPanel.jsx) | 按手札章序统计已达成章节、跨度内缺章和下个纪念目标 |
| R33-FW | 宗门每日功课 | [日常漏项与连签风险](../web/classic/src/pages/Games/sect/SectDailyGapAdvisorPanel.jsx) | 提示今日未完成功课与连签中断风险 |
| R33-FX | 九幽秘境（只读） | [深渊词缀与攻坚筹备顾问](../web/classic/src/pages/Games/wendao/doufa/AbyssAdvisorPanel.jsx) | 根据当前劫数、重数和已有词缀预估威胁，提示攻坚准备 |
| R33-FY | 离线回流报告 | [日程效率与收益归因顾问](../web/classic/src/pages/Games/wendao/AgendaReportAdvisorPanel.jsx) | 比较闭关、宗门和游历的计时上限与时均收益，游历收益须回程后入账 |
| R33-FZ | 世界斗法契约 | [契约难度与收益顾问](../web/classic/src/pages/Games/wendao/duel/ContractsAdvisorPanel.jsx) | 比较当日契约难度、奖励与挑战优先级 |

##### Round 34 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R34-GE | 顶栏 · 问道博物总览 | [图鉴补全顾问](../web/classic/src/pages/Games/wendao/CodexHubAdvisorPanel.jsx) | 汇总八馆收集率和下一等阶缺口，核对仙途图鉴里程碑，最多推荐三馆 |
| R34-GF | 顶栏或历练 · 仙途日程罗盘 | [今日规划与漏项提醒](../web/classic/src/pages/Games/wendao/DailyPlannerAdvisorPanel.jsx) | 按快照将待办分为即将过期、高收益待领、每日必做和可选补充，区分 UTC 日与服务器记账日 |
| R34-GG | 风云榜 · 修仙道牒 | [道牒展示顾问](../web/classic/src/pages/Games/wendao/DaoCardAdvisorPanel.jsx) | 核对境界、道印、法器与套装、出战灵兽、图鉴、称号六项。本人可看补齐建议，查看道友时只列公开进度与缺口 |
| R34-GH | 洞府灵兽 · 万灵图鉴与羁绊谱 | [万灵羁绊补齐顾问](../web/classic/src/pages/Games/wendao/cave/BeastBondsAdvisorPanel.jsx) | 分别按历史最高阶和当前已孵化灵兽计算永久斗法羁绊与洞府修行羁绊，提示补齐顺序。两类加成都不带入九幽秘境 |
| R34-GI | 洞府经脉 · 经脉冲关规划 | [八脉图鉴 · 冲穴优先级](../web/classic/src/pages/Games/wendao/cave/MeridianCodexAdvisorPanel.jsx) | 统计贯通重数，按解锁状态和灵石、器魂缺口排列共鸣与八脉里程碑，建议优先冲穴的脉位 |
| R34-GJ | 历练 · 剑诀秘录 · 流派指南 | [流派短板参悟顾问](../web/classic/src/pages/Games/wendao/doufa/BuildGuideAdvisorPanel.jsx) | 按当前配装推荐契合度最高的流派，每个流派按权重列出最多三项待补条件 |
| R34-GK | 九幽灾劫推演与祝福图鉴（只读） | [劫数对比与羁绊补齐建议](../web/classic/src/pages/Games/wendao/doufa/RiftCodexAdvisorPanel.jsx) | 比较四档劫数的敌人强度与加成，按推荐核心试算四系祝福两件、三件羁绊缺口 |
| R34-GL | 历练 · 法宝与行囊 · 法宝幻化衣橱 | [幻化图鉴补全指南](../web/classic/src/pages/Games/wendao/journey/TransmogCodexAdvisorPanel.jsx) | 核对剑纹收录、缺失词条与品质，优先列出已达标或可同时推进两款剑纹的目标 |
| R34-GM | 历练 · 法宝与行囊 · 法器构筑评分 | [法器提分与词条优先级](../web/classic/src/pages/Games/wendao/journey/GearRatingAdvisorPanel.jsx) | 查看距下一评级还差多少分，单独估算品质、注灵、词条覆盖率和套装的提分空间 |
| R34-GN | 宗门灵田 · 灵植图鉴 | [灵植图鉴 · 收集缺口与季产规划](../web/classic/src/pages/Games/sect/GardenAlmanacAdvisorPanel.jsx) | 核对累计收获茬数、下一档缺口和未领奖励，按田况规划本季与下季收成，不核对种子库存 |
| R34-GO | 宗门概览 · 山门周度考核碑 | [周考冲分路线与缺项](../web/classic/src/pages/Games/sect/SectWeeklyExamAdvisorPanel.jsx) | 按五项事务本周得分估算各档差额和所需次数，标明领取与仓位状态，不推断事务是否开放 |

##### Round 35 顾问

| 轮次 | 查看位置 | 面板 | 可查看的内容 |
| --- | --- | --- | --- |
| R35-GP | 风云榜 · 修为榜、法器榜、星渊榜 | [镜像切磋收益与配对顾问](../web/classic/src/pages/Games/wendao/duel/SparAdvisorPanel.jsx) | 按名次预览对手，比较境界、层数和流派，估算镜像生命与伤害倍率。核对今日剩余有奖胜场、预计收益及战斗、游历、闭关占用。选择对手只更新预览 |

### 问道恢复与性能

- **恢复与退出边界**：九幽秘境在两间房之间保存进度，已发出的战斗房刷新或离开后重进需消耗 1 次退路（界面明确提示剩余退路与用尽后果并在消耗前确认）；世界斗法契约接下即消耗次数，放弃前二次确认且不退次数，若本页已保留完成录像则优先提供原样重交。
- 五个板块按**路由懒加载**，拆包提交记录的入口 JS 体积减少 60.5%。KeepAlive 按 LRU(2) 保留当前与待命板块，战斗锁保护进行中的斗法。低端机可手动开启轻量动效，系统要求减少动效时自动启用。
- 可见页面使用**单飞轮询**，静态规则预编码并支持 ETag/304。风云榜通过 `GET /api/game/wendao/rankings?board=…` 取单榜，可见页每 60 秒通过 `POST /api/game/wendao/agenda/sync` 同步待办，配合 `GET /api/game/wendao/travel?summary=1` 更新概况。仙盟 Boss 阶段奖按成员 O(1) 惰性结算，存档写入统计耗时与大小，超过 64 KiB 告警。详见[问道接口与性能](../pkg/wendao/world.md#接口与性能)。
- **[面板性能回归](../web/classic/src/pages/Games/wendao/perf_memo.test.jsx)** 用共享时钟检查静态面板、顾问和每日小游戏的重绘，覆盖折叠时跳过明细计算、展开后复用结果与跨日失效。运行方法见[前端性能与 CI 卫生守卫](../pkg/wendao/world.md#前端性能与-ci-卫生守卫)。
- **R34-AUDIT-FE** 在跨周时清理[风云榜](../web/classic/src/pages/Games/wendao/RankingsPanel.jsx)缓存，丢弃过期响应并重新加载当前榜单。[功课](../web/classic/src/pages/Games/sect/DailyPanel.jsx)与[路引](../web/classic/src/pages/Games/wendao/RoadPanel.jsx)遇到领取状态冲突时不开放相应领取入口。
- **R34-AUDIT-GO** 在[每日盘面](../pkg/wendao/element_picks.go)的回拨检查中计入归档收据时间。[存档校验失败](../controller/game_wendao_daily_test.go)时，接口向玩家返回通用提示，避免暴露私有盘面与解码细节。
- **R34-AUDIT-DOUFA** 保留进行中的[周天试炼](../pkg/wendao/weekly.go)快照。[契约](../pkg/wendao/duel.go)胜场结算核对开局强度，镜像切磋核对敌方编组，校验失败保留对局。活跃礼盒和路引按库存余量结算，详见[容量检查](../pkg/wendao/world.md#零泄密视图与均匀容量检查)。
- **数值与升级工具**：见 [斗法数值模拟](../scripts/wendao-balance/README.md)、[存档表升级演练](../scripts/wendao-upgrade/README.md) 与 [整站升级演练](../scripts/wendao-site-upgrade/README.md)。

#### Wave 35 重试与结算

核对重试参数时，可用 **R35-DOCS-SYNC** 整理的[收据归档](#每日小玩法收据归档)按字段查找提交路径，再到[接口速查](../pkg/wendao/world.md#接口速查)查看请求与响应。

- **R35-AUDIT-FE-R34** 让[玉盘归位](../web/classic/src/pages/Games/wendao/world/qi_slide.test.jsx)、[丹秤鉴真](../web/classic/src/pages/Games/wendao/cave/pill_balance.test.jsx)和[灵符数织](../web/classic/src/pages/Games/sect/rune_nonogram.test.jsx)用同一份输入快照生成请求编号和提交内容。玉盘与数织跨日读盘时，焦点从棋盘移到加载提示，跳过昨日战报。
- **R35-AUDIT-SECT-ALLIANCE** 在[派遣结算](../pkg/wendao/sect.go)前核对任务、队伍和弟子归属，两队共用弟子时拒绝结算。[仙盟祈愿](../pkg/wendao/alliance_wish_test.go)拒绝过期请求时不占用编号。
- **R35-AUDIT-WORLD-CODEX** 在[博物总览](../pkg/wendao/codex_hub_test.go)的秘卷进度中排除未解锁和无效的秘卷，同一流派只计一次。[一键收丹](../pkg/wendao/elixir_test.go)遇到损坏的丹方时保留整批丹炉和随机数状态。
- **R35-FIX-CTRL-SECT** 在[仙盟领奖](../controller/game_sect_alliance_test.go)时核对整笔实收，分块请求也按 `request_id` 判重。[论剑](../controller/game_sect_arena_test.go)未能记入战绩时回滚对局和双方评分，合法的零收益对局仍可结算。

#### Wave 36 每日小游戏校验

三款新题各增加一个读盘接口和两条等价的提交路径。[问道接口速查](../pkg/wendao/world.md#接口速查)现列出 **140 个方法与路径组合**（45 个 GET、95 个 POST）。

- **R36-GX** 加固了原有 12 个 [`useDailySeal`](../web/classic/src/pages/Games/wendao/journey/useDailySeal.js) 调用方。请求编号、提交与回执校验共用冻结的输入快照。断线后重新读盘核对实收，切换账号后丢弃旧会话的响应。玩家主动移开焦点后，卡片不会抢回焦点。
- **群峰观澜存档校验**会识别 Kelvin 符号 `K` 与 `k` 折叠形成的[字段别名](../pkg/wendao/peak_sight_test.go)。进度、归档或收据中出现这类别名时，`ParseSave` 返回 `ErrStaleState`。

## 稳定性、安全与管理诊断

- **资金与并发**：统一游戏币账本加锁顺序、`common/quota_math.go` 饱和算术、跨库 `lockForUpdate`、对局/流水/提现/房间/存档跨库复合索引，以及按游戏细粒度的 Turnstile 豁免名单（`play_turnstile_exempt_games`）。
- **运营分析与风控诊断**：root 管理端提供 `GET /api/game/admin/analytics`（运营分析）与只读 `GET /api/game/admin/diagnostics`（账本不变量、超时积压及 `wendao_saves` 存档版本/字节分布与异常诊断）。
