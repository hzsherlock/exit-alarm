# Exit Alarm — Demo Video Script (Target: 2 min 30 sec)

Record vertically on Android (Xiaomi 13 Ultra / Seeker) with screen recording + crisp voiceover (or captions). Keep every transition snappy so total runtime stays strictly under **3:00**.

---

## 0:00 – 0:20 | Hook & Problem
- **Screen:** Exit Alarm launch -> Connect screen (dark UI).
- **Say:** "Solana memecoin rugs happen in seconds—liquidity disappears before you ever open a chart. **Exit Alarm** is a native Solana Mobile app that watches every SPL token in your wallet using live CoinGecko onchain data and lets you exit to USDC in one tap."

## 0:20 – 0:45 | MWA Wallet Connect & Seeker Identity
- **Action:** Tap **Connect Mobile Wallet (MWA)** -> approve in Fake Wallet (or Phantom).
- **Screen:** Connected wallet header shows cluster badge, `.skr` domain / address, **Seeker Pro / Standard Shield**, and `SKR` balance.
- **Say:** "One tap connects via Mobile Wallet Adapter—no seed phrases, no webview. If your wallet holds a Seeker Genesis Token or `.skr` domain, Exit Alarm surfaces it natively."

## 0:45 – 1:15 | Live CoinGecko Data & Judge Demo Watchlist
- **Action:** Wallet holds 0 SPL tokens -> tap **"Load Demo Watchlist"** -> scroll watchlist sorted by risk. Point out **"Data by CoinGecko API"** footer.
- **Say:** "For an empty or Devnet test wallet, one tap loads real Solana tokens—BONK, WIF, JUP, POPCAT, plus a dynamically discovered brand-new Solana pool—powered 100% live by CoinGecko Pro through our Cloudflare Worker proxy, with zero API keys inside the APK."

## 1:15 – 1:45 | Token Risk Breakdown & 24h OHLCV Chart
- **Action:** Tap the highest-risk fresh token -> scroll 0–100 risk bar, 24h SVG OHLCV chart, plain-language Risk Factors (+20 mint authority, +15 thin liquidity, +10 fresh pool, etc.), security telemetry, and recent DEX trades.
- **Say:** "Every risk score is explainable in plain English: mint and freeze authority, top-10 whale share, thin liquidity, pool age, sell pressure, and 1-hour drawdown—backed by live CoinGecko OHLCV and trade telemetry."

## 1:45 – 2:10 | Real Android Rug Notification -> One-Tap Exit Flow
- **Action:** Go back (or Alerts tab) -> tap **"Simulate Rug Alert"** -> pull down Android notification shade -> show **"RUG ALARM: ... (Data by CoinGecko API)"** -> **tap notification** -> app opens straight into **Exit to USDC**.
- **Say:** "Our Cloudflare Worker cron checks watched pools every minute and fires a high-priority Android alarm on liquidity pulls or price crashes. Tapping the notification jumps directly to the Exit screen with a live Jupiter quote to USDC."

## 2:10 – 2:30 | MWA Exit Signing & Closing
- **Action:** Select `100%` -> show live Jupiter route & USDC output -> tap **"Dry-Run Exit (MWA Sign)"** -> approve in Fake Wallet -> show green **"Dry-Run Exit Signed via MWA!"** cryptographic signature proof.
- **Say:** "On Mainnet with balance, Exit Alarm submits the Jupiter swap directly via MWA `signAndSendTransaction`. On Devnet or Fake Wallet, Dry-Run Exit signs a real MWA exit authorization cleanly so anyone can verify end-to-end signing safely. Built natively for Solana Seeker with CoinGecko API."
