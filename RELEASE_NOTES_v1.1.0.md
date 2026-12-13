# Exit Alarm `v1.1.0` — Hardened Solana Mobile Rug-Pull Shield

**Long Tail Hackathon — Solana Seeker Mobile Track (CoinGecko API)**

`v1.1.0` (`versionCode: 4`) is the security-hardened, release-signed production build of **Exit Alarm** — synchronizing the Android APK, native Kotlin `WorkManager` background worker, and live Cloudflare Worker backend with SIWS Bearer session auth, instruction-level `TxGuard` anti-drain verification, rate limiting, cron risk-score parity, and smart alert cooldowns.

---

## Download & Cryptographic Integrity

- **Direct Download (GitHub Release `v1.1.0` — Latest):** https://github.com/hzsherlock/exit-alarm/releases/download/v1.1.0/app-release.apk
- **Demo Video (2m 20s Live on Xiaomi 13 Ultra + Phantom Mainnet):** https://youtu.be/vY7DHZXKNhw
- **APK File:** `app-release.apk` (Android `arm64-v8a`, standalone Hermes + R8 release build, **46.03 MB** / `48,268,793` bytes, `versionCode: 4`)
- **APK File SHA-256:** `EC33954945D3FCD98EB163734E55D401DE54BD8CADE07707974C20C751AD82A3`
- **Release Signing Certificate (`apksigner`):** `CN=Exit Alarm, OU=Solana Mobile, O=Ihsan Eymen Biltekin, L=Mersin, ST=Mersin, C=TR`
- **Release Cert SHA-256 (Matches Live `assetlinks.json`):** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Verified MWA Asset Links:** https://exit-alarm-api.exit-alarm-eymen.workers.dev/.well-known/assetlinks.json
- **In-Memory Secret-Leak Audit:** **0 / 1,283** APK ZIP entries (Hermes bundle + DEX + native libs) — see [AUDIT.md](./AUDIT.md)
- **Live Production API:** https://exit-alarm-api.exit-alarm-eymen.workers.dev (Worker Version `52ce610a-07a1-45d6-8383-25432eca5687`)

---

## What's New in `v1.1.0` (Security & Reliability Hardening)

1. **SIWS Bearer Session Auth & Notification Anti-Phishing:**
   - `POST /seeker/verify` (and `POST /auth/verify`) issues a 32-byte random 7-day Bearer session token for any verified Solana wallet signature.
   - `POST /register`, `GET /alerts`, and `POST /alerts/trigger-test` enforce `Authorization: Bearer <token>` matching the target wallet (`401`/`403`), while keeping `demo-watchlist` public for zero-funds testing.
   - Real-wallet test triggers ignore client-supplied text (preventing spoofed alarm phishing) and enforce a 60s per-wallet cooldown.
   - Native Kotlin `ExitAlarmBackgroundWorker` carries the stored Bearer token when polling `/alerts` and delivers up to 3 unseen alerts plus a summary notification.
2. **Instruction-Level `TxGuard` Anti-Drain Verification (`9/9` automated tests):**
   - Upgraded on-device `TxGuard` beyond program allowlists to inspect `SystemProgram`, `SPL Token`, `Token-2022`, and `ATA` instructions byte-for-byte — blocking appended SOL transfers to external addresses, top-level token `Transfer`/`Approve`/`SetAuthority`/`TransferChecked`, `CloseAccount` to non-owner destinations, and unresolved v0 Address Lookup Table indices.
3. **Client Guardrails & Swap Honesty:**
   - Enforced `https://` API URL validation with custom-endpoint warning and 1-tap reset to the official Worker.
   - Added >3% quote slippage refresh stop-and-reconfirm before signing on both `Exit` and `Panic Exit All`.
   - Deep-link `symbol`, `priceUsd`, and `rawBalance` parameters are no longer trusted for Mainnet exits — always resolved from live RPC / Worker API.
4. **Backend Hardening, Cron Parity & CI:**
   - Strict `/register` field whitelist + 16 KB body limit (`413`), per-IP rate limiting (`429`), and separate preview KV namespace.
   - Unified `/token/:mint` and 5-minute cron risk scoring (`buildTokenRiskMetrics` including cached Token-2022 traps & LP removals), 60-minute per-signal cooldown (`+15` escalation bypass), downward-crossing price floor trigger, and race-free `ALARM_KV.list({ prefix: 'device:' })` discovery.
   - Added GitHub Actions CI (`31/31` backend Vitest tests + `9/9` `TxGuard` tests + `tsc` + `eslint`).

---

## 60-Second Zero-Funds Judge Test Flow

```bash
npx solana-mobile@latest device install fakewallet
npx solana-mobile@latest device install ./app-release.apk
```

1. Open **Exit Alarm** — loads the live Demo Watchlist immediately with Spot Mark vs. Realizable Exit vs. Pool Liquidity and clickable **`Data by CoinGecko API`** attribution.
2. Expand **X-Ray Any Solana Wallet (Read-Only)** and tap a preset Mainnet wallet to inspect live holdings.
3. Open **Alerts** -> tap **Test Background Wakeup (10s, Works Closed)** -> swipe app closed -> tap **`⚡ Exit 100% USDC`** on the heads-up alarm 10s later.
4. Connect Fake Wallet -> tap **`🚨 PANIC EXIT ALL CRITICAL`** -> tap **`Batch Dry-Run Exit (MWA Sign All)`** -> sign real Ed25519 MWA proof and tap **`Share Rescue Proof`**.

*Market & onchain security telemetry: [Data by CoinGecko API](https://www.coingecko.com/en/api).*
