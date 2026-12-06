# Exit Alarm v0.1.0 — Long Tail Hackathon Release (Seeker Mobile Track)

**Wallet-aware rug alarm for Solana Mobile.** Connect once via Mobile Wallet Adapter (MWA) -> auto-watch every SPL & Token-2022 holding using live CoinGecko onchain telemetry -> receive high-priority rug alarms -> tap -> one-tap exit to USDC via Jupiter signed with MWA.

---

## Download & Integrity
- **APK File:** `app-release.apk` (Android `arm64-v8a`, standalone Hermes + R8 release build, **46.23 MB**)
- **SHA-256:** `597ED31573E02E69DB2226A7C1715384083A014B1FA1D4BB27BFA99BA1C4BA5A`
- **Demo Video (2m 08s, Xiaomi 13 Ultra):** https://youtu.be/NZhYBDKf6tI
- **Live Production API (Cloudflare Worker):** https://exit-alarm-api.exit-alarm-eymen.workers.dev

---

## Highlights in v0.1.0
- **Native Expo Solana Mobile App** scaffolded from the official `solana-mobile` template (`@solana/kit` + `@wallet-ui/react-native-kit` + `react-native-quick-crypto`). No WebView / PWA wrapper.
- **Zero Secrets in APK:** CoinGecko API key lives strictly as an encrypted Cloudflare Worker secret (`COINGECKO_API_KEY`) — verified **0 leaks across 1,270/1,270 APK entries**.
- **Explainable 0–100 Rug Risk Engine:** Evaluates mint/freeze authority, top-10 holder concentration, DEX liquidity, pool age, 1h sell/buy ratio, 1h drawdown, and honeypot signals in plain language + 24h SVG OHLCV charts and recent DEX trades.
- **Live Solana Threat Radar (`/radar`):** Scan any pasted Solana SPL mint address or browse real-time newly launched Pump.fun/Raydium pools and trending pools.
- **Alerts & One-Tap Exit Flow:** 1-minute Cloudflare Worker cron, user-defined price floor alarms (`-15% / -25% / -40%`), real Android notifications tapping straight to **Exit to USDC** (live Jupiter Swap v1 on Mainnet + clearly labeled **Dry-Run Exit (MWA Sign)** for Devnet / Fake Wallet / 0 balance).
- **Solana Seeker Native Features:** `.skr` primary domain display, Mainnet `SKR` balance, server-verified SIWS + Seeker Genesis Token (`Seeker Pro` badge), and a **4x2 Native Android Home-Screen Widget (`Exit Alarm Shield`)**.

---

## Quick Judge Test Flow (No Mainnet Funds Needed)
```bash
npx solana-mobile@latest device install fakewallet
npx solana-mobile@latest device install ./app-release.apk
```
1. Open **Exit Alarm** -> tap **Connect Mobile Wallet (MWA)** -> approve in Fake Wallet (or Phantom).
2. Tap **Load Demo Watchlist** -> fetches real Solana mints (`BONK`, `WIF`, `JUP`, `POPCAT` + 2 live fresh high-risk pools) with **100% live CoinGecko Pro data**.
3. Tap **Radar** to inspect live fresh pools or scan any mint; tap any token to view the circular SVG Risk Gauge, 24h OHLCV chart, and risk breakdown.
4. Tap **Sim Alert** -> tap the Android **"RUG ALARM"** notification -> opens **Exit to USDC**.
5. Tap **Dry-Run Exit (MWA Sign)** -> executes a real cryptographic MWA signature in Fake Wallet and displays the signed proof.
6. *(Optional)* Long-press Android Home Screen -> Widgets -> add **Exit Alarm Shield** (4x2).

---

*Market & onchain security telemetry: [Data by CoinGecko API](https://www.coingecko.com/en/api).*
