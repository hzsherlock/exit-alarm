# Exit Alarm — Build Progress

## Milestones
- [x] **M0** Toolchain: JDK 17 (`C:\dev\jdk17`), Android SDK (`C:\dev\android-sdk`), platforms/android-35, build-tools/35.0.0, licenses accepted.
- [ ] **M1** Scaffold Expo app from official `solana-mobile` template & verify Android APK build.
- [ ] **M2** Cloudflare Worker (`backend/`): CoinGecko / GeckoTerminal proxy, risk engine, `/portfolio`, `/token/:mint`, `/register`, `/quote`, cron monitor + local `wrangler dev` & unit tests.
- [ ] **M3** App UI: Portfolio, Token Detail, Risk Breakdown, CoinGecko attribution, Judge Mode (`Load Demo Watchlist`, `Simulate Rug Alert`).
- [ ] **M4** Alerts: Alert rules UI, local notification trigger, `/register` + cron backend (remote Expo push requires Expo/FCM setup — see NEEDS USER).
- [ ] **M5** Exit Flow: Jupiter swap quote + MWA signing, plus clearly labeled `Dry-Run Exit (MWA Sign)` mode for Devnet / Fake Wallet / 0 balance.
- [ ] **M6** Bonus: Seeker Genesis Token (SGT) check, SKR balance, `.skr` domain resolution, and final verified APK build.
- [ ] **M7** Release APK, README, screenshots, GitHub release, demo video.

## NEEDS USER
- **Phone / Device Testing (M1 / M3 / M5):** Xiaomi 13 Ultra was not connected overnight. Morning steps:
  1. Connect Xiaomi 13 Ultra via USB (USB debugging enabled).
  2. Install Fake Wallet (`npx.cmd solana-mobile@latest device install fakewallet`) and/or Phantom.
  3. Install built APK (`app/android/app/build/outputs/apk/debug/app-debug.apk` or release APK) and test MWA Connect + `Load Demo Watchlist` + `Simulate Rug Alert` + `Dry-Run Exit (MWA Sign)`.
- **CoinGecko Pro API Key (M2):** If `backend/.dev.vars` does not yet have a live `COINGECKO_API_KEY`, paste it there (or run `wrangler secret put COINGECKO_API_KEY` for prod). Until then, Worker automatically uses the keyless GeckoTerminal API (`https://api.geckoterminal.com/api/v2`).
- **Cloudflare Worker Production Deploy (M2 / M4):** Run `npx.cmd wrangler login`, create D1/KV binding if needed, set secrets (`COINGECKO_API_KEY`, `SOLANA_RPC_URL`), and deploy (`npx.cmd wrangler deploy`). Update `EXPO_PUBLIC_API_BASE_URL` in `app/.env` to the deployed Worker URL before final Release APK build.
- **Expo Push & FCM (M4):** Remote push notifications require an Expo account (`eas init`) + Firebase Cloud Messaging (`google-services.json`) credentials. Local notifications (`Simulate Rug Alert` + in-app polling alerts) work out of the box without FCM.
- **GitHub Public Repo & Release (M7):** Create public GitHub repo, push commits, attach signed release APK, add 2-4 phone screenshots and <=3 min demo video.

## Log
- **2026-12-06 00:53**: Initialized git repo, `.gitignore` (protecting `backend/.dev.vars`), and `PROGRESS.md`. Starting M1.
