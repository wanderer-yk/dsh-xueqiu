# dsh-xueqiu · Xueqiu Market Panel

> **A login-free Xueqiu (Snowball) stock market panel for DeepSeek Harness** — live A-share/HK/US quotes, candlestick & minute charts, hot lists and search, right after a one-line install. No data-source signup, no API keys.

[![npm version](https://img.shields.io/npm/v/dsh-xueqiu?style=flat-square&label=npm)](https://www.npmjs.com/package/dsh-xueqiu)
[![npm downloads](https://img.shields.io/npm/dm/dsh-xueqiu?style=flat-square)](https://www.npmjs.com/package/dsh-xueqiu)
[![GitHub stars](https://img.shields.io/github/stars/wanderer-yk/dsh-xueqiu?style=flat-square)](https://github.com/wanderer-yk/dsh-xueqiu/stargazers)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](./LICENSE)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

[中文](./README.md) | English

```bash
# Requires dsh 0.3.0-rc.1+; restart `dsh web` once after install
dsh plugin --profile web add dsh-xueqiu
```

**Main panel**: docks above the composer without covering the conversation — index cards + watchlist quotes + four tabs:

![Main panel](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/panel.png)

**[Features](#-features) · [Screenshots](#-screenshots) · [Install](#-install) · [Usage](#-usage) · [Stability](#-stability-design) · [Comparison](#-vs-similar-plugins) · [FAQ](#-faq) · [Changelog](./CHANGELOG.md)**

## ✨ Features

| Feature | In one line |
| --- | --- |
| 📊 Live quotes | Four major indices (SSE / SZSE / ChiNext / STAR50) + watchlist, CN-style red-up/green-down, sortable columns |
| 🕯️ Candlestick / minute charts | Candles + volume + moving averages + crosshair, 7 periods (5m–monthly); minute chart with avg-price line; wheel zoom & drag pan |
| 🔥 Hot list | Xueqiu trending stocks, CN/US/HK/global switch |
| 🔍 Search | Stocks (one-click watch / open detail) and posts |
| 💼 Watchlist | Persisted locally; optionally log in to Xueqiu and use your cloud watchlist (10-min auto sync) |
| 👤 Optional login | Paste a browser Cookie in the panel to log in; the Cookie never leaves your machine |
| 📰 7×24 news | Important items highlighted. Requires login (Cookie expires in ~3 days); failures are clearly surfaced in the panel |
| 🏷️ Market region | Always-on floating card: four indices + top-12 watchlist quotes; click to toggle the panel, draggable & resizable |
| 🤖 Agent tools | Ask about markets in the conversation: `xueqiu_quote` / `xueqiu_kline` / `xueqiu_search` / `xueqiu_hot` / `xueqiu_news` / `xueqiu_kol` — the model reads Xueqiu data directly |
| 🃏 Toolview cards | Tool results render as quote tables, mini candlestick charts, ranked hot lists and news timelines — not raw JSON |
| 🌗 Theme aware | Follows the DSH light/dark theme |
| 🕐 Market sessions | Header shows CN/HK/US session (open · lunch · pre-market · closed; no holidays — approximate) |

Data source: Xueqiu public web endpoints (anonymous cookie auto-seeded + browser UA/Referer). Quotes, candlesticks, hot lists and search work **without login**; news and the cloud watchlist require login.

## 📸 Screenshots

**Stock detail**: 16 quote stats + candlestick chart + financials + trending users:

![Stock detail](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/detail.png)

**Market region** (collapsed): four indices + top-12 watchlist in two columns; click to toggle the panel, draggable & resizable:

![Market region](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/badge.png)

**Agent toolview cards** (readable results in the conversation):

| `xueqiu_quote` quote table | `xueqiu_kline` candlestick |
| --- | --- |
| ![quote](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/quote.png) | ![kline](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/kline.png) |

| `xueqiu_hot` hot list | `xueqiu_news` news timeline |
| --- | --- |
| ![hot](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/hot.png) | ![news](https://raw.githubusercontent.com/wanderer-yk/dsh-xueqiu/main/assets/toolcards/news.png) |

## 📦 Install

### Standard bundle plugin (recommended)

> **Host compatibility**: dsh 0.3.0-rc.1+ (CI verifies static smoke / Playwright E2E / live full-chain against this version). Listed in the [awesome-dsh-plugin](https://awesome-dsh-plugin.com) directory — market-style plugins (e.g. dshmarket) can also install it by searching `dsh-xueqiu`.

```bash
dsh plugin --profile web add dsh-xueqiu
```

Restart `dsh web` once after adding (plugins are discovered at startup), then refresh the page.

<details>
<summary>Other install methods</summary>

```bash
# From GitHub source (builds from source, for unreleased changes)
dsh plugin --profile web add github:wanderer-yk/dsh-xueqiu

# From a local checkout (development)
dsh plugin --profile web add ./dsh-xueqiu
```

Dynamic plugin form: the `dynamic/` directory in this repo holds battle-tested dynamic Cordis plugin sources (`host.js` + `client.js`). In any DSH session, ask the agent to read both files and register them via `cordis_define`, then `cordis_run`. The npm package does not include `dynamic/`, so this path needs a git clone or a GitHub-source install.

</details>

## 🎛 Usage

- The panel docks above the composer and flows with the conversation; `Collapse —` or `Esc` collapses it (Esc closes the stock detail first, then the panel).
- The **market region** stays at the bottom right: **click** to toggle the panel, **drag** to reposition, **⤡ grip** to resize (120–480px, double-click resets to 320).
- Click a watchlist stock, index card or hot-list row → stock detail: 16 quote stats + candlestick/minute toggle + financials (ROE / gross margin / YoY profit) + trending users.
- **Panel height**: drag the bottom handle (160px – 85% viewport), double-click resets; height, width and position are all persisted.
- **Log in to Xueqiu (optional)**: click "👤 Login" at the panel's top right and paste a Cookie line copied from your browser. Your watchlist switches to the Xueqiu cloud watchlist (cloud-authoritative, 10-min auto sync); add/remove syncs both ways. The Cookie stays on your machine and is cleared on logout.
- Refresh cadence: quotes every 20s while markets are open, content every 60s; automatically slows down after close.

## 🔧 Stability design

Built for being left open all day. Core principle: **request like the web page does; present failures honestly**.

- **Restrained requests**: concurrency cap 2 + 100ms minimum gap, mirroring the Xueqiu web page; all polling auto-pauses when the tab is hidden and resumes on return.
- **30s watchdog**: hung requests report a timeout to the caller instead of waiting forever.
- **Anonymous cookie self-heal**: on cookie expiry or risk-control blocks it re-seeds automatically and retries; successfully seeded cookies persist and are reused across restarts. When an edge node blocks seeding it fails fast (`seed_blocked`) with actionable guidance ("paste a Cookie to unlock") instead of spinning forever.
- **Rate-limit backoff**: exponential 2s→4s retry on "too many requests".
- **Progressive rendering**: the detail page shows quote + candlestick first; minute chart, financials and trending users merge in as they arrive.
- **Honest data**: stale/closed-market data is clearly labelled; over-limit batch quotes return a `truncated` count; invalid symbols show a `--` placeholder row instead of vanishing.

## 🆚 vs similar plugins

| Capability | dsh-xueqiu | Typical market plugins |
| --- | --- | --- |
| Install | One-line npm command | Often manual GitHub install |
| Setup cost | Zero: no login, no API keys | Data-source signup / API keys |
| Panel form | Docks above the composer, never covers messages | Floating capsule / status bar |
| Candlestick / minute charts | KLineChart engine, 7 periods + crosshair | Some basic candles only |
| Xueqiu community data | Hot lists / post search / trending users | Mostly absent |
| In-conversation market data | 6 agent tools + dedicated toolview cards | Few |
| Data-path resilience | Seeding self-heal + login fallback tiers | Usually direct connections only |

**With vs without the plugin, measured** (2026-12-23, reproducible via `XQ_COOKIE=… bash scripts/benchmark.sh`):

| | Without (agent fetches on its own) | With dsh-xueqiu |
| --- | --- | --- |
| Path | web_search / bash page scraping + parsing | one `xueqiu_quote` call |
| Reachability, measured | anonymous scraping blocked by Xueqiu risk control — no data | multi-tier seeding self-heal |
| Single-step latency | multi-step search/fetch/parse, minutes | quote 46–64ms |
| Model-side tokens | 250 raw candle rows (27KB JSON) to reason over | host-precomputed summary (~300B, read directly) |

## 🧪 Quality & testing

Four automated gates, all green before every release:

| Layer | Coverage | Command |
| --- | --- | --- |
| Offline suites | unit / boundary / injection / XSS / fence / contract tests, never touching the network (9 suites fast, 12 full) | `npm run check:fast` / full runs with `check` |
| Static smoke | isolated env walks the full user path: plugin add → real boot → quote RPC → same-origin fence 403 (7 gates) | `npm run check` (includes the full offline suites) |
| Live full-chain | 20 RPC actions × normal/boundary/invalid × three login environments (54/54) | CI / local strict |
| Browser E2E | Playwright real interactions: mount / drag / resize / toggle / tab data / off-screen clamping (13 tests) | `pnpm exec playwright test -c e2e/playwright.config.mjs` |

There is also a dedicated screenshot lane (`e2e/shots.config.mjs`) that regenerates the official README screenshots so they always match the current UI.

## 📁 Repository layout

```
dsh-xueqiu/
├── src/                     # ✍️ hand-written sources (true ESM, imported directly by qa)
│   ├── host/                #   Host: plugin.js entry + util/cache/scheduler/classify/normalize/jwt/paths
│   └── client/              #   Client: plugin.js entry + pure/transport/css/poll/ui-store/parse/chart-styles
├── src/index.js             # ✍️ hand-written: static install entry (true ESM re-export)
├── src/client/index.js      # ⚙️ generated: static client bundle (__ModuleLoader__ factory + vendored KLineChart)
├── dynamic/
│   ├── host.js              # ⚙️ generated: dynamic plugin form (esbuild)
│   └── client.js            # ⚙️ generated: dynamic plugin form (esbuild)
├── scripts/gen-*.mjs        # bundlers (host/client) + drift check
├── scripts/gen-static.py    # artifact manifest & drift-check entrypoint (--check)
└── cordis.patch.yml         # bundle-layer insertion
```

Single source of truth lives in `src/{host,client}/*.js`; run `npm run generate` after changes — `npm run check:fast` starts by verifying there is no drift.

## ❓ FAQ

**Q: The panel doesn't appear after install.**
Restart `dsh web` once as instructed, then hard-refresh the page (Ctrl/Cmd+Shift+R). Check the bottom right for the market region — if it's there, click it to expand.

**Q: Quotes suddenly go blank / error out?**
The anonymous cookie is occasionally blocked by Xueqiu risk control; the plugin re-seeds and retries automatically. If you see `[seed_blocked]`, your egress IP is being blocked (not a plugin bug) — wait a minute or two, or click "Login" and paste a browser Cookie to unlock everything.

**Q: Where is my data (watchlist / settings / login) stored?**
A few JSON files under `~/.dsh/dsh-xueqiu/` on your machine, with corruption fallbacks. Browser-independent and survives browser switches. Uninstalling the plugin does not delete them; clean up manually if desired.

**Q: Why are there no period buttons on the minute chart?**
The minute chart shows today only; the 7 periods belong to candlestick mode, by design.

**Q: Do market sessions account for holidays?**
No. They are derived from fixed weekday clock times, for reference only.

**Q: Will it affect DSH itself?**
All UI hangs off official slots; uninstalling removes everything, and DSH sources are never touched.

## 🤝 Honest-data promises

Not marketing copy — verifiable in the source (history in [CHANGELOG.md](./CHANGELOG.md)):

- Stale data is never dressed up as live: closed-market/expired quotes are labelled, and the quote's own timestamp is shown
- Failures are fast and honest: risk-control blocks error out quickly with actionable guidance, no spinning; failed sections show explicit copy, never a silent collapse
- Credentials never leave the machine: cookies are stored locally and auto-`chmod 600` on write
- Less is more: all polling pauses when the tab is hidden — kinder to your quota and to risk control

## Disclaimer

- This project is **not affiliated with Xueqiu** (Snowball); "Xueqiu" is a trademark of the Xueqiu company, mentioned here only as the data source.
- Data comes from Xueqiu's public web endpoints, for **study and research only**, **not investment advice**; please don't send high-frequency requests and respect the target site's terms.
- Upstream interfaces may change at any time; [Issues](https://github.com/wanderer-yk/dsh-xueqiu/issues) and PRs welcome.

## 📋 Changelog

Full version history: [CHANGELOG.md](./CHANGELOG.md).
