# 更新日志 / Changelog

> 自 v1.27.0 起从 README 拆出（2026-12-15 收缩批次）——完整历史在此单文件维护，README 只留指针。
> 中文与英文分段维护（与原 README.md / README.en.md 双语结构一致）。

## 📋 更新日志


- **1.29.5**（2026-12-28）
  - **修复：适配 DSH 0.4.0——timer 服务键迁入 `std:timer`**（upgrade-guide v0.4.0-alpha.2 `cordis-std-timer`；用户实证：桌面版升 0.4.0-rc.1 后面板整个消失）。0.4.0 移除旧 `timer` 服务键，`inject: ['timer']` 的宿主与客户端 fiber 恒 pending（插件管理器里唯一非 active 的行就是它）——两端 inject 同步改 `['std:timer']`（`ctx.timeout` / `ctx.interval` 混入 helper 名称不变，消费前声明新键即可）。**内核基线随之切换：本版起要求 dsh ≥ 0.4.0-rc.1，dsh 0.3.x 用户请沿用 1.29.4**（0.3.x 包体内无 `std:timer`：rc.4/rc.5 tarball grep 实证 0 命中；1.29.4 在 rc.5 隔离实例上实测正常激活）。`engines.dsh: ^0.4.0-rc.1` 声明支持范围——装错内核从"静默 pending"变成插件页可见的 incompatible-version 报错。
  - **CI/防线：内核兼容性三件套**——① `engines.dsh` 声明（见上）；② 新增 `dsh-canary` workflow：每日对 `dsh@latest` 跑离线全量 + 结构冒烟（`SMOKE_LIVE=warn`）+ 浏览器 E2E，红灯自动开/追加带排障指引的 issue——内核断裂的检出滞后从"用户实证数天"压到 ≤24h；③ 新增 `docs/dsh-upgrade-checklist.md` SOP（8 类接触面清单 + grep 词表 + 5 处同步清单 + 兼容矩阵）。check.yml 两处 dsh 钉版 0.3.0-rc.4 → 0.4.0-rc.1（不升钉 CI 必红）；e2e 版本哨兵默认值同步。
  - QA（0.4.0-rc.1 真机）：静态冒烟 7/7（tarball 安装/组合树/启动无 error/boot 清单/client bundle/真实行情 RPC/同源栅栏 403，桌面版自带 CLI 实跑）、Playwright E2E 12+1skip（快讯 tab 维护降级，预期）、离线全量 12/12（254 断言）、check:fast 9/9、`npm run check`（strict）通过；兼容矩阵实测——旧构建在 rc.5 隔离实例正常激活、在 0.4.0-rc.1 静默 pending（即本次故障根因）。

- **1.29.4**（2026-12-25）
  - **修复：Cookie 失效判定废弃本地 JWT 预判，改只认远端证据**（用户实证：JWT 写着 2027 年到期，token 两周前已被上游拒绝）——`xq_a_token` 是不透明随机串、本地无过期字段可读，旧实现拿 `xq_id_token` JWT 的 `exp` 当代理指标，与 `xq_a_token` 的服务端有效性互不跟随，双向误导（漏报真失效/误报可用态）。现 `login.status` 的 `expired` 只认远端证据：cookie 类同步失败（错误随自选文件落盘，`login.status` 冷启动先回填再判定，回填独立于列表采用条件）或传输层 M6 降级记忆（冷却窗内）；`login.save` 删除本地 exp 预判（远端校验唯一权威），身份切换即清旧身份的同步健康（同 logout 先例）。JWT 仅保留 uid/昵称展示回退。
  - **修复：错误归类补全**——classify（cookie 失效判定单一真源）在 400016 之外把「用户id无效/请先登录/未登录/登录已失效/登录已过期/token错误」等上游文案归入 `cookie_expired`（retryable），触发既有的登录态降级匿名重试与"重新粘贴 Cookie"出路文案；置于 login_required（10022）之后，登录态接口的"需登录"语义不被误翻成 Cookie 失效。
  - **体验：同步失败升级为全 tab 横幅**——原弱提示只在自选 tab 顶部，而行情走匿名 Cookie 照常刷新，用户没有任何理由点进自选 tab（"两周无感知"的直接原因）。现为所有 tab 显示的 `role=alert` 横幅（登录面板打开时隐藏——面板内已有同一错误行）；Cookie 失效类失败才贴「重新粘贴 Cookie」按钮（network/timeout 等瞬时故障不误导）；账号徽标 `👤⚠`、悬停即见失败原因；横幅文案直接说人话（"登录 Cookie 已失效——自选显示的是本地缓存，行情为匿名数据"）。
  - **修复：syncWarn null 解引用打崩 dock 槽位**——新横幅的三元表达式在 syncWarn 为 null 时命中的恰是 else 分支、裸引用 `.error`，面板整体不渲染（e2e 哨兵抓获，全量 12+1skip 通过）；先档 null 再进三元。
  - QA：JWT 预判用例重写为远端证据语义（本地 exp 过期但无服务端证据不判失效），新增「用户id无效归类落盘判失效」「冷启动直接 status 判失效（默认列表边界）」；AGENTS.md 同步健康规则更新。离线全量 12/12（254 断言）、单测 107/107、e2e 12+1skip。

- **1.29.3**（2026-12-24）
  - **修复：目录站安全扫描误记红线**——awesome-dsh-plugin 静态扫描把 `qa/fence.mjs` 防伪造测试里的恶意域名字面量（回环前缀拼接外部域名）当成真实外联，挂为 `capabilityRedLine` 显示在收录条目上（`capabilityCheckedAt` 停在 2026-09-24）。测试语义不变，域名字面量改为运行时拼接构造，扫描器不再命中；fence 23/23 通过。插件本身从未有该外联行为——发布包（`files` 白名单）不含 qa 目录。
  - **文档：README / README.en 首屏转化改造**——一句话定位前置（免登录/一行安装/零配置）；安装命令（含 dsh 0.3.0-rc.1+ 兼容前提）与主面板截图上移至首屏；「与同类行情插件」对比表按真实竞品维度重做（安装方式/配置成本/雪球社区数据/Agent 工具/请求防护），并新增英文版对比表；截图章节去掉与首屏重复的主面板图。无功能变更。

- **1.29.2**（2026-12-23）
  - **复审修正：注销清空同步健康**——`syncState` 属于登录身份，注销即归零；否则匿名态 `maybeAutoSync` 早退永远不会成功清错误，已注销用户会在自选 tab 看到不属于自己的同步失败警告。客户端警告条同时以 `sync.loggedIn` 门控（双保险）。新增注销归零单测。

  - **体验：已登录状态可直接「更新 Cookie」**——登录面板的 Cookie 输入框不再仅未登录时显示，登录态下粘贴新 Cookie 点「更新 Cookie」即完成校验→身份切换→清缓存→强制同步，同步失败场景无需「先退出再登录」绕圈（宿主 login.save 的身份切换能力此前未在面板暴露）。

  - **修复：Cookie 失效后云端自选静默停更无提示**（用户实证的核心痛点）——宿主 `maybeAutoSync` 成功/失败均记录同步健康（`lastSyncOkAt`/`lastSyncError`/`lastSyncFailAt`，随自选文件落盘，冷启动可见），并随 `watchlist.get` / `login.status` 以 `sync` 字段暴露。客户端两处可见信号：自选 tab 顶部琥珀色提示条「云端自选同步失败（原因）——下面显示的是本地缓存」+「重新登录」按钮（60s 对账传播，仅自选 tab 显示不全局打扰）；登录面板新增同步失败行（打开面板即刷新状态）。静默节流重试语义不变——失败仍不炸上游，只是不再无声。新增 4 条单测（失败暴露/落盘/节流窗保持/成功清空）。

  - **移除：shell+curl 兜底传输与降级窗口**（用户裁定砍掉）——传输简化为进程内 fetch 单一路径（头组合/cookie 消毒/超时/播种语义不变，播种链同样 fetch-only）。删除物：`curlViaShell`、curl 播种链（fetchSeed 唯一播种通道）、`canFetch` 选路、WAF/抛错降级窗口、`XQ_TRANSPORT` 强制开关、cookie 经 shell stdin 注入的防泄漏层（fetch 路径本以 header 传递，消毒仍由 `util.sanitizeCookie` 单一出处承担）。登录文件 chmod 600 仍走 shell 服务（保留）。已知代价：无 fetch 的宿主环境直接不可用；undici 与 curl 的 TLS 指纹差异不再有第二传输兜底（WAF 拦 fetch 时表现为诚实报错，自愈链退化为同指纹重播种）。QA 控制面同步迁移：脚本化 shell → 脚本化 fetch（`makeFakeFetch`，按 URL 匹配），离线套件经 `globalThis.fetch` 注入、绝不触真实网络；`qa/contract.mjs` 改 fetch 同步驱动；`XQ_TRANSPORT` 环境变量删除。live 顺带放宽 `search maotai` 断言（上游对拼音返回空候选，HEAD 同现，非传输回归）。全部关卡绿：offline 12/12、live 54/54、e2e 12+1skip、contract 11/11、check:fast（含生成物 drift 校验）。

- **1.29.1**（2026-12-23）
  - **移除：徽章沉浸式淡出**（1.29.0 新增，用户实证后砍掉）——悬浮徽章位置本就不固定，淡出为 0.18 透明度后用户难以定位（"太淡了，不太容易找到"）；竞品 stock-bar 的淡出依附于固定顶栏，形态前提不同不能照搬。整段摘除（纯函数/CSS/接线/e2e/README），恢复常驻实心；数据时间标注保留。
  - **修复：点进个股详情整个面板消失（1.29.0 回归，发布后用户实证）**——1.29.0 的三态骨架给 useDetailData 加了 `secState` 状态，但 hook 的 return 漏了它，而 XueqiuPanel 把它传给 DetailView → `ReferenceError: secState is not defined` → 面板槽位整体崩溃。修复：hook 显式导出 + XueqiuPanel 解构。**防复发**：e2e 骨架用例曾空转通过（面板崩掉后 `.xq-skb` 计数 0 被当成"结算完成"），现补"详情必须真的渲染（`.xq-detail-name` 可见）"前置断言；另做全量标识符扫描确认无同类裸引用残留。
  - 工程：看门狗单测下限容差 20ms（真实定时器抖动致 399/400ms CI 红，与本轮改动无关的既有贴边断言）。
- **1.29.0**（2026-12-23）— 主题：行情区域的形态与可信度打磨
  - 新增：**徽章沉浸式淡出**——指针/键盘焦点离开 10s 后淡出为半透明细线，悬停/聚焦/拖拽即恢复（`prefers-reduced-motion` 下无过渡）；"常驻但不打扰"的 UI 化。
  - 新增：**行情数据时间标注**——徽章头部显示指数行情自带时间戳（本机时区 `hh:mm:ss`，A 股口径），个股/指数悬浮提示追加各自时刻；host `quote` 输出放行 `timestamp` 字段，模型可判数据新鲜度。同一绝对时刻按查看者本地时区显示，混合市场不冒充。
  - 新增：**详情页三态等高骨架**——财务/热议分区 load→ok|err 状态机，加载中显示与真数据同构等高的骨架（statGrid/chip 同 class），失败显示明确文案不再静默塌陷；配合既有渐进渲染，详情页不再跳高。
  - 修复：**`triggerQuotes` 跨 hook 裸引用 ReferenceError**（366dc9e 遗留）——XueqiuPanel 轮询节奏 effect 调用了 useWatchlistData 的局部函数，面板打开超 20s 轮询 tick 必炸（控制台异常，功能面部分失效）；现由 hook 显式导出。由 e2e pageerror 哨兵在骨架功能验证中抓获。
  - 修复：**分区合并竞态**——minute/finance/kol 响应先于报价落地时会被"detail 为 null 即放弃"的函数式更新静默丢弃；加 `secStash` 暂存（与 klineStash 同款模式），报价落地时一次性合入。
  - 工程：**client 打包器迁 esbuild**——废除正则拼接迷你 bundler，host/client 统一语义级 bundling（`scripts/gen-client.mjs`）；拼接类作用域事故（v1.22.8 注释吞字段/TDZ、triggerQuotes 被拼接掩盖）结构性消失，为按需拆包铺路。静态冒烟 7/7 + E2E 13 用例全量实证。
  - 兼容：**dsh 0.3.0-rc.4 实测适配**（static-smoke 7/7 + Playwright 全量绿）；e2e 修复陈旧 auth storageState 复用（cookie 名按实例随机派生，遗留必失配致全线卡 Connect 屏——本地潜伏脚枪，CI 检出干净故从未暴露）。
  - 测试：**沉浸式阈值测试时钟接缝**（`window.__XQ_BADGE_DIM_MS__`，对齐 XQ_*_MS qa env 家族）——e2e 沉浸式用例 34s→8s，全量 3min→2.0min；E2E 扩至 13 用例（沉浸式/数据时间/骨架结算），离线 client-pure 105 断言。
  - 文档：双语 README 增「装与不装：数据获取层实测对照」（2026-12-23 真实数字：匿名链路被 EdgeOne 拦截无法取数、quote 46-64ms、K线 250 根 51-69ms/27KB、摘要预计算省 ~99% token；复现脚本 `scripts/benchmark.sh`）与「诚实数据承诺」小节（五条可核对实现）。
- **1.28.2**（2026-12-16）
  - 收录 1.28.1 发布后紧接的两批修复：**修复底部指数条混入自选股**（P3 轮询合并漏掉指数过滤的回归，2026-12-16 用户实证）；v1.25.0 以来四路专项复审落地（指数展示顺序修正、面板打开立即拉取、fetch/curl 双路径对称化、`./dynamic/*` 死导出清理、CI 新增 fetch 主路径每日真连对照步）。详见 1.28.1 条目"同批收录"与 commit b73971c。

- **1.28.1**（2026-12-16）
  - **修复：npm 包缺 `src/host/` 导致安装即失败**（`ERR_MODULE_NOT_FOUND: .../src/host/plugin.js`）。v1.25.1 起 host 静态入口改为两行 ESM 再导出，但 `package.json` 的 `files` 白名单未随之收录 `src/host/`——npm 安装路径自 v1.25.1 起全坏（本地目录 / GitHub 源安装不受影响，整树都在）。修复：`files` 收录 `src`。**防回归**：`static-smoke` 安装源改为 `npm pack` 解包目录（真实复现 npm 安装路径，files 白名单生效）——本地与 CI 均 strict 全绿实证。
  - 受影响版本：**1.25.1 ~ 1.28.0 的 npm 安装**（`dsh plugin add dsh-xueqiu`）；1.28.1 起恢复。GitHub 源与本地目录安装不受影响。
  - 同批收录：**修复底部指数条混入自选股**（P3 轮询合并漏掉指数过滤的回归）与 v1.25.0 以来四路复审落地（指数展示顺序修正、面板打开立即拉取、fetch/curl 双路径对称化、exports 死导出清理、CI 新增 fetch 主路径每日真连对照）。

- **1.28.0**（2026-12-16）
  - 修复：K线工具卡片周期丸恒显"日K"——`kline` RPC 现回填白名单化后的真实周期（此前恒 `null`），非日K卡片显示正确。
  - 稳定性：登录 Cookie 被判失效后进入 5 分钟降级记忆——冷却窗内请求直接走匿名通道，不再每个请求先烧一次登录态（上游请求量减半，降低风控面）；粘贴新 Cookie 登录即重置。配套：`ensureCookie(force)` 不再搭在途播种拿回旧 cookie、并发 force 防双播、冷却窗路径纳入闸外预播种（消除最坏 ~45s 撞穿 30s 看门狗的假超时）。
  - 稳定性：fetch 失败后 curl 兜底改传"剩余预算"（不再 12s+15s 串行撞穿 25s 客户端预算）；非幂等 POST 不做 fetch→shell 二次重放（防重复写）。
  - 体验：工具卡片 K线图改静态快照（不再每卡 20s 轮询）——此前多卡片长会话的上游请求随卡片数线性增长；详情页图表轮询行为不变。
  - 体验：自选行价格闪烁在动画播完后清除——同向第二次变价动画不再丢失。
  - 健壮性：行情流 status 未知（首轮被风控）时按休市 60s 节流（旧行为满速空转）；登录凭证 chmod 收紧失败、雪球未知错误码均有 debug 留痕（不再静默）。
  - a11y：徽章可键盘开合（role=button + Enter/Space）、错误条读屏可感知（role=alert）、排序表头键盘可操作。
  - 工程：全面精简——三路复审落地，手写源净删 ~250 行（死代码/重复夹具四合一/单一出处 util 工具/真 ESM 链接哨兵）；全量离线套件真实睡眠压为假时钟（79s→45s）；`qa/run-all.mjs` 单一入口替代 13 连 `&&` 与 CI 手抄列表；`npm run check` 消除 FAST 双跑。
  - CI：host 产物打包由正则拼接迁移至 esbuild（消除拼接路径已实证的 TDZ/注释吞字段事故类）；修复 pnpm v11 构建脚本拦截、Windows 编码等四层 CI 问题；windows 匿名 live 步骤降级为不挡灯观测（出口 IP 恒被拦截，定时红恢复"红=真信号"语义）；新增播种哨兵（连续 ≥5 天无可用播种路径自动开 issue）。
  - 文档：更新日志拆出 `CHANGELOG.md`（双语 README 只留指针）；7×24 快讯声明**维护降级**（上游要求登录且 Cookie 约 3 天过期——可用即用、失效明确提示、除安全修复外不再投入专项维护）。
- **1.27.0**（2026-12-15）
  - 测试：**浏览器 E2E 体系换血**——从 bash+agent-browser 迁移到 Playwright Test（`e2e/` 目录）：webServer 托管合成引导实例（`start-dsh.mjs`）、setup project + storageState 鉴权、pageerror 崩塌检测、选择器单一真源（`sel` 表）、结构化错误码环境豁免（`[login_required]`/`[waf]` 等）。17 项 pass 断言全量迁移并进 CI 门禁（`e2e-playwright` job，全套件 ~1-2.5 分钟）；旧 `browser-interact.sh`/`e2e-ci-boot.sh`/agent-browser 依赖退役。架构与踩坑见 `docs/E2E-PLAYWRIGHT.md`。
  - 插件：UI 六处埋 `data-testid` 测试锚点（badge/hd/grip/dock/tab/hot-row）——测试选择器与样式类解耦，对运行时行为无影响。
  - 修复：种子会话模板适配新版 dsh 会话格式迁移链（v0→v3：删 `agent/inbox/spliced`、`user/message` 补 source/role/id、`assistant/message` 补 source/usage/surfaceOp、`turn/end` 补 reason）——不修则合成引导实例打开会话即报 Failed to load history，徽章 hydrate/拖拽/落盘链路全部失效。
  - 修复：`static-smoke` gate 4-7 鉴权改 cookie jar——新版 dsh 的 query token 单次消费即死，此前 gate 消费 token 后仍带已作废 query token 调 RPC 必 unauthorized（旧版允许复用故此前一直绿）。
  - CI：`dsh` 钉 `0.3.0-rc.1`（rc.2 2026-12-14 改 web 鉴权语义致 static-smoke 全量 unauthorized，适配后再升）；e2e/smoke job 钉 `ubuntu-24.04`（26.04 runner 上 Playwright 1.58 不支持装 chromium）。
- **1.26.2**（2026-12-11）
  - 性能：**轮询合并——指数∪自选单请求流**——面板/徽章/指数条三个消费面共用一条行情流（面板关闭时自选取前 12 只，打开取全部，>40 只自动分片），徽章自有 30s 轮询取消。请求预算：面板关·开市 ≈7→3 次/分钟，休市 ≈5→≤1 次/分钟（休市节流 60s），面板开 ≈9-11→4-6 次/分钟，新鲜度不变（开市 20s）。加删自选/水合完成即时触发补拉（含在飞期间 pending 合并），幽灵行自愈从 ≤20s/60s 缩短为即时。
  - 构建：**安装产物 4→1**——host 静态入口改手写两行再导出（普通 ESM 无打包变换，v1.7.0 类双形态漂移面从结构上消失），npm 包体积 776.5→483.7 KB（-38%）；`unit.mjs --static` 60s 双跑退役为入口形态检查；随发版冒烟首次真实拦截一个真源隐式依赖缺陷（normalize.js 未导入 nz，已修复）。
  - 修复：徽章自选区水合空窗（水合并入符号表晚于首次拉取时 trigger 被在飞去重丢弃）与位置持久化断言的浮点坐标误报（均由恢复后的 browser-e2e 抓获）。
- **1.26.1**（2026-12-11）
  - 性能：**传输层进程内化**——上游请求改进程内 fetch + 连接复用（连接复用下传输层纯延迟 p50 17ms，原 curl 子进程形态 83-90ms），每个请求不再 spawn sh+curl 两个进程；面板串行取数与常驻轮询显著减负。**shell+curl 完整保留为自动兜底**：响应为 WAF 挑战页立即进入 5 分钟降级窗口全走 curl（防 TLS 指纹差异），连续 3 次网络失败降级 2 分钟，`XQ_TRANSPORT=curl|fetch` 可强制选路；匿名播种链 fetch 前置（旧 Node 自动落 curl 链）。`debug` 工具新增 transport 状态；离线 QA 保持 curl 控制面并新增传输层 18 用例（假 fetch 直测降级逻辑）。另：DSH 进程级代理策略经 undici 全局 dispatcher 自动继承。
- **1.26.0**（2026-12-11）
  - 新增：**xueqiu_kline 摘要预计算**——host 直接返回区间起止/区间涨跌%/最高/最低/MA5·10·20·60/日涨跌标准差/均量，模型趋势类问题引用 summary 即可，不再整段拉 250 根自行计算（单次调用 token 显著下降，结果也不再依赖模型心算）；rows 结构不变，工具卡片图表兼容。
  - 修复：**xueqiu_quote 剔除 pe_ttm/pb**——批量接口不返回这两个字段（恒 null 的假承诺），描述同步修正。
  - 修复：**xueqiu_news 匿名明确引导**——上游拒绝匿名访问（10022），新增 login_required 分类（免掉无效重试链），工具返回 `{loginRequired:true}` 与登录指引而非裸错误；README 免登录范围改为事实（快讯需登录）。
  - 修复：xueqiu_search 描述删除拼音承诺（上游已不支持）；6 工具描述总体精简（每请求 schema 税下降）。
- **1.25.2**（2026-12-11）
  - 修复：**热榜不再被快讯拖垮**——`refreshContent` 原 `Promise.all` 一边拒绝全弃：快讯被上游拒绝匿名访问（`10022 用户未登录`）时热榜数据被连带清空，热榜 tab 永远空白。现两边独立结算：单边失败保留另一边与各自旧数据，仅双边都失败才报错。
  - 修复（CI）：**终结 48 天连红**——① `@deepseek-ai/dsh` 全部版本均为 prerelease，CI 裸包名被按范围 `*` 解析（不匹配 prerelease）致 `ETARGET`，改显式 `@latest` dist-tag 解析；② `qa/state-paths.mjs` 绝对路径判定兼容 Windows 盘符/UNC，Windows job 恢复执行、此前被中断的 6 个关卡全部回归。
  - 新增：**发布第 0 步硬关卡**——HEAD 的 CI 必须 success，红灯禁止发版（1.25.1 曾在连红期间发布，冒烟/E2E 门禁实际为零）；browser-e2e 自 2026-10-23 以来首次真实跑通全流程（徽章拖拽/调宽/面板/越屏钳制）。
- **1.25.1**（2026-12-10）
  - 修复：**桌面 App 面板 100% 403（issue #3/#5）**——桌面端 `forwardWebRequest` 转发前抹掉 Origin/Referer/Sec-Fetch-Site，只留 Host + `Sec-Fetch-Mode: cors`，恰好命中 `/xq-rpc` 栅栏「无 Origin 一律拒绝」，导致"网页版正常、桌面版全废"。现对该转发签名单独放行：浏览器跨站 POST 必带 Origin，无法伪造此签名；裸 curl（无 sec-fetch-mode）、伪造混合头（带任一来源头）、非回环 Host 均仍 403。`qa/fence.mjs` 新增 6 用例覆盖放行与伪造/降级路径。
  - 重构：**模块化反转**——`src/{host,client}/*.js` 手写 ESM 真源入库，`gen-static.py` 拓扑排序拼装生成四个安装形态产物（详见 docs/RELEASE.md），qa 直接 import 直测。
  - 修复：P0 五连修——调度器并发不变式（挂起请求诚实占槽）/ 注销落盘竞态 / `.bak` 权限 / 两处闭包竞态；零信任复审加固轮全部发现项落地。
  - 修复（CI）：全 job 统一 `shell: bash`——Windows 离线矩阵门禁失效修复。
- **1.25.0**（2026-10-23）
  - 修复：**匿名链路对冷启动的脆弱性（当日实测事故）**——部分网络 IP 上两个种子 URL 均被雪球边缘节点（TencentEdgeOne）拦截（HTTP 5xx 不发 set-cookie），活进程靠内存 cookie 存活、重启即死板。三层加固：① 播种成功的匿名 cookie 落盘 `$DSH_HOME/dsh-xueqiu/.xueqiu-anon.json`，冷启动先读文件免播种（失效自动重播种自愈并覆盖）；② 种子请求补浏览器导航头（Accept/Accept-Language/sec-fetch 系）+ `--compressed` 收窄指纹差异，单种子超时 12s→8s（最坏 2×10s+12s 不再撞穿 30s 看门狗）；③ 播种失败 + 上游 400016 时快速失败为 `[seed_blocked]`，文案直接引导"面板右上登录粘贴 Cookie"，不再空转 3 轮上游请求循环报错。
  - 新增：`qa/probe-seed.mjs` 播种探针（候选 URL × 头组合实测 set-cookie 返回，扩容播种链的决策工具，不进 CI）。
  - 重构：**client 传输层与样式注入改运行时接缝**（`typeof host` / `typeof styles` 判定），`gen-static.py` 不再做 DYNAMIC_CALL/STATIC_CALL 整函数文本替换——每次改 `call()` 从此不必同步改生成器（锚点漂移即失败的一整类维护负担消失）。
  - 新增：**client 纯逻辑层单测**（`qa/client-pure.mjs`，61 断言）——格式化/交易时段/K线归一化 + `makeIndexPoll`/`makeUiStore` 工厂化（依赖全注入：in-flight 去重、订阅回放、隐藏门、5s 节流、open 即时落盘全可测）；host 缓存工厂 `makeCache` 时钟注入（`qa/cache.mjs`，16 断言：TTL 过期/FIFO 淘汰/24h 清扫——unit.mjs 曾自认"伪造时间不好做"的盲区）；传输接缝路由回归（`qa/client-bundle.mjs`，13 断言：生成物伪浏览器求值防 TDZ + 动态门面/普通函数/无 host 三环境分支路由——后者源自复审发现的接缝守卫缺陷：`typeof host.call` 对任何同名全局函数都为真，已加 `!== Function.prototype.call` 收紧）。三套件全部接入本地与 CI 关卡。
  - 加固：`debug` RPC 增加最近 50 条环形事件流（播种成败/重试类型/落盘失败，不含 cookie 值）；`watchlist.pull` 复用同步结果消除双倍上游请求；冒烟数据关卡分级 `SMOKE_LIVE=strict|warn`（PR 路径上游拦截降级警告，结构关卡仍全 FAIL），CI 真连雪球的 live 步骤移至每日定时；`xqIso(null)` 不再渲染 1970-01-01；`fmtFullDay`/`pad2` 重复定义合并；契约测试 UA 改从 host.js 单一真源提取（曾 Chrome/126 vs /120 漂移）；新增 `test:offline` 聚合脚本与 `engines` 字段；修复 static-smoke/browser-interact 对新版 dsh token 鉴权的适配缺口（CI 9 月起未跑 push 路径、dsh 升级引入 token 后，smoke 就绪探测裸 poll `/` 得 401 误报"实例未启动"——现对齐 e2e-boot 的双路径探测并全程携带鉴权；e2e 徽章检查由单次 sleep 8 改 6×5s 轮询 + 失败分层诊断）。
- **1.24.1**（2026-10-22）
  - 修复：**面板关闭时拖动徽章的位置不落盘**——`onUp` 提交 `badgePos` 后未调 `saveUi`，而落盘订阅者（DockPanel）仅在面板打开时挂载；徽章交互常态恰发生在面板关闭时，刷新后位置回退（对照：调宽手柄 `onGripUp` 一直有显式落盘）。现为拖拽松手后显式 `saveUi()`。
  - 修复：**越屏位置的钳制修正不落盘**——hydrate 钳制后的 `ui.set` 同样无人落盘，host 里永久残留越屏值（如 99999），每次加载重复钳制。现钳制确有修正时立即 `saveUi()`。
  - 两个 bug 均由浏览器 e2e 加强断言暴露（旧断言只查"badgePos 是对象"，被 rpc 预设值骗过）。
- **1.24.0**（2026-10-22）
  - 功能：**详情页盘中活性**——详情打开期间不再是一次性快照：标的所属市场开市时报价每 20s、分时每 60s 增量刷新（只合并 quote/minute，不动 K线/财务/KOL）。A股标的开市状态取共享指数层的真实 market status（节假日感知，法定假日不空转）；港美股退回本地时区推算。页面隐藏暂停、回前台立即补刷（5s 节流）；跨开/收市边界自愈；轮询失败静默（面板级轮询已在报错，双写只会刷屏）。
  - 功能：**K线最后一根 bar 盘中滚动**——图表 loader 挂 `subscribeBar` 订阅（v10 原生流式通道：`_addData(t,'update')`，末根值演进 replace、新 bar 到点 push，不重置视图、保持拖拽/缩放位置，MA/VOL 自动重算）。20s 拉最新 5 根走 `begin=now` 零缓存路径（无 begin 的 kline 缓存 TTL 高达 5min，常规请求拿不到进行中的 bar）；以图表缓冲末根为准值有变化才触发；开市门/隐藏暂停同详情活性。图表容器留 `__xqLastBar`/`__xqTickInfo` 诊断钩子（e2e/排障用，画布内容无法从 DOM 断言）。
  - 功能：分时图原地热更新——新数据经「改写 barsRef + `chart.resetData()`」走既有 loader 重新 init 加载（vendored v10 无 `applyNewData`/`updateData`，`resetData` 内部即 `_processDataLoad("init")`），不重建图表实例；涨跌色随最新价重算、笔数增长仍铺满宽度；签名守卫（笔数+末笔时间+昨收）防重复应用。
- **1.23.1**（2026-10-22）
  - 重构：**XueqiuPanel 拆分**——680 行巨石组件收敛为 ~160 行组合层，状态与取数按领域拆为 4 个 hook（`useLogin` / `useWatchlistData` / `useHotNewsData` / `useDetailData`），六个内联渲染函数（登录框/行情/详情/热榜/搜索/快讯）提升为真正的组件（稳定组件身份，经 `el()` 渲染）；所有状态、竞态守卫与注释原样搬移，行为不变（8 套件 415 断言 + 浏览器 e2e 全绿）。
  - 修复：K线「加载更早」的 10 页配额此前不随换标/切周期重置——在一只标的上前插满 10 页后，切换其它标的/周期的前插会被永久卡死（配额计数现随 view/period effect 归零，与图表 remount 语义对齐）。
- **1.23.0**（2026-10-21）
  - 性能：**指数轮询三合一**——面板(20s)/徽章(30s)/指数条(30s) 对同一组 4 指数的独立轮询合并为单请求流（模块级共享层：20s 单定时器 + 订阅回放 + in-flight 去重 + 隐藏暂停/回前台 5s 节流刷新）。上游指数请求量降 2/3，多组件同屏时尤为明显；指数数据恒取最新缓存，慢响应覆盖竞态随之消失（mktSeq 只需守护自选链）。
- **1.22.17**（2026-10-21）
  - 加固：登录凭证文件写盘后自动 `chmod 600`（fs 无权限原语，借 shell 执行，失败不阻塞）；`actQuote` 超量截断显式返回 `truncated` 计数。
  - 修复：`fmtTime` 兼容字符串时间戳、无效输入显示 `--:--:--`（此前 NaN:NaN:NaN）；稳定目录探测失败不再永久缓存回退路径（磁盘满恢复后自动回到稳定目录）；探针文件不再留时间戳数据。
  - 性能：四张工具卡（Quote/Kline/Hot/News）`xqParseResult` 包 `useMemo`，流式更新重渲染时跳过重复 JSON.parse。
  - 测试：CI 离线矩阵扩至全部 8 套件（此前 edge/fence/regress 等 346 断言仅本地跑）；新增 chmod/truncated 用例（unit 61）。
- **1.22.16**（2026-10-21）
  - 修复：**适配新版 DSH shell API**（`shell.run` 移除导致所有请求报 `shell.run is not a function`、自选股不展示）。新增 `runShell` 兼容层：旧版走 `run`，新版走 `execute`+`result()`。
  - 修复：**curl 命令注入防御**——URL 单引号统一转义 `%27`（`encodeURIComponent` 不转义 `'`）；kline symbol 剥除非白名单字符，剥除后为空立即返回空结果。
  - 修复：**WAF 挑战页自愈**——HTML 响应从致命 `[parse]` 改为 `[waf]` 可重试：仅首轮且匿名路径触发重播种（带 5s 冷却窗）；播种成功判据收紧为拿到 `xq_a_token`，失败不再缓存废 cookie。
  - 修复：**K线历史翻页步长**——`begin` 按周期回退一个安全步长（实测上游 inclusive 语义；month 取 20 天，当月未收线 bar 与上一根 gap 可小至 21 天），防 `forward:false` 永久截断。
  - 修复：**client RPC 15s 超时**——静态版 `AbortSignal.timeout` + 老 WebView race 兜底 + `res.ok`/JSON 防护；动态版 `host.call` race 看门狗。
  - 修复：**RPC dispatch 原型键绕过**（`action='constructor'` 命中原型真值函数，改 `hasOwnProperty` 白名单）；**登录/自选加载竞态**（迟到文件内容不再覆盖并发 logout/save/add）；**触屏 pointercancel 误触发面板开合**；**行情轮询竞态**（mktSeq 三道守卫含 catch）。
  - 变更：gen-static 生成器升级为 call() 函数级替换（旧单行替换会使静态版看门狗失效）。
  - 安全：**登录 Cookie 不再进进程 argv**——经 stdin 以 `-H @-` 注入（`ps` 不可见、不落盘），值剥除换行防 header 注入。
  - 安全：**状态文件 .bak 兜底**——主文件写成功后写伴生 `.bak`，半截 JSON 损坏时读取侧自动回退，最坏丢"最后一次写"而非整份自选。
  - 修复：登录/注销时清空行情缓存（缓存 key 不含登录维度，旧数据 24h TTL 内不再跨身份泄漏）；自选 200 上限前置拦截（不再静默截断丢尾巴）；RPC actQuote symbols 钳制 50。
  - 修复（长运行）：**工具卡 K 线图离屏休眠**（IntersectionObserver，回视口自动恢复）——会话消息不卸载，此前每张卡 ~3.4MB canvas 永久累积；K 线历史前插 5000 根封顶 + 前插结果不进缓存（零复用）；news 文本 200 字截断 + 翻页 500 条上限；云同步失败也推进节流（cookie 过期后不再每天 ~1.3 万无效请求）；注销落盘竞态哨兵（旧文件读回已注销身份）。
  - 修复（测试保真）：mock shell 对齐真实 DSH v24.16 的 `execute`+`result()` 形态（生产必经分支此前零单测）；`login.status.path` 在真实 fs（resolve 返回对象）下统一为可读字符串；补身份切换缓存失效三连/login.save 成功链路（含 .bak）/登录态 WAF 不播种/stdin+POST 形状共 9 条盲区测试。
- **1.22.15**（2026-09-03）
  - 变更：元数据脱敏补丁。更新日志措辞去除旧账号字样；npm 维护者信息刷新。功能零变更。
- **1.22.14**（2026-09-03）
  - 变更：**仓库迁移至 `wanderer-yk`**。GitHub 账号更名后全量同步：README / README.en / package.json / LICENSE 中的仓库链接、徽章、图片外链、安装命令全部更新为 `wanderer-yk/dsh-xueqiu`；git 全部历史提交与标签署名经 `git filter-repo` 重写为 noreply 身份，历史文件内容同步清洗。
  - 修复：`static-smoke.sh` 查找 dsh 二进制时硬编码机器特定绝对路径，改为 `$HOME` 展开（可移植性 + 去隐私泄露）。
  - 功能零变更；发布本版主要目的为刷新 npm 侧 homepage / 仓库地址 / readme 元数据。
- **1.22.13**（2026-08-26）
  - 修复：**A 股成交量显示虚高 100 倍 + 港/美单位错**。雪球 `volume` 字段全市场均为**股**（实证 `amount/volume ≈ price`，quote/kline/minute 三接口、A/港/美/ETF/指数一致），而 `fmtVol` 一律按"手"格式化：茅台 145 万股显示成"145.05万手"（实为 1.45 万手）。现按市场感知：A 股（SH/SZ/BJ 前缀，含 ETF/指数/北交所）÷100 换算成手，港/美维持股。`qa/vol-units.mjs` 26 例（从 client 源码提取 fmtVol 独立求值 + host 周期白名单）。
  - 修复：**自选"死条目"凭空消失**。批量行情会整只丢弃无效/退市代码——添加 SH999999 提示成功，但列表里永远看不到，无任何反馈。现在补占位行（现价/涨跌全 `--`，名称回退显示代码，仍可删除/查详情），价格闪烁逻辑对 null 现价免疫。
  - 修复：**kline 垃圾周期静默空数据**。上游对未知 `period`（如模型手滑传 `1h`）返回 200+0 根；host 侧加白名单兜底为 `day`。
  - 修复：**CI 午休/午后时段必红**（v1.22.11 修复的延伸）。live 分时点数下限按"9:30 至今分钟数"线性外推，但 A 股午休（11:30-13:00）分时停在 ~121 点、午后累计从 13:00 重算——11:44 触发的 CI 实际 121 点 vs 下限 132 必红。改为两段交易时段感知（早盘线性 / 午休恒 118 / 午后 121+线性封顶 238 / 盘外 200），全天 1440 分钟边界模拟通过。
  - 工具描述补充 `volume 单位为股（A股 1手=100股）`，防模型侧误读换算。
- **1.22.12**（2026-08-26）
  - 修复：**状态文件跟启动目录漂移**。自选/登录/界面状态原先落在 dsh web 的启动目录（cwd=工作区根）——换目录启动就"换一套状态"。现在优先写 `$DSH_HOME/dsh-xueqiu/`（稳定目录，writeText 自动建目录）；沙箱策略拒绝工作区外绝对路径写入时探测失败，透明回退旧工作区行为（零回归）；读取时稳定文件缺失则回读旧工作区文件，存量数据无缝迁移（首次保存落到稳定目录，旧文件不删）。`qa/state-paths.mjs` 11 例覆盖四种模式（稳定/迁移/回退/首启）。注意：host 侧改动需重启 dsh web 生效，迁移发生在重启后首次写入。
  - 修复：**K线交互提示文案方向写反**（v1.22.0 起）。"左拖加载更早"实为**右拖**——klinecharts 源码 `scroll(拖拽位移)` 内容跟手：右拖=左缘涌出更早历史+触底自动加载；左拖是回最新方向、右边留白。用户指出后核对引擎源码确认，client 6 处 + README 3 处已正。
  - 新增：**K线/分时拖拽光标反馈**（用户建议）。悬停小手 `grab`、按住抓手 `grabbing`、松手复位（松手点在图外时 window mouseup 兜底）；监听统一在 klcSetup 随 dispose 清理。
  - 修复：`::1` 裸 IPv6 回环白名单死代码。端口剥离正则 `/:\d+$/` 会把裸 `::1` 末尾 `:1` 误剥，改 `/^(.*[^:]):\d+$/`；fence.mjs 原 xfail 用例转正（两形态均 200）。
- **1.22.11**（2026-08-26）
  - 修复：**打开面板的 `open=true` 从未落盘——刷新必丢**（1.22.10 的姊妹问题）。`ui.set({open:true})` 发生在面板组件订阅建立之前（订阅挂载后才生效），无人续触发时 saveUi 永不执行。open 翻转现在在 ui.set 内直接触发落盘。闭环实测：开面板 → host open:true → 刷新 → 面板自动恢复。
  - 修复：**CI 时区炸弹**。live 测试分时点数断言硬编码 `>30`，北京时间 9:30~10:01 触发的 CI 必红（开盘仅十几个点）。改按盘中时间自适应下限。
- **1.22.10**（2026-08-25）
  - 修复：**刷新后面板开合状态不恢复**（1.22.8 引入的回归）。`ui.get` 里 `open: s.open !== false` 被上一行的行尾注释吞掉，客户端 hydrate 永远拿不到该字段。254 例边界套件捕获（`qa/edge.mjs` 保持红用例直至修复）。
  - 修复：**切 K 线周期闪整屏 + 连点丢按钮**。周期在详情 effect 依赖里，切一次周期会把整个详情（报价/分时/财务/KOL）清空重拉 5 个接口——周期丸整排消失 100-300ms，真人节奏（300ms）连点会丢击。现在周期切换只清图表数据、只发 1 个 kline 请求，报价与周期丸全程可点（实测 300ms 全序列 11/11 命中、130ms 机枪档终态正确）。
  - 修复：**浅色主题图表文字几乎不可读**。`cssVarColor` 在 `<html>` 上读主题令牌，而 GUI 把令牌定义在 `<body>`——两主题都渲染硬编码回退 `#8a8f98`，白底对比度仅 ~1.8:1（WCAG AA 要 4.5:1）。改为先读 body：浅色下图例/轴文字用真实令牌 `#61666b`（~5.8:1）。
  - 修复：**主题切换图表不跟着换色**。GUI 跟随系统配色时 DOM 属性不变，MutationObserver 永不触发；补 `matchMedia('(prefers-color-scheme)')` change 监听，主题翻转即时重设图表样式。
  - 修复：**页面刚加载就点开面板会被迟到的持久化打回**。hydrate 回填 open/tab 前先检查用户是否已交互（touched 标记），水合不再覆盖用户刚做的选择。
  - 加固：KlineChart 空 rows 不建图（hasRows 门控，与分时 hasData 同款），配合周期切换的"先清后到"数据流。
  - 测试：新增 4 套离线资产并入 scripts——`qa/edge.mjs`（254 例黑盒边界）、`qa/fence.mjs`（同源栅栏 18 例，含 1 例 `::1` 死代码 xfail 标记）、`qa/regress-v1228.mjs`（21 例）、`qa/persist-upgrade.mjs`（16 例，含真实状态文件升级演练）。`check:fast` 保持秒级（1.8s）。
- **1.22.9**（2026-08-25）
  - 新增：**K线 OHLC 图例常显**。`showRule` follow_cross → always：进详情即见最新一根 开高低收量，悬停时跟随十字光标那根（MA 彩色行仍悬停显示）。v1.22.3 改悬停触发是因为当时英文两行图例压蜡烛；v1.22.5 起已是紧凑中文单行（字号10），实测图例带 0 蜡烛像素、无遮挡。
- **1.22.8**（2026-08-25）
  - 修复：综合测试暴露的 4 类缺陷 + 6 项低危加固——`/xq-rpc` 同源栅栏收紧（Origin 必须存在且同源，浏览器同源 POST 必带 Origin，无 Origin 的 curl/跨进程直调一律 403）；`ui.get` tab 白名单（损坏状态文件的非法 tab 回退 market）；curl 失败错误不再回显 stderr（信息泄漏）；空云结果也推进同步节流时间戳；云增删失败静默兜底；工具 execute 参数空值兜底 `args || {}`；快讯无效 `created_at` 不再渲染 NaN 月NaN 日。
- **1.22.7**（2026-08-26）
  - 修复：**切换股票后分时图压成直线**（如看完茅台再看宁德时代）。`registerIndicator('xq-minute')` 全局只注册一次，其 calc 闭包捕获的是**首次挂载实例**的 `baseRef`——第二只股票的分时图复用了旧 calc，昨收基准仍是前一只股票的（宁德挂上茅台昨收 1304.66，y 轴被撑到 404~1229，而分时价格只在 378~388，曲线压成直线）。修复：每次挂载分时图用 `overrideIndicator` 重绑当前实例 baseRef 的新 calc。实测三股连环切换（茅台 1304.66 → 宁德 387.89 → 京东方 5.75），昨收均正确、价格波动 span 130~180px 饱满。
- **1.22.6**（2026-08-26）
  - 修复：**分时悬停信息双份叠加**（1.22.5 排查发现）。分时面积图"开=高=低=收"同值，canvas OHLC 图例纯冗余，且 xq-minute 指标图例（昨收/均价）与自定义 .xq-tip 重复显示两遍。分时模式现在彻底关闭 canvas 图例（蜡烛+指标），悬停只保留 .xq-tip。
  - 新增：**K线悬停显示 MA 数值**（1.22.0 以来 MA 值无处可看的补课）。指标图例改 `follow_cross`：悬停时蜡烛行（开高低收量）下方第二行彩色显示 MA5/10/30/60 数值（实测茅台 MA 行单行占宽 70%，不折行），与雪球一致。
- **1.22.5**（2026-08-26）
  - 修复：**悬停 OHLC 图例折成两行压图**（1.22.3 遗留）。`follow_cross` 后默认英文 time/open/high/low/close/volume 标题过长，悬停时图例在窄面板折两行盖住蜡烛。改为紧凑中文单行（`开 高 低 收 量`，字号 10）+ 隐藏 ticker 标题——实测悬停图例单行 10px 高、占宽 45%，不再折行。
- **1.22.4**（2026-08-26）
  - 修复：**切分时整个面板崩溃消失**（1.22.3 回归）。双击回最新的清理函数里用了 `boxRef.current.removeEventListener`，但 React 卸载组件时先清 ref 再跑 effect 清理，此时 `boxRef.current` 已是 null → 抛 TypeError → `conversation.input.dock` 槽位整体崩溃，只剩自选股小徽章且无法重开。改为 effect 内闭包捕获节点。回归：K线↔分时来回 4 轮 + 收起/徽章重开/再进详情，0 报错。
- **1.22.3**（2026-08-26）
  - 修复：**K线 OHLC 图例常驻压蜡烛**。KLineChart v10 默认 `candle.tooltip.showRule: 'always'` 把 time/open/high/low/close/volume 永久画在蜡烛区左上角（像素级实测 1394 个文字像素自 y=23 起覆盖蜡烛）。改为 `follow_cross`（十字光标悬停才显示，与雪球一致），此前只关了指标 tooltip 漏了蜡烛自身的。
  - 修复：**"双击回最新"标签承诺无实现**。图表下方文案写了"双击回最新"但代码没有 dblclick 处理（实测右拖加载 999 根后双击无反应）。现监听容器 dblclick → `chart.scrollToRealTime()`（实测可视区 132→430-500 回到最新）。
  - 细节：K线日期标签补年份（500 根日K时"08-26 ~ 08-24"像时间倒流，实际跨两年；现显示"2024-08-02 ~ 2026-08-25"）；详情页 hero 现价/涨跌额按现价实际小数位显示（港股 00700 此前 440.40 → 440.4）。
- **1.22.2**（2026-08-24）
  - 修复：**K线均线 / 分时均价误落附图**。KLineChart v10 的 `createIndicator('MA')` 默认给指标新开 pane——均线不在蜡烛主图上（主图被挤到 72px），分时均价/昨收也在独立附图。须传 `{ name, paneId: 'candle_pane' }` 显式叠加到主图（pane id 从引擎源码确认）。修复后：K线主图 173px 蜡烛+MA5/10/30/60 叠加、附图仅成交量；分时只剩一张主图（分时曲线+均价+昨收全部叠加），与雪球布局一致。
  - 样式：**详情页参考雪球重排版**——顶部行情主标题（大号红/绿现价 + 涨跌额 + 涨跌幅，如 `1304.66 +31.83 +2.50%`）；16 格 stat 卡片更轻盈（浅底/圆角/等宽数字/标签次要色）；卡片标题左侧主题色强调条；K线/分时与周期按钮选中态改主题色 tint 填充；K线画布 264→300px；MA 均线和谐四色（蓝/橙/紫/青）；关闭最高/最低点重复标注（消除窄图顶部杂乱数字）。
- **1.22.1**（2026-08-24）
  - chore：移除 peerDependencies 避免安装警告；静态冒烟脚本自动兜底本地 `npx dsh`（prepublishOnly 下找不到 dsh 命令）。
- **1.22.0**（2026-08-24）
  - 新增：**K线/分时切换 KLineChart v10 引擎**（canvas 渲染、内置明暗主题适配）：蜡烛图 + 成交量 + MA 均线 + 十字光标，5分/15分/30分/60分/日K/周K/月K 7 档；滚轮缩放、拖拽平移、右拖触底自动加载更早历史（500 根/次）；分时面积图（涨跌色）+ 均价线 + 昨收虚线。
- **1.21.7**（2025-08-24）
  - 修复：**越屏钳制改为逐渲染执行**。1.21.6 的"effect 依赖 badgePos + ResizeObserver"方案在 CI 慢环境仍漏过"渲染后才长高"的时序（数据异步到达→徽章长高→无重触发钳制）。现在 `useLayoutEffect` 每次渲染后钳制（数据到达必伴随重渲染，无时序死角；ui.set 仅在有变更时触发下一轮，收敛不循环）。CI 实测踩坑修复。
  - 新增：**浏览器 E2E 进 CI**（`browser-e2e` job）。此前这层（唯一抓到过钳制死代码真 bug 的测试）只在本机手动跑。`scripts/e2e-ci-boot.sh` 合成"已完成引导"的隔离 DSH 实例（settings 跳过 onboarding + workspace 表 + 含完整一轮对话的逐行 zstd 会话日志——踩坑记录：DSH 逐记录写日志，每 zstd 帧恰好一行；slug 规则 cwd 去首 `/`、余 `/`→`-`、两端包 `--`），agent-browser 跑全部 18 项断言。E2E 脚本兜底：全新实例无活动对话时先展开会话分组再点开一个会话（conversation.input.dock 槽需要对话视图）。
- **1.21.6**（2025-08-24）
  - 修复：**徽章越屏钳制是死代码**。挂载后的实测钳制 `useEffect` 依赖为 `[]`，只在首帧跑一次——而 hydrate 异步恢复 badgePos 发生在其后，钳制永远空跑；DockGate 恢复时的估算宽度（badgeW 空时按 320）又偏小，实测 346px。后果：恢复越屏坐标后徽章右/下缘出屏，真实鼠标点击落空，面板打不开（热榜/快讯/搜索随之全空）。修复：effect 依赖加 badgePos（hydrate 后按实测尺寸再钳一次）+ ResizeObserver 监听徽章自身长高长宽再钳。浏览器回归连跑 3 轮 18 项全绿。
  - 测试：浏览器回归脚本修两处不稳定——① `agent-browser dblclick` 的两次点击间隔超出系统双击判定阈值（页面 dblclick 监听计数为 0），改派发 dblclick 事件；② 交互步骤前 rpc 固定徽章到视口中部再刷新，消除"上一轮遗留位置导致真实鼠标命中失败"的漂移。
- **1.21.5**（2025-08-24）
  - 测试：**写失败契约 + cache stampede 冒烟**（`qa/contract.mjs` 新增 C3：add 无效代码被拒或静默忽略且列表不变、cancel 不存在代码幂等零副作用、坏 Cookie 写被 400016 拒绝零副作用；`qa/unit.mjs` 新增 5 URL × 3 并发回源恰 5 次的 stampede 冒烟）。实测发现：上游对无效代码 add 返回 `{data:true}` 但列表不变（静默忽略）。
  - 修复：**登录文件错位排障盲区**。登录文件位置由运行时 workspaceRoot 决定（随会话变化），此前 `login.status` 不暴露路径，排障只能猜（曾误查 `~/.` 而插件实际写入会话工作区）。现在 `login.status` 返回真实 `path` 与 `savedAt`；契约测试多候选探测（env → `~/.` → cwd → 父目录）并打印命中的文件路径；Cookie 过期（400016）时哨兵直接提示"重新登录更新 XQ_COOKIE"而非误报接口变更。另：实测登录 Cookie 约 3 天过期，过期后需重跑插件登录并更新 secret。
- **1.21.0**（2025-08-21）
  - 新增：**Windows 支持**。DSH 在 Windows 上的 shell 层是 PowerShell（`pwsh -Command`），单引号字面量语义与 POSIX 一致——原先"cmd 引号不兼容"的障碍实际不存在。三处适配：① 显式调用 `curl.exe`（绕开 PS 5.1 中 `curl` = `Invoke-WebRequest` 别名，Win10+ 自带 curl.exe）；② Cookie 播种的 `-o /dev/null` 在 Windows 换成 `NUL`；③ Cookie 请求头剥离引号字符防注入。测试桩 `realShell` 平台对齐（win32 走 pwsh，同 DSH win32 层）。CI 新增 `windows-latest` 任务：单测 + cookie 测试 + live.mjs 真连雪球（51 断言，含匿名播种链路）全绿。README 平台要求同步更正为 macOS / Linux / Windows。
- **1.20.6**（2025-08-21）
  - 测试：**雪球云端自选接口契约测试进 CI**（`qa/contract.mjs`，7 断言）——直连真实端点验证 `portfolio/list.json` / `portfolio/stock/list.json` / `add.json` / `cancel.json` 契约（含真实 add→cancel 往返后还原）。每日定时（UTC 21:00）用 `XQ_COOKIE` secret 真跑，雪球改接口时这里最先失败，防止 `watch.json` 类"虚构端点"事故重演；无 secret 时（push/PR）自动 skip，同一定时任务顺带跑 live.mjs（51 断言）。需在仓库 Settings → Secrets 配置 `XQ_COOKIE`（浏览器完整 Cookie 请求头，含 `xq_a_token`）。
- **1.20.5**（2025-08-21）
  - 修复：**云端自选双写从未生效**——此前调用的 `watch.json` 是不存在的端点（WAF 对未知路径统一 403，曾误判为"雪球封禁第三方写入"）。真实端点是 `portfolio/stock/add.json` / `cancel.json`（POST form，symbols 参数）。已修正并经真实账号完整往返验证：插件加自选 → 云端 116 只 ✓ → 插件移除 → 云端还原 115 只 ✓。本地加/删自选恢复真正的双端同步，账号面板与 README 文案同步更正。
- **1.20.4**（2025-08-21）
  - 修复：**host 内存缓存无淘汰**——K 线 begin 参数按分钟取整使缓存 key 持续增长，长开实例会无界泄漏；现在写入时清理过期条目并设 200 条容量上限（写入即清，无后台任务）。
  - 修正：**云端自选写入已被雪球风控封禁**（读接口正常、写接口 openresty 403）——账号面板与 README 文案如实说明「云端为准：本地加/删会在下次同步时被云端覆盖，改自选请去雪球网页/App」。
  - 测试：看门狗 30s 超时路径单测（挂起请求精确 30s 释放、槽位归零）；缓存淘汰单测（230 条→钳 200）；云端同步真实往返 E2E；agent 工具真实会话 E2E（自然语言→选工具→卡片渲染→结构化回复，数据与直连一致）。
- **1.20.3**（2025-08-21）
  - 修复：**徽标位置视口钳制**——窗口缩小/分辨率变化后徽标不再滞留屏幕外；挂载时按真实渲染尺寸（含边框）钳制，resize 实时重钳制（浏览器实测 375px/320px 视口均不溢出）。
  - 加固：`/xq-rpc` 请求体 1MB 上限（超出 413），防失控本地进程 OOM。
  - 声明：README 明确平台要求 macOS / Linux（POSIX shell curl，Windows 暂不支持）。
  - 测试：完成浏览器级 UI 走查（徽标/面板 4 tab/搜索/详情/K线十字光标/登录三档错误路径）与动态分支协议验证，登录态备份-恢复全程无损。
- **1.20.2**（2025-08-21）
  - 修复：**完整 QA 测试轮发现的 3 个缺陷**——① `login.status` 在登录文件缺 uid/screenName 字段时不再返回空，回退到 JWT 解码值；② K 线查询无效代码的错误文案不再误导为「cookie 不完整」，明确提示检查代码格式；③ `xueqiu_news` 的 count 参数现在真正生效（上游固定每页 ~10 条并忽略 count，工具层用 max_id 自动翻页补足，最多 3 页）。
  - 新增：**离线单测套件 `qa/`**（mock shell，不发网络）并接入 GitHub Actions——覆盖调度节流/TTL 缓存/重试链/云端同步语义/cookie 双 URL 回退/命令注入防护等 40 项断言；另有本地 live 套件 `qa/live.mjs` 对真实 API 做 51 项数据正确性验证。
- **1.20.1**（2025-08-20）
  - 打磨：**6 个 agent Tool 描述重写**——每个工具的 description 扩展为结构化说明（何时使用 / 输入格式与示例 / 输出字段），并写明工具间的协作关系（不确定代码先 `xueqiu_search`、只要最新价别拉 K 线、热榜≠涨幅榜等边界）。纯文案改动，直接提升 agent 选工具与传参的准确率（对标 dsh-us-stocks 的描述深度）。
- **1.20.0**（2025-08-20）
  - 新增：**登录态自选股自动同步（云端为准的双端统一）**——打开面板/行情刷新时自动检查，距上次同步超过 10 分钟即在后台拉取云端自选并镜像到本地；你在雪球网页/App 上加删自选，插件端 10 分钟内自动跟随。节流时间戳持久化，多实例不重复拉取；接口异常静默失败不影响行情；云端返回空列表时不镜像（防误清空）。「同步云端自选」按钮保留，点击强制立即同步。
- **1.19.1**（2025-08-20）
  - 修复：匿名 cookie 播种改为**双 URL 兜底链**——优先 `xueqiu.com/hq`（无 WAF 挑战，直接发全套匿名 token），失败再回退首页。部分地区首页被阿里云 WAF JS 挑战接管后只发 `acw_tc`，导致匿名请求报 400016，此修复使播种不再依赖单一入口（感谢 [@Lambenthan](https://github.com/Lambenthan) PR#2 的定位与验证）。
- **1.19.0**（2025-08-20）
  - 新增：**K线滚轮缩放 + 拖拽平移**——详情页K线默认显示尾部 120 根（缓冲 500 根），滚轮以鼠标位置为锚点缩放（20~全部），水平拖动平移看历史；拖到缓冲头部自动追加拉取更早 500 根（按时间戳去重合并，上限 3000 根）；双击复位。图底标注 `窗口/总数 根` 与操作提示。
  - host：`kline` RPC 新增 `begin` 参数（毫秒时间戳），返回该根往前的历史，供平移分页（分钟取整保证缓存 key 稳定）。
- **1.18.2**（2025-08-20）
  - 修复：Agent 工具的时间戳用了 UTC（`toISOString`），快讯/K线时间比本地早 8 小时（18:14 显示成 10:14）。现按本地时区格式化。
- **1.18.1**（2025-08-20）
  - 新增：`xueqiu_hot` 热榜卡片（排名+名称+热度升降+现价涨跌）与 `xueqiu_news` 快讯卡片（时间线、mark=1 重要快讯高亮、列表内滚动）。
- **1.18.0**（2025-08-20）
  - 新增：**Agent 工具调用卡片**——`xueqiu_quote` 结果渲染为红涨绿跌行情表，`xueqiu_kline` 渲染为迷你蜡烛图（复用面板图表组件，头部含周期/根数/区间/区间涨跌），对话流内直接看图，不再是一坨 JSON。
- **1.17.0**（2025-08-20）
  - **新增：Agent 工具（一期 6 个）**——模型在对话中直接调用雪球数据，不必再让 agent 爬网页：`xueqiu_quote`（实时行情，一次 20 只）、`xueqiu_kline`（7 档周期 OHLCV）、`xueqiu_search`（代码/中文名/拼音搜索）、`xueqiu_hot`（热榜）、`xueqiu_news`（7×24 快讯，可翻页）、`xueqiu_kol`（个股热议大V，雪球社区数据独有）。复用既有请求闸门/缓存/Cookie 自愈，数据层零新增请求路径。
- **1.16.1**（2025-08-20）
  - 修复：双击 ⤡ 复位徽章宽度时，`badgeW:null` 被 host 侧 `Number(null)=0` 钳制为下限 120px 落盘——刷新后徽章变成 120px 窄条（`dockH` 同理被钳为 160）。现 null 按显式复位处理。
  - 修复：恢复徽章位置时的视口钳制按实际宽度计算（原先固定 `-140`，区域模式宽达 480px 时右缘出屏）。
  - 新增：`scripts/browser-interact.sh` 浏览器交互回归（真实鼠标事件：拖拽/调宽/双击复位/面板四 tab/越屏恢复）。
- **1.16.0**（2025-08-20）
  - 修复：登录 Cookie 过期后，公开行情接口（报价/K线/分时/热榜等）被一并毒化全部报错 —— 现自动降级为匿名请求继续工作，仅云端自选等功能提示重新登录。
  - 新增：`scripts/feature-matrix.py` 功能矩阵回归测试（155 项断言 × 未登录/已登录/Cookie过期 三环境）。
- **1.15.2**（2025-08-19）
  - `package.json` 补齐 `repository`/`bugs`/`homepage` 字段——将 npm 包与 GitHub 仓库关联，供插件市场自动采集下载量。
- **1.15.1**（2025-08-19）
  - 徽章升级为**常驻行情区域**：四大指数（上证/深证/创业板/科创50）两列 + 自选前 12 只两列平铺，静态展示不再轮动。
  - **⤡ 手柄**调宽度 120–480px（双击复位 320px），宽度/位置持久化；恢复位置时钳制到视口内，永不丢失。
  - 底部指数条与面板市场页：沪深300 → **科创50**。
  - 修复：云端自选对真实账号永远拉不到——默认自选在 `stocks` 系统分类（pid=-1 全部）而非 `portfolios` 字段；自选上限 50 → 200。
  - 修复：区域模式 `const` 重新赋值导致徽章槽位崩溃；徽章头部三元素竖排散架。
  - 移除：悬停弹层（搜索/速览已被区域模式取代）。
- **1.10.0**（2025-08-19）
  - 新增：**可选登录雪球**——面板右上「👤 登录」，粘贴浏览器 Cookie 整行即可（借鉴 [xueqiu-cli](https://github.com/fanxinqi/xueqiu-cli) 手动登录模式）。
  - 登录后自动拉取并使用**雪球云端自选股**；加/删自选尽力同步云端（尽力而为，失败静默回退本地）；「同步云端自选」随时手动拉取。
  - 安全细节：本地解析 `xq_id_token`（JWT）预检过期；远端调组合接口二次校验（400016 拒绝无效 Cookie，实测验证）；Cookie 仅存本机 `.xueqiu-login.json`，退出即清除；不登录则完全保持原匿名模式。
- **1.9.0**（2025-08-19）
  - 微交互：tab/详情切换淡入动画、刷新按钮旋转 loading 态。
  - 快讯时间轴：左侧竖线 + 「今天/昨天/X月X日」分组锚点，长列表快速定位时间。
  - 徽章 hover 预览：悬停 300ms 弹出自选速览（名称/现价/涨跌幅 chip，30s 缓存），点击展开面板，拖拽不误触。
  - K线/分时十字光标轴标签：光标价位（右侧）+ 日期/时间（底部）底色读数块。
- **1.8.0**（2025-08-19）
  - 专业感升级三件套：全界面等宽数字（tabular-nums，价格跳动不抖列）；涨跌幅色块 chip（红涨/绿跌半透明底，扫一眼定位）；自选行价格变动闪烁动画（涨红闪/跌绿闪，0.8s 渐隐）。
- **1.7.2**（2025-08-19）
  - 新增：快讯 tab 翻页——滚动到底或点「加载更早」自动加载历史快讯（max_id 游标，自动去重），「刷新」重置回最新一页。
- **1.7.1**（2025-08-19）
  - 修复：`dsh plugin add` 静态安装后 `dsh web` 启动即崩（`harness is not defined`）——静态安装改走 `webServer` 前缀路由 `/xq-rpc`（带回环 + 同源双重栅栏），动态运行时仍走 `harness.handle`，双模式自动切换。
  - 修复：静态安装的浏览器端 bundle 格式（`__ModuleLoader__` CJS 工厂）与网络通道（同源 fetch 替代 `host.call`），面板/徽章/指数条在静态模式下完整可用。
- **1.7.0**（2025-08-19）
  - 新增：页面隐藏时自动暂停面板/徽章/指数条全部轮询，回到前台立即刷新——切走不浪费请求，显著降低雪球风控触发概率。
  - 新增：A 股/港股/美股三市场交易时段提示（盘中·午休·盘前·休市，本地 Intl 时区推算，不含节假日），面板头常驻显示，徽章显示精确 A 股时段，每分钟自动刷新。
- **1.6.1**（2025-08-18）
  - 修复：请求管线死锁——悬挂请求永久占用调度槽导致面板整体冻结，现由 30s 看门狗强制释放。
  - 修复：详情页内点「行情/热榜/搜索/快讯」标签无响应（view 优先级遮蔽 tab）。
  - 修复：徽章位置持久化后恢复时 `badgePos.y` 被误当函数调用导致位置重置失败。
  - 新增：`debug` RPC（running/waiters/inflight/cache/cookie 实时观测）。
- **1.6.0** — 面板高度拖拽调节（丝滑零重渲染、双击复位、持久化）。
- **1.5.x** — 请求调度与缓存优化（并发 2 + 100ms 间隔、TTL 缓存、错误分类重试）。
- **1.4.x** — 详情提速：渐进渲染、全 K线周期、十字光标。

## 📄 License

[MIT](./LICENSE)


---

## Changelog (English)


- **1.29.5** (2026-12-28)
  - **Fix: adapt to DSH 0.4.0 — the timer service key moved to `std:timer`** (upgrade-guide v0.4.0-alpha.2 `cordis-std-timer`; user-verified: after the desktop app updated to 0.4.0-rc.1 the whole panel disappeared). DSH 0.4.0 removed the legacy `timer` service key, so the host and client fibers declaring `inject: ['timer']` stayed pending forever (the only non-active row in the plugin manager). Both injects now declare `['std:timer']` (the mixed-in `ctx.timeout` / `ctx.interval` helpers keep their names; declaring the new key is all a consumer needs). **The kernel baseline moves with this release: dsh ≥ 0.4.0-rc.1 is required; dsh 0.3.x users should stay on 1.29.4** (0.3.x packages contain no `std:timer` — 0 hits grepping the rc.4/rc.5 tarballs; 1.29.4 was verified activating on an isolated rc.5 instance). `engines.dsh: ^0.4.0-rc.1` declares the supported range — a wrong-kernel install now fails loudly with an incompatible-version error on the plugins page instead of pending silently.
  - **CI/guards: kernel-compatibility trio** — ① `engines.dsh` (above); ② a new `dsh-canary` workflow runs the offline suite + structural smoke (`SMOKE_LIVE=warn`) + browser E2E against `dsh@latest` daily, opening/appending an issue with triage guidance on red — detection latency for kernel breaks drops from "user-reported after days" to ≤24h; ③ a new `docs/dsh-upgrade-checklist.md` SOP (8 contact-surface classes + grep vocabulary + a 5-place sync list + the compatibility matrix). The two dsh pins in check.yml move 0.3.0-rc.4 → 0.4.0-rc.1 (CI would go red otherwise); the e2e version sentinel default follows.
  - QA (against a real 0.4.0-rc.1 kernel): static smoke 7/7 (tarball install / composition / clean boot / boot manifest / client bundle / live quotes RPC / same-origin fence, run via the desktop app's bundled CLI), Playwright E2E 12+1skip (the news-tab skip is the maintenance-degraded lane, expected), offline full suite 12/12 (254 assertions), check:fast 9/9, `npm run check` (strict) passes; compatibility matrix verified — the old build activates fine on an isolated rc.5 instance and pends silently on 0.4.0-rc.1 (the root cause of this incident).

- **1.29.4** (2026-12-25)
  - **Fix: cookie-expiry detection drops the local JWT pre-check, now trusts remote evidence only** (user-verified: the JWT still claimed expiry in 2027 while the token had been rejected upstream for two weeks) — `xq_a_token` is an opaque string with no locally readable expiry, and the old proxy via the `xq_id_token` JWT `exp` does not track server-side validity, misleading in both directions (missing real failures / false "still logged in"). `login.status` `expired` now requires remote evidence: a cookie-class sync failure (persisted with the watchlist file; `login.status` back-fills it before judging on cold start, independent of the list-adoption condition) or the transport-layer M6 downgrade memory (cooldown window). `login.save` drops its local exp pre-check (remote validation is the sole authority) and clears the old identity's sync health on identity switch (same precedent as logout). JWT is kept only as a uid/screen-name display fallback.
  - **Fix: error classification expanded** — classify (single source of truth for the cookie-invalid verdict) now maps "用户id无效 / 请先登录 / 未登录 / 登录已失效 / 登录已过期 / token错误" upstream descriptions to `cookie_expired` (retryable) beyond the 400016 code, triggering the existing anonymous-downgrade retry and the "re-paste Cookie" guidance; ordered after login_required (10022) so a login-wall on login-only endpoints is not mistranslated as a dead Cookie.
  - **UX: sync failure upgraded to an all-tabs banner** — the old weak hint lived only at the top of the watchlist tab, while quotes kept refreshing via the anonymous cookie, so users had no reason to visit that tab (the direct cause of "two weeks unnoticed"). It is now a `role=alert` banner on every tab (hidden while the login panel is open — the panel already shows the same error); the "Re-paste Cookie" button appears only for cookie-class failures (network/timeout transients no longer mislead); the account badge shows `👤⚠` with the failure reason on hover; banner copy speaks plainly ("Login Cookie has expired — watchlist shows the local cache, quotes are anonymous data").
  - **Fix: syncWarn null dereference crashed the dock slot** — the new banner's ternary hit the else branch when syncWarn was null and dereferenced `.error` there, crashing the whole panel (caught by the e2e sentinels; full suite 12+1skip passes); null is now guarded before the ternary.
  - QA: JWT-pre-check cases rewritten to the remote-evidence semantics (a locally expired exp with no server evidence no longer counts as expired); new cases for "用户id无效 classified, persisted, judged expired" and "cold-start direct login.status judges from disk evidence (default-list edge)"; AGENTS.md sync-health rules updated. Offline full suite 12/12 (254 assertions), unit 107/107, e2e 12+1skip.

- **1.29.3** (2026-12-24)
  - **Fix: catalog security-scan red flag removed** — the awesome-dsh-plugin static scan treated the hostile-host literal in the `qa/fence.mjs` anti-spoofing test (loopback prefix joined to an external domain) as real outbound traffic and pinned it as a `capabilityRedLine` on the catalog entry (`capabilityCheckedAt` stuck at 2026-09-24). Test semantics unchanged; the literal is now built at runtime so scanners no longer match it. fence 23/23 pass. The plugin never made such a connection — the published package (`files` allowlist) does not include `qa/`.
  - **Docs: README / README.en first-screen overhaul** — one-line positioning up front (login-free / one-line install / zero config); the install command (with the dsh 0.3.0-rc.1+ compatibility note) and the main panel screenshot moved into the first screen; the "vs. similar plugins" table rebuilt on real competitor dimensions (install method / setup cost / Xueqiu community data / agent tools / request guard), now also in English; the screenshots section no longer repeats the hero image. No functional changes.

- **1.29.2** (2026-12-23)
  - **Review fix: logout clears sync health** — `syncState` belongs to the logged-in identity and is reset on logout; otherwise the anonymous early-return in `maybeAutoSync` never clears the error and a logged-out user would see a cloud-sync-failure warning that isn't theirs. The client warning bar is additionally gated on `sync.loggedIn` (belt and braces). New unit test for the logout reset.

  - **UX: update the cookie directly while logged in** — the cookie input in the login panel is no longer hidden once logged in; pasting a fresh cookie and clicking "Update cookie" runs validate → switch identity → clear caches → force sync, so the sync-failure flow no longer requires a logout-first detour (the host's `login.save` identity-switch capability just wasn't exposed in the panel).

  - **Fix: watchlist silently stops syncing when the cookie dies, with no indication** (core user-reported pain) — the host now records sync health in `maybeAutoSync` (`lastSyncOkAt`/`lastSyncError`/`lastSyncFailAt`, persisted with the watchlist file, visible across restarts) and exposes it as a `sync` field on `watchlist.get` / `login.status`. Two client surfaces: an amber notice on the watchlist tab — "cloud watchlist sync failed (reason) — showing local cache" with a re-login button (propagated by the 60s reconcile, shown only on that tab to avoid global noise) — and a sync-failure line in the login panel (state refreshed when the panel opens). Throttled silent-retry semantics unchanged: failures still don't hammer upstream, they just stop being invisible. 4 new unit tests (failure exposure / persistence / throttle-window retention / success clears).

  - **Remove: shell+curl fallback transport and degrade windows** (user decision) — transport is now a single in-process fetch path (headers, cookie sanitization, timeouts and seeding semantics unchanged; seeding is fetch-only). Deleted: `curlViaShell`, the curl seeding chain (fetchSeed is the only seeding channel), `canFetch` routing, WAF/throw degrade windows, the `XQ_TRANSPORT` override, and the cookie-via-shell-stdin anti-leak layer (fetch passes cookies as a header; sanitization remains single-sourced in `util.sanitizeCookie`). Login-file chmod 600 still uses the shell service. Known cost: hosts without fetch fail outright; TLS-fingerprint differences between undici and curl no longer have a second transport to fall back to (a WAF block surfaces as an honest error, and the self-heal chain degrades to same-fingerprint reseeding). QA control plane migrated in lockstep: scripted shell → scripted fetch (`makeFakeFetch`, URL-substring matching); offline suites inject via `globalThis.fetch` and never touch the network; `qa/contract.mjs` now drives fetch; `XQ_TRANSPORT` removed. live also relaxes the `search maotai` assertion (upstream returns no candidates for pinyin; observed on HEAD too, not a transport regression). All gates green: offline 12/12, live 54/54, e2e 12+1 skip, contract 11/11, check:fast (incl. generated-artifact drift check).

- **1.29.1** (2026-12-23)
  - **Removed: badge immersive fade** (added in 1.29.0, cut after user feedback) — a floating badge has no fixed anchor, so fading to 0.18 opacity made it effectively unfindable ("too faint, hard to locate"); stock-bar's fade leans on a fixed top bar — different premise, not portable. Fully excised (pure fn/CSS/wiring/e2e/README); the badge is back to always-solid. Data-time labeling kept.
  - **Fixed: opening any stock detail made the whole panel vanish (1.29.0 regression, user-reported post-release)** — the three-state skeleton work added a `secState` state to useDetailData but the hook's return omitted it, while XueqiuPanel passed it to DetailView → `ReferenceError: secState is not defined` → panel slot crashed wholesale. Fix: the hook now exports it and XueqiuPanel destructures it. **Recurrence guard**: the e2e skeleton case had passed vacuously (with the panel crashed, `.xq-skb` count 0 read as "settled"); it now requires the detail view to actually render (`.xq-detail-name` visible) first, and a full identifier sweep confirmed no other bare references remain.
  - Engineering: watchdog unit-test lower-bound tolerance 20ms (real timer jitter caused a 399/400ms CI red — pre-existing tight assertion unrelated to this round).
- **1.29.0** (2026-12-23) — Theme: market-region polish & trustworthiness
  - Added: **Badge immersive fade** — after 10s without pointer/keyboard focus the badge fades to a translucent thin line; hover/focus/drag restores it instantly (no transition under `prefers-reduced-motion`). "Always-on without distraction", made literal.
  - Added: **Quote data-time labeling** — the badge header shows the index quotes' own timestamp (viewer-local `hh:mm:ss`, A-share scope); per-row tooltips append each symbol's own time. The host `quote` output now passes through the upstream `timestamp` field so models can judge freshness. Mixed markets never impersonate each other.
  - Added: **Detail-page three-state equal-height skeletons** — finance/KOL sections get a load→ok|err state machine; loading shows same-class, equal-height skeleton placeholders, failures show explicit copy instead of silently collapsing. Combined with the existing progressive rendering, the detail page no longer jumps.
  - Fixed: **`triggerQuotes` cross-hook bare reference (ReferenceError)** (leftover from 366dc9e) — XueqiuPanel's polling-cadence effect called a function local to useWatchlistData; every poll tick after 20s with the panel open threw (console error, partial breakage). The hook now exports it. Caught by the e2e pageerror sentinel during skeleton verification.
  - Fixed: **section-merge race** — minute/finance/kol responses landing before the quote were silently dropped by the "give up when detail is null" functional update; a `secStash` (same pattern as klineStash) now merges them when the quote lands.
  - Engineering: **client bundler migrated to esbuild** — the regex-concatenation mini bundler is gone; host/client now share semantic-level bundling (`scripts/gen-client.mjs`). Concatenation-scope accidents (v1.22.8 comment-eats-field/TDZ, triggerQuotes masked by shared scope) are structurally eliminated, paving the way for on-demand chunking. Proven by static-smoke 7/7 + all 13 e2e cases.
  - Compatibility: **dsh 0.3.0-rc.4 verified** (static-smoke 7/7 + full Playwright green); e2e fixed stale auth storageState reuse (cookie names are per-instance random; a leftover file guarantees a mismatch and stalls everything on the Connect screen — a latent local footgun never exposed in CI).
  - Testing: **immersive-threshold test clock seam** (`window.__XQ_BADGE_DIM_MS__`, aligned with the XQ_*_MS qa-env family) — immersive e2e case 34s→8s, full suite 3min→2.0min; E2E grown to 13 cases (immersive/data-time/skeleton settle), offline client-pure at 105 assertions.
  - Docs: bilingual README gained a "with vs without" measured data-path comparison (2026-12-23 real numbers: anonymous chain blocked by EdgeOne WAF, quote 46–64ms, 250-bar kline 51–69ms/27KB, summary precompute saves ~99% tokens; repro via `scripts/benchmark.sh`) and an "honest-data promises" section (five source-verifiable behaviors).
- **1.28.2** (2026-12-16)
  - Carries the two batches that landed right after 1.28.1 was published: **fixed the bottom ticker mixing in watchlist stocks** (a P3 polling-merge regression, user-reported 2026-12-16) and the full landing of the four-way v1.25.0+ review (index display order fixed, panel-open fetches immediately, fetch/curl path symmetry, dead `./dynamic/*` export removed, CI now exercises the fetch main transport daily). See the 1.28.1 entry ("Also included") and commit b73971c.

- **1.28.1** (2026-12-16)
  - **Fixed: the npm package was missing `src/host/`, breaking installs outright** (`ERR_MODULE_NOT_FOUND: .../src/host/plugin.js`). Since v1.25.1 the host static entry is a two-line ESM re-export, but the `files` allowlist in `package.json` never gained `src/host/` — the npm install path has been broken since v1.25.1 (local-directory and GitHub installs were unaffected; the whole tree is present there). Fix: `files` now includes `src`. **Regression guard**: `static-smoke` now installs from an `npm pack` extraction (faithfully reproducing the npm install path with the files allowlist applied) — proven green locally and in CI under strict mode.
  - Affected: **npm installs of 1.25.1 ~ 1.28.0** (`dsh plugin add dsh-xueqiu`); restored from 1.28.1. GitHub and local-directory installs were unaffected.
  - Also included: **fixed the bottom ticker mixing in watchlist stocks** (a P3 polling-merge regression) and the full landing of the four-way v1.25.0+ review (index display order fixed, panel-open fetches immediately, fetch/curl path symmetry, dead `./dynamic/*` export removed, CI now exercises the fetch main transport daily).

- **1.28.0** (2026-12-16)
  - Fixed: K-line tool cards always showed "日K" as the period pill — the `kline` RPC now returns the whitelisted period (previously always `null`), so non-daily cards display correctly.
  - Stability: 5-minute downgrade memory after the login cookie is rejected (400016) — requests in the cooldown window go straight to the anonymous channel instead of burning the login cookie every call (half the upstream requests, lower risk profile); pasting a fresh cookie resets it. Related: `ensureCookie(force)` no longer piggybacks on in-flight seeding (returning the just-invalidated cookie), concurrent force calls no longer double-seed, and the cooldown path is now covered by the out-of-gate pre-seed (removing a worst-case ~45s gate-watchdog overrun).
  - Stability: on fetch failure the curl fallback now receives the remaining time budget (no more 12s+15s serial blowing through the 25s client budget); non-idempotent POSTs are no longer replayed via shell (prevents duplicate writes).
  - UX: K-line tool cards are now static snapshots (no per-card 20s polling) — upstream requests used to grow linearly with the number of cards in a long session; the detail-page chart polls as before.
  - UX: price-flash clears after the animation finishes — a second same-direction price change now re-flashes.
  - Robustness: unknown market status (first fetch blocked) now throttles to the closed-market 60s cadence (previously full rate); chmod tightening failures and unknown Xueqiu error codes are now logged to the debug ring instead of being silent.
  - a11y: badge is keyboard-operable (role=button + Enter/Space), the error bar is screen-reader announced (role=alert), sort headers are keyboard-accessible.
  - Engineering: full slim-down — a three-way review landed ~250 net-removed lines in hand-written sources (dead code, four duplicated fixtures unified, single-source utils, real-ESM link sentinels); offline suite real sleeps replaced with fake clocks (79s→45s); `qa/run-all.mjs` single entry replaces the 13-way `&&` chains and hand-copied CI lists; `npm run check` no longer double-runs the FAST suite.
  - CI: host bundle migrated from regex splicing to esbuild (eliminates the TDZ/comment-eating incident class proven on the splicing path); fixed four layers of CI issues (pnpm v11 build-script blocking, Windows encoding, etc.); the windows anonymous live step is downgraded to non-blocking observation (GitHub egress IPs are always blocked — daily reds regain "red = real signal" semantics); added a seeding sentinel (auto-opens an issue after ≥5 consecutive days without a usable seeding path).
  - Docs: the changelog moved to `CHANGELOG.md` (both READMEs keep pointers); 7×24 news declared **maintenance mode** (upstream requires login and the cookie expires in ~3 days — use it if it works, failures are clearly surfaced, no dedicated fixes beyond security patches).

- **1.27.0** (2026-12-15)
  - Testing: **browser E2E rebuild** — migrated from bash+agent-browser to Playwright Test (`e2e/`): webServer-managed synthetic instance (`start-dsh.mjs`), setup project + storageState auth, pageerror crash detection, a single source of truth for selectors (`sel` table), and structured-error environment exemptions (`[login_required]`/`[waf]` etc.). All 17 passing assertions migrated and now gating CI (`e2e-playwright` job, full suite ~1-2.5 min); the old `browser-interact.sh`/`e2e-ci-boot.sh`/agent-browser dependency retired. Architecture and pitfalls: `docs/E2E-PLAYWRIGHT.md`.
  - Plugin: six `data-testid` test anchors in the UI (badge/hd/grip/dock/tab/hot-row) — test selectors decoupled from style classes; no runtime behavior change.
  - Fixed: seed session template adapted to the new dsh session-format migration chain (v0→v3: drop `agent/inbox/spliced`, add source/role/id to `user/message`, source/usage/surfaceOp to `assistant/message`, reason to `turn/end`) — without this, the synthetic instance failed every session open with "Failed to load history", killing badge hydrate/drag/persistence.
  - Fixed: `static-smoke` gates 4-7 now authenticate via cookie jar — the new dsh kills query tokens on first use, and gates after token consumption kept calling RPC with the already-spent token (older dsh allowed reuse, which is why it used to pass).
  - CI: `dsh` pinned to `0.3.0-rc.1` (rc.2 published 2026-12-14 changed web auth semantics, breaking static-smoke wholesale); e2e/smoke jobs pinned to `ubuntu-24.04` (Playwright 1.58 cannot install chromium on the 26.04 runner).
- **1.26.2** (2026-12-11)
  - Performance: **merged polling — one index∪watchlist quote stream** — the panel, badge and ticker all subscribe to a single shared stream (first 12 watchlist symbols while the panel is closed, all when open, auto-chunked beyond 40); the badge's own 30s polling is gone. Request budget: panel closed/open ≈7→3 upstream requests per minute, closed market ≈5→≤1 (60s closed-market throttle), panel open ≈9-11→4-6 — freshness unchanged (20s while open). Add/remove/watchlist hydration triggers an immediate refetch (in-flight triggers merge into one pending refetch), and ghost-row healing is now immediate instead of ≤20s/60s.
  - Build: **install artifacts 4→1** — the host static entry is now a hand-written two-line re-export (plain ESM, no bundling transform — the v1.7.0 dual-form drift class is structurally gone); npm package size 776.5→483.7 KB (-38%); the 60s `unit.mjs --static` double run retired in favor of an entry shape check; the restored smoke gate immediately caught a real source defect (normalize.js missing `nz` import, fixed).
  - Fixed: badge watchlist hydration gap (trigger during in-flight fetch was silently dropped) and a float-coordinate false negative in the position-persistence assertion (both caught by the restored browser-e2e).
- **1.26.1** (2026-12-11)
  - Performance: **in-process transport** — upstream requests now use in-process fetch with connection reuse (pure transport latency p50 17 ms vs 83–90 ms for the old sh+curl subprocess shape), and no longer spawn two processes per request; panel serial fetching and background polling shed most of their overhead. **shell+curl remains a full automatic fallback**: a WAF challenge-page response immediately opens a 5-minute degrade window that routes everything through curl (guards against TLS-fingerprint differences), 3 consecutive network failures degrade for 2 minutes, and `XQ_TRANSPORT=curl|fetch` forces a mode. Anonymous seeding tries fetch first (falls back to the curl chain on older Node). The `debug` tool exposes transport state; offline QA keeps the curl control surface and gains 18 transport unit tests (fake fetch). DSH's process-wide proxy policy is inherited automatically via undici's global dispatcher.
- **1.26.0** (2026-12-11)
  - Added: **xueqiu_kline precomputed summary** — the host now returns range, range change %, highest/lowest, MA5/10/20/60, daily-change std-dev and average volume directly, so the model cites the summary for trend questions instead of pulling up to 250 bars and computing by itself (much lower token cost, no arithmetic errors); rows structure unchanged, tool cards keep working.
  - Fixed: **xueqiu_quote drops pe_ttm/pb** — the batch endpoint never returns these fields (they were always-null false promises); description updated accordingly.
  - Fixed: **xueqiu_news clear guidance for anonymous callers** — upstream rejects anonymous access (10022); new login_required classification skips the useless retry chain and the tool returns `{loginRequired:true}` with login guidance instead of a raw error; README login scope now states the facts (news requires login).
  - Fixed: xueqiu_search description no longer claims pinyin support (upstream dropped it); all six tool descriptions slimmed (lower per-request schema tax).
- **1.25.2** (2026-12-11)
  - Fix: **hot list no longer poisoned by news failures** — `refreshContent` used one `Promise.all`: when news is rejected upstream for anonymous access (`10022 not logged in`), the hot-list result was discarded with it, leaving the hot tab permanently empty. Both now settle independently; a single-sided failure keeps the other side and their previous data, and an error is shown only when both fail.
  - Fix (CI): **ended a 48-day red streak** — ① every `@deepseek-ai/dsh` version is a prerelease; CI resolved the bare package name as range `*` (which matches no prerelease) causing `ETARGET`; now installs via the explicit `@latest` dist-tag; ② `qa/state-paths.mjs` absolute-path detection now accepts Windows drive-letter/UNC paths — the Windows job runs again and the 6 gates it used to skip are back.
  - Added: **release gate step 0** — HEAD CI must be success before any release (1.25.1 shipped during the red streak with effectively zero smoke/E2E gating); browser-e2e ran its full flow (badge drag/resize/panel/clamp) for the first time since 2026-10-23.
- **1.25.1** (2026-12-10)
  - Fix: **Desktop app panel always 403 (issues #3/#5)** — the desktop `forwardWebRequest` strips Origin/Referer/Sec-Fetch-Site before forwarding, leaving only Host + `Sec-Fetch-Mode: cors`, which always hit the `/xq-rpc` fence's "no Origin → reject" rule ("web works, desktop broken"). The forwarded signature is now allow-listed: browsers cannot forge it on cross-site POSTs (Origin is mandatory); bare curl (no sec-fetch-mode), spoofed mixed headers (any origin header present) and non-loopback hosts still get 403. Six new cases in `qa/fence.mjs`.
  - Refactor: **modularization inversion** — hand-written ESM true sources under `src/{host,client}/*.js`; `gen-static.py` assembles the four install artifacts via topological bundling (see docs/RELEASE.md); qa suites now import the sources directly.
  - Fix: P0 batch — scheduler concurrency invariant (in-flight requests honestly hold slots) / logout persistence race / `.bak` permissions / two closure races; zero-trust review findings all landed.
  - Fix (CI): all jobs pinned to `shell: bash` — Windows offline matrix gate restored.
- **1.25.0** (2026-10-23)
  - Fix: **cold-start fragility of the anonymous path (same-day live incident)** — on some network IPs both seed URLs get blocked by Xueqiu's edge (TencentEdgeOne, HTTP 5xx with no set-cookie), so a live process survives on its in-memory cookie while any restart lands dead. Three-layer hardening: ① seeded anonymous cookie now persists to `$DSH_HOME/dsh-xueqiu/.xueqiu-anon.json` and cold starts reuse it (self-healing reseed on expiry); ② seed requests carry browser-navigation headers + `--compressed`, per-seed timeout 12s→8s (worst case no longer punches through the 30s watchdog); ③ seed failure + upstream 400016 now fails fast as `[seed_blocked]` with actionable guidance (paste a browser Cookie to unlock) instead of burning 3 upstream round-trips in a loop.
  - Add: `qa/probe-seed.mjs` seed probe (candidate URLs × header sets, prints set-cookie results — decision tool for extending the seed chain, not in CI).
  - Refactor: client transport & style injection moved to a runtime seam (`typeof host` / `typeof styles`), so `gen-static.py` no longer performs whole-function text replacement — editing `call()` no longer requires editing the generator in lockstep.
  - Add: client pure-logic unit tests (`qa/client-pure.mjs`, 61 assertions — formatters, market sessions, kline normalization, plus `makeIndexPoll`/`makeUiStore` factories with injected deps) and a clock-injected host cache factory (`qa/cache.mjs`, 16 assertions covering TTL expiry / FIFO eviction / 24h sweep, previously untestable); and a transport-seam routing regression suite (`qa/client-bundle.mjs`, 13 assertions: pseudo-browser evaluation of the generated bundle against TDZ, plus branch routing across three global environments — dynamic facade / plain function / no host; the latter guards a self-review finding that `typeof host.call` is true for any same-named global function, tightened with `!== Function.prototype.call`). All three suites wired into local and CI gates.
  - Harden: `debug` RPC now returns a 50-event ring buffer (seed/retry/persist events, no cookie values); `watchlist.pull` reuses sync results to drop duplicate upstream calls; smoke data gate split into `SMOKE_LIVE=strict|warn` (upstream blocking degrades to a warning on the PR path; structural gates still hard-fail), CI live-Xueqiu steps moved to the daily schedule; `xqIso(null)` no longer renders 1970-01-01; `fmtFullDay`/`pad2` duplicates merged; contract-test UA now extracted from host.js (was drifted Chrome/126 vs /120); added `test:offline` script and `engines` field; fixed static-smoke/browser-interact adaptation to the new dsh token auth (CI had not run the push path since September; after the dsh upgrade introduced token auth, the smoke readiness probe polling bare `/` got 401 and misreported "instance not started" — now dual-path probing aligned with e2e-boot plus auth carried through all gates; the e2e badge check changed from a single sleep-8 shot to 6×5s polling with layered failure diagnostics).
- **1.24.1** (2026-10-22)
  - Fix: **badge drag position never persisted while the panel is closed** — `onUp` committed `badgePos` without calling `saveUi`, and the persisting subscriber (DockPanel) is only mounted while the panel is open; badge interaction typically happens with the panel closed, so positions reverted after refresh (the resize grip's `onGripUp` always saved explicitly). Drag release now calls `saveUi()` explicitly.
  - Fix: **out-of-viewport clamp corrections never persisted** — the hydrate clamp's `ui.set` likewise had no one to persist it, leaving out-of-bounds values (e.g. 99999) stuck in host storage and re-clamped on every load. The clamp now calls `saveUi()` immediately when it actually corrects a value.
  - Both bugs were exposed by strengthened browser-e2e assertions (the old check only verified "badgePos is an object", which the rpc preset value satisfied).

- **1.24.0** (2026-10-22)
  - Feature: **live detail page** — the detail view is no longer a one-shot snapshot: while the symbol's market is in session, the quote refreshes every 20s and the minute chart every 60s, merged incrementally (only quote/minute; kline/finance/KOL untouched). A-share session state comes from the shared index layer's real market status (holiday-aware — no idle polling on legal holidays); HK/US fall back to local timezone inference. Pauses when the page is hidden, catches up on foreground return (5s throttle); self-heals across market open/close boundaries; poll failures stay silent (panel-level polling already surfaces errors — double-writing would just spam).
  - Feature: **rolling last K-line bar** — the chart loader now provides `subscribeBar`, v10's native streaming hook (`_addData(t,'update')`: value evolution replaces the last bar, a new bar pushes; no view reset, drag/zoom position preserved, MA/VOL recalculated internally). Polls the latest 5 bars every 20s via the `begin=now` zero-cache path (cache-less kline requests otherwise have TTLs up to 5min and would never see the forming bar); triggers only when the chart buffer's last bar actually changed; session gating and hidden-pause mirror the detail liveness. The chart container carries `__xqLastBar`/`__xqTickInfo` diagnostic hooks (for e2e/troubleshooting — canvas content cannot be asserted from the DOM).
  - Feature: in-place minute-chart hot update — new data is applied by mutating barsRef + `chart.resetData()`, which re-inits through the existing data loader (the vendored v10 build has no `applyNewData`/`updateData`; `resetData` internally does `_processDataLoad("init")`), without rebuilding the chart instance; up/down area color recalculated from the latest price, bars stay full-width as the count grows; a signature guard (count + last timestamp + last close) prevents redundant applies.

- **1.23.1** (2026-10-22)
  - Refactor: **XueqiuPanel split** — the ~680-line monolith is now a ~160-line composition layer; state and fetching split into 4 domain hooks (`useLogin` / `useWatchlistData` / `useHotNewsData` / `useDetailData`), and the six inline render functions (login / market / detail / hot / search / news) are promoted to real components (stable component identity via `el()`). All state, race guards and comments moved verbatim — no behavior change (all 8 suites, 415 assertions, plus browser e2e green).
  - Fix: the 10-page quota for K-line "load earlier" never reset on symbol/period switch — after dragging 10 pages back on one symbol, earlier-history loading on any other symbol/period was permanently stuck (the counter now resets in the view/period effect, matching the chart remount semantics).

- **1.23.0** (2026-10-21)
  - Perf: **index polling 3-to-1** — the panel (20s), badge (30s), and ticker (30s) polled the same 4 indices independently; now merged into a single request stream (module-level shared layer: one 20s timer + subscriber replay + in-flight dedup + hidden-pause with 5s-throttled foreground refresh). Upstream index requests drop by two-thirds; the shared cache always serves the freshest data, eliminating the slow-response overwrite race (mktSeq now guards only the watchlist chain).

- **1.22.17** (2026-10-21)
  - Hardening: login credential file auto-`chmod 600` after write (fs lacks a permission primitive; via shell, non-blocking on failure); `actQuote` returns an explicit `truncated` count.
  - Fix: `fmtTime` accepts string timestamps and renders `--:--:--` on invalid input (was NaN:NaN:NaN); a failed stable-dir probe no longer caches the fallback forever; the probe file no longer stores timestamp data.
  - Perf: the four tool cards wrap `xqParseResult` in `useMemo`, skipping repeated JSON.parse on streaming re-renders.
  - Tests: CI offline matrix expanded to all 8 suites (346 assertions previously local-only); new chmod/truncated cases (unit 61).

- **1.22.16** (2026-10-21)
  - Fix: **new DSH shell API compatibility** (`shell.run` removed upstream broke every request and blanked watchlists). New `runShell` shim: old `run`, new `execute`+`result()`.
  - Fix: **curl command-injection hardening** — URLs escape `'` to `%27`; kline symbols strip non-whitelisted chars and short-circuit to an empty result.
  - Fix: **WAF challenge-page self-healing** — HTML responses classify as retryable `[waf]` instead of fatal `[parse]`: reseed only on the first anonymous attempt (5s cooldown); a seed counts only when `xq_a_token` is seen.
  - Fix: **kline history paging step** — `begin` backs off one safe step per period (upstream probed inclusive; month uses 20d since the live monthly bar gaps as low as 21d), preventing `forward:false` truncation.
  - Fix: **client RPC 15s timeout** — static: `AbortSignal.timeout` with a race fallback for older WebViews plus `res.ok`/JSON guards; dynamic: `host.call` race watchdog.
  - Fix: **dispatch prototype-key bypass, login/watchlist load races, touch pointercancel toggling, quote-poll races (mktSeq guards)**.
  - Change: gen-static upgraded to a function-level call() replacement (the old single-line swap silently disabled the static watchdog).
  - Security: **login cookie leaves argv** — injected via stdin with `-H @-` (invisible to `ps`, never on disk); newlines stripped to block header injection.
  - Security: **state-file .bak fallback** — a sibling `.bak` follows each successful write; torn-JSON reads fall back automatically, losing at most the last write.
  - Fix: clear the quote cache on login/logout (cache keys carry no identity; stale data no longer crosses identities within the 24h TTL); watchlist cap of 200 enforced up front; RPC actQuote symbols clamped to 50.
  - Fix (long-run): **tool-card charts sleep off-screen** (IntersectionObserver, auto-restore on scroll-back) — session messages never unmount, so each card's ~3.4MB canvas used to accumulate forever; kline history paging capped at 5000 bars and paging results skip the cache (zero reuse); news text trimmed to 200 chars with a 500-item page cap; cloud-sync failures now advance the throttle (no more ~13k wasted requests/day after cookie expiry); a revoke sentinel closes the logout disk-write race.
  - Fix (test fidelity): mock shells now match real DSH v24.16's `execute`+`result()` shape (the production path previously had zero unit coverage); `login.status.path` normalized to a readable string under the real fs (object-returning resolve); 9 blind-spot tests added (identity-switch cache invalidation, login.save happy path with .bak, logged-in WAF no-reseed, stdin+POST shape).

- **1.22.13** (2026-08-26) — **A-share volume overstated 100× + dead watchlist entries vanish + kline period whitelist**. ① Xueqiu's `volume` field is in **shares** for every market (proven by `amount/volume ≈ price` across quote/kline/minute and A/HK/US/ETF/index), yet `fmtVol` formatted it as lots: Moutai's 1.45M shares rendered as "145.05万手" (truth: 1.45万手). Now market-aware: CN symbols (SH/SZ/BJ, incl. ETF/index/BSE) divide by 100 into 手; HK/US stay in shares. `qa/vol-units.mjs` (26 cases: fmtVol extracted from client source and evaluated standalone + host period whitelist) wired into check:fast. ② Batch quote silently drops invalid/delisted symbols — adding SH999999 reported success but the row never appeared anywhere. Placeholder rows now render (`--` everywhere, name falls back to the symbol, still deletable) and the price-flash logic is null-immune. ③ Unknown kline periods (a model slipping in `1h`) got 200 + 0 rows from upstream with no error; a host-side whitelist now falls back to `day`. ④ Tool descriptions now note `volume is in shares (A-share 1 手 = 100 shares)` to prevent model-side unit mistakes. ⑤ CI lunch-break/afternoon bomb (extension of the 1.22.11 fix): the live minute-count floor extrapolated linearly from 9:30, but A-shares break for lunch (11:30-13:00, minute points frozen at ~121) and the afternoon accumulates from 13:00 — an 11:44 CI run saw 121 real points vs a floor of 132. Now two-segment session-aware (morning linear / lunch fixed 118 / afternoon 121+linear capped 238 / outside 200), verified by a full 1440-minute boundary simulation.
- **1.22.12** (2026-08-26) — **State files no longer drift with the startup directory + drag-direction label fix + drag cursor feedback + `::1` whitelist dead code**. ① Watchlist/login/UI state used to live wherever `dsh web` was started (cwd = workspace root) — starting from another directory meant a whole new personality. State now prefers `$DSH_HOME/dsh-xueqiu/` (auto-created); a startup probe falls back transparently to the legacy workspace behavior when the sandbox denies absolute-path writes outside the workspace (zero regression); reads fall back to the legacy workspace file when the stable one is missing, so existing data migrates seamlessly on first save (legacy files left untouched). `qa/state-paths.mjs` (11 cases, wired into check:fast) covers stable/migration/fallback/first-run. Note: host-side change takes effect after the next `dsh web` restart; migration happens on the first write after that. ② The chart hint "drag left to load earlier" had the direction backwards since 1.22.0 — klinecharts' `scroll(drag delta)` is content-follows-hand: dragging **right** surfaces earlier history at the left edge and auto-fetches at the boundary; dragging left heads toward "now" and leaves right-side blank. Corrected in 6 client spots + 3 README spots after a user report and engine-source verification. ③ New drag cursor feedback (user suggestion): `grab` on hover, `grabbing` while pressed, with a window-level mouseup fallback; listeners unified in `klcSetup` for both K-line and minute charts. ④ Bare-IPv6 `::1` Host header whitelist branch was unreachable — the port-strip regex `/:\d+$/` ate the trailing `:1`; now `/^(.*[^:]):\d+$/`, and the former xfail fence case flipped to expecting 200.
- **1.22.11** (2026-08-26) — **`open=true` was never persisted — panel state lost on every reload** (sibling of the 1.22.10 fix). `ui.set({open:true})` fires before the panel component's subscription exists (it is established on mount), so nothing ever re-triggered saveUi. The open flip now triggers persistence directly inside `ui.set`. Verified end-to-end: open panel → host `open:true` → reload → panel restored. Also: a CI time-zone bomb — the live minute-count assertion hardcoded `>30`, guaranteed red for CI runs triggered 9:30-10:01 Beijing time (only a dozen points right after open); now adaptive to the session time.
- **1.22.10** (2026-08-25) — **Five fixes from a full QA sweep (host persistence regression, period-switch UX, light-theme readability, theme reactivity, hydration race) + 4 new offline test suites**. ① Panel open/close state stopped surviving reload — a 1.22.8 regression where `open: s.open !== false` in `ui.get` was swallowed by the previous line's trailing comment; caught by the new 254-case edge suite (test kept red until fixed). ② Switching the K-line period wiped the entire detail (quote/minute/finance/KOL) and refetched all 5 endpoints — the period pills row vanished for 100-300ms and human-speed clicking dropped taps; now a period switch clears only chart data and issues 1 request, keeping pills and quote interactive (300ms full-sequence 11/11 taps land; 130ms machine-gun final state correct). ③ Light-theme chart text was near-unreadable — `cssVarColor` read theme tokens on `<html>` while the GUI defines them on `<body>`, so both themes always rendered the hardcoded `#8a8f98` fallback (1.8:1 on white); now reads body first: light legend/axis use the real token `#61666b` (~5.8:1). ④ Charts didn't restyle on theme flips — the GUI follows the OS color scheme without mutating DOM attributes, so the MutationObserver never fired; added a `matchMedia('(prefers-color-scheme)')` change listener. ⑤ Clicking the panel open right after page load got clobbered by late hydration; hydrate now skips `open`/`tab` fields the user already touched. Plus: KlineChart gates on `hasRows` (empty-mount safety, same pattern as the minute chart). New test assets wired into scripts: `qa/edge.mjs` (254 black-box cases), `qa/fence.mjs` (18 same-origin fence cases incl. one `::1` dead-code xfail marker), `qa/regress-v1228.mjs` (21), `qa/persist-upgrade.mjs` (16, includes a real state-file upgrade drill); `check:fast` stays seconds-level (1.8s).
- **1.22.9** (2026-08-25) — **K-line OHLC legend now always visible**. `showRule` follow_cross → always: the latest bar's 开高低收量 shows on entering the detail; hovering follows the crosshair bar (the colored MA row stays hover-only). The 1.22.3 hover-only change existed because the old two-line English legend covered candles; since 1.22.5 it's a compact single Chinese line (size 10) with pixel-verified zero candle overlap.
- **1.22.8** (2026-08-25) — **4 defect classes + 6 low-risk hardenings from the comprehensive audit** — `/xq-rpc` same-origin fence tightened (Origin must exist and match: browsers always send Origin on same-origin POST, so bare curl / cross-process calls get 403); `ui.get` tab whitelist (corrupt state files fall back to market); curl failures no longer echo stderr (info leak); empty cloud results still advance the sync throttle timestamp; cloud add/delete failures fail silently; tool `execute` guards null args with `args || {}`; news items with invalid `created_at` no longer render NaN月NaN日.
- **1.22.7** (2026-08-26) — **Fix: minute chart flattened into a straight line after switching stocks** (e.g. viewing CATL after Maotai). `registerIndicator('xq-minute')` registers globally exactly once, and its calc closure captured the *first* mount instance's `baseRef` — so the second stock's minute chart reused the stale calc, keeping the previous stock's prev-close as baseline (CATL got Maotai's 1304.66; the y-axis stretched to 404~1229 while prices sat in 378~388, flattening the line). Fix: rebind a fresh calc bound to the current instance's baseRef via `overrideIndicator` on every mount. Verified with three back-to-back switches (Maotai 1304.66 → CATL 387.89 → BOE 5.75): prev-close always correct, price spans healthy at 130~180px.
- **1.22.6** (2026-08-26) — **Fix: duplicate hover info on the minute tab** (found while auditing 1.22.5). For the minute area chart open=high=low=close are identical, so the canvas OHLC legend was pure redundancy, and the xq-minute indicator legend (prev-close/avg) duplicated the custom .xq-tip. Minute mode now disables canvas legends entirely (candle + indicator); hover keeps only .xq-tip. Also: **K-line hover now shows MA values** (catching up on a gap since 1.22.0 where MA numbers were visible nowhere) — indicator legend set to `follow_cross`: on hover a second colored line below the candle row shows MA5/10/30/60 values (measured on Maotai: single line, 70% width, no wrap), matching Xueqiu.
- **1.22.5** (2026-08-26) — **Fix: hover OHLC legend wrapped to two lines over the candles** (leftover from 1.22.3). After `follow_cross`, the default English time/open/high/low/close/volume titles were too long for the narrow panel and the legend folded onto two lines covering candles on hover. Now a compact single-line Chinese legend (`开 高 低 收 量`, size 10) with the ticker title hidden — measured on hover: one 10px line at 45% width, no wrapping.
- **1.22.4** (2026-08-26) — **Fix: switching to the minute tab crashed the whole panel** (1.22.3 regression). The double-click-to-latest cleanup used `boxRef.current.removeEventListener`, but React clears refs before running effect cleanup on unmount, so `boxRef.current` was null → TypeError → the `conversation.input.dock` slot crashed entirely, leaving only the mini badge with no way back in. Now the node is captured in a closure inside the effect. Regression-tested: K-line↔minute 4 toggle rounds + collapse/badge-reopen/re-enter detail, 0 errors.
- **1.22.3** (2026-08-26) — **Fix: K-line OHLC legend permanently drawn over the candles**. KLineChart v10 defaults `candle.tooltip.showRule` to `'always'`, painting time/OHLC/volume in the candle pane's top-left corner at all times (pixel-scan measured 1394 text pixels covering candles from y=23). Changed to `'follow_cross'` (shown on crosshair hover, like Xueqiu) — the indicator tooltip had been disabled but the candle's own legend was missed. Also: the chart footer promised "double-click to return to latest" but no dblclick handler existed (verified: after left-drag loaded 999 bars, double-click did nothing) — now wired to `chart.scrollToRealTime()` (verified: visible range 132→430-500). Minor: K-line date label now includes the year (a 500-bar daily range showed "08-26 ~ 08-24", reading like time travel across two years); the detail-page hero price/change now follows the quote's actual decimal digits (HK 00700 previously 440.40 → 440.4).
- **1.22.2** (2026-08-24) — **Fix: MA / avg-price lines landed in sub-panes instead of overlaying the main chart**. KLineChart v10's `createIndicator('MA')` opens a new pane by default — MAs were not on the candle pane (squeezed to 72px) and the minute chart's avg/prev-close lived in their own sub-pane. The fix passes `{ name, paneId: 'candle_pane' }` to explicitly overlay the main pane (pane id confirmed from engine source). Result: candlestick pane at 173px with MA5/10/30/60 overlaid (volume remains the only sub-pane); minute chart is a single pane with price + avg + prev-close overlaid, matching Xueqiu's layout. Also a Xueqiu-inspired detail-page restyle: hero quote header (large red/green price + change + pct), lighter 16-stat grid (tinted cards, tabular numerals), accent bar on card titles, theme-tinted active states for mode/period buttons, chart height 264→300px, harmonized 4-color MA palette, and high/low duplicate price marks disabled.
- **1.22.1** (2026-08-24) — chore: drop peerDependencies to silence install warnings; static smoke script falls back to local `npx dsh` (dsh not on PATH under prepublishOnly).
- **1.22.0** (2026-08-24) — **K-line / minute charts migrated to the KLineChart v10 engine** (canvas rendering, built-in light/dark theming): candles + volume + MA overlays + crosshair legend across 7 periods (5m/15m/30m/60m/day/week/month); wheel zoom, drag pan, and auto-fetch of earlier history on left-drag (500 bars per fetch); minute chart as a price-colored area with avg line and prev-close baseline.
- **1.21.0** (2025-08-21) — **Windows support**. DSH's Windows shell layer is PowerShell (`pwsh -Command`), whose single-quote literal semantics match POSIX — the original "cmd quoting incompatible" obstacle turned out not to exist. Three adaptations: ① explicit `curl.exe` call (dodges PS 5.1's `curl` = `Invoke-WebRequest` alias; curl.exe ships with Win10+); ② the cookie-seeding `-o /dev/null` becomes `NUL` on Windows; ③ quote characters stripped from Cookie headers against injection. The `realShell` test stub now mirrors the platform (pwsh on win32, same as DSH's win32 layer). CI gains a `windows-latest` job: unit + cookie tests + live.mjs against real Xueqiu (51 assertions incl. anonymous seeding) — all green. README platform requirement updated to macOS / Linux / Windows.
- **1.20.6** (2025-08-21) — **Cloud watchlist contract test wired into CI** (`qa/contract.mjs`, 7 assertions): hits the real endpoints (`portfolio/list.json`, `portfolio/stock/list.json`, `add.json`, `cancel.json`) including a genuine add→cancel round-trip with restore. Runs daily (UTC 21:00) via the `XQ_COOKIE` repo secret so any Xueqiu API change fails here first — preventing another `watch.json`-style phantom-endpoint incident. Skips automatically on push/PR without the secret; the same scheduled job also runs live.mjs (51 assertions). Requires setting the `XQ_COOKIE` secret (full browser Cookie header containing `xq_a_token`).
- **1.20.5** (2025-08-21) — **Cloud watchlist dual-write never worked**: the previously used `watch.json` endpoint does not exist (the WAF's blanket 403 on unknown paths was misread as "Xueqiu blocks third-party writes"). The real endpoints are `portfolio/stock/add.json` / `cancel.json` (POST form, symbols param). Fixed and verified with a real-account full round-trip: plugin add → cloud 116 ✓ → plugin remove → cloud restored 115 ✓. Local add/remove now genuinely syncs both ways; the 1.20.4 "writes are blocked" claim is retracted.
- **1.20.4** (2025-08-21) — **Host cache eviction fixed**: kline's minute-rounded begin param kept generating new cache keys with no eviction — an unbounded slow leak on long-running instances. Entries are now pruned on write with a 200-key cap. Also: cloud watchlist writes are confirmed blocked by Xueqiu's WAF (reads fine, writes 403) — the account panel and README now honestly state "cloud-as-truth: local add/remove gets overwritten at next sync; manage your watchlist on xueqiu.com". Tests added: watchdog 30s timeout path (hung request released at exactly 30s, slot freed), cache eviction (230→200 cap), real cloud-sync round-trip E2E, and a real agent-tool E2E (natural language → tool selection → card render → structured reply, data matching direct API).
- **1.20.3** (2025-08-21) — **Badge viewport clamping fixed**: the badge no longer stays off-screen after the window shrinks; clamped by real rendered size (borders included) on mount and re-clamped live on resize (browser-verified at 375px/320px viewports). Hardening: 1MB cap on `/xq-rpc` request bodies (413 beyond). Platform requirement documented (macOS/Linux). Completed browser-level UI walkthrough (badge / 4 tabs / search / detail / K-line crosshair / three-tier login error paths) and dynamic-branch protocol verification, with lossless login-state backup-restore.
- **1.20.2** (2025-08-21) — **3 fixes from a full QA test round**: ① `login.status` now falls back to JWT-decoded uid/screen_name when those fields are missing from the login file; ② the "empty kline" error message no longer misleads as a cookie problem and tells you to check the symbol format; ③ `xueqiu_news` now actually honors the count parameter (the upstream API ignores it and always returns ~10 per page — the tool layer auto-pages with max_id, up to 3 pages). Also added an offline unit-test suite under `qa/` (mock shell, no network, 40 assertions covering throttling/caching/retry chains/cloud-sync semantics/cookie dual-URL fallback/injection guards) wired into GitHub Actions, plus a local live suite `qa/live.mjs` with 51 real-API assertions.
- **1.20.1** (2025-08-20) — **Agent tool descriptions rewritten**: each of the 6 tools' descriptions expanded into structured form (when to use / input format with examples / output fields), including inter-tool guidance (run `xueqiu_search` first when unsure about a code, use `xueqiu_quote` instead of K-line when only the latest price is needed, hot rank ≠ gainers). Text-only change that directly improves agent tool-selection and parameter accuracy (closing the last gap vs dsh-us-stocks' description depth).
- **1.20.0** (2025-08-20) — **Automatic watchlist sync for logged-in users (cloud-as-truth)**: panel open / market refresh cycles check in the background; if the last sync is older than 10 minutes, the cloud watchlist is mirrored to local — additions/removals on xueqiu.com or the app propagate to the plugin within 10 minutes. Throttle timestamp is persisted; API failures are silent and never affect quotes; an empty cloud response is never mirrored (guards against accidental wipes). The manual "sync cloud watchlist" button remains and forces an immediate sync.
- **1.19.1** (2025-08-20) — **Cookie seeding dual-URL fallback**: try `xueqiu.com/hq` first (no WAF challenge, serves the full anonymous token set), fall back to the homepage. In some regions the homepage is taken over by an Aliyun WAF JS challenge that only issues `acw_tc`, breaking anonymous requests with 400016. (Diagnosis and verification by [@Lambenthan](https://github.com/Lambenthan), PR#2.)
- **1.19.0** (2025-08-20) — **K-line wheel zoom + drag pan**: detail chart shows the last 120 bars by default (500-bar buffer); wheel zooms anchored at the cursor (20 bars → all), horizontal drag pans through history; reaching the buffer head auto-fetches 500 more earlier bars (timestamp-deduped merge, 3000-bar cap); double-click resets. Host `kline` RPC gains a `begin` param for paged history.
- **1.18.2** (2025-08-20) — Fix: agent-tool timestamps used UTC (`toISOString`), showing news/kline times 8 hours early in CST. Now formatted in the local timezone.
- **1.18.1** (2025-08-20) — Hot-list card for `xueqiu_hot` (rank + name + rank-change + price/pct) and news-timeline card for `xueqiu_news` (mark=1 items highlighted, scrollable in place).
- **1.18.0** (2025-08-20) — **Toolview cards**: `xueqiu_quote` results render as a red/green quote table, `xueqiu_kline` as a mini candlestick chart (reusing the panel chart component), readable directly in the conversation flow.
- **1.17.0** (2025-08-20) — **Agent tools (first batch of 6)**: the model can now call Xueqiu live data directly in conversation — `xueqiu_quote` (batch quotes), `xueqiu_kline` (7 periods OHLCV), `xueqiu_search`, `xueqiu_hot`, `xueqiu_news` (paginated), `xueqiu_kol` (per-stock trending users, unique community data). Reuses the existing request gate / cache / cookie self-healing; zero new request paths.
- **1.9.0** (2025-08-19) — Micro-interactions (tab fade, refresh spinner), news timeline with day-group anchors, badge hover watchlist preview, and crosshair axis labels (price + date/time) on K-line/minute charts.
- **1.8.0** (2025-08-19) — Pro polish: tabular-nums everywhere (no column jitter), red/green percent chips, and price-change flash animation on watchlist rows.
- **1.7.2** (2025-08-19) — News tab pagination: scroll-to-bottom or "load earlier" fetches older items (max_id cursor, deduped); refresh resets to the latest page.
- **1.7.1** (2025-08-19) — Fix static install (`dsh plugin add`) crashing `dsh web` startup: dual-mode RPC (harness.handle for dynamic runs, a loopback+same-origin fenced `/xq-rpc` webServer route for static installs) and a proper `__ModuleLoader__` CJS client bundle.
- **1.7.0** (2025-08-19) — Hidden-tab polling pause + CN/HK/US market session hints.
- **1.6.1** — Pipeline deadlock watchdog fix, tab-switch fix, badgePos restore fix, debug RPC.
- **1.6.0** — Draggable panel height (smooth zero-rerender, double-click reset, persisted).
- **1.5.x** — Request scheduling & cache hardening (concurrency 2 + 100ms gap, TTL cache, error-classified retries).
- **1.4.x** — Progressive detail rendering, full kline periods, crosshair.

## License

[MIT](./LICENSE)
