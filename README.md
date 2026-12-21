<div align="center">

<img src="assets/logo.svg" alt="Calor logo" width="84" height="84" />

# Calor

**Calm, self-hosted calorie & weight-loss telemetry for two.**  
Single Rust binary + SQLite WAL + low-saturation monochrome PWA — zero ads, zero clutter, works with or without AI.

[![Stack: Rust + React PWA](https://img.shields.io/badge/stack-Rust%20%2B%20React%20PWA-1F2937)](https://github.com/wty92911/calor)
[![Storage: SQLite WAL](https://img.shields.io/badge/storage-SQLite%20WAL-4A6B5D)](https://github.com/wty92911/calor)
[![License: MIT](https://img.shields.io/badge/license-MIT-4E6275)](LICENSE-MIT)
[![CI](https://github.com/wty92911/calor/actions/workflows/ci.yml/badge.svg)](https://github.com/wty92911/calor/actions/workflows/ci.yml)

</div>

> **Why "Calor"?**  
> Latin for *heat* — the root of *calorie*. Built to feel like a Braun scale rather than a food-delivery app: desaturated slate, charcoal, and alabaster surfaces that calm appetite cues and turn eating into objective, actionable numbers.

---

## Why Calor?

Mainstream diet apps bury simple daily logging beneath subscriptions, ad pop-ups, social feeds, and high-saturation food imagery. And most self-hosted trackers stop at logging without telling you whether your calorie target matches how your body is actually responding.

**Calor** focuses on three things that actually move the needle:

- **Three-tier zero-friction meal logging**:
  1. **1-tap Favorites & Combo Templates** — log fixed breakfasts or regular canteen sets in one tap (`0.5x / 0.75x / 1x / 1.5x` portions, zero API calls).
  2. **Photo & Text AI Vision with Refinement** — compresses photos client-side (`≤ 1024px` JPEG), breaks dishes down into grams and per-100g macros via any OpenAI-compatible model (defaults to `gpt-6.1-terra`), lets you scrub gram sliders or refine with a one-line prompt (*"ate half the rice, oily canteen greens"*), and saves dishes straight to your personal library.
  3. **100% Offline-Capable Fallback** — bundles 220+ everyday Chinese & canteen foods (with Chinese + pinyin fuzzy search) and 40 MET exercise presets. If your API key is unset or quota runs out, every core workflow stays unaffected.
- **Closed-loop Weight & Adaptive TDEE Feedback**:
  - **Date-gap-aware 7-day EWMA** smooths daily water-weight noise into a readable trend.
  - **14-day Adaptive TDEE** uses a robust **Theil-Sen median slope** over trailing weigh-ins and intake logs to back-solve your real maintenance expenditure, paired with Mifflin-St Jeor safety floors (never drops below BMR).
- **Household-first Multi-Device Sync**:
  - Argon2id authentication + 30-day `HttpOnly` multi-device session cookies.
  - Strict `user_id` isolation across every record, paired with a quiet, opt-in **Household Strip** showing your partner's daily progress, streak, and subtle 1-tap cheer (exact weight values stay hidden by default).

---

## Quick Start

### Option A · Instant Local Demo (18-Day Pre-Seeded Household Data)

Preview every chart, the 7-day EWMA curve, active 14-day Adaptive TDEE, canteen templates, and household strip immediately:

```bash
git clone https://github.com/wty92911/calor.git
cd calor
make demo
```

Open `http://127.0.0.1:16840` and sign in with demo account `alex` / `demo1234` (or partner `lin` / `demo1234`). Demo data lives in `/tmp/calor-demo` and never touches your real data directory.

### Option B · Build & Self-Host Single Binary

Requires **Rust 1.85+**, **Node 22+**, and **pnpm**.

```bash
make release
./target/release/calor serve
```

- Listens on `127.0.0.1:16840` by default (`--listen` / `CALOR_LISTEN`).
- Stores one SQLite WAL database + compressed meal photos in `~/.local/share/calor` (`--data-dir` / `CALOR_DATA_DIR`).
- First visit opens a one-time **Household Setup** screen; after the admin account is created, open setup closes permanently and partners join via admin-created accounts or 24-hour single-use invite codes.

### Configuring AI Vision (Optional)

| Method | How | Notes |
|---|---|---|
| **Web UI** *(Recommended)* | **Settings → AI Config** → enter `Base URL`, `Model` (presets: `gpt-6.1-terra`, `gpt-6-luna`, `gpt-6.2-sol`), and `API Key` → **Test Connection** | Stored locally in SQLite; masked in API responses; shared by household members |
| **Environment Variables** | `CALOR_OPENAI_API_KEY`, `CALOR_OPENAI_BASE_URL`, `CALOR_OPENAI_MODEL` | Used automatically when no database key is saved |

### Operational Commands

```bash
calor serve [--listen 127.0.0.1:16840] [--data-dir ~/.local/share/calor] [--demo]
calor backup --data-dir ~/.local/share/calor --output ./calor-backup.db   # non-blocking SQLite online backup
```

For remote mobile PWA access (HTTPS required by iOS Safari for Add-to-Home-Screen & camera), place Calor behind any HTTPS tunnel or reverse proxy (Cloudflare Tunnel, Tailscale Serve, or Caddy). Cookies automatically enable `Secure` when `X-Forwarded-Proto: https` or `CALOR_SECURE_COOKIE=true` is set.

---

## Architecture

```text
                ┌─────────────────────┐
                │   cal-core (domain) │  Pure memory: BMR/TDEE, EWMA, Theil-Sen
                │   allow_deps = []   │  Adaptive TDEE, 220+ foods, 40 METs
                └──────────┬──────────┘
           ┌───────────────┴───────────────┐
           ▼                               ▼
   ┌───────────────┐               ┌───────────────┐
   │   cal-store   │               │    cal-ai     │
   │  SQLite WAL   │               │ OpenAI Vision │
   │  + Photo Dir  │               │ + Refine/Text │
   └───────┬───────┘               └───────┬───────┘
           └───────────────┬───────────────┘
                           ▼
                  ┌─────────────────┐    /api/v1 JSON    ┌─────────────┐
                  │   cal-server    │ ◄───────────────── │  web/ (PWA) │
                  │  Axum + Embed   │                    │ React + TS  │
                  └─────────────────┘                    └─────────────┘
```

### Workspace Layout (Governed by [`cantus.toml`](cantus.toml))

| Path | Role | Invariant |
|---|---|---|
| [`crates/cal-core`](crates/cal-core) | Nutrition math, 7d EWMA, 14d Adaptive TDEE, built-in food & MET catalogs | `#![forbid(unsafe_code)]`, zero network / IO / DB / async runtime |
| [`crates/cal-store`](crates/cal-store) | SQLite WAL migrations, user-scoped repositories, photo store, online backup | Exclusive owner of `rusqlite`; strict `user_id` scoping & symlink-safe photo IO |
| [`crates/cal-ai`](crates/cal-ai) | OpenAI-compatible vision, text food parsing, refinement, exercise estimator | Exclusive owner of `reqwest`; structured errors with graceful fallback |
| [`crates/cal-server`](crates/cal-server) | Single `calor` binary (Axum REST API, Argon2id auth, rate limiter, embedded PWA) | Zero `unwrap`/`expect`/`panic`; 42/42 data routes behind session gate |
| [`web/`](web) | Mobile-first PWA & desktop trend dashboard (React 19, TypeScript, Tailwind v4) | Low-saturation monochrome palette, `tabular-nums`, centralized `web/src/api/` |

### Verification Gates

```bash
make check   # web typecheck & build · cargo fmt --check · clippy -D warnings · cargo test · cantus check --strict
```

---

## Security & Privacy Notes

- **Zero public data exposure**: Unauthenticated visitors only see the login page. Every data and photo endpoint enforces session authentication and per-user ownership checks.
- **Brute-force & crawler protection**: Public login and invite-redemption endpoints enforce an in-memory sliding-window rate limiter (aware of `CF-Connecting-IP` / `X-Forwarded-For`), and all pages emit `X-Robots-Tag: noindex, nofollow, noarchive` plus a `Disallow: /` `robots.txt`.
- **Local-first ownership**: All records and photos stay on your own host in one SQLite database and one `photos/` folder, exportable anytime as JSON or CSV.

## License

MIT — see [`LICENSE-MIT`](LICENSE-MIT).
