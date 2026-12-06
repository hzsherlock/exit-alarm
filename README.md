# Exit Alarm — Wallet-Aware Rug Alarm for Solana Mobile

**Long Tail Hackathon — Seeker Mobile Track (CoinGecko API)**

Connect your Solana wallet once via Mobile Wallet Adapter (MWA) -> Exit Alarm auto-watches every SPL & Token-2022 token you hold -> computes an explainable **0–100 rug-pull risk score** from live CoinGecko onchain telemetry -> runs a 1-minute Cloudflare Worker cron to detect liquidity pulls, whale dumps, and price crashes -> triggers a high-priority notification -> tap -> one-tap exit to USDC via Jupiter signed with MWA.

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
└── backend/   Cloudflare Worker (TypeScript + Hono + KV + 1-min Cron Trigger)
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
| `/networks/solana/new_pools?page=1` | Dynamically discovers a real, brand-new low-liquidity Solana pool for the Judge Demo Watchlist |

**Attribution:** Every screen showing CoinGecko data (`Watchlist`, `Risk Report`, `Threat Radar`, `Alerts`, `Exit to USDC`), every notification body, and the Android home-screen widget display **"[Data by CoinGecko API](https://www.coingecko.com/en/api)"** in accordance with the [CoinGecko Brand Attribution Guide](https://brand.coingecko.com/resources/attribution-guide).

---

## Risk Score Heuristic (0–100, Explainable)

| Signal | Points | Plain-Language Explanation |
| :--- | :---: | :--- |
| Mint authority not renounced | `+20` | Deployer can still mint unlimited supply |
| Freeze authority active | `+15` | Authority can freeze accounts and block exits |
| Top-10 holder share `> 50%` / `> 80%` | `+15` / `+25` | Concentrated whale ownership increases dump risk |
| DEX liquidity `< $10,000` | `+15` | Thin pools suffer severe slippage and rapid rug pulls |
| Pool age `< 24h` | `+10` | Newly created pools have highest rug-pull frequency |
| 1h sell/buy ratio `> 2.0x` | `+10` | Heavy net sell pressure indicates accelerating exits |
| 1h price drawdown `< -30%` | `+15` | Active sharp selloff or liquidity drain |
| Honeypot flag detected | `+25` | Onchain telemetry flagged honeypot behavior |

**Cron Alert Triggers (every 1 minute):** Liquidity drop `> 40%` vs last snapshot, 1h price drop `> 25%`, top-10 holder dump `> 5%`, or risk score crossing user sensitivity threshold.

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
  - **Live Solana Threat Radar (`/radar`):** Paste any SPL mint for an instant rug scan, or browse live newly created high-risk pools and trending Solana pools powered by CoinGecko Pro.

---

## Judge Testing Guide (No Mainnet Funds Required)

1. Install the standalone Release APK and Fake Wallet on Android:
   ```bash
   npx solana-mobile@latest device install fakewallet
   npx solana-mobile@latest device install ./app-release.apk
   ```
2. Open **Exit Alarm** and tap **Connect Mobile Wallet (MWA)** -> authorize with Fake Wallet (or Phantom).
3. Because Fake Wallet holds 0 SPL tokens, tap **"Load Demo Watchlist"** -> loads real Solana mints (`BONK`, `WIF`, `JUP`, `POPCAT` + 1 dynamically discovered live fresh pool) with **100% live CoinGecko Pro data**.
4. Tap any token to inspect the **0–100 Risk Breakdown**, **24h OHLCV chart**, security telemetry, and recent DEX trades.
5. Tap **"Simulate Rug Alert"** -> fires a real Android high-priority notification -> tap the notification to jump directly to **Exit to USDC**.
6. Tap **"Dry-Run Exit (MWA Sign)"** -> approves a real cryptographic MWA signature in Fake Wallet and displays the signed proof (or switch cluster to Mainnet with real balance to execute a live Jupiter swap).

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

## Submission Media (Pending Device Capture)
- **Standalone Release APK:** _Attach `app-release.apk` (45.1 MB, arm64-v8a) on GitHub Releases._
- **Screenshots (2–4):** _Capture on Xiaomi 13 Ultra: Watchlist, Token Detail + OHLCV, Android Rug Notification, Exit Flow MWA Sign._
- **Demo Video (<= 3 min):** _See [DEMO_SCRIPT.md](./DEMO_SCRIPT.md) for the 2m 30s recording script._
