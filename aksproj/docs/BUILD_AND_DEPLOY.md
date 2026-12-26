# AKS Free Caller — Build, Infinix Hot 8 Setup & Deployment Guide

## 1. Hardware & Carrier Reality Check

- **What works natively on Infinix Hot 8 (Android 9 / API 28, Dual SIM):**
  - Detecting actual installed SIM 1 & SIM 2 via `SubscriptionManager`.
  - Reading operator names, network availability, and signal level (where permissions allow) via `TelephonyManager`.
  - Placing user-authorized outgoing calls on the chosen SIM using `TelecomManager` + `PhoneAccountHandle`.
  - Ending calls on Android 9+ using `TelecomManager.endCall()` with `ANSWER_PHONE_CALLS`.
  - Persistent 24/7 WebSocket foreground service over Wi-Fi or mobile data with automatic reconnection, charging status, and battery monitoring.
- **What requires extra hardware or carrier support:**
  - **Automatic in-call IVR audio injection (Welcome / Urdu & English / DTMF 1-2-3):** Ordinary Android cellular calls do **not** provide a public API to inject arbitrary MP3/WAV audio directly into the cellular call microphone/uplink. True automated IVR requires either:
    1. A compatible **GSM/VoIP hardware gateway** (e.g., Yeastar, GoIP, Dinstar, or Asterisk/FreePBX + SIP trunk), OR
    2. A **carrier-supported cloud telephony/SIP API** (e.g., Twilio, Telnyx, or local Pakistani SIP provider).
  - **Recording remote call audio:** Android 9 restricts third-party call uplink/downlink recording without system privileges. Obtain explicit customer consent and use SIP/GSM gateway recording if required by law.

---

## 2. Build the Installable APK (Automated GitHub Actions or Local Android Studio)

### Option A — Automated GitHub Actions (Recommended)

1. Push this project to GitHub (`main` or `master` branch).
2. Open your repository on GitHub and click **Actions → Build AKS SIM Bridge Android APK**.
3. If it didn't start automatically, click **Run workflow**.
4. Once the build succeeds, scroll to **Artifacts** and download **`aks-sim-bridge-infinix-hot-8-apk`**.
5. Unzip the downloaded archive to get:
   - `AKS-SIM-Bridge-Infinix-Hot-8-Android9-debug.apk`
   - `AKS-SIM-Bridge-Infinix-Hot-8-Android9-debug.apk.sha256`

### Option B — Local Android Studio

1. Open **Android Studio** (Hedgehog or newer).
2. Choose **File → Open** and select the `android-bridge/` directory.
3. Let Gradle sync (Gradle 8.7, AGP 8.5.2, `compileSdk 34`, `targetSdk 28` for Android 9).
4. Build the debug APK:
   - Menu: **Build → Build Bundle(s) / APK(s) → Build APK(s)**
   - Or terminal inside `android-bridge/`:
     ```bash
     gradle assembleDebug --no-daemon --stacktrace
     ```
5. Output APK path:
   `android-bridge/app/build/outputs/apk/debug/app-debug.apk`
6. For production release, generate a signed APK via **Build → Generate Signed Bundle / APK**.

---

## 3. Install & Configure on Infinix Hot 8 X650C (Android 9 / XOS)

1. Enable **Developer Options → USB Debugging** on the Infinix Hot 8 (or copy the APK to internal storage and allow Install Unknown Apps).
2. Install via ADB:
   ```bash
   adb install -r AKS-SIM-Bridge-Infinix-Hot-8-Android9-debug.apk
   ```
   *(Or tap the APK file in **File Manager** on the Infinix Hot 8 to install.)*
3. Open **AKS SIM Bridge**:
   - Tap **Request Phone & Dual SIM Permissions** and grant **Phone** (`READ_PHONE_STATE`, `CALL_PHONE`, `ANSWER_PHONE_CALLS`).
   - Tap **Disable Battery Optimization** and allow unrestricted background usage.
4. **Infinix XOS 24/7 Background Checklist (Important):**
   - **Settings → Battery → App Power Consumption / Freeze**: Exclude **AKS SIM Bridge**.
   - **Phone Master → Auto-start Management**: Enable **AKS SIM Bridge**.
   - **Recent Apps**: Lock **AKS SIM Bridge** (pull down / tap lock icon).
   - Keep the phone on Wi-Fi + mobile data failover and connected to a charger.
5. Deploy the backend first and open its HTTPS URL. Sign in to the web app, go to **Admin Panel → Android Devices**, register **Infinix Hot 8**, and copy the returned Device ID (`dev_...`) and one-time API key (`aks_dev_...`).
6. Paste the deployed **HTTPS Gateway URL**, Device ID, and API key into the Android app, then tap **Save & Start 24/7 Bridge Service**. The API key is shown once; store it securely.
7. Tap **Send Heartbeat Now** to verify real Wi-Fi/Mobile Data transport, battery %, charging state, and SIM 1 / SIM 2 cards appear live in the web **Admin Panel** and **SIM Manager**.
8. Test both SIM 1 and SIM 2 directly on the physical Infinix Hot 8 before running live customer calls.

---

## 4. Deploy Backend & Web Application

1. Configure environment variables (see `.env.example`):
   - `ADMIN_PASSCODE` — strong server-side admin passcode (optional; otherwise claim password via first-run setup form).
   - `SESSION_SECRET` — random 64-char secret for signing session tokens.
   - `PORT=3000`
   - `DATA_DIR=/var/lib/aks-caller` (persistent disk volume).
2. Build frontend assets:
   ```bash
   npm install
   npm run build
   ```
3. Run production server behind **HTTPS** (Nginx / Caddy / Cloud Run):
   ```bash
   NODE_ENV=production node server.ts
   ```
4. Ensure your reverse proxy supports **WebSocket upgrades** on `/ws`:
   ```nginx
   location /ws {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
   }
   ```
5. For PostgreSQL migration, execute `database/schema.sql` against your database instance.
