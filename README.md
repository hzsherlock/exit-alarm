# Exit Alarm — Wallet-Aware Rug Alarm for Solana Mobile

**Long Tail Hackathon — Seeker Mobile Track (CoinGecko API)**

Connect your Solana wallet once via Mobile Wallet Adapter (MWA) -> Exit Alarm auto-watches every SPL & Token-2022 token you hold -> computes an explainable **0–100 rug-pull risk score** from live CoinGecko onchain telemetry -> runs a 5-minute Cloudflare Worker cron to detect liquidity pulls, whale dumps, and price crashes -> triggers a high-priority notification -> tap -> one-tap exit to USDC via Jupiter signed with MWA.

- **Demo Video (2m 08s, Live on Xiaomi 13 Ultra):** https://youtu.be/NZhYBDKf6tI
- **Download Standalone Release APK (`v0.2.0`):** https://github.com/hzsherlock/exit-alarm/releases/tag/v0.2.0
- **Live Production API (Cloudflare Worker):** https://exit-alarm-api.exit-alarm-eymen.workers.dev
- **Health Check:** `curl https://exit-alarm-api.exit-alarm-eymen.workers.dev/health`
- **Live Demo Watchlist Endpoint:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/portfolio?demo=true"`
- **Live Solana Threat Radar:** `curl "https://exit-alarm-api.exit-alarm-eymen.workers.dev/radar"`

---

## Architecture

```text
exit-alarm/
├── app/       Native Expo Android App (@solana/kit + MWA + HeroUI Native + SVG Charts)
│              • Watchlist / Portfolio: MWA connect, auto-watched SPL & Token-2022 holdings,
│                Seeker Pro (SGT) badge, .skr domain & SKR balance, Judge Mode controls
│              • Token Risk Detail: 0–100 plain-language factor breakdown, 24h SVG OHLCV chart,
│                security & holder telemetry, recent DEX trades, "Exit to USDC" CTA
│              • Alerts: global sensitivity presets, per-token watch/mute toggles, local Android
│                notifications (tap -> opens Exit screen), Worker /register sync
│              • Exit Flow: Jupiter Swap v1 -> USDC via MWA signAndSendTransaction + clearly
│                labeled "Dry-Run Exit (MWA Sign)" mode for Devnet / Fake Wallet / 0 balance
└── backend/   Cloudflare Worker (TypeScript + Hono + KV + 5-min Cron Trigger)
               • CoinGecko Pro Onchain proxy (with automatic keyless GeckoTerminal fallback)
               • 0–100 risk engine + snapshot-diff alert detector + Expo push sender
               • Jupiter Swap v1 quote & unsigned tx assembler (/quote)
               • Server-side SIWS nonce + Seeker Genesis Token verification (/seeker/*)
```

> **Security Guarantee:** No CoinGecko API key exists anywhere in the mobile app or git repository. The app talks exclusively to our Cloudflare Worker, where `COINGECKO_API_KEY` is stored as an encrypted Cloudflare Worker secret (`secret_text`) in production and in gitignored `backend/.dev.vars` locally.

---

## How CoinGecko API is Used

All token prices, liquidity reserves, security flags, holder concentrations, OHLCV charts, DEX trades, and newly launched high-risk pools come **100% live** from CoinGecko Onchain API (`https://pro-api.coingecko.com/api/v3/onchain/...` authenticated with `x-cg-pro-api-key`), with an automatic keyless fallback to GeckoTerminal (`https://api.geckoterminal.com/api/v2/...`) when no key is set:

| Endpoint (Network: `solana`) | Used For |
| :--- | :--- |
| `/networks/solana/tokens/multi/{addresses}?include=top_pools` | Batch USD pricing, 1h/24h price change, DEX liquidity reserve, pool age, 1h buy/sell transaction counts |
| `/networks/solana/tokens/{mint}/info` | Security flags (`mint_authority`, `freeze_authority`, `is_honeypot`), `gt_score`, total holders & `top_10` concentration |
| `/networks/solana/pools/{pool}/ohlcv/hour?limit=24` | 24-hour hourly candles for the native SVG mini-chart on Token Detail |
| `/networks/solana/pools/{pool}/trades` | Live recent DEX buy/sell trade tape on Token Detail |
| `/networks/solana/new_pools?page=1` | Dynamically discovers 2 real, newly launched high-risk Solana pools for the Judge Demo Watchlist & Threat Radar |

**Attribution:** Every screen showing CoinGecko data (`Watchlist`, `Risk Report`, `Threat Radar`, `Alerts`, `Exit to USDC`), every notification body, and the Android home-screen widget display **"[Data by CoinGecko API](https://www.coingecko.com/en/api)"** in accordance with the [CoinGecko Brand Attribution Guide](https://brand.coingecko.com/resources/attribution-guide).

---

## Risk Score Heuristic (0–100, Explainable)

| Signal | Points | Plain-Language Explanation |
| :--- | :---: | :--- |
| Honeypot flag detected | `+35` | Onchain telemetry flagged honeypot behavior |
| Mint authority not renounced | `+25` | Deployer can still mint unlimited supply |
| Freeze authority active | `+15` | Authority can freeze accounts and block exits |
| Top-10 holder share `> 50%` / `> 80%` | `+15` / `+25` | Concentrated whale ownership (exempts CoinGecko-verified deep-liquidity protocol treasuries `<= 70%`) |
| Opaque fresh-launch holders (`< 24h`, unindexed) | `+15` | Unindexed new launch may hide insider wallet clusters |
| DEX liquidity `< $25,000` / `< $5,000` | `+15` / `+25` | Thin or micro-pools suffer severe slippage and instant liquidity pulls |
| Pool age `< 24h` / `< 1h` | `+12` / `+20` | Ultra-fresh launchpad pools carry highest sniper & rug frequency |
| 1h sell/buy ratio `> 1.4x` / `> 2.0x` | `+8` / `+15` | Elevated or heavy net sell pressure indicates accelerating exits |
| 1h price drawdown `< -15%` / `< -30%` | `+10` / `+20` | Sharp 60-minute selloff or active liquidity drain |
| Unverified contract & low trust score | `+10` | Unverified metadata on CoinGecko with `gt_score < 50` |

**Cron Alert Triggers (every 5 minutes):** Liquidity drop `> 40%` vs last snapshot, 1h price drop `> 25%`, top-10 holder dump `> 5%`, or risk score crossing user sensitivity threshold.

---

## How Solana Mobile is Used

- **Official Scaffold:** Created with `npx solana-mobile@latest create app --template expo-kit-wallet` (`@solana/kit` + `@wallet-ui/react-native-kit` + `react-native-quick-crypto`). Native Android APK (no PWA or WebView wrapper).
- **Mobile Wallet Adapter (MWA):**
  - Connects seamlessly to **Fake Wallet**, **Phantom**, and **Solana Seeker Seed Vault**.
  - **Mainnet Live Exit:** Signs and submits Jupiter Swap v1 versioned transactions (`signAndSendTransaction`) to exit risky SPL tokens directly into USDC.
  - **Dry-Run Exit (MWA Sign):** When testing on Devnet, Fake Wallet, or Demo Watchlist tokens with 0 real balance, automatically enables clearly labeled **Dry-Run Exit (MWA Sign)** executing real MWA `signMessages` exit authorization (plus optional Devnet Memo `sendTransactions`) without crashing on Mainnet swap errors.
- **Seeker Native Integration:**
  - `.skr` primary domain display via `@solana-mobile/skr-domain`.
  - Mainnet `SKR` token balance display.
  - Server-side Sign-In-With-Solana (SIWS) + Token-2022 **Seeker Genesis Token (SGT)** verification via `@solana-mobile/skr-genesis-token` unlocking the **Seeker Pro** badge.
  - **Native Android Home-Screen Widget (`ExitAlarmWidgetProvider`):** 4x2 live shield widget displaying watched portfolio USD value, top threat symbol, 0–100 risk score, and `"Data by CoinGecko API"` attribution directly on Android home screens.
  - **Native Kotlin Android `WorkManager` Background Monitor (`ExitAlarmBackgroundWorker`):** Runs natively even when Exit Alarm is completely closed or swiped away — polls our live Cloudflare Worker for rug alarms, updates the 4x2 home widget silently, and fires cold-start high-priority heads-up notifications that deep-link straight to **Exit to USDC** (verifiable in 10 seconds via **"Test Background Wakeup (10s, Works Closed)"** on the Alerts tab).
  - **Live Solana Threat Radar (`/radar`):** Paste any SPL mint for an instant rug scan, or browse live newly created high-risk pools and trending Solana pools powered by CoinGecko Pro.

---

## Judge Testing Guide (No Mainnet Funds Required)

1. Install the standalone Release APK and Fake Wallet on Android:
   ```bash
   npx solana-mobile@latest device install fakewallet
   npx solana-mobile@latest device install ./app-release.apk
   ```
2. Open **Exit Alarm** and tap **Connect Mobile Wallet (MWA)** -> authorize with Fake Wallet (or Phantom).
3. Because Fake Wallet holds 0 SPL tokens, tap **"Load Demo Watchlist"** -> loads real Solana mints (`BONK`, `WIF`, `JUP`, `POPCAT` + 2 dynamically discovered live high-risk pools) with **100% live CoinGecko Pro data**.
4. Tap any token to inspect the **0–100 Risk Breakdown**, **24h OHLCV chart**, security telemetry, and recent DEX trades.
5. Open **Alerts** and tap **"Test Background Wakeup (10s, Works Closed)"** (or **"Simulate Rug Alert"**) -> close/swipe away the app -> 10 seconds later native Android `WorkManager` wakes up, fetches the live Cloudflare Worker alert, and fires a real heads-up notification -> tap it to cold-start directly into **Exit to USDC**.
6. Review the live position-sized **Jupiter Swap v1** USDC quote -> tap **"Dry-Run Exit (MWA Sign)"** -> approves a real cryptographic MWA signature in Fake Wallet and displays the signed proof (or switch cluster to Mainnet with real balance to execute a live Jupiter swap).

---

## Local Development

```bash
# 1. Backend (Cloudflare Worker)
cd backend
cp .env.example .dev.vars   # Optional: add COINGECKO_API_KEY (keyless GeckoTerminal fallback works if empty)
npm install
npm test
npm run dev

# 2. Mobile App (Expo Android)
cd app
cp .env.example .env        # Defaults to live Worker URL: https://exit-alarm-api.exit-alarm-eymen.workers.dev
npm install
npx expo prebuild -p android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

---

## Real Device Screenshots (Xiaomi 13 Ultra — Android 15 / HyperOS)

| Watchlist & Critical Risk Gauge | 24h OHLCV & Risk Report | Real Android Rug Notification |
| :---: | :---: | :---: |
| <img src="./screenshots/01-watchlist.png" width="250" alt="Watchlist & Critical Risk Gauge" /> | <img src="./screenshots/02-token-ohlcv.png" width="250" alt="Token Detail & 24h OHLCV" /> | <img src="./screenshots/03-rug-alerts.png" width="250" alt="Android Rug Alarm Notification" /> |

| MWA Signed Dry-Run Exit | Live Threat Radar (`/radar`) | Seeker Pro & MWA Diagnostics |
| :---: | :---: | :---: |
| <img src="./screenshots/04-exit-mwa-signed.png" width="250" alt="MWA Signed Exit Proof" /> | <img src="./screenshots/05-threat-radar.png" width="250" alt="Live Solana Threat Radar" /> | <img src="./screenshots/06-tools-diagnostics.png" width="250" alt="Seeker Pro & MWA Diagnostics" /> |

- **Standalone Release APK (`v0.2.0`):** [Download `app-release.apk`](https://github.com/hzsherlock/exit-alarm/releases/download/v0.2.0/app-release.apk) (**46.31 MB**, `arm64-v8a`, SHA-256 `4BB9922A38AE50EFC22F6D21558307BE7E267E5D8E1A7805332A1D58F078A252`) — [GitHub Release v0.2.0](https://github.com/hzsherlock/exit-alarm/releases/tag/v0.2.0).
- **Demo Video (2m 08s):** [Watch on YouTube](https://youtu.be/NZhYBDKf6tI) (live Xiaomi 13 Ultra capture with English narration & captions; see [DEMO_SCRIPT.md](./DEMO_SCRIPT.md)).
