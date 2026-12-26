# 文档同步与热点性能微审报告

测量日期为 2026-12-25。范围覆盖 #77–#84 八个 Go 题目生成器，以及问道 `vein_breath`、`meridian_flow`、`talisman_seal`、`pill_refine` 的存档视图热点。源码约束保持不变，未触碰 `Games/common/{api.js,useGameInfo.js,usePendingReplay.js}`，也未改动游戏币、九幽秘境或接口契约。

## 测量方法

环境为 Linux amd64、Go 1.27.3，CPU 为 Intel Xeon Platinum 8581C。每个生成器在三个难度上用 2,000 个确定性种子逐次调用 `Generate`，记录单次墙钟耗时并取 P50、P95。分配量使用 `testing.AllocsPerRun(1000)`，结果是每次调用的平均分配次数。问道热点用固定 `NewSect`、`NewHero` 存档调用四个 `*View` 方法 5,000 次，再以相同方式取耗时和分配量。

仓库中已有 `BenchmarkGenerate` 的生成器使用以下命令复测，未运行 Go 全包测试。`fillomino` 与 `shakashaka` 没有现成的基准函数，已纳入同一套独立测量 harness，因此表格覆盖八个包。

```sh
GIN_MODE=release go test -run '^$' -bench BenchmarkGenerate -benchmem -count=3 \
  ./pkg/galaxies ./pkg/slant ./pkg/shikaku \
  ./pkg/heyawake ./pkg/kurodoko ./pkg/yajilin
```

## 生成器结果

耗时单位为 ns/op，分配列为 allocs/op。各题面尺寸固定为源码中的三个难度。

| 包 | 难度 | P50 | P95 | allocs/op |
| --- | ---: | ---: | ---: | ---: |
| `pkg/galaxies` | 1 | 3,729 | 15,484 | 18 |
| `pkg/galaxies` | 2 | 4,614 | 11,365 | 23 |
| `pkg/galaxies` | 3 | 5,981 | 11,951 | 29 |
| `pkg/fillomino` | 1 | 2,393 | 4,050 | 16 |
| `pkg/fillomino` | 2 | 4,843 | 11,005 | 20 |
| `pkg/fillomino` | 3 | 8,186 | 16,388 | 24 |
| `pkg/slant` | 1 | 1,814 | 2,983 | 26 |
| `pkg/slant` | 2 | 3,010 | 8,648 | 32 |
| `pkg/slant` | 3 | 4,802 | 12,865 | 38 |
| `pkg/shikaku` | 1 | 393 | 975 | 8 |
| `pkg/shikaku` | 2 | 625 | 1,677 | 10 |
| `pkg/shikaku` | 3 | 839 | 2,395 | 12 |
| `pkg/shakashaka` | 1 | 762 | 1,449 | 8 |
| `pkg/shakashaka` | 2 | 1,580 | 2,292 | 10 |
| `pkg/shakashaka` | 3 | 2,287 | 3,540 | 12 |
| `pkg/heyawake` | 1 | 10,699 | 20,045 | 14 |
| `pkg/heyawake` | 2 | 26,063 | 47,362 | 16 |
| `pkg/heyawake` | 3 | 53,846 | 86,847 | 37 |
| `pkg/kurodoko` | 1 | 2,207 | 6,734 | 6 |
| `pkg/kurodoko` | 2 | 5,885 | 9,081 | 6 |
| `pkg/kurodoko` | 3 | 11,811 | 20,268 | 6 |
| `pkg/yajilin` | 1 | 5,779 | 22,971 | 25 |
| `pkg/yajilin` | 2 | 11,106 | 31,462 | 31 |
| `pkg/yajilin` | 3 | 19,686 | 55,503 | 39 |

最慢的 P95 是 Heyawake 难度 3 的 86,847 ns，随后是 Yajilin 难度 3 的 55,503 ns。分配随棋盘尺寸平滑增长，未发现热循环中的无界增长或可直接消除的重复大对象分配。

## 问道每日引擎结果

| 引擎 | P50 | P95 | allocs/op |
| --- | ---: | ---: | ---: |
| `VeinBreathView` | 1,207 | 5,438 | 16 |
| `MeridianFlowView` | 744 | 4,468 | 8 |
| `TalismanSealView` | 439 | 709 | 6 |
| `PillRefineView` | 118 | 311 | 2 |

四个视图均处于微秒级。当前实现已把固定拓扑、九宫最短路和题面派生限制在小型数组或预计算表内，没有证据支持加入会改变语义或协议的优化，因此本次不修改 `.go` 文件，也不新增基准代码。

## 结论

文档已同步 #77–#84、84 款免费游戏总数及 R25–R27。性能微审未发现明显慢路径或无必要高分配，保持现状比为改而改更安全。后续若题面尺寸、每日状态收据窗口或生成约束扩大，应在同一基准命令下重新测量。
