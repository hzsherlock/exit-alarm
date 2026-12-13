# Exit Alarm `v1.1.0` — Technical Hackathon Security & Integrity Audit Report

**Audit Date:** 2026-12-13  
**Scope:** Release APK Integrity, Secret-Leak Scan & Live API Verification  
**Target Artifact:** `app/android/app/build/outputs/apk/release/app-release.apk` (**46.03 MB** / `48,268,793` bytes, `arm64-v8a`, `v1.1.0`, `versionCode: 4`)  
**APK File SHA-256:** `EC33954945D3FCD98EB163734E55D401DE54BD8CADE07707974C20C751AD82A3`  
**Release Certificate SHA-256 (`apksigner`):** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`  
**Live Production API:** https://exit-alarm-api.exit-alarm-eymen.workers.dev (Version ID `52ce610a-07a1-45d6-8383-25432eca5687`)  
**Live Digital Asset Links:** https://exit-alarm-api.exit-alarm-eymen.workers.dev/.well-known/assetlinks.json

---

## Executive Verdict

| # | Audit Pillar | Status | Critical Findings |
| :-: | :--- | :---: | :--- |
| **1** | **APK & Git Secret-Leak Scan (Disqualification Rule)** | **PASS** | **0 leaks** across all **1,283 / 1,283** in-memory APK ZIP entries (Hermes bundle, `classes*.dex`, manifest, native libs) for live `COINGECKO_API_KEY`, live Release Keystore password, and all secret patterns. **0** `.jks` / `.env` / `.dev.vars` files tracked in git. |
| **2** | **Release Keystore & `assetlinks.json` Cryptographic Parity** | **PASS** | Signed with dedicated 2048-bit RSA Release Keystore (`CN=Exit Alarm, OU=Solana Mobile, O=Ihsan Eymen Biltekin, L=Mersin, ST=Mersin, C=TR`; `CN=Android Debug` absent). `apksigner verify --print-certs` SHA-256 matches live `/.well-known/assetlinks.json` **byte-for-byte**. |
| **3** | **Pre-Sign `TxGuard` & Backend Forensic Unit Tests** | **PASS** | **31 / 31** backend Vitest tests green (`risk.test.ts` + `routes.test.ts`, incl. SIWS Bearer auth `401`/`403`, `/register` whitelist + `413`, rate limit `429`, 60m cooldown, 0 `KV.put` on normal reads & KV 429 survival) + **9 / 9** on-device `TxGuard` tests green (`test:tx-guard`, incl. live Jupiter BONK→USDC approval, fee-payer hijack, drainer program, co-signer, stale quote, and System/SPL/CloseAccount drain blocking). |
| **4** | **Live Cloudflare Worker 7-Endpoint CoinGecko Pro Verification** | **PASS** | Live `/health` (`coingecko-pro`), `/.well-known/assetlinks.json`, `/icon.png` (`1,129` bytes, PNG magic `89 50 4E 47 0D 0A 1A 0A`), `/portfolio?demo=true` (`$241.67` spot / `$209.80` realizable, `2` critical), BONK `rawBalance=1250000000000` -> `/quote` (`23.7725 USDC`, `0.0018%` impact), and `/token/:mint` (`token2022`, `liquidityEvents`, `topSingleWhalePct`) all HTTP 200. |
| **5** | **CoinGecko Attribution, Dual Widgets & Static Quality** | **PASS** | Clickable `"Data by CoinGecko API"` present on all **6 screens**, both native Kotlin widgets (`4×2` & `2×2`), and notification bodies. `backend` `tsc --noEmit` (`0`), `app` `tsc --noEmit` (`0`), `expo lint` (`0` errors, `0` warnings). |

---

## 1. Forensic In-Memory APK & Release Signature Audit

### 1A. `apksigner` Certificate Verification vs Live `/.well-known/assetlinks.json`
- **Command:** `apksigner.bat verify --v --print-certs app-release.apk`
- **APK Signature Scheme v2:** `true` (`Verifies`)
- **Signer #1 DN:** `CN=Exit Alarm, OU=Solana Mobile, O=Ihsan Eymen Biltekin, L=Mersin, ST=Mersin, C=TR`
- **Debug Certificate Present (`CN=Android Debug`):** `False`
- **APK Signer SHA-256:** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Live `/.well-known/assetlinks.json` SHA-256:** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Exact Parity Match:** **`TRUE`**

### 1B. 100% In-Memory `.NET ZipArchive` Secret-Leak & Native Integrity Scan
Every single entry (`1,283 / 1,283`) inside `app-release.apk` (`v1.1.0`, `versionCode: 4`) was streamed in memory without NTFS extraction collisions:

| Scan Pattern | Matching APK Entries | Verdict |
| :--- | :---: | :---: |
| Exact live `COINGECKO_API_KEY` (from local `backend/.dev.vars`) | **0 / 1,283** | **PASS** |
| Exact live Release Keystore password (from repo-outside `keystore.env`) | **0 / 1,283** | **PASS** |
| `x-cg-pro-api-key` | **0 / 1,283** | **PASS** |
| `x-cg-demo-api-key` | **0 / 1,283** | **PASS** |
| `COINGECKO_API_KEY` | **0 / 1,283** | **PASS** |
| `CLOUDFLARE_API_TOKEN` | **0 / 1,283** | **PASS** |
| `pro-api.coingecko.com` | **0 / 1,283** | **PASS** |
| `exit-alarm-release.jks` | **0 / 1,283** | **PASS** |
| `127.0.0.1:8787` (stale dev URL) | **0 / 1,283** | **PASS** |
| `exit-alarm-api.exit-alarm-eymen.workers.dev` (expected prod URL) | **2 / 1,283** | **PASS** |
| `Data by CoinGecko API` (required attribution) | **4 / 1,283** | **PASS** |
| `ExitAlarmWidgetProvider` & `ExitAlarmPanicWidgetProvider` (R8 preserved) | **1 / 1,283 each** | **PASS** |
| `ExitAlarmBackgroundWorker` & `ExitAlarmWidgetModule` (R8 preserved) | **1 / 1,283 each** | **PASS** |

---

## 2. Live Cloudflare Worker Production Verification (`v1.0.0`)

Verified live against `https://exit-alarm-api.exit-alarm-eymen.workers.dev` (Version ID `81e1f561-f4fb-4fd8-af95-eb31ead97c87`):

| Endpoint | HTTP | Live Production Output Verified |
| :--- | :---: | :--- |
| `GET /health` | `200` | `status: "ok"`, `dataSource: "coingecko-pro"`, `attribution: "Data by CoinGecko API"` |
| `GET /.well-known/assetlinks.json` | `200` | `package_name: "com.exitalarm.app"`, `sha256_cert_fingerprints: ["32:FB:5D:...:16:6E"]` |
| `GET /icon.png` | `200` | `Content-Type: image/png`, `Content-Length: 1129`, PNG magic bytes `89 50 4E 47 0D 0A 1A 0A` |
| `GET /portfolio?demo=true` | `200` | `source: "coingecko-pro"`, `6` tokens, `totalUsd: $241.67`, `totalRealizable: $209.80`, `criticalCount: 2`; BONK `decimals=5`, `rawBalance="1250000000000"`, `haircut=0.33%` |
| `POST /quote` (BONK `rawBalance`, `dryRun: true`) | `200` | `outAmountUsdc: 23.7725`, `priceImpactPct: 0.0018%`, `route: Scorch -> Orca V2`, `assembledAtMs` present |
| `GET /token/DezXAZ...263` (BONK) | `200` | `risk: 8 (LOW)`, `topSingleWhalePct: 10.62%`, `token2022` & honest `liquidityEvents` DEX coverage note |

---

## 3. CoinGecko Attribution Coverage Check

| Surface | File | Status |
| :--- | :--- | :---: |
| Watchlist / Portfolio Screen | `app/src/features/alarm/portfolio-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| Token Risk Detail Screen | `app/src/features/alarm/token-detail-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| Live Threat Radar Screen | `app/src/features/alarm/radar-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| Alerts Screen | `app/src/features/alarm/alerts-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| Exit to USDC Screen | `app/src/features/alarm/exit-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| Panic Exit All Screen | `app/src/features/alarm/panic-exit-screen.tsx` | **PASS** (Clickable `<CoinGeckoAttribution />`) |
| 4×2 Shield & 2×2 Panic Widgets | `exit_alarm_widget.xml`, `exit_alarm_panic_widget.xml` | **PASS** (`Data by CoinGecko API`) |
| Local & WorkManager Notifications | `notifications.ts`, `ExitAlarmBackgroundWorker.kt`, `risk.ts` | **PASS** (`(Data by CoinGecko API)`) |

---

## 4. Defects Caught & Fixed During `v1.0.0` Build & Audit

1. **React Compiler `set-state-in-effect` Error in `portfolio-screen.tsx`:** Replaced synchronous effect clipboard scan with `@tanstack/react-query` `useQuery` + `AppState` `'active'` refetch, reaching `0` ESLint errors and `0` warnings.
2. **Mainnet `programType='demo-watchlist'` Override Bug in `token-detail-screen.tsx` & `radar-screen.tsx`:** Removed hardcoded `'demo-watchlist'` fallback on navigation params so connected Mainnet holders scanning or tapping tokens can execute live Jupiter swaps automatically.
3. **Price Floor Cap & Sync Wiring in `token-detail-screen.tsx`:** Connected `-15% / -25% / -40% / Off` buttons to `handleSetPriceFloor` to enforce Seeker Pro (`30`) vs Standard (`5`) caps and sync floors to the Worker `/register` endpoint.
4. **Release Signing Env-Var Parsing Trap Caught by `apksigner`:** Initial PowerShell regex loader missed `keystore.env` inheritance and signed with `CN=Android Debug`. Caught immediately by `apksigner verify --print-certs`, fixed to explicit `Split('=', 2)` + `Set-Item Env:` loader, re-assembled signed APK, and verified `CN=Exit Alarm` with `100%` `assetlinks.json` SHA-256 parity.
5. **Post-Audit `fix(v1.0.0)` Hardening (R8 WorkManager/MWA ProGuard, `effectiveDemoMode`, Multi-RPC & Share-Sheet Dedup):** Added explicit R8 keep rules for `androidx.work.**`, `androidx.room.**`, `androidx.startup.**`, and `com.solana.mobilewalletadapter.**` (backported into `app/plugins/with-exit-alarm-widget.js` alongside `android.enableMinifyInReleaseBuilds=true`), hardened `ExitAlarmBackgroundWorker.kt` with `effectiveDemoMode`, upgraded Worker & mobile client to Multi-RPC fallback (`api.mainnet.solana.com` / `publicnode`), added a 2-second Share-Sheet duplicate-intent guard in `_layout.tsx`, and guarded `.skr`/SGT queries against `SYSTEM_PLACEHOLDER`.

---

## 5. Post-`v1.0.0` Security & Reliability Hardening

Following an independent architecture & security review, the following improvements were implemented, unit-tested, and deployed to production:

1. **SIWS Session Authentication (`P0-1`):** `POST /seeker/verify` (and alias `POST /auth/verify`) now issues a 32-byte random 7-day Bearer session token for any verified wallet signature. `POST /register`, `GET /alerts`, and `POST /alerts/trigger-test` require `Authorization: Bearer <token>` matching the target `owner` (`401` if missing, `403` if mismatched; `demo-watchlist` remains accessible for zero-funds testing). Real-wallet `trigger-test` ignores client-supplied text (preventing notification phishing) and enforces a 60s per-wallet cooldown.
2. **Strict `/register` Schema Whitelist & 16 KB Cap (`P0-2`):** Replaced spread merging with explicit numeric clamping, boolean/Solana-address validation, and 16 KB request body limit (`413`).
3. **Instruction-Level `TxGuard` Anti-Drain Verification (`P0-3`):** Upgraded `tx-guard.ts` beyond program allowlisting to decode `SystemProgram`, `SPL Token`, `Token-2022`, and `ATA` instructions synchronously — blocking appended SOL transfers to external addresses, top-level token `Transfer`/`Approve`/`SetAuthority`/`TransferChecked`, `CloseAccount` to non-owner destinations, and unresolved v0 Address Lookup Table indices on sensitive programs (`9/9` automated tests green).
4. **Rate Limiting & Separate Preview KV (`P0-4`, `P2-1`):** Added per-IP sliding-window + optional Cloudflare Rate Limiter binding (`429`) across `/portfolio*`, `/token/:mint`, `/radar`, `/quote`, and `/seeker/*`/`/auth/*`, plus a dedicated `ALARM_KV` preview namespace ID in `wrangler.jsonc`.
5. **Cron Risk Parity, Cooldown & Prefix Discovery (`P1-1`..`P1-3`, `P1-7`, `P1-8`):** Unified `/token/:mint` and cron risk scoring via `buildTokenRiskMetrics` (including cached Token-2022 traps and LP removal events), added 60-minute per-signal cooldown with `+15` escalation bypass, replaced `watchers:index` with `ALARM_KV.list({ prefix: 'device:' })`, sorted alert history descending, and updated Kotlin `WorkManager` to deliver up to 3 unseen alerts + summary. Note: in-memory fallback maps (`MEM_*`) are documented accurately as best-effort isolate-local resilience during transient KV quota errors.
6. **Client Guardrails (`P1-4`, `P1-5`, `P1-9`) & GitHub Actions CI (`P2-3`):** Enforced `https://` API URL validation with custom-endpoint warning, added >3% quote slippage refresh stop-and-reconfirm before signing, stopped trusting deep-link `symbol`/`priceUsd`/`rawBalance` on Mainnet exits, and added `.github/workflows/ci.yml`.
