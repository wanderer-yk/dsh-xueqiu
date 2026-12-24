# dsh-xueqiu · 雪球 mini 行情面板

> **免登录的 DeepSeek Harness 雪球行情面板** —— 装完即看 A股/港美股实时行情、K线/分时、热榜与搜索，一行命令安装，无需配置任何数据源与 API Key。

[![npm version](https://img.shields.io/npm/v/dsh-xueqiu?style=flat-square&label=npm)](https://www.npmjs.com/package/dsh-xueqiu)
[![npm downloads](https://img.shields.io/npm/dm/dsh-xueqiu?style=flat-square)](https://www.npmjs.com/package/dsh-xueqiu)
[![GitHub stars](https://img.shields.io/github/stars/wanderer-yk/dsh-xueqiu?style=flat-square)](https://github.com/wanderer-yk/dsh-xueqiu/stargazers)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](./LICENSE)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-xueqiu-1DA1F2?style=flat-square)](#-安装)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

中文 | [English](./README.en.md)

```bash
# 需要 dsh 0.3.0-rc.1+；装完重启一次 dsh web 即可
dsh plugin --profile web add dsh-xueqiu
```

**嵌入式主面板**：停靠输入框上方，不遮挡对话——指数卡 + 自选股行情 + 四个功能页签：

![主面板](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/panel.png)

**[功能](#-功能) · [截图](#-截图) · [安装](#-安装) · [使用](#️-使用) · [稳定性](#-稳定性设计) · [质量与测试](#-质量与测试) · [FAQ](#-faq) · [更新日志](./CHANGELOG.md)**

## 🆚 与同类行情插件

| 能力 | dsh-xueqiu | 典型行情面板插件 |
| --- | --- | --- |
| 安装 | npm 一行命令，装完即用 | 多为 GitHub 手动装 |
| 配置成本 | 零：免登录、免 API Key | 需注册数据源/申请 Key |
| 面板形态 | 嵌入输入框上方，不遮挡对话 | 多为悬浮胶囊/状态栏 |
| K线/分时 | KLineChart 引擎蜡烛图/分时+均线+十字光标，7 档周期 | 部分仅基础 K线 |
| 雪球社区数据 | 热榜/帖子搜索/热议 KOL 独有 | 多数无 |
| 对话内看盘 | 6 个 Agent 工具 + 行情/迷你K线工具卡片 | 少数有 |
| 请求防护 | 闸门+看门狗+缓存+自愈+隐藏暂停 | 一般仅缓存 |

## ✨ 功能

| 功能 | 说明 |
| --- | --- |
| 📊 实时行情 | 大盘指数（上证/深证/创业板/科创50）+ 自选股列表，涨红跌绿，**表头点击排序** |
| 🕯️ K线图 | 基于 [KLineChart v10](https://github.com/klinecharts/KLineChart) 引擎（canvas 渲染，内置主题适配）：蜡烛图 + 独立成交量窗格 + **MA 均线** + 十字光标 legend，5分/15分/30分/60分/日K/周K/月K 7 档切换；**滚轮缩放 + 拖拽平移**，右拖触底自动加载更早历史（500 根/次，已实测连续加载至 3400+ 根） |
| ⏱️ 分时图 | 面积价格线（涨跌色）+ 均价线 + 昨收基准虚线，十字光标 tooltip 查任意分钟 价/均价/涨跌 |
| 🔥 热榜 | 雪球热门榜，A股/美股/港股/全球 切换 |
| 🔍 搜索 | 搜股票（一键加自选/看详情）、搜帖子 |
| 📰 快讯 | 7×24 实时快讯，重要新闻高亮。**维护降级**（2026-12-15）：上游要求登录且 Cookie 约 3 天过期——可用即用，失效会在面板明确提示，除安全修复外不再投入专项维护 |
| 👥 热议用户 | 个股热门 KOL（粉丝数/认证标识） |
| 💼 自选股 | 本地持久化，增删随点随改；**可选登录**后直接使用雪球云端自选股 |
| 👤 可选登录 | 粘贴浏览器 Cookie 即可登录（借鉴 [xueqiu-cli](https://github.com/fanxinqi/xueqiu-cli) 手动模式）：登录后自动拉取云端自选股，加/删自选尽力同步到云端；Cookie 仅存本机 `~/.dsh` 工作区文件，不上传任何第三方 |
| 🧲 嵌入式面板 | 完整面板停靠在**输入框上方**（官方 `conversation.input.dock` 槽位），随页面布局流动，**不遮挡对话记录** |
| 🏷️ 行情区域 | 常驻悬浮区域：头部一行 logo/盘中状态，**四大指数两列**（上证/深证/创业/科创50）+ **自选前 12 只两列平铺**；点击开合面板，拖动调整位置（记忆），右下角 **⤡ 手柄**调宽度 120–480px（双击复位 320），宽度/位置持久化 |
| 📏 面板高度可调 | 拖动面板底边调整高度（160px–85% 视口，双击复位），高度持久化记忆 |
| ⌨️ Esc 收起 | Esc 先关个股详情，再收起面板；点行情区域或底部指数条重新展开 |
| 🛡️ 请求防护 | 并发 2 + 100ms 最小间隔对齐网页端行为；**30s 看门狗**超时向调用方报错（挂起请求诚实占槽至真正结算，不虚假放行破坏并发上限）；Cookie 失效/风控自动重播种重试；限频指数退避；**页面隐藏自动暂停全部轮询**（回前台立即恢复） |
| 🗂️ 渐进详情 | 个股详情报价+K线先上屏，分时/财务/KOL 到达后增量合并，不用等齐 |
| ⏱️ 智能刷新 | 盘中 20s 刷新行情，收盘自动放慢，降低被风控概率 |
| 🕐 交易时段 | 面板头常驻显示 **A 股/港股/美股** 盘中·午休·盘前·休市（本地时区推算，不含节假日），行情区域显示精确 A 股时段 |
| 🌗 主题自适应 | 跟随 DSH 明暗主题 |
| 🤖 Agent 工具 | **对话内直接问行情**：`xueqiu_quote`（实时行情）、`xueqiu_kline`（K线）、`xueqiu_search`（搜股票）、`xueqiu_hot`（热榜）、`xueqiu_news`（7×24 快讯）、`xueqiu_kol`（个股热议大V）——模型直接调用，无需翻网页 |
| 🃏 工具调用卡片 | `xueqiu_quote` 渲染为红涨绿跌行情表、`xueqiu_kline` 为迷你蜡烛图、`xueqiu_hot` 为热榜排名列表、`xueqiu_news` 为快讯时间线（重要快讯高亮），对话流内直接看结果 |

行情、K线、分时、热榜、搜索与热议用户来自雪球公开接口（访问首页获取匿名 cookie + 浏览器 UA/Referer），**无需登录**；7×24 快讯上游要求登录，粘贴 Cookie 后可用。

## 📸 截图

（主面板截图见首屏）

**个股详情**：16 项行情数据 + K线蜡烛图（成交量柱 / MA5-10-20 均线 / 十字光标）+ 财务指标 + 热议用户：

![个股详情](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/detail.png)

**迷你行情区域**：四大指数 + 自选 12 只两列平铺，⤡ 手柄调宽度，点击开合面板，可拖动：

![迷你行情区域](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/badge.png)

**Agent 工具调用卡片**（对话内直接问行情，结果渲染为专属卡片而非 JSON）：

| `xueqiu_quote` 行情表 | `xueqiu_kline` 蜡烛图 |
| --- | --- |
| ![quote](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/quote.png) | ![kline](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/kline.png) |

| `xueqiu_hot` 热榜 | `xueqiu_news` 快讯时间线 |
| --- | --- |
| ![hot](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/hot.png) | ![news](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/news.png) |

## 📦 安装

### 方式一：标准 bundle 插件（推荐）

> **适配内核**：dsh 0.3.0-rc.1+（CI 按此版本跑 static-smoke / Playwright E2E / live 全链路验证）。
> 本插件已收录于 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 目录，装了 dshmarket 等市场类插件的也可在市场内搜索 `dsh-xueqiu` 安装。

```bash
# npm 包
dsh plugin --profile web add dsh-xueqiu

# 或 GitHub 源（git 安装会直接从源码构建）
dsh plugin --profile web add github:wanderer-yk/dsh-xueqiu

# 或本地目录
dsh plugin --profile web add ./dsh-xueqiu
```

添加后重启一次 `dsh web`（插件行发现按启动缓存），之后刷新页面即可看到面板。

### 方式二：动态插件（已实测）

> 注意：本方式需要 **git clone 本仓库或从 GitHub 源安装**（`dsh plugin add github:wanderer-yk/dsh-xueqiu` 亦可）——npm 包不含 `dynamic/` 目录。

本仓库 `dynamic/` 目录提供**已实测可用**的动态 Cordis 插件源码（`host.js` + `client.js`）。在任意 DSH 会话中让 Agent 加载即可：

```
请读取本仓库 dynamic/host.js 与 dynamic/client.js 两个文件，
用 cordis_define（kind: new）定义插件：
  code.host 填入 host.js 的内容，code.client 填入 client.js 的内容，
  然后 cordis_run 启动它。
```

## 🎛️ 使用

- **面板停靠在输入框上方**：与对话同列流动，不遮挡任何消息；`收起 —` 或 `Esc` 收起。
- **右下角行情区域**常驻显示四大指数 + 自选前 12 只（两列平铺）；**点击**开合面板，**拖动**调整位置（记忆位置），**⤡ 手柄**横向调宽（120–480px，双击复位）。
- 输入框下方的**指数条**点击也可展开面板。
- 点击自选股、指数卡或热榜行 → 个股详情：16 项行情数据 + K线/分时切换（悬停图表看十字光标详情）+ 财务指标（ROE/毛利率/净利同比等）+ 热议用户。
- **面板高度**：拖动面板底边的手柄上下调整（160px ~ 85% 视口高度），**双击手柄复位**；高度会被记忆。
- **登录雪球（可选）**：点面板右上「👤 登录」，按提示从浏览器复制 Cookie 整行粘贴即可。登录后自选股切换为你的**雪球云端自选股（云端为准，10 分钟自动同步）**；「同步云端自选」可随时手动拉取；加/删自选双端同步（`portfolio/stock/add.json` / `cancel.json`）。Cookie 只保存在本机，退出登录即清除。
- 刷新频率：盘中行情 20s、内容 60s；收盘后自动降为 60s / 3min。

## 🔧 稳定性设计

数据层内置多层防护，长时间挂机也不会卡死：

- **请求闸门**：并发上限 2、请求间最小间隔 100ms，模拟网页端节奏，降低风控概率。
- **30s 看门狗**：单个请求悬挂超 30s 即向调用方报超时错误；挂起请求诚实占用调度槽直至真正结算（不虚假释放破坏并发上限 2，`debug` RPC 可观测 running/waiters）。
- **TTL 缓存 + in-flight 去重**：相同 URL 短时间窗内直接命中缓存，并发重复请求共享同一 Promise。
- **匿名 Cookie 落盘复用**：播种成功的匿名 token 持久化到 `$DSH_HOME/dsh-xueqiu/`，进程重启/新会话免播种直接复用（2026-10 实测部分网络 IP 被雪球边缘节点拦截、播种拿不到 token——活进程靠内存 cookie 存活而冷启动即死的教训）；文件 cookie 失效时自动重播种自愈。
- **Cookie 自愈**：匿名 cookie 失效（错误码 400016）或被风控返回空响应时，自动重新访问雪球播种新 cookie 再重试（种子请求带浏览器导航头收窄指纹差异）。
- **seed_blocked 快速失败**：播种链被边缘拦截且上游明确拒绝（400016）时不再空转重试，直接报出可操作指引（粘贴浏览器 Cookie 登录解锁），`debug` RPC 的环形事件流（最近 50 条播种/重试/落盘事件）可一键看现场。
- **限频退避**：遇到"请求频繁"按 2s→4s 指数退避后重试。
- **渐进渲染**：详情页报价 + K线先行上屏，分时/财务/KOL 异步到达后增量合并。

## 🧪 质量与测试

> **平台要求**：macOS / Linux / Windows。macOS/Linux 走 POSIX shell curl；Windows 走 DSH 的 PowerShell 层显式调用 `curl.exe`（Win10+ 自带），引号语义天然兼容，已在 GitHub Actions `windows-latest` 上真连雪球全量验证（含匿名 Cookie 播种链路）。

三套互补的自动化测试，每次发版前全部通过（最近一次实测 2026-08-20，macOS + dsh web 3080 端口）：

| 套件 | 覆盖 | 实测结果 |
| --- | --- | --- |
| `scripts/static-smoke.sh` | 静态安装 7 道门禁（tarball 解包 → cordis 组合 → bundle 注册 → RPC 起活） | ✅ 7/7 |
| `scripts/feature-matrix.py` | 20 个 RPC 动作 × 正常/边界/非法/降级 × 未登录/已登录/Cookie过期 三环境 | ✅ 54–56 项断言全过 / 每环境 |
| `e2e/`（Playwright） | 真实鼠标交互：徽章挂载/拖动/⤡调宽/双击复位/面板开合/四个页签数据/越界恢复钳制（webServer 托管合成实例） | ✅ 全过 |

**热缓存性能实测**（数据已在 TTL 窗口内，即用户连续操作时的体验）：

```
kline       日K 120 根      1–12 ms
quote       3 只行情批量      1 ms
quoteDetail 个股详情         1 ms
search      搜索"茅台"        2 ms
finance     财务指标          2 ms
```

首次冷请求（需访问雪球取数）典型耗时 100–700ms，全部经请求闸门（并发 2）排队。复现方式：装好插件后 `python3 scripts/feature-matrix.py --base http://127.0.0.1:3080 --mode logged`。

**装与不装：数据获取层实测对照**（2026-12-23，`XQ_COOKIE=… bash scripts/benchmark.sh` 可复现）：

| | 未装插件（agent 自行取数） | 装了 dsh-xueqiu |
| --- | --- | --- |
| 获取路径 | web_search 网页结果 / bash 抓页面再解析 | `xueqiu_quote` / `xueqiu_kline` 一个工具调用 |
| 实测可达性 | **匿名抓取被雪球 EdgeOne 风控拦截，拿不到数据**（当日实测）；退路是慢且不可靠的搜索摘要 | 播种自愈 + 登录降级多层通道 |
| 实测单步耗时 | 搜索/抓取/解析多步，分钟级 | quote 46–64ms、K线 250 根 51–69ms |
| 模型侧 token | 需消费 250 根 K 线原始行（27KB JSON）自行心算趋势 | host 预计算摘要（区间涨跌/最高最低/MA5·10·20·60/标准差），约 300B 直读 |

## 📁 目录结构

```
dsh-xueqiu/
├── src/                     # ✍️ 手写真源（真 ESM 模块，qa 直接 import 直测）
│   ├── host/                #   Host：plugin.js 入口 + util/cache/scheduler/classify/normalize/jwt/paths
│   └── client/              #   Client：plugin.js 入口 + pure/transport/css/poll/ui-store/parse/chart-styles
├── src/index.js             # ✍️ 手写：静态安装入口（真 ESM 再导出，宿主直接加载）
├── src/client/index.js      # ⚙️ 生成：静态 bundle（__ModuleLoader__ 工厂 + vendored KLineChart）
├── dynamic/
│   ├── host.js              # ⚙️ 生成：动态插件形态（函数体，esbuild 打包）
│   └── client.js            # ⚙️ 生成：动态插件形态（函数体）
├── scripts/gen-static.py    # 打包器：host 产物 esbuild 打包；client 产物模块拼接；drift 校验
├── package.json             # bundle 声明（dsh.bundle / dsh.client）
└── cordis.patch.yml         # bundle 层插入
```

单一真源在 `src/{host,client}/*.js`：改完跑 `npm run generate` 重新生成三个产物
（host 静态形态是手写的 `src/index.js` 直载，无产物），
`npm run check:fast` 会校验无 drift。

## ❓ FAQ

**Q: 安装后面板不出现？**
按安装说明重启一次 `dsh web`（插件行按启动缓存发现），再硬刷新页面（Ctrl/Cmd+Shift+R）。仍无面板时看右下角有无行情区域——区域在则点它展开。

**Q: 行情数据突然全空/报错？**
雪球匿名 cookie 偶发被风控（错误码 400016 或空响应）。插件会自动重播种 cookie 并重试；播种成功的 cookie 会落盘，重启后免播种复用。若报 `[seed_blocked] 匿名 Cookie 获取失败（雪球边缘风控拦截或网络不可达）`，说明当前出口 IP 被雪球边缘节点拦截（不是插件故障）——等 1–2 分钟再试，或在面板右上「登录」粘贴浏览器 Cookie 直接解锁全部数据。`debug` RPC 的 events 字段（最近 50 条播种/重试事件）可供排障。

**Q: K线周期里分时下为什么没有周期按钮？**
分时模式只展示当日分钟线，K线模式才有 7 档周期，属设计行为。

**Q: 交易时段提示节假日准吗？**
不准。时段按每周一至周五的固定钟点本地推算，不含法定节假日调休，仅供参考。

**Q: 自选股和面板设置存在哪？**
宿主本地稳定目录 `$DSH_HOME/dsh-xueqiu/`（默认 `~/.dsh/dsh-xueqiu/`）下的 `.xueqiu-watchlist.json` / `.xueqiu-ui-state.json` / `.xueqiu-login.json`（登录）与 `.xueqiu-anon.json`（匿名 cookie 缓存，1.25.0 起），各带 `.bak` 损坏兜底；沙箱拒绝时透明回退工作区目录。与浏览器 localStorage 无关，换浏览器不丢，也不随 `dsh web` 启动目录漂移（v1.22.12 起的稳定目录行为）。

**Q: 会不会影响 DSH 本体？**
插件 UI 全部挂在官方槽位（`conversation.input.dock` / `shell.overlay` / `conversation.composer.dock`），卸载即完全消失，不改 DSH 源码。

## 🤝 诚实数据承诺

以下行为不是宣传语，是源码里可核对的实现（版本演进见 [CHANGELOG.md](./CHANGELOG.md)）：

- **不拿旧数据冒充最新价**：行情过期/休市时明确标注，绝不变造；徽章头部展示行情自带的时间戳，新旧一眼可辨
- **失败诚实快速**：匿名链路被雪球风控拦截时快速报错（`seed_blocked`）并给出可操作指引，不空转重试拖死页面；分区数据加载失败显示明确文案，不静默塌陷
- **不假装完整**：批量报价超限显式返回 `truncated` 计数；无效代码补占位行（`--`）而不是凭空消失
- **凭证不出本机**：Cookie 只存本机 `~/.dsh` 工作区文件，不上传任何第三方；登录 Cookie 写盘后自动收紧为 `chmod 600`（匿名 token 文件不含凭证，无需收紧），进程参数（`ps`）不可见
- **少即是多**：页面切后台自动暂停全部轮询，回前台才恢复——省你的请求配额，也降低被上游风控的概率

## ⚠️ 免责声明

- 本项目**非雪球官方**产品，与雪球网/雪球公司无关；"雪球"为雪球公司商标，此处仅作数据来源描述。
- 数据来自雪球公开 Web 接口，仅供**学习与研究**，**不构成任何投资建议**；请勿高频请求，遵守目标网站条款。
- 接口可能随时变更导致功能失效，欢迎提 [Issue](https://github.com/wanderer-yk/dsh-xueqiu/issues) / PR。

## 📋 更新日志

完整版本历史见 [CHANGELOG.md](./CHANGELOG.md)。
