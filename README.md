# Exit Alarm

[![CI](https://github.com/hzsherlock/exit-alarm/actions/workflows/ci.yml/badge.svg)](https://github.com/hzsherlock/exit-alarm/actions/workflows/ci.yml)

**Long Tail Hackathon — Seeker Mobile Track (CoinGecko API)**

Exit Alarm is a Solana Mobile Android app and Cloudflare Worker backend that monitors SPL and Token-2022 holdings for rug-pull risk signals — including realizable exit liquidity (estimated haircut vs. spot value), Token-2022 contract extensions, and 24h DEX LP removals from CoinGecko Pro. When risk thresholds or price floors trip, native Android `WorkManager` background checks (~15-minute minimum OS interval) surface heads-up alarms and update home-screen widgets, letting you evacuate risky tokens into USDC through `TxGuard`-inspected Jupiter swaps.

- **Live Production API (Cloudflare Worker):** https://exit-alarm-api.exit-alarm-eymen.workers.dev
- **Verified MWA Digital Asset Links:** https://exit-alarm-api.exit-alarm-eymen.workers.dev/.well-known/assetlinks.json
- **Health Check:** `curl https://exit-alarm-api.exit-alarm-eymen.workers.dev/health`
- **Live Demo Watchlist:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/portfolio?demo=true"`
- **Live Solana Threat Radar:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/radar"`
- **Demo Video (`v1.0.0` on Xiaomi 13 Ultra + Phantom Mainnet, 2m 20s):** https://youtu.be/vY7DHZXKNhw

---

## Architecture

```mermaid
flowchart LR
  subgraph Android["Android App (Expo SDK 58 + @solana/kit + Native Kotlin)"]
    UI["Screens: Watchlist, Risk Detail, Radar, Alerts, Exit, Panic Exit"]
    Guard["On-Device TxGuard\n(FeePayer, 1 Signer, System/Token/ATA Anti-Drain)"]
    MWA["MWA 2.0 Wallet\n(Phantom / Seed Vault / Fake Wallet)"]
    WM["WorkManager (~15m) +\n4x2 & 2x2 Home Widgets"]
  end

  subgraph Worker["Cloudflare Worker (Hono + Edge Cache + KV)"]
    API["REST API + SIWS Bearer Auth + Rate Limits"]
    Cron["Cron Trigger (*/5 * * * *)\nShared Risk Engine + 60m Cooldown"]
    KV[("Cloudflare KV\n(Devices, Alerts, Sessions)")]
  end

  subgraph Upstream["Live External Services"]
    CG["CoinGecko Pro Onchain API\n(7 endpoints, keyless GeckoTerminal fallback)"]
    JUP["Jupiter Swap v1 API"]
    RPC["Solana Mainnet Multi-RPC"]
  end

  UI --> API
  UI --> Guard --> MWA
  WM --> API
  API --> CG
  API --> JUP
  API --> RPC
  API --> KV
  Cron --> CG
  Cron --> RPC
  Cron --> KV
```

- **Zero Secrets in Mobile App:** `COINGECKO_API_KEY` lives exclusively as an encrypted Cloudflare Worker secret (`secret_text`). The Release Keystore (`exit-alarm-release.jks`) lives outside the repository. Every `v1.1.0` APK entry (**0 / 1,283** ZIP/DEX/Hermes entries) is verified clean in [AUDIT.md](./AUDIT.md).
- **SIWS Session Auth & Input Hardening:** Alert registration (`POST /register`), alert history (`GET /alerts`), and test alert triggers (`POST /alerts/trigger-test`) require a 7-day SIWS `Authorization: Bearer <token>` bound to the target wallet (`demo-watchlist` remains public for zero-funds testing). `/register` enforces a 16 KB payload limit and strict field whitelisting.
- **Rate Limiting & KV Resilience:** Public market, quote, and auth endpoints enforce per-IP rate limits (`429`). During transient Cloudflare KV quota exhaustion (`429`), the Worker uses a best-effort, isolate-local in-memory cache as a graceful fallback rather than crashing.

---

## Release Verification (`v1.1.0` Signed APK)

Download: [app-release.apk (`v1.1.0`, `versionCode: 4`, `arm64-v8a`)](https://github.com/hzsherlock/exit-alarm/releases/download/v1.1.0/app-release.apk) — see [Release Page](https://github.com/hzsherlock/exit-alarm/releases/tag/v1.1.0), [RELEASE_NOTES_v1.1.0.md](./RELEASE_NOTES_v1.1.0.md), and [AUDIT.md](./AUDIT.md).

| Field | Value |
| :--- | :--- |
| **Version / ABI** | `v1.1.0` (`versionCode: 4`), `arm64-v8a` |
| **File Size** | `46.03 MB` (`48,268,793` bytes) |
| **APK File SHA-256** | `EC33954945D3FCD98EB163734E55D401DE54BD8CADE07707974C20C751AD82A3` |
| **Release Cert SHA-256 (`apksigner`)** | `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E` |
| **`assetlinks.json` Parity** | Verified exact match (`com.exitalarm.app`) |

---

## How CoinGecko API is Used (7 Live Onchain Endpoints)

All prices, liquidity reserves, security flags, LP removal events, top-holder concentration, OHLCV charts, DEX trades, and fresh high-risk pools come live from CoinGecko Pro Onchain API (`https://pro-api.coingecko.com/api/v3/onchain/...` via `x-cg-pro-api-key`), with automatic keyless fallback to GeckoTerminal (`https://api.geckoterminal.com/api/v2/...`):

| CoinGecko Pro Endpoint (`solana`) | Used For | Edge Cache TTL |
| :--- | :--- | :---: |
| `/networks/solana/tokens/multi/{addresses}?include=top_pools` | Batch USD pricing, 1h/24h changes, top pool reserve, pool age, 1h buy/sell counts | `60s` |
| `/networks/solana/tokens/{mint}/info` | `mint_authority`, `freeze_authority`, `is_honeypot`, `gt_score`, `gt_verified`, `top_10` & developer share | `300s` |
| `/networks/solana/pools/{pool}/liquidity_events` | 24h on-chain LP add/remove forensics, removed USD volume, deployer LP pull flag & Solscan TX proof | `60s` |
| `/networks/solana/tokens/{mint}/top_holders` | Top single-whale concentration % on Token Risk Detail | `300s` |
| `/networks/solana/pools/{pool}/ohlcv/hour?limit=24` | 24-hour hourly candles for the native SVG mini-chart | `120s` |
| `/networks/solana/pools/{pool}/trades` | Live recent DEX buy/sell trade tape | `60s` |
| `/networks/solana/new_pools` & `/trending_pools` | Live Threat Radar and Demo Watchlist fresh high-risk pool discovery | `60s` |

**Attribution:** Every screen (`Watchlist`, `Risk Report`, `Threat Radar`, `Alerts`, `Exit to USDC`, `Panic Exit All`) displays a clickable **"[Data by CoinGecko API](https://www.coingecko.com/en/api)"** footer, and both native Android widgets (`4×2` & `2×2`) plus notification bodies carry `Data by CoinGecko API`.

---

## Risk Score Heuristic (0–100, Explainable)

| Signal | Points | Explanation |
| :--- | :---: | :--- |
| Token-2022 `PermanentDelegate` / `DefaultFrozen` / `NonTransferable` | `+25` to `+35` | Contract can seize/burn holder balances or block transfers outright |
| Token-2022 `TransferHook` / high `TransferFee` (`>= 5%`) | `+15` to `+20` | Custom transfer hook or punitive hidden sell tax |
| On-chain Deployer LP Pull / Heavy 24h LP Removal (`liquidity_events`) | `+15` to `+30` | Verified liquidity removal from the primary DEX pool |
| Honeypot flag detected | `+25` | Onchain telemetry flagged honeypot behavior |
| Mint authority active / Freeze authority active | `+25` / `+15` | Deployer can inflate supply or freeze holder accounts |
| Top-10 holder share `> 50%` / `> 80%` or Top Single Whale `>= 25%` | `+15` to `+25` | Concentrated whale ownership (exempts verified deep-liquidity protocol treasuries) |
| Exit Absorption / Haircut (`bagVsDepthPct` & `estHaircutPct`) | `+10` to `+20` | Position size vs. sell-side pool depth causes severe realizable exit haircut |
| DEX liquidity `< $25,000` / `< $5,000` | `+15` / `+25` | Thin or micro-pools suffer severe slippage and instant liquidity pulls |
| Pool age `< 24h` / `< 1h` | `+12` / `+20` | Ultra-fresh launchpad pools carry highest sniper & rug frequency |
| 1h sell/buy ratio `> 1.4x` / `> 2.0x` or 1h drawdown `< -15%` / `< -30%` | `+8` to `+20` | Accelerating sell pressure or active crash |
| Unverified contract & low `gt_score < 50` | `+10` | Unverified metadata with low trust score |

**Deduplicated 5-Minute Cron Triggers (`*/5 * * * *`):** Uses the same shared risk engine (including cached Token-2022 traps and LP removal events) with a **60-minute per-signal cooldown** (bypassed only if risk score escalates by `+15+`) and downward-crossing price floor detection.

---

## How Solana Mobile is Used

- **Official Scaffold & Verified MWA 2.0 Identity:** Built with `expo-kit-wallet` (`@solana/kit` + `@wallet-ui/react-native-kit` + `react-native-quick-crypto`). MWA `AppIdentity.uri` points to our HTTPS Cloudflare Worker origin verified via `/.well-known/assetlinks.json`.
- **On-Device Pre-Sign `TxGuard` (`tx-guard.ts`):** Before Phantom or Seed Vault opens, every Jupiter Swap v1 transaction is decoded byte-for-byte with `@solana/kit` to enforce `feePayer === connectedOwner`, `numSignerAccounts === 1`, strict program allowlist, quote freshness `<= 25s`, and **instruction-level anti-drain checks** (blocks appended `SystemProgram.Transfer` to external addresses, blocks top-level SPL Token `Transfer`/`Approve`/`SetAuthority`/`TransferChecked`, blocks `CloseAccount` to non-owner destinations, and rejects unresolved Address Lookup Table indices on System/Token/ATA instructions). Verified by `9/9` automated tests (`npm run test:tx-guard`).
- **Dual Native Kotlin Widgets + `WorkManager` Background Polling:** `4×2 Exit Alarm Shield` + `2×2 Panic Pulse` (`exit-alarm://panic-exit`) + `ExitAlarmBackgroundWorker` firing heads-up alarms (`[⚡ Exit 100% USDC]` | `[📊 Risk Proof]`) on ~15-minute OS intervals (or 10s on-demand test wakeup).
- **Zero-Dep Native Share-Sheet (`ACTION_SEND`) & Clipboard Scanner:** Share any Pump.fun / DexScreener / Solscan link from X or Telegram directly into Exit Alarm (or tap the clipboard banner) to open its Risk Report.
- **Wallet-Bound `Seeker Pro (SGT)` + `.skr` + `SKR`:** Server-side SIWS + Token-2022 SGT verification unlocks **30 watched tokens & price floors** (vs. 5 Standard) and **Turbo Priority Exit** on Mainnet Jupiter swaps.

---

## 60-Second Zero-Funds Judge Testing Guide

1. Install the signed `v1.1.0` Release APK and Fake Wallet on Android / Seeker:
   ```bash
   npx solana-mobile@latest device install fakewallet
   npx solana-mobile@latest device install ./app-release.apk
   ```
2. **0s — Instant Live Watchlist:** Open **Exit Alarm** (no wallet required) — loads live Demo Watchlist (`BONK`, `WIF`, `JUP`, `POPCAT` + 2 dynamically discovered high-risk Solana pools) showing Spot Mark vs. Realizable Exit vs. Pool Liquidity.
3. **15s — Read-Only Wallet X-Ray:** Expand **"X-Ray Any Solana Wallet (Read-Only)"** and tap a Mainnet preset (or paste any public address) to inspect live Mainnet holdings.
4. **30s — Closed-App Background Alarm:** Open **Alerts** -> tap **"Test Background Wakeup (10s, Works Closed)"** -> swipe Exit Alarm closed -> 10 seconds later native Android `WorkManager` fires a dual-action heads-up notification -> tap **`⚡ Exit 100% USDC`** to cold-start into the Exit screen.
5. **45s — `Panic Exit All Critical` + MWA Signing:** Connect Fake Wallet -> tap **`🚨 PANIC EXIT ALL CRITICAL`** -> tap **`Batch Dry-Run Exit (MWA Sign All)`** -> Fake Wallet executes a real Ed25519 MWA signature and displays the shareable proof card.

---

## Known Limitations

- **Heuristic Risk Score:** The 0–100 risk score is an automated on-chain heuristic, not financial advice, and cannot guarantee detection of novel rug-pull mechanisms.
- **Background Poll Interval & OEM Battery Optimizers:** Android `PeriodicWorkRequest` enforces a **15-minute minimum interval**. OEM battery savers (such as Xiaomi HyperOS/MIUI) can further defer background jobs; set Exit Alarm to *"No restrictions"* in Android battery settings for reliable delivery. Standalone Android delivery uses `WorkManager` polling (Expo/FCM push notifications require adding your own `google-services.json` FCM credentials).
- **Public Solana RPC Rate Limits:** Default public RPCs (`api.mainnet.solana.com`) rate-limit heavy `getTokenAccountsByOwner` traffic (`429`/`403`). For production deployments, set a dedicated RPC URL (e.g., Helius or Triton) as the `SOLANA_RPC_URL` Worker secret.
- **DEX Liquidity Requirement:** One-tap USDC exits route through Jupiter Swap v1; if a token's pool is completely drained or frozen on-chain, no swap route can execute.
- **Isolate-Local KV Fallback:** If Cloudflare KV write quotas are exhausted, in-memory maps (`MEM_*`) act as a best-effort isolate-local fallback and are not shared across Worker isolates.

---

## Local Development

```bash
# 1. Backend (Cloudflare Worker — Vitest + TypeScript)
cd backend
cp .env.example .dev.vars   # Optional: add COINGECKO_API_KEY & private SOLANA_RPC_URL
npm install
npm test
npx tsc --noEmit
npm run dev

# 2. Mobile App (Expo Android — TxGuard + TypeScript + ESLint)
cd app
cp .env.example .env        # Defaults to https://exit-alarm-api.exit-alarm-eymen.workers.dev
npm install
npm run test:tx-guard
npx tsc --noEmit
npx eslint src
npx expo prebuild -p android
cd android && ./gradlew assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a
```

---

## Real Device Screenshots (Xiaomi 13 Ultra — Android 15 / HyperOS)

| Watchlist & Critical Risk Gauge | 24h OHLCV & Risk Report | Real Android Rug Notification |
| :---: | :---: | :---: |
| <img src="./screenshots/01-watchlist.png" width="250" alt="Watchlist & Critical Risk Gauge" /> | <img src="./screenshots/02-token-ohlcv.png" width="250" alt="Token Detail & 24h OHLCV" /> | <img src="./screenshots/03-rug-alerts.png" width="250" alt="Android Rug Alarm Notification" /> |

| MWA Signed Dry-Run Exit | Live Threat Radar (`/radar`) | Seeker Pro & MWA Diagnostics |
| :---: | :---: | :---: |
| <img src="./screenshots/04-exit-mwa-signed.png" width="250" alt="MWA Signed Exit Proof" /> | <img src="./screenshots/05-threat-radar.png" width="250" alt="Live Solana Threat Radar" /> | <img src="./screenshots/06-tools-diagnostics.png" width="250" alt="Seeker Pro & MWA Diagnostics" /> |

Built solo end-to-end (Native Kotlin Android Widgets & WorkManager + Expo @solana/kit MWA + Cloudflare Worker CoinGecko Pro Engine) by İhsan Eymen Biltekin (18, independent developer).
