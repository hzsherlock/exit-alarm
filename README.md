# Exit Alarm `v1.0.0` — Autonomous Solana Mobile Rug-Pull Survival Shield

**Long Tail Hackathon — Seeker Mobile Track (CoinGecko API)**

**Exit Alarm** watches every SPL and Token-2022 holding in your Solana wallet 24/7 — exposing **realizable exit liquidity (not paper spot value)**, **Token-2022 contract traps**, and **CoinGecko Pro on-chain LP removals** — wakes you up even when the app is completely closed via **native Kotlin Android `WorkManager` + dual home-screen widgets**, and evacuates risky bags into USDC with **`TxGuard`-verified one-tap exits or `Panic Exit All Critical`**.

- **Live Production API (Cloudflare Worker):** https://exit-alarm-api.exit-alarm-eymen.workers.dev
- **Verified MWA Digital Asset Links:** https://exit-alarm-api.exit-alarm-eymen.workers.dev/.well-known/assetlinks.json
- **Health Check:** `curl https://exit-alarm-api.exit-alarm-eymen.workers.dev/health`
- **Live Demo Watchlist Endpoint:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/portfolio?demo=true"`
- **Live Solana Threat Radar:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/radar"`
- **Signed Release APK (`v1.0.0`, `versionCode: 3`, `arm64-v8a`):** [Download `app-release.apk` (GitHub Release `v1.0.0`)](https://github.com/hzsherlock/exit-alarm/releases/download/v1.0.0/app-release.apk) (**46.02 MB** / `48,259,369` bytes, `SHA-256: 0757D9CCE69201BAA807277E2D97AE4703A91729C93CE626FF18ED98B57F9698`, Release Cert `SHA-256: 32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`) — see [Release Page](https://github.com/hzsherlock/exit-alarm/releases/tag/v1.0.0), [RELEASE_NOTES_v1.0.0.md](./RELEASE_NOTES_v1.0.0.md) & [AUDIT.md](./AUDIT.md)
- **Demo Video (`v1.0.0` Live on Xiaomi 13 Ultra + Phantom Mainnet, 2m 20s):** https://youtu.be/vY7DHZXKNhw *(see [DEMO_SCRIPT.md](./DEMO_SCRIPT.md) for the `v1.0.0` storyboard)*

---

## Architecture

```text
exit-alarm/
├── app/       Native Expo SDK 58 Android App (@solana/kit + MWA 2.0 + HeroUI Native + SVG + Native Kotlin)
│              • Watchlist / Portfolio: Default solana:mainnet with automatic Worker Multi-RPC 403 fallback,
│                3-Number Exit Honesty (Spot Mark | Real Exit -Haircut% | Pool Liq), PANIC EXIT ALL CRITICAL CTA,
│                Read-Only X-Ray Any Solana Wallet bar, zero-dep Share-Sheet & Clipboard instant threat banner,
│                wallet-bound Seeker Pro (SGT) badge, .skr domain & SKR balance
│              • Panic Exit All (/panic-exit): Guided Multi-Bag Mainnet Evacuation Queue (TxGuard-verified per bag)
│                + 1-tap Batch Dry-Run Exit Manifest (MWA signMessages) for judges / empty wallets + RN Share proof
│              • Token Risk Detail (/token/[mint]): 0–100 plain-language factor breakdown, 3-Number Exit Reality,
│                Contract & Token-2022 Forensics (PermanentDelegate, TransferHook, TransferFee, DefaultFrozen),
│                On-Chain 24h LP Removal Proof (CoinGecko Pro liquidity_events + Solscan TX link), 24h SVG OHLCV,
│                Top Single Whale %, Price Floor alarms (auto-synced to Worker; 5 Standard / 30 Seeker Pro)
│              • Exit to USDC (/exit/[mint]): Live cold-start on-chain mint balance reader, 25%/50%/100% presets,
│                on-device pre-sign TxGuard (feePayer === owner, 1 signer, Jupiter v6 allowlist, <=25s quote age),
│                fresh blockhash/minContextSlot, Seeker Pro Turbo Priority Fee toggle, RN Share proof button
│              • Native Kotlin Android Surface (plugins/widget-native/):
│                - 4×2 Exit Alarm Shield Widget (dual tap zones: portfolio + direct threat exit)
│                - 2×2 Exit Alarm Panic Pulse Widget (direct exit-alarm://panic-exit deep-link)
│                - ExitAlarmBackgroundWorker (WorkManager): polls /alerts closed, refreshes both widgets, fires
│                  dual-action heads-up alarms ([⚡ Exit 100% USDC] | [📊 Risk Proof])
│                - Zero-dep Kotlin Share-Sheet (ACTION_SEND text/plain) & ClipboardManager bridge
└── backend/   Cloudflare Worker (TypeScript + Hono + Edge Cache API + KV + */5 Cron Trigger)
               • CoinGecko Pro Onchain proxy (7 endpoints, Edge Cache API, automatic keyless GeckoTerminal fallback)
               • Deduplicated 5-minute Cron monitor (<15 subrequests/run) + safeKv* in-memory resilience
               • Solana Multi-RPC Token-2022 mint extension parser & Jupiter Swap v1 assembler (/quote)
               • Verified /.well-known/assetlinks.json + /icon.png + server-side SIWS SGT verifier (/seeker/*)
```

> **Security Guarantee (`0 Secrets Gate`):** Zero CoinGecko API keys or signing secrets exist anywhere in the mobile app or git repository. `COINGECKO_API_KEY` lives exclusively as an encrypted Cloudflare Worker secret (`secret_text`) in production. The Release Keystore (`exit-alarm-release.jks`) lives outside the repository. Every `v1.0.0` APK entry (**0 / 1,280** ZIP/DEX/Hermes entries) is verified clean in [AUDIT.md](./AUDIT.md).

---

## How CoinGecko API is Used (7 Live Onchain Endpoints)

All prices, liquidity reserves, security flags, LP removal events, top-holder concentration, OHLCV charts, DEX trades, and fresh high-risk pools come **100% live** from CoinGecko Pro Onchain API (`https://pro-api.coingecko.com/api/v3/onchain/...` via `x-cg-pro-api-key`), with automatic keyless fallback to GeckoTerminal (`https://api.geckoterminal.com/api/v2/...`):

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

| Signal | Points | Plain-Language Explanation |
| :--- | :---: | :--- |
| Token-2022 `PermanentDelegate` / `DefaultFrozen` / `NonTransferable` | `+25` to `+35` | Contract can seize/burn holder balances or block transfers outright |
| Token-2022 `TransferHook` / high `TransferFee` (`>= 5%`) | `+15` to `+20` | Custom transfer hook or punitive hidden sell tax |
| On-chain Deployer LP Pull / Heavy 24h LP Removal (`liquidity_events`) | `+15` to `+25` | Verified liquidity removal from the primary DEX pool |
| Honeypot flag detected | `+25` | Onchain telemetry flagged honeypot behavior |
| Mint authority active / Freeze authority active | `+25` / `+15` | Deployer can inflate supply or freeze holder accounts |
| Top-10 holder share `> 50%` / `> 80%` or Top Single Whale `> 20%` | `+10` to `+25` | Concentrated whale ownership (exempts verified deep-liquidity protocol treasuries) |
| Exit Absorption / Haircut (`bagVsDepthPct` & `estHaircutPct`) | `+10` to `+20` | Position size vs sell-side pool depth causes severe realizable exit haircut |
| DEX liquidity `< $25,000` / `< $5,000` | `+15` / `+25` | Thin or micro-pools suffer severe slippage and instant liquidity pulls |
| Pool age `< 24h` / `< 1h` | `+12` / `+20` | Ultra-fresh launchpad pools carry highest sniper & rug frequency |
| 1h sell/buy ratio `> 1.4x` / `> 2.0x` or 1h drawdown `< -15%` / `< -30%` | `+8` to `+20` | Accelerating sell pressure or active crash |
| Unverified contract & low `gt_score < 50` | `+10` | Unverified metadata with low trust score |

**Deduplicated 5-Minute Cron Triggers (`*/5 * * * *`):** Liquidity drop `> 40%` vs snapshot, 1h price drop `> 25%`, top-10 dump `> 5%`, user Price Floor breach, or risk score crossing threshold.

---

## How Solana Mobile is Used

- **Official Scaffold & Verified MWA 2.0 Identity:** Built with `expo-kit-wallet` (`@solana/kit` + `@wallet-ui/react-native-kit` + `react-native-quick-crypto`). MWA `AppIdentity.uri` points to our HTTPS Cloudflare Worker origin (`https://exit-alarm-api.exit-alarm-eymen.workers.dev`) cryptographically verified via `/.well-known/assetlinks.json` against the Release APK's 2048-bit RSA signing certificate.
- **Pre-Sign On-Device `TxGuard` (`tx-guard.ts`):** Before Phantom or Seed Vault opens, every Jupiter Swap v1 transaction is decoded byte-for-byte with `@solana/kit` to enforce `feePayer === connectedOwner`, `numSignerAccounts === 1`, strict Jupiter v6 / SPL / Token-2022 / ComputeBudget / ATA / Memo program allowlist, and quote freshness `<= 25s`. Verified by `6/6` automated tests (`npm run test:tx-guard`).
- **Dual Native Kotlin Widgets + Closed-App `WorkManager` Alarms:** `4×2 Exit Alarm Shield` (dual tap zones) + `2×2 Panic Pulse` (`exit-alarm://panic-exit`) + `ExitAlarmBackgroundWorker` firing dual-action heads-up alarms (`[⚡ Exit 100% USDC]` | `[📊 Risk Proof]`) even when the app is completely swiped away.
- **Zero-Dep Native Share-Sheet (`ACTION_SEND`) & Clipboard Scanner:** Share any Pump.fun / DexScreener / Solscan link from X or Telegram directly into Exit Alarm (or tap the 1-tap clipboard banner) to open its full forensic Risk Report immediately.
- **Functional Wallet-Bound `Seeker Pro (SGT)` + `.skr` + `SKR`:** Server-side SIWS + Token-2022 SGT verification unlocks **30 watched tokens & price floors** (vs 5 Standard) and **Seeker Pro Turbo Priority Exit** on Mainnet Jupiter swaps.

---

## 60-Second Zero-Funds Judge Testing Guide

1. Install the signed `v1.0.0` Release APK and Fake Wallet on Android / Seeker:
   ```bash
   npx solana-mobile@latest device install fakewallet
   npx solana-mobile@latest device install ./app-release.apk
   ```
2. **0s — Instant Live Watchlist:** Open **Exit Alarm** (no wallet required to start) — loads live Demo Watchlist (`BONK`, `WIF`, `JUP`, `POPCAT` + 2 dynamically discovered high-risk Solana pools) with **3-Number Exit Honesty** (`Spot Mark` vs `Real Exit` vs `Pool Liq`).
3. **15s — X-Ray Any Solana Wallet:** Expand **"X-Ray Any Solana Wallet (Read-Only)"**, tap a 1-tap Mainnet preset (or paste any public address) to inspect live Mainnet holdings in Read-Only X-Ray Mode.
4. **30s — Closed-App Dual-Action Alarm:** Open **Alerts** -> tap **"Test Background Wakeup (10s, Works Closed)"** -> swipe Exit Alarm completely closed -> 10 seconds later native Android `WorkManager` fires a dual-action heads-up notification -> tap **`⚡ Exit 100% USDC`** to cold-start straight into the Exit screen.
5. **45s — `Panic Exit All Critical` + MWA Signing:** Connect Fake Wallet -> tap **`🚨 PANIC EXIT ALL CRITICAL`** -> tap **`Batch Dry-Run Exit (MWA Sign All)`** -> Fake Wallet executes a real Ed25519 MWA signature and displays the shareable proof card (`Share Rescue Proof`).

---

## Local Development

```bash
# 1. Backend (Cloudflare Worker — 26/26 Vitest tests)
cd backend
cp .env.example .dev.vars   # Optional: add COINGECKO_API_KEY (keyless fallback works if empty)
npm install
npm test
npm run dev

# 2. Mobile App (Expo Android — 6/6 TxGuard tests)
cd app
cp .env.example .env        # Defaults to https://exit-alarm-api.exit-alarm-eymen.workers.dev
npm install
npm run test:tx-guard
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
