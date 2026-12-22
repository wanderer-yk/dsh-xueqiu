# 竞品调研（2026-12-22）· dsh-xueqiu 差距分析

> 调研方式：`gh api`（仓库/提交/issue/README 原文）+ npm registry（版本/发布日期/描述）+ npm downloads API（近 30 天下载量）。
> 上一次竞品调研见 `docs/competitors.md`（2026-08-20，11 个目标）。本次复查全部旧竞品 + 扫描 8 月以来新入场者。
> 本项目基线：v1.28.2（2026-12-16），npm 下载 **4417 次/月**，GitHub ⭐14。

## 一、格局巨变：金融赛道 4 个月内从红海变血海

8 月调研时全市场金融类 dsh 插件约 8-11 个；12 月 dsh-plugin-catalog 已收录 **16808 条**插件，金融/股票类目实测可列出的**活跃竞品 30+**。近 30 天 npm 下载量对比（我们与主要竞品）：

| 插件 | 月下载 | 最新版本 | 活跃度 | 备注 |
| --- | --- | --- | --- | --- |
| dsh-fund-research | **4721** | 0.6.3 | 12-21 | 公募基金研究，下载量第一 |
| **dsh-xueqiu（我们）** | **4417** | 1.28.2 | 12-16 | 股票类目第一梯队 |
| dsh-stock-bar | 4327 | 1.16.6 | 12-21 | 功能密度之王（见下） |
| dsh-stock-analysis | 4203 | 0.2.21 | 12-19 | Weaxs，⭐122（赛道最高） |
| dsh-stock-kanban | 3178 | 0.3.20 | 12-21 | 四市场盯盘胶囊 |
| dsh-invest-workbench | 3032 | 1.0.3 | 12-17 | 大烧货，插件化数据源架构 |
| dsh-invest-market（同仓库） | 2919 | 0.6.5 | 12-17 | 行情页全家桶 |
| dsh-stock-tracker | 2146 | 0.32.2 | 12-07 | A股台账+16因子扫描 |
| dsh-us-stocks | 1741 | 0.3.1 | 11-15 | 美股6工具（旧对手） |
| dsh-stock-surf | 674 | 0.2.1 | 11-14 | 多因子评分+回测 |
| dsh-stock-watch | 1034 | 1.1.0 | **09-07 停更** | 旧对手，⭐88 |
| dsh-finance-dashboard | 358 | 1.3.1 | 11-14 | 侧栏看板 |
| dsh-quant | — | 0.92.0 | 11-11 | 量化 OS，⭐81 |

长尾新入场者（均有发布）：dsh-stock-flick（31 个申万板块热力图）、dsh-stock-hud（拼音搜索气泡）、dsh-stock-strip（底部行情条）、dsh-market-ticker（顶部跑马灯）、dsh-etf-flow（ETF 净流入）、dsh-fund-watch / dsh-fund-panel（场外基金）、dsh-leek-fund、dsh-positions（离线持仓成本台）、dsh-stock-pet（模拟炒股桌宠）、dsh-stock-mentions（回复中的股票名变可点按钮）、dsh-stock-assistant（会话外独立自选+多平台路由）、dsh-stock-review、dsh-stock-onclaw、wson-dsh-stock-mcp、dsh-openfin、dsh-finance-desk / dsh-finance-dock、dsh-vibe-trading、dsh-stock-research，awesome-dsh-plugin 总目录里还有 investment-workbench、dsh-portfolio（leekbox fork）、dsh-pnl-attribution、d01-suite 等。

## 二、旧竞品 4 个月动向逐一复查

### 1. dsh-stock-watch（⭐88，9 月初停更）
- 最后功能批次（8/24-8/27）：港股池 2791 只 + ETF 池 1650 只本地检索、价格闪烁动画。
- **9 月后的重心转向 Agent 整合**（README 已定稿但不再迭代）：安装时自动注入 `investment-research`/`frontend-design` 技能到 `~/.agents/skills/`；胶囊悬浮**扇形菜单**一键新开 DSH 对话跑「行情分析/每日复盘/涨停分析」，完整提示词由 host 条件注入；「投资研究报告」按钮一键开会话分析个股。
- 6 个 open issue 全是主题/交互优化，无数据层诉求。**启示：数据工具的天花板低，"对话入口+技能注入"是其 88 星的真正来源。**

### 2. dsh-stock-terminal（v1.8.1，12-14 仍在活跃）
- 9 月密集适配 DSH 0.1.2→0.2.x（12 月合流并行线），README 有**逐版本兼容矩阵**（1.8.x↔0.1.2~0.2.x、1.6.x 在 0.2 上不加载），是我们欠缺的适配声明方式。
- 新增：**持仓盯盘提醒**（目标价触发 → 页面 Toast + 浏览器桌面通知 Notification API 双通道）、**持久化改宿主 Config 为权威源**（settings.yaml 落盘，localStorage 仅启动缓存）、刷新间隔 15/30/60s 可调、显示名自定义、SSE 行情推送、CI 官方市场索引校验。
- License 已从 Apache-2.0 改为 MIT。

### 3. dsh-us-stocks（v0.3.1）
- 仅 11-15 一个 commit：适配 DSH 0.2 修复安装。benchmark 写法仍是标杆，未见新跟进者超越。

### 4. dsh-quant（v0.92.0，⭐81）
- 8 月 63 版 → 11 月 92 版，月均 ~10 版；但 11-11 后（至调研日）无新 release。FICC 社区、QRT 尽调深模式。做量化研究框架，与盯盘 UI 不冲突，节奏仍值得敬畏。

### 5. dsh-finreport / dsh-trading-toolkit / dsh-bull-bear
- finreport 停更（8-18）；trading-toolkit 停更（8-29）；bull-bear 无 GitHub 仓库、npm 无更新。第一代对手基本退出迭代。

## 三、新竞品深拆（按威胁排序）

### 🥇 dsh-stock-bar（NoCandles）—— 当前功能密度天花板
顶栏行情条（可停靠进会话标签行、共享顶栏停靠栈不压其它插件）+ 七标签面板。独有/领先点：
- **模拟盘纸交易**：FIFO 均价、手续费、已实现盈亏；**AI 自动交易**（定时轮询决策）+ **本地规则引擎**（9 种条件 AND 组合、金叉死叉/放量/突破新高/追踪止盈，触发瞬间才请 AI 二次决策，零闲置成本）。
- **四层量化选股**：八因子横截面百分位排名 → 权重合成 0~100 → 按分配权 + 调仓间隔 → 风控（分批减仓、日内闸门 10:30 观察期、量比闸、**大盘温度**：全市场涨跌家数/普涨普跌判定）→ 回测（年化/回撤/夏普/胜率）。
- **AI 组合诊断**：集中度 HHI、板块分布、个股 β 与相关系数；**AI 分析数据包**（多日资金流、ETF 成分、份额申赎、板块对照、基本面快照）喂模型；**盘中自动简报**（09:35/10:30/.../14:30）+ 15:05 自动复盘 + 盘前计划。
- **数据工程**：东财主源失败自动切腾讯备源，`/health` 返回实际源；五档盘口、ETF IOPV 溢价率、财报/除权/解禁日历；预警合并+防抖+触发历史。
- **上架了 DSH 插件市场**（"搜 dsh-stock-bar 直接装"）。

### 🥈 dsh-stock-kanban（iasiv5）—— 工程品味最好的后起之秀
- 四市场（A股/港股/美股/**加密货币**）胶囊 + 拖拽排序；**顺序存 DSH 实例（跨浏览器共享）**而非 localStorage。
- **移动端**：≤480px 自动转底部 sheet，触屏长按拖排。
- **诚实数据哲学**：休市/行情过期独立徽标、"行情过期时明确暂停，不伪装成最新价"、缺行情标注「不完整」、币种不合并汇总。
- **导出/导入备份**（schemaVersion JSON 双重校验）；与 quota-watch 插件**自动合并为单枚两段胶囊**（跨插件协同）；自绘 SVG 零 CDN。

### 🥉 stock-analysis-plugin（Weaxs）—— ⭐122 赛道最高，多宿主战略
- 同一核心六端分发：Pi / Hermes / OpenClaw / **dsh** / Claude Desktop / Cursor（MCP）。Python（PyPI+npm 双发）。
- 六市场（A/HK/US/**JP/KR/TW**）：筛选器、**反向 DCF 估值反推**、财报排雷（现金转化/应计利润/短债覆盖）、**持仓穿透**（ETF 前十大重叠）、回测、组合风险。
- 杀手锏是**投资逻辑跟踪**：记录"我为什么关注它"→ 下次一句"原来的判断还成立吗？"按原口径复核并列反证。这是把 LLM 记忆做成投研工作流，叙事比纯行情工具高一个层次。

### 其他值得记录的
- **dsh-invest-workbench（大烧货）**：`dsh-invest-provider-*` 插件化数据源架构（东财/新浪/港交所北向/理杏仁/沪深交易所 ETF 推送，按需安装），策略执行、自动盯盘。README 声称对接真实券商接口下单——生态里第一个碰真实交易的，监管/安全风险与话题性并存。
- **dsh-stock-tracker（ruichina）**：16 因子横截面扫描 + 台账 + 每只持仓的**建仓/加仓/减仓/清仓四档价位**与"是否适合做 T"判定，规则全部 host 侧确定性计算。
- **dsh-vibe-trading**：确定性研究管线（plan→data→compute→explain），每个结论引用计算字段 `[F#]`、诚实拒绝小样本回测——"可审计研究"叙事。
- **dsh-stock-mentions**：把助手回复里的股票名变成可点行情按钮——纯 client 侧小而美的创意。
- **dsh-pnl-attribution**：持仓当日贡献卡片 + 15:00 收盘总结 PNG 导出。

## 四、差距分析（我们 vs 生态）

### 我们的领先项（应保持并高声宣传）
1. **雪球社区数据独占**：热榜/热议 KOL/帖子搜索仍是全场唯一；竞品全是腾讯/东财/新浪/Yahoo 行情，无人有"社交情绪"维度。
2. **下载量第一梯队**：4417/月，股票类目第一（仅次于基金研究的 4721）。
3. **测试与稳定性体系**：三套测试 + 请求闸门/看门狗/Cookie 自愈/轮询合并，全场无对手展示同级工程。

### 差距清单（按优先级）

| # | 差距 | 证据 | 影响 |
| --- | --- | --- | --- |
| 1 | ~~分发渠道缺席~~ **（2026-12-22 复核更正）**：初判"未收录 awesome-dsh-plugin"系 README 抓取被 API 截断在 512KB 所致——实际上 `data/plugins/wanderer-yk__dsh-xueqiu.yml` **已收录**（category: ui，含双语描述）。残留小项：README 无 awesome/dsh.directory 徽章、无市场内安装路径宣传、无 DSH 版本兼容声明 | 各竞品 README 徽章区 | 剩余为 README 物料层面的半天工作量，不再是战略缺口 |
| 2 | **持仓/盈亏完全缺失**：全场竞品（watch/kanban/bar/terminal/tracker/positions）标配持仓成本、市值、浮动盈亏、汇总；我们只有自选 | 各 README | 盯盘工具的用户第一诉求是"我的钱怎么样了"，这是最大单项功能差距 |
| 3 | **目标价/预警/桌面通知缺失**：terminal（Toast+Notification API）、kanban（B/S 标记）、bar（合并/防抖/触发历史）均已有成熟形态 | 各 README | 差异化机会：雪球云端自选自带目标价语义可借力 |
| 4 | **Agent 深度整合代差**：stock-watch 的技能注入+扇形菜单一键开对话复盘、bar 的 AI 分析数据包+盘中自动简报+盘前计划、Weaxs 的"投资逻辑跟踪复核" | 各 README | 我们的 6 个工具只是"取数"，没有"分析编排"层；这正是插件生态的高阶玩法 |
| 5 | **数据源单点依赖**：雪球 EdgeOne 风控已实际杀死匿名快讯并多次拦截播种（1.25.0/1.28.1 事故）；竞品普遍双源冗余（bar：东财↔腾讯+`/health`；vibe-trading：腾讯→新浪→东财 ladder） | CHANGELOG | 断源即全灭；连"只读兜底行情"都没有 |
| 6 | **数据广度**：板块热力图/涨跌家数（大盘温度）/龙虎榜/资金流/五档盘口/ETF IOPV/财报除权日历/ETF 净流入——均无竞品对应功能 | flick/bar/openfin/etf-flow | "看盘"维度信息量被拉开 |
| 7 | **DSH 版本兼容矩阵不显性**：terminal 的逐版本兼容表、invest 的「适配内核 0.1.5–0.3.0-rc.3」徽章；我们 README 无适配声明，CI 钉 0.3.0-rc.1（上游 rc.4 已出） | 各 README | 用户装不上的第一 suspicion 就是版本不兼容；也影响市场收录审核 |
| 8 | **移动端/响应式**：kanban ≤480px 底部 sheet + 触屏长按拖排；我们 e2e 只测桌面指针 | kanban README | dsh-Go/手机端生态兴起（69048⭐），移动流量在涨 |
| 9 | **状态导出/迁移**：kanban schemaVersion JSON 导出导入；我们只有 .bak 损坏兜底 | kanban README | 换机/重装丢自选+UI 状态 |
| 10 | **资产类别窄**：加密（Binance，kanban/terminal）、场外基金（fund-watch/fund-panel，下载量第一的 fund-research）、六市场（Weaxs）；我们止步 A/港/美+ETF | npm 描述 | 基金/加密是隔壁正在被吃掉的市场 |
| 11 | **"诚实数据"表达**：kanban 的过期徽标/币种不合并、vibe-trading 的审计引用；我们的诚实（seed_blocked 快速失败、truncated 计数）做在代码里但 README 没有叙事化 | kanban/vibe README | 差异化卖点白白埋没 |
| 12 | **分发物料**：us-stocks 的 before/after agent 任务对照图、kanban 的 webp 动图三连、bar 的四联截图；我们截图静态且无对照数据 | 各 README | README 转化率物料落后 |

## 五、行动建议（2026-12-22 按项目边界改写）

> **产品边界（项目主人裁定）：只做雪球本身有的能力，不造雪球之外的功能。**
> 据此**作废**初版建议中的：持仓台账、目标价提醒、AI 分析编排、板块/资金流/盘口等行情终端向功能（#2/#3/#4/#6 号差距整体降级为"竞品有、我们有意不做"）；自选分组亦暂不做（轻量形态下 12 只容量不需要分组；若将来做，直接展示雪球云端分组，本地不造）。我们不做竞品的军备竞赛（模拟盘/量化/AI 自动交易），错位竞争。

**P0（已完成 ✅，2026-12-22 commit 8411075）**
- README 补 awesome-dsh-plugin 徽章、dsh 0.3.0-rc.x 兼容声明、市场内安装路径（收录与市场目录均已先验证后写入）。原"提收录 PR"作废——awesome-dsh-plugin 早已收录（`data/plugins/wanderer-yk__dsh-xueqiu.yml`，category: ui）。

**P1（边界内的第一优先：生存问题）**
- **只读兜底行情通道**：雪球 EdgeOne 风控已实际杀死匿名快讯、多次拦截播种（1.25.0/1.28.1 事故），断源即全灭。方案：仅在雪球链路 seed_blocked/WAF 降级期间启用腾讯/东财的只读行情兜底，UI 明示「备用源（数据非雪球）」——守住"雪球为主"叙事的同时消除单点。若项目主人认定连兜底也超出"雪球插件"定义，则接受断源风险，此项作废。

**P2（雪球已有、我们没做的原生数据——按"雪球独占"价值排序）**
1. **雪球组合**（pyc 组合净值/调仓记录）：雪球核心特色，全场 30+ 竞品无人可做（非雪球数据源），独占叙事最强的延伸。
2. **个股公告/公司概况**：详情页现有财务指标之外，补雪球站内的公告列表与公司资料（F10 类内容）。
3. **个股热门帖子流**：`xueqiu_kol` 已做"谁在讨论"，同一条数据自然补全"讨论了什么"；登录依赖需先探针确认。
4. **"诚实数据"叙事化**：seed_blocked 快速失败、truncated 计数、休市明确提示这些已有行为，在 README 里作为卖点写出来（kanban/vibe-trading 靠这个拿星）。
5. **README 物料升级**：agent 任务 before/after 对照（仿 us-stocks benchmark 写法）、动图/多联截图。

**P3（远期，均为边界内）**
- dsh 上游 rc.4 适配验证、移动端断点适配（仅缩放，不做 kanban 式重排）、状态导出导入。

## 六、一句话结论

4 个月前我们的对手是 5 个盯盘弹窗，现在是 30+ 个带量化回测、模拟盘、AI 复盘和插件化数据源的"个人金融终端"。我们**主动不做**那条军备赛道（持仓/量化/AI 交易全是雪球之外的功能，与"轻量雪球面板"定位冲突）；下载量 4417/月仍在股票类目第一梯队，靠的是雪球独占数据与工程质量。边界内的窗口期动作：先守住生存线（兜底数据源），再把雪球独有的组合/公告/帖子流做深——竞品copy不走的数据，才是护城河。
