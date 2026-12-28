# dsh-xueqiu · 雪球行情面板

> **免登录的 DeepSeek Harness 雪球行情面板** —— A股/港美股实时行情、K线/分时、热榜与搜索，装完即用：一行命令安装，无需注册数据源，无需 API Key。

[![npm version](https://img.shields.io/npm/v/dsh-xueqiu?style=flat-square&label=npm)](https://www.npmjs.com/package/dsh-xueqiu)
[![npm downloads](https://img.shields.io/npm/dm/dsh-xueqiu?style=flat-square)](https://www.npmjs.com/package/dsh-xueqiu)
[![GitHub stars](https://img.shields.io/github/stars/wanderer-yk/dsh-xueqiu?style=flat-square)](https://github.com/wanderer-yk/dsh-xueqiu/stargazers)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](./LICENSE)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

中文 | [English](./README.en.md)

```bash
# 需要 dsh 0.4.0-rc.1+（dsh 0.3.x 请安装 dsh-xueqiu@1.29.4）；装完重启一次 dsh web 即可
dsh plugin --profile web add dsh-xueqiu
```

**主面板**：停靠在输入框上方，不遮挡对话——指数卡 + 自选股行情 + 四个页签：

![主面板](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/panel.png)

**[功能](#-功能) · [截图](#-截图) · [安装](#-安装) · [使用](#-使用) · [稳定性设计](#-稳定性设计) · [同类对比](#-与同类行情插件) · [FAQ](#-faq) · [更新日志](./CHANGELOG.md)**

## ✨ 功能

| 功能 | 一句话 |
| --- | --- |
| 📊 实时行情 | 四大指数（上证/深证/创业板/科创50）+ 自选股列表，涨红跌绿，表头点击排序 |
| 🕯️ K线 / 分时 | 蜡烛图 + 成交量 + 均线 + 十字光标，5分～月K 共 7 档周期；分时面积图带均价线；滚轮缩放、拖拽平移 |
| 🔥 热榜 | 雪球热门榜，A股/美股/港股/全球切换 |
| 🔍 搜索 | 搜股票（一键加自选/看详情）、搜帖子 |
| 💼 自选股 | 本地持久化；可选登录雪球后改用云端自选（10 分钟自动同步） |
| 👤 可选登录 | 面板里粘贴浏览器 Cookie 即可登录；Cookie 只存本机，不上传任何第三方 |
| 📰 7×24 快讯 | 重要新闻高亮。需登录（Cookie 约 3 天过期），失效时面板会明确提示 |
| 🏷️ 行情区域 | 常驻悬浮卡：四大指数 + 自选前 12 只；点击开合面板，可拖动、可调宽 |
| 🤖 Agent 工具 | 对话内直接问行情：`xueqiu_quote` / `xueqiu_kline` / `xueqiu_search` / `xueqiu_hot` / `xueqiu_news` / `xueqiu_kol` 六个工具，模型直连雪球数据 |
| 🃏 工具卡片 | 工具结果渲染为行情表、迷你蜡烛图、热榜排名、快讯时间线，不是一坨 JSON |
| 🌗 主题自适应 | 跟随 DSH 明暗主题 |
| 🕐 交易时段 | 面板头常驻显示 A股/港股/美股 盘中·午休·盘前·休市（不含节假日，仅供参考） |

数据来源：雪球公开 Web 接口（匿名 Cookie 自动播种 + 浏览器 UA/Referer），行情/K线/热榜/搜索**无需登录**；快讯与云端自选需要登录。

## 📸 截图

**个股详情**：16 项行情数据 + K线蜡烛图 + 财务指标 + 热议用户：

![个股详情](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/detail.png)

**行情区域**（收起形态）：四大指数 + 自选前 12 只两列平铺，点击开合面板，可拖动、可调宽：

![行情区域](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/badge.png)

**Agent 工具卡片**（对话内直接看结果）：

| `xueqiu_quote` 行情表 | `xueqiu_kline` 蜡烛图 |
| --- | --- |
| ![quote](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/quote.png) | ![kline](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/kline.png) |

| `xueqiu_hot` 热榜 | `xueqiu_news` 快讯时间线 |
| --- | --- |
| ![hot](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/hot.png) | ![news](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/news.png) |

## 📦 安装

### 标准 bundle 插件（推荐）

> **适配内核**：dsh 0.4.0-rc.1+（CI 按此版本跑静态冒烟 / Playwright E2E / live 全链路验证；dsh 0.3.x 用户请沿用 dsh-xueqiu@1.29.4——0.4.0 起 timer 服务键迁入 `std:timer`，插件随内核版本切换基线）。已收录于 [awesome-dsh-plugin](https://awesome-dsh-plugin.com) 目录，装了 dshmarket 等市场类插件的也可在市场内搜索 `dsh-xueqiu`。

```bash
dsh plugin --profile web add dsh-xueqiu
```

添加后重启一次 `dsh web`（插件按启动缓存发现），刷新页面即可看到面板。

<details>
<summary>其他安装方式</summary>

```bash
# GitHub 源（从源码构建，适合想用未发版改动的人）
dsh plugin --profile web add github:wanderer-yk/dsh-xueqiu

# 本地目录（开发调试用）
dsh plugin --profile web add ./dsh-xueqiu
```

动态插件形态：仓库 `dynamic/` 目录提供已实测的动态 Cordis 插件源码（`host.js` + `client.js`），在任意 DSH 会话中让 Agent 读取这两个文件并用 `cordis_define` 定义、`cordis_run` 启动即可。npm 包不含 `dynamic/`，此方式需 git clone 或从 GitHub 源安装。

</details>

## 🎛 使用

- 面板停靠在输入框上方，与对话同列流动；`收起 —` 或 `Esc` 收起（Esc 先关个股详情再收面板）。
- **行情区域**常驻右下：**点击**开合面板，**拖动**改位置，**⤡ 手柄**调宽（120–480px，双击复位 320）。
- 点击自选股、指数卡或热榜行 → 个股详情：16 项行情数据 + K线/分时切换 + 财务指标（ROE/毛利率/净利同比等）+ 热议用户。
- **面板高度**：拖底边手柄调整（160px ~ 85% 视口），双击复位；高度、宽度、位置都会记忆。
- **登录雪球（可选）**：点面板右上「👤 登录」，从浏览器复制 Cookie 整行粘贴即可。登录后自选切换为雪球云端自选（云端为准，10 分钟自动同步），加/删自选双端同步；Cookie 只存本机，退出即清除。
- 刷新频率：盘中行情 20s、内容 60s；收盘后自动放慢。

## 🔧 稳定性设计

为长时间挂机设计，核心原则是**像网页端一样请求，失败诚实呈现**：

- **请求节制**：并发上限 2 + 最小间隔 100ms，对齐雪球网页端节奏；页面切后台自动暂停全部轮询，回前台恢复。
- **30s 看门狗**：请求悬挂超时即向调用方报错，不无限等待。
- **匿名 Cookie 自愈**：Cookie 失效或被风控时自动重新播种再重试；播种成功的 Cookie 落盘复用，重启免播种。被边缘节点拦截时快速失败（`seed_blocked`），明确提示"粘贴 Cookie 登录解锁"，不空转拖死页面。
- **限频退避**：遇到"请求频繁"按 2s→4s 指数退避后重试。
- **渐进渲染**：详情页报价 + K线先上屏，分时/财务/热议用户到达后增量合并。
- **诚实数据**：休市/过期数据明确标注；批量报价超限返回 `truncated` 计数；无效代码显示 `--` 占位而不是凭空消失。

## 🆚 与同类行情插件

| 能力 | dsh-xueqiu | 典型行情面板插件 |
| --- | --- | --- |
| 安装 | npm 一行命令，装完即用 | 多为 GitHub 手动装 |
| 配置成本 | 零：免登录、免 API Key | 需注册数据源/申请 Key |
| 面板形态 | 嵌入输入框上方，不遮挡对话 | 多为悬浮胶囊/状态栏 |
| K线/分时 | KLineChart 引擎，7 档周期 + 十字光标 | 部分仅基础 K线 |
| 雪球社区数据 | 热榜/帖子搜索/热议用户独有 | 多数无 |
| 对话内看盘 | 6 个 Agent 工具 + 专属工具卡片 | 少数有 |
| 数据获取可靠性 | 播种自愈 + 登录降级多层通道 | 一般仅直连 |

**装与不装的实测对照**（2026-12-23，`XQ_COOKIE=… bash scripts/benchmark.sh` 可复现）：

| | 未装插件（Agent 自行取数） | 装了 dsh-xueqiu |
| --- | --- | --- |
| 获取路径 | web_search / bash 抓页面再解析 | `xueqiu_quote` 一个工具调用 |
| 实测可达性 | 匿名抓取被雪球风控拦截，拿不到数据 | 播种自愈多层通道 |
| 单步耗时 | 搜索/抓取/解析多步，分钟级 | quote 46–64ms |
| 模型侧 token | 250 根 K线原始行（27KB JSON）自行心算 | host 预计算摘要（约 300B 直读） |

## 🧪 质量与测试

四层自动化关卡，发版前全绿：

| 层 | 覆盖 | 命令 |
| --- | --- | --- |
| 离线套件 | 单测/边界/注入/XSS/栅栏/合约，绝不触真实网络（快跑 9 套件，全量 12 套件） | `npm run check:fast` / 全量随 `check` |
| 静态冒烟 | 隔离环境走完整用户路径：插件安装 → 真实启动 → 行情 RPC → 同源栅栏 403（7 道门禁） | `npm run check`（含离线全量） |
| live 全链路 | 20 个 RPC 动作 × 正常/边界/非法 × 三种登录环境（54/54） | CI / 本地 strict |
| 浏览器 E2E | Playwright 真实交互：挂载/拖拽/调宽/开合/页签数据/越界钳制（13 用例） | `pnpm exec playwright test -c e2e/playwright.config.mjs` |

另有一个官方截图再生成 lane（`e2e/shots.config.mjs`），保证 README 配图始终与当前 UI 一致。

## 📁 目录结构

```
dsh-xueqiu/
├── src/                     # ✍️ 手写真源（真 ESM 模块，qa 直接 import 直测）
│   ├── host/                #   Host：plugin.js 入口 + util/cache/scheduler/classify/normalize/jwt/paths
│   └── client/              #   Client：plugin.js 入口 + pure/transport/css/poll/ui-store/parse/chart-styles
├── src/index.js             # ✍️ 手写：静态安装入口（真 ESM 再导出）
├── src/client/index.js      # ⚙️ 生成：静态 client bundle（__ModuleLoader__ 工厂 + vendored KLineChart）
├── dynamic/
│   ├── host.js              # ⚙️ 生成：动态插件形态（esbuild 打包）
│   └── client.js            # ⚙️ 生成：动态插件形态（esbuild 打包）
├── scripts/gen-*.mjs        # 打包器（host/client 各一个）+ drift 校验
├── scripts/gen-static.py    # 产物清单与 drift 校验入口（--check）
└── cordis.patch.yml         # bundle 层插入
```

单一真源在 `src/{host,client}/*.js`，改完 `npm run generate` 重新生成产物，`npm run check:fast` 第一步即校验无 drift。

## ❓ FAQ

**Q: 安装后面板不出现？**
按安装说明重启一次 `dsh web`，再硬刷新页面（Ctrl/Cmd+Shift+R）。看右下角有无行情区域——区域在则点它展开。

**Q: 行情数据突然全空/报错？**
匿名 Cookie 偶发被雪球风控，插件会自动重播种并重试。若报 `[seed_blocked]`，说明当前出口 IP 被拦截（不是插件故障）——等 1–2 分钟再试，或点面板右上「登录」粘贴 Cookie 直接解锁。

**Q: 数据（自选/设置/登录）存在哪？**
本机 `~/.dsh/dsh-xueqiu/` 下的几个 JSON 文件，带损坏兜底；与浏览器无关，换浏览器不丢。卸载插件不会自动删除这些文件，需要的话可手动清理。

**Q: K线里为什么没有分时的周期按钮？**
分时只展示当日分钟线，K线模式才有 7 档周期，设计如此。

**Q: 交易时段含节假日吗？**
不含。按周一至周五固定钟点推算，仅供参考。

**Q: 会不会影响 DSH 本体？**
UI 全部挂在官方槽位，卸载即完全消失，不改 DSH 源码。

## 🤝 诚实数据承诺

以下不是宣传语，是源码里可核对的实现（演进见 [CHANGELOG.md](./CHANGELOG.md)）：

- 不拿旧数据冒充最新价：过期/休市明确标注，行情自带时间戳直接展示
- 失败诚实快速：被风控时快速报错并给出可操作指引，不空转；分区加载失败显示明确文案，不静默塌陷
- 凭证不出本机：Cookie 只存本机，写盘后自动 `chmod 600`
- 少即是多：切后台自动暂停全部轮询，省配额也降风控

## 免责声明

- 本项目**非雪球官方**产品，与雪球网/雪球公司无关；"雪球"为雪球公司商标，此处仅作数据来源描述。
- 数据来自雪球公开 Web 接口，仅供**学习与研究**，**不构成任何投资建议**；请勿高频请求，遵守目标网站条款。
- 接口可能随时变更导致功能失效，欢迎提 [Issue](https://github.com/wanderer-yk/dsh-xueqiu/issues) / PR。

## 📋 更新日志

完整版本历史见 [CHANGELOG.md](./CHANGELOG.md)。
