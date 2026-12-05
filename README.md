# Exit Alarm — Wallet-Aware Rug Alarm for Solana Mobile

**Long Tail Hackathon — Seeker Mobile Track (CoinGecko API)**

Connect your Solana wallet once via Mobile Wallet Adapter (MWA) -> Exit Alarm auto-watches every SPL & Token-2022 holding -> computes a transparent 0–100 rug-pull risk score from live CoinGecko onchain telemetry -> fires a high-priority alarm on liquidity pulls, whale dumps, or price crashes -> tap notification -> one-tap exit to USDC via Jupiter signed with MWA.

---

## Architecture

```text
exit-alarm/
├── app/       Native Expo (React Native + @solana/kit + MWA + HeroUI Native)
│              • Watchlist / Portfolio + Judge Mode (Load Demo Watchlist, Simulate Rug Alert)
│              • Token Risk Detail (0–100 breakdown, 24h OHLCV chart, security & trades)
│              • Alerts (global sensitivity, per-token mute toggles, local notifications, Worker sync)
│              • Exit Flow (Jupiter Swap -> USDC via MWA + Dry-Run Exit MWA Sign for Devnet/Fake Wallet)
│              • Seeker Pro (SIWS + Server-side SGT verification + .skr domain display)
└── backend/   Cloudflare Worker (TypeScript + Hono + KV + 1-min Cron Trigger)
               • CoinGecko Pro Onchain proxy (with automatic keyless GeckoTerminal fallback)
               • 0–100 explainable risk scoring engine + snapshot diff alert triggers
               • Jupiter Swap v1 quote & unsigned tx assembly (/quote)
               • Seeker Genesis Token SIWS nonce & verification (/seeker/nonce, /seeker/verify)
```

> **Security invariant:** No CoinGecko API key ever exists in the mobile app or repository. The app communicates solely with our Cloudflare Worker, where `COINGECKO_API_KEY` lives as a local `.dev.vars` entry (gitignored) or a Cloudflare Worker secret.

---

## How CoinGecko API is Used

All market prices, liquidity reserves, security telemetry, holder concentration, OHLCV charts, and recent DEX trades come **live** from CoinGecko Onchain API (`https://pro-api.coingecko.com/api/v3/onchain/...` via `x-cg-pro-api-key`), with an automatic keyless fallback to GeckoTerminal (`https://api.geckoterminal.com/api/v2/...`) when no key is configured:

- **Batch token pricing & top pools** (`/networks/solana/tokens/multi/{addresses}?include=top_pools`): powers Portfolio valuation, 1h/24h price change, liquidity reserve checks, pool creation age, and 1h buy/sell transaction ratios.
- **Onchain security & holder distribution** (`/networks/solana/tokens/{mint}/info`): supplies `mint_authority`, `freeze_authority`, `top_10` holder share, `gt_score`, `is_honeypot`, and developer holdings for the 0–100 risk score.
- **24h OHLCV mini-chart** (`/networks/solana/pools/{pool}/ohlcv/hour`): renders the Token Detail SVG price chart.
- **Recent DEX trades** (`/networks/solana/pools/{pool}/trades`): surfaces live buy/sell flow on Token Detail.
- **Live fresh high-risk pool discovery** (`/networks/solana/new_pools`): dynamically injects a real, brand-new Solana pool into the Judge Demo Watchlist so risk alerts can be demonstrated with 100% live data.

Every screen displaying market or risk data and every notification body carries **"Data by CoinGecko API"** attribution.

---

## How Solana Mobile is Used

- **Official Scaffold:** Created with `npx solana-mobile@latest create --template expo-kit-wallet` (`@solana/kit` + `@wallet-ui/react-native-kit` + `react-native-quick-crypto` polyfill).
- **Mobile Wallet Adapter (MWA):**
  - One-tap wallet connection (Fake Wallet, Phantom, Seed Vault / Seeker wallet).
  - Real Mainnet Jupiter exit swaps signed and broadcast via `signAndSendTransaction`.
  - **Dry-Run Exit (MWA Sign):** On Devnet, Fake Wallet, or 0-balance Demo Watchlist tokens, the Exit Flow executes a real cryptographic MWA `signMessages` exit authorization (plus optional Devnet Memo `sendTransactions`) so judges can verify MWA end-to-end without risking Mainnet funds.
- **Seeker Native Features:**
  - `.skr` primary domain display (`@solana-mobile/skr-domain`).
  - Server-verified Sign-In-With-Solana (SIWS) + Seeker Genesis Token (SGT) ownership check (`@solana-mobile/skr-genesis-token` + `@solana/wallet-standard-util`) unlocking the **Seeker Pro** badge.

---

## Judge / Empty Wallet Testing Flow

1. Install the Android APK and Fake Wallet (`npx solana-mobile@latest device install fakewallet`) or Phantom.
2. Connect wallet via MWA. If the wallet holds 0 SPL tokens, tap **"Load Demo Watchlist"** to fetch real Solana mints (BONK, WIF, JUP, POPCAT + 1 live fresh high-risk pool) with **live CoinGecko data**.
3. Tap **"Simulate Rug Alert"** -> fires a real Android notification -> tap the notification to jump straight to the Exit screen.
4. Tap **"Dry-Run Exit (MWA Sign)"** to sign a real MWA exit authorization with Fake Wallet (or switch to Mainnet with real token balance for a live Jupiter -> USDC swap).

---

## Local Setup

### 1. Backend (Cloudflare Worker)
```bash
cd backend
cp .env.example .dev.vars
# Optionally paste COINGECKO_API_KEY in backend/.dev.vars (keyless GeckoTerminal fallback works if left empty)
npm install
npm test
npm run dev
```

### 2. Mobile App (Expo Android)
```bash
cd app
cp .env.example .env
# Set EXPO_PUBLIC_API_BASE_URL to your deployed Worker URL (or http://127.0.0.1:8787 with `adb reverse tcp:8787 tcp:8787`)
npm install
npx expo prebuild -p android
cd android && ./gradlew assembleDebug
```

---

## Release & Media (Pending Device Verification)
- **APK Download:** _To be attached via GitHub Release after phone QA._
- **Screenshots (2–4):** _To be captured on physical Android device._
- **Demo Video (<= 3 min):** _To be recorded after physical device QA._
