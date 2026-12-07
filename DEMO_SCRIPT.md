# Exit Alarm — Second-by-Second Demo Video Script (Target: 2:35 / Max 3:00)

> **Recording Setup (before hitting Record):**
> - Xiaomi 13 Ultra portrait screen recording (1080p, 60fps, Do Not Disturb ON except Exit Alarm notifications).
> - Fake Wallet installed (`npx.cmd solana-mobile@latest device install fakewallet`) + **Exit Alarm Shield** 4x2 widget placed on Home Screen.
> - Open Exit Alarm once beforehand so Android notification permission is already granted (or grant it live on camera at `1:50`).
> - Total target runtime: **2 minutes 35 seconds** (25s buffer under the strict 3:00 limit).

---

| Time | Screen / Exact Tap | English Voiceover (or Captions) | Türkçe Kayıt İpucu |
| :--- | :--- | :--- | :--- |
| **0:00–0:15** | Android Home Screen showing custom **Exit Alarm** icon + **4x2 Exit Alarm Shield Widget** -> tap Widget to launch app. | "Solana memecoin rugs drain liquidity in seconds. **Exit Alarm** is a native Solana Mobile app—with a live Android home-screen widget—that watches your wallet using CoinGecko onchain data and lets you exit to USDC in one tap." | Ana ekranda özel Exit Alarm ikonu ve 4x2 widget'ı 4 sn göster, widget'a dokunarak uygulamayı aç. |
| **0:15–0:35** | Watchlist screen -> tap **Connect Mobile Wallet (MWA)** -> approve in **Fake Wallet** -> return to app. Point to wallet card (`.skr` / address, cluster badge, **Seeker Pro / Standard Shield**, `SKR` balance). | "One tap connects via Mobile Wallet Adapter—no seed phrases, no webview. Exit Alarm natively reads SPL and Token-2022 holdings, checks Seeker Genesis Token ownership, `.skr` domains, and SKR balance." | MWA bağlan -> Fake Wallet onayla -> cüzdan kartındaki cluster, Shield ve SKR rozetlerini 3 sn göster. |
| **0:35–1:00** | Empty wallet banner appears -> tap **Load Demo Watchlist (Live CoinGecko)** -> scroll watchlist -> show circular **SVG Risk Gauge** + 5 live tokens + **"Data by CoinGecko API"** footer. | "Because this test wallet holds zero SPL tokens, one tap loads real Solana tokens—BONK, WIF, JUP, POPCAT, plus a dynamically discovered brand-new Solana pool—fetched 100% live from CoinGecko Pro through our Cloudflare Worker proxy. Zero API keys ever ship in the APK." | "Load Demo Watchlist" butonuna bas, üstteki SVG Risk kadranını ve en alttaki "Data by CoinGecko API" atfını ekranda tut. |
| **1:00–1:25** | Tap **Radar** button -> show **Live Threat Radar** (`Fresh Pools` vs `Trending Solana`) -> tap the highest-risk fresh pool -> opens **Risk Report**. | "Need to check a token before buying? Our Live Threat Radar streams newly created Pump.fun and Raydium pools from CoinGecko in real time, or scans any pasted Solana mint." | Radar'a bas, Fresh Pools listesini 4 sn göster, en riskli taze havuza dokunup Risk Report'a geç. |
| **1:25–1:55** | **Risk Report** screen -> scroll **SVG Risk Gauge**, **24h SVG OHLCV Chart**, **Price Floor Alarm** (tap `-25%`), plain-language **Risk Breakdown**, **Security Telemetry**, and **Recent DEX Trades**. | "Every 0-to-100 risk score is explained in plain English—mint and freeze authority, top-10 whale share, thin liquidity, pool age, sell pressure, and 1-hour drawdown—plus a 24-hour OHLCV chart and one-tap price floor alarms." | Risk Report'ta `-25%` fiyat tabanı butonuna dokun ("Armed"), aşağı kaydırarak OHLCV grafiğini, Risk Breakdown'ı ve DEX işlemlerini göster. |
| **1:55–2:15** | Tap Back -> tap **Sim Alert** (or Alerts tab -> **Simulate Rug Alert**) -> pull down Android notification shade -> show **"RUG ALARM: ... (Data by CoinGecko API)"** -> **tap notification** -> jumps straight to **Exit to USDC**. | "Our Cloudflare Worker cron checks watched tokens every 5 minutes and triggers a high-priority Android alarm on liquidity pulls or crashes. Tapping the notification jumps directly into the Exit screen." | Bildirim çubuğunu aşağı çek, kırmızı "RUG ALARM" ve "Data by CoinGecko API" metnini 3 sn göster, bildirime dokun. |
| **2:15–2:35** | **Exit to USDC** screen -> show live **Jupiter Route Quote** (`100%`, est. USDC, DEX route) -> tap **Dry-Run Exit (MWA Sign)** -> approve in **Fake Wallet** -> show green **"Dry-Run Exit Signed via MWA!"** cryptographic signature proof. | "Exit Alarm fetches a live Jupiter quote to USDC. On Mainnet with balance, it submits `signAndSendTransaction` directly. On Devnet or Fake Wallet, Dry-Run Exit executes a real cryptographic MWA signature so anyone can verify end-to-end exit authorization safely. Built natively for Solana Seeker with CoinGecko API." | Jupiter teklifini göster -> "Dry-Run Exit (MWA Sign)" -> Fake Wallet onayla -> yeşil imzalanmış kanıt kartında 4 sn dur ve kaydı bitir. |

---

## 4 Recommended Screenshots for `README.md` & Superteam Submission
1. **Home Screen Widget + Watchlist:** Connected MWA wallet + circular SVG Risk Gauge + Live Demo Watchlist + `"Data by CoinGecko API"`.
2. **Token Risk Report:** Circular SVG Risk Gauge + 24h SVG OHLCV Chart + plain-language Risk Factors + Price Floor Alarm.
3. **Android Notification Shade:** High-priority `"RUG ALARM: ... (Data by CoinGecko API)"` notification.
4. **Exit to USDC Proof:** Live Jupiter route quote + green `"Dry-Run Exit Signed via MWA!"` cryptographic signature card.
