# dsh-xueqiu · Xueqiu Mini Market Panel

> **A login-free Xueqiu (Snowball) market panel for DeepSeek Harness** — live A-share/HK/US quotes, candlestick & minute charts, hot lists and search, right after a one-line install. No data-source signup, no API keys.

[![npm version](https://img.shields.io/npm/v/dsh-xueqiu?style=flat-square&label=npm)](https://www.npmjs.com/package/dsh-xueqiu)
[![npm downloads](https://img.shields.io/npm/dm/dsh-xueqiu?style=flat-square)](https://www.npmjs.com/package/dsh-xueqiu)
[![GitHub stars](https://img.shields.io/github/stars/wanderer-yk/dsh-xueqiu?style=flat-square)](https://github.com/wanderer-yk/dsh-xueqiu/stargazers)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](./LICENSE)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-xueqiu-1DA1F2?style=flat-square)](#install)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

[中文](./README.md)

```bash
# Requires dsh 0.3.0-rc.1+; restart `dsh web` once after install
dsh plugin --profile web add dsh-xueqiu
```

**Docked main panel**: sits above the composer without covering the conversation — index cards + watchlist quotes + four feature tabs:

![Main panel](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/panel.png)

**[Features](#features) · [Screenshots](#screenshots) · [Install](#install) · [Usage](#usage) · [Stability](#stability-design) · [FAQ](#faq) · [Changelog](./CHANGELOG.md)**

## vs. similar plugins

| Capability | dsh-xueqiu | Typical market plugins |
| --- | --- | --- |
| Install | One-line npm command | Often manual GitHub install |
| Setup cost | Zero: no login, no API keys | Requires data-source signup / keys |
| Panel form | Docks above the composer, never covers messages | Floating capsule / status bar |
| Candlestick / minute charts | KLineChart engine, 7 periods, MA + crosshair | Some basic candles only |
| Xueqiu community data | Hot lists / post search / trending KOLs | Mostly absent |
| In-conversation market data | 6 agent tools + rich toolview cards | Few |
| Request guard | Gate + watchdog + cache + self-heal + hidden-tab pause | Usually cache only |

## Features

| Feature | Notes |
| --- | --- |
| 📊 Live quotes | Major indices (SSE/SZSE/ChiNext/STAR50) + watchlist, CN-style red-up/green-down, **sortable columns** |
| 🕯️ Candlestick | Candles + volume bars + **MA5/10/20** + **crosshair tooltip** (OHLC/pct/vol/MAs); 7 periods: 5m/15m/30m/60m/day/week/month; **wheel zoom + drag pan** with auto earlier-history fetching, double-click resets |
| ⏱️ Minute chart | Price + avg lines with prev-close baseline, crosshair for any minute |
| 🔥 Hot list | Xueqiu trending stocks, switch CN/US/HK/global |
| 🔍 Search | Stocks (one-click watch/add detail) and posts |
| 📰 News | 7×24 live news, important items highlighted. **Maintenance mode** (2026-12-15): upstream requires login and the Cookie expires in ~3 days — use it if it works; failures are clearly surfaced in the panel, and no dedicated fixes beyond security patches |
| 👥 Trending KOLs | Per-stock hot users (followers / verified badge) |
| 💼 Watchlist | Persisted locally, add/remove in one click |
| 🧲 Docked panel | Full panel docks **above the composer** (official `conversation.input.dock` slot), flows with layout, **never covers messages** |
| 🏷️ Market region | Floating region: header row + four indices (SSE/SZSE/ChiNext/STAR50) in two columns + top-12 watchlist quotes in a two-column grid; click toggles the panel, drag to reposition, ⤡ grip resizes width 120–480px (double-click resets 320px), width & position persisted |
| 📏 Resizable | Drag the bottom handle (160px–85% viewport, double-click resets); height persisted |
| ⌨️ Esc collapse | Esc closes detail first, then the panel; reopen via badge or ticker bar |
| 🛡️ Request guard | Concurrency 2 + 100ms min gap; **30s watchdog** reports timeouts to callers (hung requests honestly hold their slot until they truly settle, never faking a release that breaks the concurrency cap); cookie risk-control auto reseed & retry; rate-limit backoff; **auto-pauses all polling while the tab is hidden** |
| 🗂️ Progressive detail | Quote + kline render first; minute/finance/KOL merge in as they arrive |
| ⏱️ Smart refresh | 20s during trading hours, slows down after close |
| 🕐 Market sessions | Header shows **CN/HK/US** session (open·lunch·pre·closed), badge shows precise A-share session |
| 🌗 Theme aware | Follows the DSH light/dark theme |
| 🤖 Agent tools | **Ask about markets right in the conversation**: `xueqiu_quote`, `xueqiu_kline`, `xueqiu_search`, `xueqiu_hot`, `xueqiu_news`, `xueqiu_kol` — the model calls Xueqiu live data directly instead of scraping the web |
| 🃏 Toolview cards | `xueqiu_quote` renders as a red/green quote table, `xueqiu_kline` as a mini candlestick chart, `xueqiu_hot` as a ranked hot list, `xueqiu_news` as a news timeline — results are readable directly in the flow |

Quotes, candlesticks, minute charts, hot lists, search and trending KOLs come from Xueqiu public web endpoints (anonymous cookie seeded by visiting the homepage + browser UA/Referer) — **no login**. The 7×24 news feed requires login upstream; paste a Cookie to unlock it.

## Screenshots

(Main panel screenshot shown at the top.)

**Stock detail** — 16 quote stats + candlestick (volume / MA5-10-20 / crosshair) + financials + trending users:

![Detail](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/detail.png)

**Mini market region** — four indices + 12 watchlist quotes in two columns, ⤡ grip resizes width, click to toggle, draggable:

![Badge](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/badge.png)

**Agent toolview cards** — ask about markets right in the conversation; results render as purpose-built cards instead of raw JSON:

| `xueqiu_quote` table | `xueqiu_kline` candles |
| --- | --- |
| ![quote](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/quote.png) | ![kline](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/kline.png) |

| `xueqiu_hot` hot list | `xueqiu_news` timeline |
| --- | --- |
| ![hot](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/hot.png) | ![news](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/news.png) |

## Install

### Option 1: Standard bundle plugin (recommended)

> **Host compatibility**: dsh 0.3.0-rc.1+ (CI verifies static-smoke / Playwright E2E / live against this version).
> Listed in the [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) directory — market-style plugins (e.g. dshmarket) can also install it by searching `dsh-xueqiu`.

```bash
# from npm
dsh plugin --profile web add dsh-xueqiu

# or from GitHub source
dsh plugin --profile web add github:wanderer-yk/dsh-xueqiu

# or a local checkout
dsh plugin --profile web add ./dsh-xueqiu
```

Restart `dsh web` once after adding (plugin rows are discovered at startup), then refresh the page.

### Option 2: Dynamic plugin (battle-tested)

> Note: this path requires **cloning the repo or installing from the GitHub source** (`dsh plugin add github:wanderer-yk/dsh-xueqiu` also works) — the npm package does not include `dynamic/`.

The `dynamic/` directory ships tested dynamic Cordis plugin sources (`host.js` + `client.js`). Ask any DSH agent session to load them:

```
Read dynamic/host.js and dynamic/client.js from this repo,
define a plugin with cordis_define (kind: new):
  code.host = contents of host.js, code.client = contents of client.js,
  then cordis_run it.
```

## Usage

- The panel docks above the composer, in the conversation column; `Collapse —` or `Esc` hides it.
- The bottom-right market region shows four indices (SSE/SZSE/ChiNext/STAR50) plus your top-12 watchlist quotes; **click** toggles the panel, **drag** to move, **⤡ grip** resizes width (remembered).
- The ticker bar under the composer also expands the panel on click.
- Click any watchlist row, index card or hot-list row for the detail view: 16 stats + K-line/minute toggle (hover for crosshair) + financials + trending users.
- **Resize**: drag the handle under the panel (160px–85% viewport); double-click resets; height is remembered.
- Refresh cadence: 20s quotes / 60s content during trading hours; 60s / 3min after close.

## Stability design

> **Platform requirement**: macOS / Linux / Windows. macOS/Linux use POSIX shell curl; on Windows the plugin goes through DSH's PowerShell layer with an explicit `curl.exe` call (bundled since Win10) — quoting semantics are naturally compatible. Fully verified against real Xueqiu APIs on GitHub Actions `windows-latest` (including the anonymous cookie seeding path).

The data layer is defended in depth — safe to leave open for hours:

- **Request gate**: max 2 concurrent, 100ms minimum gap, mirroring the web client's rhythm.
- **30s watchdog**: any hung request gets a timeout error after 30s; the slot is honestly held until the request truly settles (no fake release breaking the concurrency cap of 2; `running`/`waiters` observable via the `debug` RPC).
- **TTL cache + in-flight dedup**: identical URLs hit cache within the window; concurrent duplicates share one Promise.
- **Cookie self-healing**: anonymous cookie expiry (error 400016) or risk-control empty responses trigger automatic reseeding and retry.
- **Rate-limit backoff**: 2s → 4s exponential backoff on "too frequent" errors.
- **Hidden-tab pause**: all polling stops while the page is hidden and refreshes immediately on return.
- **Progressive rendering**: quote + kline first; the rest merges in.

## FAQ

**Panel doesn't show up after install?** Restart `dsh web` once (see above) and hard-refresh (Ctrl/Cmd+Shift+R). If the badge is visible, click it to expand the panel.

**Quotes suddenly empty / errors?** The anonymous cookie occasionally gets risk-controlled (error 400016 or empty body). The plugin reseeds and retries automatically; if it keeps failing, wait a minute and hit refresh, or collapse the panel to lower the request rate.

**Why no period buttons in minute mode?** Minute mode shows only the current day; the 7 periods exist in K-line mode. By design.

**Are session hints holiday-aware?** No — they're fixed-clock weekday estimates without holiday calendars, for reference only.

**Where is my data stored?** Host-side files `~/.xueqiu-watchlist.json` and `~/.xueqiu-ui-state.json` — browser-independent.

**Does it touch DSH itself?** No. All UI mounts in official slots (`conversation.input.dock` / `shell.overlay` / `conversation.composer.dock`); uninstalling removes everything.

## With vs without: measured data-path comparison

(2026-12-23; reproduce with `XQ_COOKIE=… bash scripts/benchmark.sh`)

| | Without the plugin (agent improvises) | With dsh-xueqiu |
| --- | --- | --- |
| Path | web_search results / bash page scraping + parsing | one tool call: `xueqiu_quote` / `xueqiu_kline` |
| Measured reachability | **anonymous scraping is blocked by Xueqiu's EdgeOne WAF — no data at all** (measured same day); fallback is slow, unreliable search snippets | multiple layers: seed self-healing + login downgrade |
| Measured per-step latency | multi-step search/fetch/parse, minutes | quote 46–64ms, 250-bar kline 51–69ms |
| Model-side tokens | consume 250 raw kline bars (27KB JSON) and do the math yourself | host precomputes a summary (range change/high-low/MA5·10·20·60/stddev), estimated ~300B, read directly |

## Honest-data promises

These are not marketing lines — each is verifiable in the source (history in [CHANGELOG.md](./CHANGELOG.md)):

- **Never pass old data off as live**: expired/closed-market quotes are clearly labeled; the badge header shows the quotes' own timestamp
- **Honest fast failure**: when the anonymous chain is WAF-blocked, fail fast (`seed_blocked`) with actionable guidance instead of endless retries; failed sections show explicit copy instead of silently collapsing
- **No fake completeness**: over-limit batch quotes return an explicit `truncated` count; invalid symbols get a placeholder row (`--`) instead of vanishing
- **Credentials never leave this machine**: Cookie stays in local `~/.dsh` workspace files; the login cookie gets `chmod 600` after write (the anonymous token file holds no credentials, no tightening needed), never visible in process args (`ps`)
- **Less is more**: all polling pauses while the tab is hidden — saves your request budget and lowers risk-control pressure

## Disclaimer

- This is **not** an official Xueqiu product. "雪球/Xueqiu" is a trademark of Xueqiu Inc., referenced here only as the data source.
- Data comes from public web endpoints for **study and research** only; **not investment advice**. Do not hammer the endpoints; respect the site's terms.
- Endpoints may change at any time and break features — [issues](https://github.com/wanderer-yk/dsh-xueqiu/issues) and PRs welcome.

## Changelog

Full version history lives in [CHANGELOG.md](./CHANGELOG.md).
