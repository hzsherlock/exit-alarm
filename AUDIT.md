# Exit Alarm — Technical Hackathon Audit Report

**Audit Date:** 2026-12-06  
**Auditor Role:** Solana Mobile "Long Tail: Seeker Mobile Apps (CoinGecko API)" Technical Reviewer  
**Target Artifact:** `app/android/app/build/outputs/apk/release/app-release.apk` (**46.23 MB**, `arm64-v8a`)  
**SHA-256:** `099308176DE52F87A58CF322963D2CFB2D35D64F2C43AA07593EF3EB0AE422AD`  
**Live Production API:** https://exit-alarm-api.exit-alarm-eymen.workers.dev

---

## Executive Verdict

| # | Audit Pillar | Status | Critical Findings |
| :-: | :--- | :---: | :--- |
| **1** | **APK & Git Secret-Leak Scan (Disqualification Rule)** | **PASS** | **0 leaks** across all **1,270/1,270** in-memory APK ZIP entries (incl. 6.13 MB Hermes bundle & DEX) and **0 real keys** in `git log -p --all`. |
| **2** | **Live Cloudflare Worker Stress & Real Token Test** | **PASS (Hardened)** | Live CoinGecko Pro verified on WSOL, BONK, WIF, and live pump.fun low-liquidity memecoin (`wApe`, `$579` liq). **10/10** burst HTTP 200. Caught & fixed missing 8s upstream timeout + 429 retry/stale-KV fallback. |
| **3** | **CoinGecko Attribution, Widget & README Compliance** | **PASS (Fixed)** | `"Data by CoinGecko API"` present on all 5 screens, notifications, and Android home-screen widget. Caught & fixed hardcoded `source="coingecko-pro"` on Exit screen; added brand link to `README.md`. |
| **4** | **Local Android AVD / Emulator Runtime Check** | **SKIPPED (No AVD)** | `emulator.exe` not installed on host (per rule: did not install). Performed static `aapt2` manifest, DEX R8-symbol, and `.so` binary verification instead; runtime QA remains for Xiaomi 13 Ultra in the evening. |
| **5** | **Demo Script & GitHub Release v0.1.0 Readiness** | **PASS** | Second-by-second `DEMO_SCRIPT.md` (`0:00–2:35`, strictly `< 3:00`) and ready-to-paste `RELEASE_NOTES_v0.1.0.md` completed with verified APK SHA-256. |

---

## 1. Forensic APK & Git History Leak Scan (Disqualification Gate)

### 1A. In-Memory 100% APK ZIP Entry Scan
Instead of relying on Windows NTFS extraction (where AAPT2 obfuscated filenames like `res/2f.xml` and `res/2F.xml` collide), every entry of `app-release.apk` was streamed in memory using `.NET ZipArchive` (`1,270` total entries, including `assets/index.android.bundle`, `classes*.dex`, `AndroidManifest.xml`, and native `.so` files):

| Scan Pattern | Matching APK Entries | Verdict |
| :--- | :---: | :---: |
| Exact live `COINGECKO_API_KEY` from `backend/.dev.vars` | **0 / 1,270** | PASS |
| `x-cg-pro-api-key` | **0 / 1,270** | PASS |
| `x-cg-demo-api-key` | **0 / 1,270** | PASS |
| `COINGECKO_API_KEY` | **0 / 1,270** | PASS |
| `CLOUDFLARE_API_TOKEN` | **0 / 1,270** | PASS |
| `pro-api.coingecko.com` | **0 / 1,270** | PASS |
| `dev.vars` | **0 / 1,270** | PASS |
| `127.0.0.1:8787` (stale local dev URL) | **0 / 1,270** | PASS |
| `exit-alarm-api.exit-alarm-eymen.workers.dev` (expected prod URL) | **Present in `index.android.bundle`** | PASS |
| `Data by CoinGecko API` (expected attribution) | **Present in `index.android.bundle`** | PASS |

### 1B. Full Git History (`git log -p --all`)
- Exact live `COINGECKO_API_KEY` anywhere in git history: **`False`**
- Tracked secret files (`.dev.vars`, `.env`, `.keystore`, `.jks`): **`0`**
- `CG-` matches in history: only dummy test literal `'CG-test-key'` in `backend/test/risk.test.ts` (unit test verifying Pro header switch).

---

## 2. Live Cloudflare Worker Stress & Real-Data Verification

Tested directly against live production edge (`https://exit-alarm-api.exit-alarm-eymen.workers.dev`):

| Endpoint / Test Case | HTTP | Latency | Live Telemetry Verified |
| :--- | :---: | :---: | :--- |
| `GET /health` | `200` | `1749 ms` (cold) | `status: "ok"`, `dataSource: "coingecko-pro"`, `attribution: "Data by CoinGecko API"` |
| `GET /radar` | `200` | `667 ms` | `newPools: 8`, `trendingPools: 8`, live Pump.fun & Raydium pools |
| `GET /token/So1111...112` (WSOL) | `200` | `1370 ms` | `price=$58.83`, `liq=$1.86B`, `mintAuth=no`, `top10=59.54%`, `ohlcv=7`, `trades=12`, `risk=25 [MEDIUM]` |
| `GET /token/DezXAZ...263` (BONK) | `200` | `1615 ms` | `price=$0.00000174`, `liq=$173.6K`, `mintAuth=no`, `top10=40.78%`, `ohlcv=24`, `trades=12`, `risk=0 [LOW]` |
| `GET /token/EKpQGS...cjm` (WIF) | `200` | `3476 ms` | `price=$0.1203`, `liq=$3.37M`, `mintAuth=no`, `top10=45.07%`, `ohlcv=24`, `trades=12`, `risk=0 [LOW]` |
| `GET /token/9Nn7ix...pump` (live low-liq `wApe`) | `200` | `1073 ms` | `price=$7.37e-7`, `liq=$579`, `ohlcv=1`, `trades=12`, `risk=40 [MEDIUM]` (no mock/hardcoded data) |
| `GET /portfolio?demo=true` | `200` | `1191 ms` | `source=coingecko-pro`, `tokens=5` (BONK, WIF, JUP, POPCAT + live fresh pool), `totalUsd=$192.80` |
| `GET /token/INVALID_MINT` | `400` | `<150 ms` | Clean JSON validation error |
| `GET /portfolio?owner=INVALID` | `400` | `<150 ms` | Clean JSON validation error |
| `POST /quote` (`inputMint: "BAD", amount: "0"`) | `400` | `<150 ms` | Clean JSON validation error |
| `GET /does-not-exist` | `404` | `<150 ms` | Clean JSON 404 with attribution |
| **10x Rapid Burst** (`/radar` + `/portfolio?demo=true`) | **10/10 `200`** | KV cached | Zero 429s or 5xx errors under rapid load |

### Defects Found & Fixed in Audit 2
1. **[FIXED — MEDIUM] Missing Upstream Timeouts & 429 Backoff/Stale-Cache Fallback:**
   - *Before:* `backend/src/coingecko.ts` and `backend/src/solana.ts` called `fetch()` with no `AbortSignal.timeout` and immediately threw on `HTTP 429`.
   - *Fix:* Added `AbortSignal.timeout(8000)` to all CoinGecko/GeckoTerminal, Solana RPC, and Jupiter calls; added single backoff retry (`retry-after` capped at `1200 ms`) for `429`/`503`/`504`; added 1-hour `stale:*` KV fallback so transient upstream rate limits degrade cleanly without breaking the app; propagated `HTTP 429` status when no stale cache exists. Verified with 2 new Vitest tests (`12/12` backend tests passing) and redeployed live to Cloudflare (`etag: f67f29cf...`).
2. **[FIXED — LOW] Missing Mobile Client Fetch Timeout:**
   - *Before:* `app/src/features/alarm/api-client.ts` had no `AbortController` timeout.
   - *Fix:* Added a 15-second `AbortController` timeout with clean user-facing error messaging.

---

## 3. CoinGecko Attribution, Widget & README Audit

### 3A. Attribution Coverage Check
| Surface | File | Attribution Verified |
| :--- | :--- | :---: |
| Watchlist / Portfolio Screen | `app/src/features/alarm/portfolio-screen.tsx` | **PASS** (`<CoinGeckoAttribution />`) |
| Token Risk Detail Screen | `app/src/features/alarm/token-detail-screen.tsx` | **PASS** (`<CoinGeckoAttribution />`) |
| Live Threat Radar Screen | `app/src/features/alarm/radar-screen.tsx` | **PASS** (`<CoinGeckoAttribution />`) |
| Alerts Screen | `app/src/features/alarm/alerts-screen.tsx` | **PASS** (`<CoinGeckoAttribution />`) |
| Exit to USDC Screen | `app/src/features/alarm/exit-screen.tsx` | **PASS (Fixed)** |
| Local & Cron Notifications | `app/src/features/alarm/notifications.ts`, `backend/src/risk.ts` | **PASS** (`(Data by CoinGecko API)` in body) |
| Android Home-Screen Widget | `app/plugins/widget-native/exit_alarm_widget.xml` | **PASS** (`Data by CoinGecko API` footer) |

### Defect Found & Fixed in Audit 3
3. **[FIXED — MEDIUM] Hardcoded `"coingecko-pro"` Source Label on Exit Screen:**
   - *Before:* `exit-screen.tsx` passed `<CoinGeckoAttribution source="coingecko-pro" />` unconditionally, which would mislabel keyless GeckoTerminal fallback setups.
   - *Fix:* Updated to neutral `<CoinGeckoAttribution />` (displays `"Data by CoinGecko API"` + `"Onchain Live"` accurately in both Pro and Keyless modes), and added the official CoinGecko API brand link (`https://www.coingecko.com/en/api`) to `README.md`.

### 3B. Mandatory README & Repo Requirements
- Root `.env.example`, `backend/.env.example`, `app/.env.example`: **ALL PRESENT**
- `README.md` sections (`How CoinGecko API is Used`, `How Solana Mobile is Used`, `.env.example`, Risk Score table, Judge Guide, APK/Screenshots/Demo Video placeholders): **ALL PRESENT**
- Code checks: `backend` `tsc --noEmit` (**0 errors**) + Vitest (**12/12 passed**); `app` `tsc --noEmit` (**0 errors**) + `expo lint` (**0 errors, 0 warnings**).

---

## 4. Android Emulator Check & Static APK Integrity

- **Host AVD Check:** `C:\dev\android-sdk\emulator\emulator.exe` is **not installed** and `adb devices` lists **0 devices** (`SKIPPED` per audit guardrail — no emulator download attempted).
- **Static APK Verification (`aapt2` + DEX + `.so` audit on rebuilt `app-release.apk`):**
  - Package: `com.exitalarm.app`, Label: `Exit Alarm`, ABI: `arm64-v8a`
  - Deep links registered: `exit-alarm://`, `exp+exit-alarm://`
  - Widget receiver registered in `AndroidManifest.xml`: `com.exitalarm.app.ExitAlarmWidgetProvider`
  - R8 DEX verification: `ExitAlarmWidgetProvider`, `ExitAlarmWidgetModule`, `"ExitAlarmWidget"`, and `@ReactMethod updateWidget` **all preserved in compiled `classes*.dex`**
  - Critical native libraries bundled in `lib/arm64-v8a/`: `libQuickCrypto.so`, `libNitroMmkv.so`, `libNitroModules.so`, `libreanimated.so`, `libgesturehandler.so`, `libhermesvm.so`, `libreact_codegen_rnsvg.so`

### Residual Risk (Requires Physical Device QA in Evening)
Runtime cold-start, Android 14/15 notification permission prompt, MWA intent handoff with Fake Wallet/Phantom, and home-screen widget rendering have **not yet been observed on physical hardware**. Verify all four on the Xiaomi 13 Ultra before publishing the GitHub Release and recording the demo video.

---

## 5. Evening Finalization Checklist (Xiaomi 13 Ultra + Submission)
1. Install Fake Wallet + `app-release.apk` on Xiaomi 13 Ultra; confirm clean launch with `adb logcat *:E`.
2. Pin the **Exit Alarm Shield** 4x2 widget on Home Screen and confirm it updates after tapping **Load Demo Watchlist**.
3. Execute full MWA Connect -> Demo Watchlist -> Threat Radar -> Token Detail -> Simulate Rug Alert -> Notification Tap -> **Dry-Run Exit (MWA Sign)** flow.
4. Capture 4 screenshots + record <= 3 min demo following [DEMO_SCRIPT.md](./DEMO_SCRIPT.md).
5. Push public GitHub repo, create Release `v0.1.0` using [RELEASE_NOTES_v0.1.0.md](./RELEASE_NOTES_v0.1.0.md), attach `app-release.apk`, and submit on Superteam Earn.
