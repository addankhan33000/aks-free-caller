# AKS Free Caller — Gateway API & WebSocket Documentation

## Authentication

- **Dashboard Users (RBAC):** `Authorization: Bearer <session_token>` returned by `POST /api/auth/login` or one-time `POST /api/auth/setup`. Roles: `admin`, `operator`. Tokens are held in memory on the web client (never stored in `localStorage`).
- **Android Bridge Devices:** `Authorization: Bearer aks_dev_<token>` or header `X-Device-Key: aks_dev_<token>`. Generated once in **Admin Panel → Device Registration** and stored as a SHA-256 hash on the server.

## REST Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server liveness and connected device counts |
| `GET` | `/api/auth/status` | Public | Returns `{ needsSetup, envPasscodeActive, hasAdminUser }` |
| `POST` | `/api/auth/setup` | Public (one-time) | Claims initial admin account when `ADMIN_PASSCODE` is unset and no admin exists |
| `POST` | `/api/auth/login` | Public | Sign in with `{ username, password }` (or `ADMIN_PASSCODE`) |
| `GET` | `/api/auth/me` | User | Verify active session |
| `POST` | `/api/auth/logout` | User | Revoke active session token |
| `GET/POST/DELETE` | `/api/users` | Admin | RBAC user management (`admin` / `operator`) |
| `GET/PUT` | `/api/settings` | User / Admin | Gateway settings, heartbeat interval, default SIM mode |
| `GET/POST/DELETE` | `/api/devices` | User / Admin | Register Android device (returns one-time `aks_dev_...` API key) |
| `POST` | `/api/devices/:id/rotate-token` | Admin | Rotate device token and kick stale socket |
| `POST` | `/api/device/heartbeat` | Device | Push battery, charging, Wi-Fi/mobile transport, permissions, and real SIM 1/2 snapshot |
| `GET` | `/api/sims` | User or Device | Returns actual installed SIM 1 & SIM 2 state (never fabricated) |
| `GET/POST/PUT/DELETE` | `/api/customers` | User | Customer contacts with preferred SIM and consent verification |
| `GET/POST/DELETE` | `/api/audio` | User / Admin | Upload MP3/WAV/WebM (`POST /api/audio/upload`), list, delete |
| `GET` | `/api/audio/:id/stream` | User or Device | Stream uploaded audio asset securely |
| `GET/PUT` | `/api/ivr` | User / Admin | Configure Welcome audio, language (`en`/`ur`/`both`), repeat count, DTMF 1/2/3 audio, consent flags, and gateway mode |
| `GET` | `/api/calls` | User | Call history from backend store |
| `POST` | `/api/calls/log` | User or Device | Persist call outcome record |
| `POST` | `/api/call/dial` | User | Dispatch user-authorized outgoing call via connected Android WebSocket (requires `consentConfirmed: true` when enabled) |
| `POST` | `/api/call/hangup\|mute\|speaker\|dtmf` | User | Forward active-call control command to connected device |
| `GET` | `/api/audit-logs` | Admin | Security & administrative audit trail |

## WebSocket Protocol (`wss://<host>/ws`)

After connecting, send an auth frame within 10 seconds:

### Android Device Auth
```json
{ "type": "auth", "role": "device", "token": "aks_dev_..." }
```

### Dashboard Auth
```json
{ "type": "auth", "role": "dashboard", "token": "<session_token>" }
```

### Device Heartbeat & Real SIM Report
```json
{
  "type": "heartbeat",
  "networkTransport": "wifi",
  "batteryLevel": 84,
  "isCharging": true,
  "appVersion": "1.0.0",
  "batteryOptimizationIgnored": true,
  "permissionsGranted": { "readPhoneState": true, "callPhone": true, "notifications": true },
  "sims": [
    {
      "slot": "SIM1",
      "slotIndex": 0,
      "isPresent": true,
      "subscriptionId": 1,
      "phoneAccountHandleId": "...",
      "operatorName": "Jazz",
      "networkAvailable": true,
      "networkType": "LTE",
      "signalLevel": 4,
      "isDefaultVoice": true
    }
  ]
}
```

### Server-to-Device Authorized Dial Command
```json
{
  "type": "call:command",
  "action": "dial",
  "commandId": "cmd_...",
  "phone": "+923001234567",
  "simSlot": "SIM1",
  "slotIndex": 0,
  "subscriptionId": 1,
  "phoneAccountHandleId": "...",
  "consentConfirmed": true,
  "requestedBy": "admin"
}
```
