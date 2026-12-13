# Exit Alarm `v1.0.0` — Nihai Derleme, Dağıtım ve Patron Denetimi Raporu (`V1_BUILD_REPORT.md`)

**Tarih:** 2026-12-13  
**Kapsam:** Faz 4 (Championship UI), Faz 5 (Release Keystore, Canlı Cloudflare Worker Deploy, İmzalı `v1.0.0` Release APK, Adli Sızıntı Taraması, Doküman Hizalaması) ve Final Patron Denetimi  
**Durum:** **TAMAMLANDI — SIFIR REGRESYON / SIFIR SIZINTI**

---

## 1. Commit Listesi (`backup-v0.2.0-pre-v1..HEAD`)

| Faz | Commit | Özet |
| :-: | :---: | :--- |
| **Faz 1** | `7c7becf` | `feat(backend): add exit reality math, liquidity_events, token-2022 traps, assetlinks, and cron dedup` |
| **Faz 2** | `4221972` | `feat(app): add TxGuard, mainnet default, worker RPC fallback, and cold-start live balance fix` |
| **Faz 3** | `c22a35c` | `feat(android): add 2x2 panic widget, dual-action notifications, zero-dep share/clipboard bridge, and release signing` |
| **Faz 4** | `1055a92` | `feat(ui): add Panic Exit All screen, 3-number exit honesty, LP/Token-2022 forensics, and X-Ray wallet mode` |
| **Faz 5** | `8db0e2f` | `chore(release): ship v1.0.0 signed APK, live assetlinks worker deploy, security audit, and docs` |

---

## 2. Test, TypeScript ve Lint Doğrulama Sonuçları

| Bileşen | Komut | Sonuç |
| :--- | :--- | :---: |
| **Backend TypeScript** | `backend` -> `npx.cmd tsc --noEmit` | **PASS (`0` hata)** |
| **Backend Birim & Rota Testleri** | `backend` -> `npm.cmd test` (`vitest run`) | **PASS (`26 / 26` test)** |
| **Mobil App TypeScript** | `app` -> `npx.cmd tsc --noEmit` | **PASS (`0` hata)** |
| **Pre-Sign `TxGuard` Güvenlik Testleri** | `app` -> `npm.cmd run test:tx-guard` | **PASS (`6 / 6` test)** |
| **Mobil App Lint (React Compiler dahil)** | `app` -> `npm.cmd run lint:check` (`expo lint`) | **PASS (`0` hata, `0` uyarı)** |
| **Yeni C++/Native Paket Kilidi** | `app/package.json` bağımlılık kontrolü | **PASS (`0` yeni paket)** |

---

## 3. Canlı Cloudflare Worker Deploy & `curl` Doğrulama Kanıtları

- **Canlı URL:** https://exit-alarm-api.exit-alarm-eymen.workers.dev
- **Worker Version ID:** `81e1f561-f4fb-4fd8-af95-eb31ead97c87`
- **Cron Tetikleyici:** `*/5 * * * *` (tekilleştirilmiş mint izleme, `<15` subrequest)
- **Worker Başlatma Süresi:** `17 ms` (`384.14 KiB` / gzip `97.34 KiB`)

| Uç Nokta | HTTP | Doğrulanan Canlı Çıktı |
| :--- | :---: | :--- |
| `GET /health` | `200` | `status: "ok"`, `service: "exit-alarm-api"`, `dataSource: "coingecko-pro"`, `attribution: "Data by CoinGecko API"` |
| `GET /.well-known/assetlinks.json` | `200` | `package_name: "com.exitalarm.app"`, `sha256_cert_fingerprints: ["32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E"]` |
| `GET /icon.png` | `200` | `Content-Type: image/png`, `Content-Length: 1129`, PNG sihirli baytları `89 50 4E 47 0D 0A 1A 0A` |
| `GET /portfolio?demo=true` | `200` | `source: "coingecko-pro"`, `6` token, `totalUsdValue: $241.67`, `totalRealizableUsd: $209.80`, `criticalCount: 2`; BONK `decimals=5`, `rawBalance="1250000000000"`, `spot=$23.80`, `realizable=$23.72` (`-0.33%` haircut) |
| `POST /quote` (BONK `rawBalance`, `dryRun: true`) | `200` | `outAmountUsdc: 23.7725 USDC`, `priceImpactPct: 0.0018%`, `route: Scorch -> Orca V2`, `assembledAtMs` doğrulandı |
| `GET /token/DezXAZ...263` (BONK) | `200` | `risk: 8 (LOW)`, `topSingleWhalePct: 10.62%`, `token2022` raporu ve dürüst `liquidityEvents` DEX kapsam notu |

---

## 4. İmzalı `v1.0.0` Release APK, `apksigner` & Adli `0`-Sızıntı Taraması

- **APK Yolu:** `c:\dev\exit-alarm\app\android\app\build\outputs\apk\release\app-release.apk`
- **Sürüm & Mimari:** `v1.0.0` (`versionCode: 3`, `arm64-v8a`, `targetSdkVersion: 36`)
- **Dosya Boyutu:** `48,259,369` bayt (**46.02 MB**)
- **APK Dosya `SHA-256`:** `0757D9CCE69201BAA807277E2D97AE4703A91729C93CE626FF18ED98B57F9698`
- **Repo Dışı Keystore:** `C:\Users\ihsan\.exitalarm-keystore\exit-alarm-release.jks` (+ `keystore.env` yalnızca repo dışında, git geçmişinde yok)

### `apksigner verify --v --print-certs` & `assetlinks.json` Eşleşmesi
- **APK Signature Scheme v2:** `Verifies` (`true`)
- **Signer #1 DN:** `CN=Exit Alarm, OU=Solana Mobile, O=Ihsan Eymen Biltekin, L=Mersin, ST=Mersin, C=TR` (`CN=Android Debug`: **YOK**)
- **APK Sertifika `SHA-256`:** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Canlı `/.well-known/assetlinks.json` `SHA-256`:** `32:FB:5D:3A:6C:A6:CB:50:27:00:B7:27:36:EE:3B:74:F5:87:67:89:2E:D1:6E:82:06:69:0E:F7:02:03:16:6E`
- **Birebir Eşleşme:** **`TRUE`**

### Bellek İçi `.NET ZipArchive` Sızıntı & R8 Bütünlük Taraması (`1,280 / 1,280` Girdi)

| Tarama Deseni | Eşleşen Girdi | Durum |
| :--- | :---: | :---: |
| Canlı `COINGECKO_API_KEY` (`backend/.dev.vars` bellekte okundu) | **0 / 1,280** | **PASS** |
| Canlı Release Keystore şifresi (`keystore.env` bellekte okundu) | **0 / 1,280** | **PASS** |
| `x-cg-pro-api-key` / `x-cg-demo-api-key` / `COINGECKO_API_KEY` | **0 / 1,280** | **PASS** |
| `CLOUDFLARE_API_TOKEN` / `pro-api.coingecko.com` / `exit-alarm-release.jks` / `127.0.0.1:8787` | **0 / 1,280** | **PASS** |
| Git geçmişi (`git log -p --all`) & takip edilen sır dosyaları | **0 dosya / `False`** | **PASS** |
| `exit-alarm-api.exit-alarm-eymen.workers.dev` (Prod API) | **2 / 1,280** | **PASS** |
| `Data by CoinGecko API` (Zorunlu Atıf) | **4 / 1,280** | **PASS** |
| `ExitAlarmWidgetProvider`, `ExitAlarmPanicWidgetProvider`, `ExitAlarmBackgroundWorker`, `ExitAlarmWidgetModule` | **1 / 1,280 (her biri)** | **PASS** |
| `aapt2` Manifest Kontrolü (`exit-alarm://`, `ACTION_SEND`, 2 Widget Receiver, `SYSTEM_ALERT_WINDOW` yok) | **Doğrulandı** | **PASS** |

---

## 5. Süreçte Yakalanıp Düzeltilen Hatalar

1. **React Compiler `react-hooks/set-state-in-effect` Hatası (`portfolio-screen.tsx`):** Pano okuma etkisinin ilk montajda senkron `setState` tetiklemesi ESLint hatası verdi; `@tanstack/react-query` `useQuery` + `AppState` `'active'` refetch yapısına geçirildi (`0` hata, `0` uyarı).
2. **Mainnet Takasını Zorla Demo Moduna Düşüren `programType='demo-watchlist'` Sabiti (`token-detail-screen.tsx`, `radar-screen.tsx`):** Paylaşım (Share-Sheet), pano veya Threat Radar üzerinden açılan tokenlarda sabit `'demo-watchlist'` yerine koşullu `$demoMode.get()` kontrolüne geçilerek Mainnet kullanıcılarının gerçek bakiyeyle canlı takas yapabilmesi sağlandı.
3. **Fiyat Tabanı Seeker Pro Limiti ve Worker Senkronu (`token-detail-screen.tsx`):** `-15% / -25% / -40% / Off` butonları doğrudan `setPriceFloor` yerine `handleSetPriceFloor` fonksiyonuna bağlanarak Standart (`5`) / Seeker Pro (`30`) sınırı ve arka plan `/register` senkronu devreye alındı.
4. **Release Keystore Ortam Değişkeni Aktarım Hatası (`apksigner` Yakaladı):** İlk APK derlemesinde PowerShell regex yükleyicisi `keystore.env` satırlarını ortama aktarmadığı için Gradle `signingConfigs.debug` fallback'ine düştü (`CN=Android Debug`). `apksigner verify --print-certs` bunu anında yakaladı; yükleyici `Split('=', 2)` + `Set-Item Env:` olarak düzeltilip APK yeniden imzalandı ve `CN=Exit Alarm` + canlı `assetlinks.json` `SHA-256` birebir eşleşmesi (`TRUE`) kanıtlandı.
5. **Denetim Sonrası `fix(v1.0.0)` Sertleştirme Yamaları:** R8 tam-mod reflection kırpma koruması için `androidx.work.**`, `androidx.room.**`, `androidx.startup.**` ve `com.solana.mobilewalletadapter.**` ProGuard kuralları + `android.enableMinifyInReleaseBuilds=true` `app/plugins/with-exit-alarm-widget.js` dosyasına geri taşındı; `ExitAlarmBackgroundWorker.kt` (`effectiveDemoMode`) `app/plugins/widget-native/` ile senkronlandı; Worker & mobil istemci Multi-RPC (`api.mainnet.solana.com` / `publicnode`) yedeklemesine geçirildi; Share-Sheet için 2 sn tekilleştirme (`_layout.tsx`) ve `.skr`/SGT sorgularına `SYSTEM_PLACEHOLDER` koruması eklendi.

---

## 6. Fiziksel Cihaz (Xiaomi 13 Ultra + Phantom Mainnet) Test Kontrol Listesi

> **ADB Doğrulama Notu (2026-12-13):** Xiaomi 13 Ultra (`fbaba40c`, `ishtar`) USB üzerinden bağlandı; eski Fake Wallet (`com.solana.mobilewalletadapter.fakewallet`) kaldırıldı, resmi Google Play Store üzerinden **Phantom (`app.phantom`)** kuruldu ve aşağıdaki donanım akışları canlı doğrulandı:

- [x] **1. Kurulum:** `app-release.apk` (`SHA-256: 0757D9CC...F9698`, `versionCode=3`, `versionName=1.0.0`, `CN=Exit Alarm`) `adb install -r -g` ile temiz kuruldu ve `POST_NOTIFICATIONS` izni tanımlandı.
- [x] **2. Varsayılan Mainnet & MWA Doğrulama:** Uygulama `MAINNET` seçili açıldı -> resmi **Phantom (`app.phantom`)** ile MWA üzerinden bağlandı (`phantom-wallet · MAINNET · DV8uj4...S8FSDt`, canlı `/.well-known/assetlinks.json` HTTPS kimlik doğrulaması geçti).
- [x] **3. Gerçek Bakiye / X-Ray & 3-Sayı Dürüstlüğü:** Bağlı Mainnet cüzdan (`0.00 SOL · 0 SPL`) RPC hatası olmadan okundu; **X-Ray Any Solana Wallet (`Jupiter DAO / Active`)** ile canlı `72.04 SOL · 30 SPL` (`$4.2K`) ve **Demo Watchlist (Live CoinGecko)** ile `$238.32` Spot -> `~$227.88` Realizable Exit (`2` kritik havuz) doğrulandı.
- [x] **4. Çift Ana Ekran Widget'ı:** `dumpsys appwidget` ile hem **4×2 `ExitAlarmWidgetProvider`** hem **2×2 `ExitAlarmPanicWidgetProvider`** kaydı doğrulandı; `exit-alarm://panic-exit` deep-link'i **`Panic Exit All`** ekranını paralel Jupiter `/quote` kotalarıyla (`$90.00 -> ~81.03 USDC`) açtı.
- [x] **5. Kapalı Uygulama 10 sn `WorkManager` Alarmı:** `Alerts` -> **`Test Background Wakeup (10s, Works Closed)`** tetiklenip uygulama ana ekrana alındı; 10 sn sonra `exit-alarm-rug-alerts` kanalından (`importance=4`, `category=alarm`) **`RUG ALARM: HYPERBUL (100/100)`** bildirimi **`⚡ Exit 100% USDC`** ve **`📊 Risk Proof`** aksiyonlarıyla düştü, deep-link doğrudan **`Exit to USDC`** ekranını açtı.
- [x] **6. Share-Sheet & Pano Yakalama:** Android `ACTION_SEND` (`https://dexscreener.com/solana/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`) intent'i anında **`Risk Report · Bonk`** ekranını (`Spot Mark: $100.00`, `Pool Liquidity: $180.7K`, `Est. Real Exit: ~$99.59`, `Sell depth: $90.3K`) açtı.
- [x] **7. `TxGuard` + Canlı Jupiter Kotası & Gerçek Phantom MWA İmzası:** Canlı Jupiter Swap v1 kotası (`Exit BONK → USDC`, `25% / 50% / 100%`, `DEX Route: Whirlpool → Whirlpool → Deriverse`, `0.000%` price impact), cihaz içi `TxGuard` (`6/6` birim test) ve resmi **Phantom (`phantom-wallet`)** üzerinden gerçek Ed25519 MWA çıkış imzası (`Dry-Run Exit Signed via MWA!`, imza `xXVEvPKT...Bk2CA==`, **`Share Exit Proof`**) 0 SOL harcayarak tek onayda doğrulandı (cüzdanda gerçek `SOL` + token bulunduğunda aynı akış canlı Mainnet takası + Solscan doğrulaması olarak çalışır).
- [x] **8. Sıfır Çökme Denetimi:** `adb logcat -d *:E` içinde **`0 FATAL EXCEPTION`**, **`0 AndroidRuntime`**, **`0 ReactNativeJS`** doğrulandı.
- **Canlı `v1.0.0` Demo Videosu (2 dk 20 sn, Xiaomi 13 Ultra + Phantom Mainnet):** https://youtu.be/vY7DHZXKNhw
