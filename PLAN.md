# Exit Alarm — Build Plan (Long Tail hackathon, Seeker Mobile track)

Deadline: **15 Dec 2026 23:59 UTC**. Listing: https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data

## Pitch
Wallet-aware rug alarm for Solana token holders. Connect wallet once (MWA) -> every SPL token you hold is
auto-watched -> risk score from CoinGecko onchain data -> server cron detects danger (liquidity pull,
whale dump, price crash, sell pressure) -> push notification -> tap -> one-tap exit to USDC via Jupiter,
signed with Mobile Wallet Adapter.

## Hard rules (disqualification risks)
- Native Expo app scaffolded from the official template: `npx.cmd solana-mobile@latest create` (read
  `~/.agents/skills/solana-mobile/SKILL.md` first for non-interactive flags). No PWA / webview wrapper.
- Connect + sign via Mobile Wallet Adapter must work in the release APK (test with Fake Wallet + Phantom).
- **No CoinGecko API key in the app or the repo.** App only talks to our Cloudflare Worker. Key lives in
  `backend/.dev.vars` (gitignored) locally and as a Worker secret (`COINGECKO_API_KEY`) in prod.
- "Data by CoinGecko API" attribution on every screen/notification that shows CoinGecko data
  (https://brand.coingecko.com/resources/attribution-guide).
- Built from 1 Dec onward, public GitHub repo, README with `.env.example`, "How Coingecko API is used",
  "How Solana Mobile is used", 2-4 screenshots, APK link (GitHub Release), <=3 min demo video.

## Environment notes (Windows, i5-8250U, MX130, 20 GB RAM)
- PowerShell blocks `npx.ps1` -> always use `npx.cmd` / `npm.cmd`.
- Project lives in `C:\dev\exit-alarm` (ASCII path, outside OneDrive — Gradle breaks on `ü` + OneDrive sync).
- No emulator (weak GPU). Device testing on the user's **Xiaomi 13 Ultra** happens in the morning —
  the phone is NOT connected overnight. Overnight: write code, build the APK, verify the build succeeds,
  type-check and unit-test the Worker locally. Do not wait for a device.
- INSTALLED: JDK 17 at `C:\dev\jdk17` (JAVA_HOME set), Android SDK at `C:\dev\android-sdk` (ANDROID_HOME set):
  platform-tools, cmdline-tools/latest, platforms/android-35, build-tools/35.0.0, licenses accepted.
  New sdkmanager syntax uses `/` not `;` (e.g. `sdkmanager --sdk_root=C:\dev\android-sdk "platforms/android-36"`).
  New terminals may need `$env:JAVA_HOME='C:\dev\jdk17'; $env:ANDROID_HOME='C:\dev\android-sdk'` set manually.
  M0 is DONE.
- Expo Go does NOT support MWA -> use a dev/release build (`npx.cmd expo prebuild` + `gradlew assembleRelease`
  or `assembleDebug`). First Gradle build is slow on this CPU (~20-30 min) — run in background.

## Architecture
```
app/      Expo (template) — screens, MWA, notifications, widget (stretch)
backend/  Cloudflare Worker (TypeScript) — CoinGecko proxy, risk engine, cron alerts, push sender
          storage: D1 (or KV) for devices/alerts/last snapshots; Cron Trigger every 1 min
```
Worker endpoints:
- `GET  /portfolio?owner=<pubkey>` -> SPL holdings (Solana RPC getTokenAccountsByOwner, both Token and
  Token-2022 programs) + CoinGecko onchain prices + risk score per token.
- `GET  /token/:mint` -> full risk report (security info, top holders, top pools, recent trades, OHLCV).
- `POST /register` {owner, expoPushToken, rules} -> store device + watch list.
- `POST /quote` {inputMint, amount, owner} -> Jupiter swap tx (base64) to USDC for MWA signing.
- `scheduled()` cron -> re-check watched tokens, compare with last snapshot, send Expo push on trigger.

CoinGecko base: `https://pro-api.coingecko.com/api/v3/onchain/...` with header `x-cg-pro-api-key`.
**Until the key arrives**, use the keyless public GeckoTerminal API (same onchain data/shape):
`https://api.geckoterminal.com/api/v2/...` (30 req/min). Make base URL + header configurable via env so
switching is a one-line change. Verify exact endpoint paths with the CoinGecko docs MCP / docs site.
Relevant onchain endpoints (network id `solana`): simple token_price (batch), tokens/{address}/info
(security: mint/freeze authority, holders, gt score), top_holders, tokens/{address}/pools,
pools/{pool}/trades, pools/{pool}/ohlcv/{timeframe}.

## Risk score (0-100, higher = more dangerous) — v1 heuristic, explain each factor in plain language
- mint authority not renounced (+20), freeze authority present (+15)
- top-10 holder share > 50% (+15), > 80% (+25)
- liquidity < $10k (+15), pool age < 24h (+10)
- sell/buy ratio last 1h > 2 (+10), 1h price change < -30% (+15)
Alert triggers: liquidity drop > 40% vs snapshot, price drop > 25% in 1h, top holder sold > 5% supply,
user-defined price threshold.

## Screens
1. Connect (MWA) — Fake Wallet / Phantom / Seeker wallet.
2. Portfolio — holdings, USD value, risk badge (green/amber/red), "Data by CoinGecko API".
3. Token detail — risk factors in plain language, mini chart (OHLCV), liquidity, holders, "Exit to USDC".
4. Alerts — toggles per token + global sensitivity; test notification button.
5. Exit flow — Jupiter quote -> MWA signAndSendTransactions -> success with explorer link.
Bonus: Seeker Genesis Token check -> "Seeker Pro" badge/unlocks; SKR balance; .skr name display;
Android home-screen widget (react-native-android-widget) with portfolio value + highest risk token.

## Milestones
- [ ] M0 toolchain: JDK 17, Android cmdline-tools, SDK platform/build-tools, licenses
- [ ] M1 scaffold from template, build APK successfully (phone install + Fake Wallet connect/sign test = morning, user present)
- [ ] M2 Worker: proxy + /portfolio + /token with keyless fallback, local `wrangler dev` tests
- [ ] M3 Portfolio + token detail screens wired to Worker
- [ ] M4 Alerts: register + cron + Expo push (needs Expo account + FCM — user step)
- [ ] M5 Exit flow via Jupiter (mainnet, tiny amount)
- [ ] M6 Bonus: SGT/SKR, widget
- [ ] M7 Release APK, README, screenshots, GitHub release, demo video

Progress log: `PROGRESS.md`. Anything that needs the user (logins, accounts, phone taps) goes in
`PROGRESS.md` under "NEEDS USER" — do not block on it, continue with the next task.

## Guardrails & Judge UX
- **Anti-loop rule:** Max 3 retries on the same Gradle/Android build error. If still failing, log full error + attempted fixes under `PROGRESS.md` -> `NEEDS USER` and immediately move on to Worker + TypeScript UI/logic development. Do NOT burn quota looping on one build error.
- **Empty wallet / Judge mode (CRITICAL):** If connected wallet (e.g. Fake Wallet) holds 0 SPL tokens, show a 1-tap **"Load Demo Watchlist"** button that loads real Solana token mints (e.g. BONK, WIF, JUP, POPCAT + 1 high-risk fresh pool) fetched with **LIVE CoinGecko/GeckoTerminal API data** (never hardcoded mock prices). Also include a **"Simulate Rug Alert"** button that fires a real local Android notification -> tapping it opens the Exit screen.
- **Devnet / Fake Wallet exit flow:** If on Devnet or wallet has 0 balance for the token, do not crash on Jupiter Mainnet swap. Provide a clearly labeled **"Dry-Run Exit (MWA Sign)"** mode that executes a real MWA `signMessage` (exit authorization intent) or Devnet Memo transaction so judges using Fake Wallet can verify end-to-end MWA connect + sign smoothly. Keep real Mainnet Jupiter swap intact when on Mainnet with balance.
