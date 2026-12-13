# Exit Alarm `v1.0.0` — Autonomous Solana Mobile Rug-Pull Survival Shield

**Long Tail Hackathon — Solana Seeker Mobile Track (CoinGecko API)**

`v1.0.0` is the complete, release-signed Championship Edition of **Exit Alarm** — pairing a **7-endpoint CoinGecko Pro Cloudflare Worker** with **two native Kotlin Android home-screen widgets**, **closed-app dual-action `WorkManager` alarms**, **on-device `TxGuard` transaction verification**, **3-Number Exit Honesty**, **Token-2022 & LP Removal forensics**, **Read-Only X-Ray Any Wallet**, and **`Panic Exit All Critical`** multi-bag evacuation.

---

## Download & Cryptographic Integrity
- **Direct Download (GitHub Release `v1.0.0`):** https://github.com/hzsherlock/exit-alarm/releases/download/v1.0.0/app-release.apk
- **Demo Video (`v1.0.0`, 2m 20s Live on Xiaomi 13 Ultra + Phantom Mainnet):** https://youtu.be/vY7DHZXKNhw
- **APK File:** `app-release.apk` (Android `arm64-v8a`, standalone Hermes + R8 release build, **46.02 MB** / `48,259,369` bytes, `versionCode: 3`)
- **APK File SHA-256:** `0757D9CCE69201BAA807277E2D97AE4703A91729C93CE626FF18ED98B57F9698`
- **Release Signing Certificate (`apksigner`):** `CN=Exit Alarm, OU=Solana Mobile, O=Ihsan Eymen Biltekin, L=Mersin, ST=Mersin, C=TR`
- **Release Cert SHA-256 (Matches Live `assetlinks.json`):** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Verified MWA Asset Links:** https://exit-alarm-api.exit-alarm-eymen.workers.dev/.well-known/assetlinks.json
- **In-Memory Secret-Leak Audit:** **0 / 1,280** APK ZIP entries (Hermes bundle + DEX + native libs)
- **Live Production API:** https://exit-alarm-api.exit-alarm-eymen.workers.dev (Worker Version `81e1f561-f4fb-4fd8-af95-eb31ead97c87`)

---

## What's New in `v1.0.0`
1. **`Panic Exit All Critical` (`/panic-exit`):**
   - Filters all high-risk (`≥ 70` or `≥ 45`) holdings, quotes every bag in parallel via Jupiter Swap v1, verifies every live Mainnet swap locally with `TxGuard`, and executes a **Guided Multi-Bag Mainnet Evacuation Queue** (or a 1-tap **`Batch Dry-Run Exit Manifest`** MWA signature for judges / empty wallets) with built-in React Native `Share` proof export.
2. **3-Number Exit Honesty (Paper vs Depth vs Reality):**
   - Separates **Spot Mark ($)**, **Pool Liquidity ($)**, and **Est. Realizable Exit (-Haircut %)** across Watchlist cards, Token Risk Detail, and Exit to USDC, backed by constant-product absorption math on the Worker and live Jupiter quotes on Exit.
3. **On-Device Pre-Sign `TxGuard` (`tx-guard.ts`) + Mainnet Reliability:**
   - Defaults to `solana:mainnet` with automatic Worker Multi-RPC fallback when public mobile RPC returns HTTP 403/429.
   - Decodes every Jupiter swap transaction before MWA opens to enforce `feePayer === user`, `numSignerAccounts === 1`, strict program allowlist (Jupiter v6, SPL, Token-2022, ComputeBudget, ATA, System, Memo), and fresh quote age (`<= 25s`) + aligned `minContextSlot`.
4. **CoinGecko Pro `liquidity_events`, `top_holders` & On-Chain Token-2022 Trap Forensics:**
   - Detects `PermanentDelegate`, `TransferHook`, `TransferFee` %, `DefaultFrozen`, and `NonTransferable` extensions via Solana RPC `jsonParsed` mint inspection.
   - Surfaces 24h on-chain LP removals and deployer LP pull flags with clickable Solscan TX links (and honest DEX coverage notes where not indexed).
5. **Dual Native Kotlin Android Widgets + Dual-Action Closed-App Alarms + Zero-Dep Share/Clipboard Bridge:**
   - **4×2 Exit Alarm Shield Widget** (dual tap zones) + **2×2 Panic Pulse Widget** (`exit-alarm://panic-exit`).
   - Native `WorkManager` fires heads-up alarms with **`⚡ Exit 100% USDC`** and **`📊 Risk Proof`** action buttons that cold-start directly into live balances.
   - Android **Share-Sheet (`ACTION_SEND`)** and **Clipboard Mint Detector** built directly into `ExitAlarmWidgetModule.kt` with zero new native npm dependencies.
6. **X-Ray Any Solana Wallet & Functional Wallet-Bound `Seeker Pro (SGT)`:**
   - Inspect any public Mainnet Solana wallet in Read-Only X-Ray Mode (with live swaps safely locked).
   - Server-verified SIWS + Token-2022 SGT unlocks **30 watched tokens / price floors** (vs 5 Standard) and **Turbo Priority Exit** fees.

---

## 60-Second Judge Test Flow (No Mainnet Funds Required)
```bash
npx solana-mobile@latest device install fakewallet
npx solana-mobile@latest device install ./app-release.apk
```
1. Open **Exit Alarm** — loads the live Demo Watchlist immediately with 3-Number Exit Honesty and clickable **`Data by CoinGecko API`** attribution.
2. Expand **X-Ray Any Solana Wallet (Read-Only)** and tap a preset Mainnet wallet to inspect live holdings.
3. Open **Alerts** -> tap **Test Background Wakeup (10s, Works Closed)** -> swipe app closed -> tap **`⚡ Exit 100% USDC`** on the heads-up alarm 10s later.
4. Connect Fake Wallet -> tap **`🚨 PANIC EXIT ALL CRITICAL`** -> tap **`Batch Dry-Run Exit (MWA Sign All)`** -> sign real Ed25519 MWA proof and tap **`Share Rescue Proof`**.

*Market & onchain security telemetry: [Data by CoinGecko API](https://www.coingecko.com/en/api).*
