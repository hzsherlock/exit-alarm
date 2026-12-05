# Exit Alarm — Build Progress

## Milestones
- [x] **M0** Toolchain: JDK 17 (`C:\dev\jdk17`), Android SDK (`C:\dev\android-sdk`), platforms/android-35, build-tools/35.0.0, licenses accepted.
- [x] **M1** Scaffold Expo app from official `solana-mobile` template & verify Android APK build. (`app-debug.apk` built cleanly: 104.1 MB, arm64-v8a; fixed Windows 260-char CMake path limit via `-DCMAKE_OBJECT_PATH_MAX=240` + `buildStagingDirectory` in `app/android/app/build.gradle`.)
- [x] **M2** Cloudflare Worker (`backend/`): CoinGecko Pro / keyless GeckoTerminal proxy, 0-100 risk engine, `/health`, `/portfolio`, `/portfolio/analyze`, `/token/:mint`, `/register`, `/alerts`, `/quote`, `/seeker/nonce`, `/seeker/verify`, `/seeker/profile`, 1-min cron monitor. Verified `tsc --noEmit`, 6/6 Vitest unit tests, and live `wrangler dev` endpoints.
- [x] **M3** App UI: Portfolio watchlist, Token Detail risk breakdown + 24h SVG OHLCV chart + security & trades telemetry, CoinGecko attribution on every screen, Judge Mode (`Load Demo Watchlist` with live CoinGecko data + fresh high-risk pool, `Simulate Rug Alert` local Android notification). Verified `tsc --noEmit` & `expo lint` (0 errors).
- [x] **M4** Alerts: Master shield toggle, global sensitivity presets, per-token mute toggles, local Android notification trigger (tap opens `/exit/[mint]`), `/register` + 1-min cron backend (remote Expo push requires Expo/FCM setup — see NEEDS USER).
- [x] **M5** Exit Flow: Live Jupiter Swap v1 quote -> Mainnet MWA `signAndSendTransaction` path + clearly labeled `Dry-Run Exit (MWA Sign)` mode for Devnet / Fake Wallet / 0 balance (real MWA `signMessages` exit authorization + optional Devnet Memo TX).
- [x] **M6** Bonus: Seeker Genesis Token SIWS verification (`SeekerVerifyCard`), `.skr` primary domain display, and final verified standalone Hermes + R8 release APK (`app-release.apk`, 45.1 MB, arm64-v8a).
- [ ] **M7** Release APK, README, screenshots, GitHub release, demo video.

## NEEDS USER
- **Phone / Device Testing (M1 / M3 / M5):** Xiaomi 13 Ultra was not connected overnight. Morning steps:
  1. Connect Xiaomi 13 Ultra via USB (USB debugging enabled).
  2. Install Fake Wallet (`npx.cmd solana-mobile@latest device install fakewallet`) and/or Phantom.
  3. Install built APK (`app/android/app/build/outputs/apk/debug/app-debug.apk` or release APK) and test MWA Connect + `Load Demo Watchlist` + `Simulate Rug Alert` + `Dry-Run Exit (MWA Sign)`.
- **CoinGecko Pro API Key (M2):** If `backend/.dev.vars` does not yet have a live `COINGECKO_API_KEY`, paste it there (or run `wrangler secret put COINGECKO_API_KEY` for prod). Until then, Worker automatically uses the keyless GeckoTerminal API (`https://api.geckoterminal.com/api/v2`).
- **Cloudflare Worker Production Deploy (M2 / M4):** Run `npx.cmd wrangler login`, create a KV namespace (`npx.cmd wrangler kv namespace create ALARM_KV`) and paste its ID into `backend/wrangler.jsonc`, set secrets (`COINGECKO_API_KEY` and optionally a free Helius/QuickNode `SOLANA_RPC_URL` since `api.mainnet-beta.solana.com` blocks Cloudflare Worker IPs — note the app also uses `POST /portfolio/analyze` via device RPC as a seamless workaround), and deploy (`npx.cmd wrangler deploy`). Update `EXPO_PUBLIC_API_BASE_URL` in `app/.env` to the deployed Worker URL before final Release APK build.
- **Expo Push & FCM (M4):** Remote push notifications require an Expo account (`eas init`) + Firebase Cloud Messaging (`google-services.json`) credentials. Local notifications (`Simulate Rug Alert` + in-app polling alerts) work out of the box without FCM.
- **GitHub Public Repo & Release (M7):** Create public GitHub repo, push commits, attach signed release APK, add 2-4 phone screenshots and <=3 min demo video.

## Log
- **2026-12-06 00:53**: Initialized git repo, `.gitignore` (protecting `backend/.dev.vars`), and `PROGRESS.md`. Starting M1.
- **2026-12-06 01:10**: Completed M2 Cloudflare Worker (`backend/`): live CoinGecko Pro + keyless GeckoTerminal fallback, 0-100 risk engine, `/portfolio`, `/portfolio/analyze`, `/token/:mint`, `/register`, `/alerts`, `/quote`, `/seeker/*`, 1-min cron. `tsc --noEmit`, 6/6 Vitest unit tests, and live `wrangler dev` endpoints all passed.
- **2026-12-06 01:18**: Completed M3 (Portfolio, Token Detail, OHLCV chart, CoinGecko attribution, Judge Mode), M4 (Alerts UI + local Android notification tap -> Exit screen), M5 (Jupiter Swap + Dry-Run Exit MWA Sign), and M6 (Seeker SIWS + SGT + `.skr` domain + Settings Worker URL tester). `app` passed `tsc --noEmit` and `expo lint` with 0 errors. Awaiting M1/final Gradle APK build.
- **2026-12-06 02:24**: Completed M1 Android APK build (`app/android/app/build/outputs/apk/debug/app-debug.apk`, 104.1 MB, `BUILD SUCCESSFUL`). Resolved Windows Ninja 260-char path error on `RNGestureHandlerDetectorShadowNode.cpp.o` via `-DCMAKE_OBJECT_PATH_MAX=240` + short CMake staging dir `C:\dev\exit-alarm\x`. Now building standalone Hermes release APK (`assembleRelease`).
- **2026-12-06 02:50**: Completed M6 final standalone Release APK build (`app/android/app/build/outputs/apk/release/app-release.apk`, 45.1 MB, Hermes JS bundle + R8 minification, `BUILD SUCCESSFUL`, 1065 tasks). Verified zero secrets tracked in git (`backend/.dev.vars` ignored). Ready for morning Xiaomi 13 Ultra QA + Cloudflare deploy.
