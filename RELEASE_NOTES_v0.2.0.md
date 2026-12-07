# Exit Alarm v0.2.0 — Native Kotlin Background WorkManager & Live Quote Upgrade

**Long Tail Hackathon — Solana Seeker Mobile Track (CoinGecko API)**

`v0.2.0` upgrades Exit Alarm with a **100% native Kotlin Android `WorkManager` background rug-alarm engine** that wakes up even when the app is completely closed or locked, polls our live Cloudflare Worker for rug alerts, refreshes the **4×2 Android Home-Screen Widget** in the background, and fires cold-start high-priority heads-up notifications that deep-link straight into **Exit to USDC**.

---

## Download & Integrity
- **APK File:** `app-release.apk` (Android `arm64-v8a`, standalone Hermes + R8 release build, **46.31 MB**, `versionCode: 2`)
- **SHA-256:** `4BB9922A38AE50EFC22F6D21558307BE7E267E5D8E1A7805332A1D58F078A252`
- **Secret-Leak Audit:** **0 / 1,277** APK ZIP entries (Hermes bundle + DEX + native libs)
- **Demo Video (2m 08s, Xiaomi 13 Ultra):** https://youtu.be/NZhYBDKf6tI
- **Live Production API (Cloudflare Worker):** https://exit-alarm-api.exit-alarm-eymen.workers.dev

---

## What's New in v0.2.0
1. **Native Kotlin Android `WorkManager` Background Rug Monitor (`ExitAlarmBackgroundWorker.kt`):**
   - Runs natively via Android OS `WorkManager` (`PeriodicWorkRequest` + `OneTimeWorkRequest`) even when the app is closed or swiped away — zero Firebase/Expo credentials required, 100% reproducible from source.
   - Polls live Cloudflare Worker `/alerts` -> fires native `IMPORTANCE_HIGH` / `CATEGORY_ALARM` heads-up notifications (`Data by CoinGecko API`) -> tapping cold-starts directly into `exit-alarm://exit/<mint>`.
   - Silently refreshes the **4×2 Native Kotlin Home-Screen Widget** (`ExitAlarmWidgetProvider`) in the background.
   - Includes a **"Test Background Wakeup (10s, Works Closed)"** button on the Alerts screen backed by live `POST /alerts/trigger-test`.
2. **Realistic Position-Sized Live Jupiter Swap v1 Quotes:**
   - Fixed Demo Watchlist Exit quote sizing so `Exit to USDC` quotes realistic live token amounts (e.g. `12.5M BONK -> ~24.55 USDC` live via Jupiter Swap v1) instead of tiny 100-unit micro-amounts.
3. **Production Cloudflare Worker Resilience Hardening:**
   - Added `safeKvPut` + in-memory fallback (`MEM_ALERTS` / `MEM_DEVICES`) so Cloudflare KV free-tier daily write quotas can never trigger HTTP 1101 errors during judge testing.
   - Added `POST /alerts/trigger-test` + `13/13` passing backend Vitest suite.

---

## Quick Judge Test Flow (No Mainnet Funds Required)
```bash
npx solana-mobile@latest device install fakewallet
npx solana-mobile@latest device install ./app-release.apk
```
1. Open **Exit Alarm** -> tap **Connect Mobile Wallet (MWA)** -> approve in Fake Wallet (or Phantom).
2. Tap **Load Demo Watchlist** -> fetches real Solana mints (`BONK`, `WIF`, `JUP`, `POPCAT` + 2 live fresh high-risk pools) with **100% live CoinGecko Pro data**.
3. Open **Alerts** -> tap **Test Background Wakeup (10s, Works Closed)** -> immediately close/swipe away the app -> 10 seconds later Android OS wakes `ExitAlarmBackgroundWorker`, fetches the live Cloudflare Worker alert, fires a real heads-up **"RUG ALARM"** notification, and tapping it cold-starts straight into **Exit to USDC**.
4. Review the live **Jupiter Swap v1** USDC quote -> tap **Dry-Run Exit (MWA Sign)** -> approve real cryptographic Ed25519 signing in Fake Wallet (or switch to Mainnet with real balance to execute live `signAndSendTransaction`).

---

*Market & onchain security telemetry: [Data by CoinGecko API](https://www.coingecko.com/en/api).*
