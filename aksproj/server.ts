import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, {type Request, type Response} from 'express';
import multer from 'multer';
import {WebSocket, WebSocketServer} from 'ws';
import {
  authenticateDeviceToken,
  extractBearerToken,
  generateDeviceToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  requireAuthOrDevice,
  requireDevice,
  revokeSessionToken,
  sanitizeDevice,
  signSessionToken,
  verifyEnvAdminPasscode,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  UPLOADS_DIR,
  addAuditLog,
  createEmptyStoredSim,
  getDb,
  saveDb,
  type AudioCategory,
  type AudioLanguage,
  type DeviceRecord,
  type PhysicalSimSlot,
  type StoredSimInfo,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Initialize store & ensure directories exist
getDb();

const app = express();
app.set('trust proxy', 1);

// Basic security headers (do NOT set X-Frame-Options because AI Studio runs in an iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Scoped CORS: never wildcard on authenticated endpoints
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const db = getDb();
  const allowedList = db.settings.allowedOrigins
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.APP_URL) allowedList.push(process.env.APP_URL.trim());

  if (typeof origin === 'string' && allowedList.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Device-Key'
    );
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({limit: '1mb'}));

// Safe audio upload configuration
const ALLOWED_AUDIO_MIMES = new Map<string, string>([
  ['audio/mpeg', '.mp3'],
  ['audio/mp3', '.mp3'],
  ['audio/wav', '.wav'],
  ['audio/x-wav', '.wav'],
  ['audio/wave', '.wav'],
  ['audio/webm', '.webm'],
  ['audio/ogg', '.ogg'],
  ['audio/mp4', '.m4a'],
  ['audio/x-m4a', '.m4a'],
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, {recursive: true});
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_AUDIO_MIMES.get(file.mimetype.toLowerCase()) || '.audio';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const audioUpload = multer({
  storage,
  limits: {fileSize: 10 * 1024 * 1024}, // 10 MB max
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_AUDIO_MIMES.has(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Only MP3, WAV, WebM, OGG, or M4A audio files are allowed.'));
    }
  },
});

// Active WebSocket registries
const dashboardClients = new Set<WebSocket>();
const deviceSockets = new Map<string, WebSocket>();

function safeSend(ws: WebSocket | undefined, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore closed socket errors
  }
}

function broadcastToDashboards(type: string, data: unknown): void {
  const message = {type, data, ts: new Date().toISOString()};
  for (const ws of dashboardClients) {
    safeSend(ws, message);
  }
}

function normalizeSimPayload(
  raw: unknown,
  fallbackSlot: PhysicalSimSlot
): StoredSimInfo {
  if (!raw || typeof raw !== 'object') return createEmptyStoredSim(fallbackSlot);
  const obj = raw as Record<string, unknown>;
  const slot: PhysicalSimSlot =
    obj.slot === 'SIM2' || obj.slotIndex === 1 ? 'SIM2' : 'SIM1';
  return {
    slot,
    slotIndex: slot === 'SIM1' ? 0 : 1,
    isPresent: Boolean(obj.isPresent),
    subscriptionId:
      typeof obj.subscriptionId === 'number' && Number.isFinite(obj.subscriptionId)
        ? obj.subscriptionId
        : null,
    phoneAccountHandleId:
      typeof obj.phoneAccountHandleId === 'string' &&
      obj.phoneAccountHandleId.trim()
        ? obj.phoneAccountHandleId.trim().slice(0, 200)
        : null,
    operatorName:
      typeof obj.operatorName === 'string' && obj.operatorName.trim()
        ? obj.operatorName.trim().slice(0, 120)
        : null,
    networkAvailable:
      typeof obj.networkAvailable === 'boolean' ? obj.networkAvailable : null,
    networkType:
      typeof obj.networkType === 'string' && obj.networkType.trim()
        ? obj.networkType.trim().slice(0, 40)
        : null,
    signalLevel:
      typeof obj.signalLevel === 'number' && Number.isFinite(obj.signalLevel)
        ? Math.max(0, Math.min(4, Math.round(obj.signalLevel)))
        : null,
    signalDbm:
      typeof obj.signalDbm === 'number' && Number.isFinite(obj.signalDbm)
        ? Math.round(obj.signalDbm)
        : null,
    isDefaultVoice: Boolean(obj.isDefaultVoice),
    deviceNote:
      typeof obj.deviceNote === 'string' && obj.deviceNote.trim()
        ? obj.deviceNote.trim().slice(0, 300)
        : null,
  };
}

function getPrimaryOnlineDevice(): DeviceRecord | null {
  const db = getDb();
  const online = db.devices.filter((d) => d.isOnline);
  if (online.length === 0) return null;
  online.sort((a, b) =>
    (b.lastHeartbeatAt || '').localeCompare(a.lastHeartbeatAt || '')
  );
  return online[0];
}

function updateDeviceFromHeartbeat(
  device: DeviceRecord,
  payload: Record<string, unknown>
): void {
  device.isOnline = true;
  device.lastHeartbeatAt = new Date().toISOString();

  if (
    payload.networkTransport === 'wifi' ||
    payload.networkTransport === 'mobile' ||
    payload.networkTransport === 'offline'
  ) {
    device.networkTransport = payload.networkTransport;
  }
  if (
    typeof payload.batteryLevel === 'number' &&
    Number.isFinite(payload.batteryLevel)
  ) {
    device.batteryLevel = Math.max(
      0,
      Math.min(100, Math.round(payload.batteryLevel))
    );
  }
  if (typeof payload.isCharging === 'boolean') {
    device.isCharging = payload.isCharging;
  }
  if (typeof payload.appVersion === 'string') {
    device.appVersion = payload.appVersion.trim().slice(0, 40);
  }
  if (typeof payload.batteryOptimizationIgnored === 'boolean') {
    device.batteryOptimizationIgnored = payload.batteryOptimizationIgnored;
  }
  if (payload.permissionsGranted && typeof payload.permissionsGranted === 'object') {
    const p = payload.permissionsGranted as Record<string, unknown>;
    device.permissionsGranted = {
      readPhoneState: Boolean(p.readPhoneState),
      callPhone: Boolean(p.callPhone),
      notifications: Boolean(p.notifications),
    };
  }
  if (Array.isArray(payload.sims)) {
    let sim1 = createEmptyStoredSim('SIM1');
    let sim2 = createEmptyStoredSim('SIM2');
    for (const entry of payload.sims) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (e.slot === 'SIM1' || e.slotIndex === 0) {
        sim1 = normalizeSimPayload(e, 'SIM1');
      } else if (e.slot === 'SIM2' || e.slotIndex === 1) {
        sim2 = normalizeSimPayload(e, 'SIM2');
      }
    }
    device.sims = {SIM1: sim1, SIM2: sim2};
  }
  saveDb();

  broadcastToDashboards('device:status', sanitizeDevice(device));
  broadcastToDashboards('sims:updated', {
    deviceId: device.id,
    deviceName: device.name,
    sims: [device.sims.SIM1, device.sims.SIM2],
  });
}

// ---------- Health & Public Metadata ----------
app.get('/api/health', (_req: Request, res: Response) => {
  const db = getDb();
  const onlineDevices = db.devices.filter((d) => d.isOnline).length;
  res.json({
    ok: true,
    service: 'AKS Free Caller Gateway',
    timestamp: new Date().toISOString(),
    onlineDevices,
    totalDevices: db.devices.length,
    wsPath: '/ws',
  });
});

// ---------- Auth & First-Run Setup ----------
app.get('/api/auth/status', (_req: Request, res: Response) => {
  const db = getDb();
  const envConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const hasAdminUser = db.users.some((u) => u.role === 'admin');
  res.json({
    needsSetup: !envConfigured && !hasAdminUser,
    envPasscodeActive: envConfigured,
    hasAdminUser,
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  const db = getDb();
  const envConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const hasAdminUser = db.users.some((u) => u.role === 'admin');
  if (envConfigured || hasAdminUser) {
    res.status(409).json({
      error: 'Admin account is already initialized.',
    });
    return;
  }

  const username = String(req.body?.username || 'admin').trim().toLowerCase();
  const displayName = String(req.body?.displayName || 'Administrator').trim();
  const password = String(req.body?.password || '');

  if (username.length < 3 || username.length > 40) {
    res.status(400).json({error: 'Username must be 3–40 characters.'});
    return;
  }
  if (password.length < 8) {
    res
      .status(400)
      .json({error: 'Password must be at least 8 characters long.'});
    return;
  }

  const newUser = {
    id: `usr_${crypto.randomUUID()}`,
    username,
    displayName: displayName || username,
    role: 'admin' as const,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  db.users.push(newUser);
  saveDb();
  addAuditLog(username, 'admin', 'admin.setup', 'Initial admin account claimed.');

  const token = signSessionToken({
    userId: newUser.id,
    username: newUser.username,
    displayName: newUser.displayName,
    role: newUser.role,
  });

  res.status(201).json({
    token,
    user: {
      id: newUser.id,
      username: newUser.username,
      displayName: newUser.displayName,
      role: newUser.role,
    },
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!password) {
    res.status(400).json({error: 'Password is required.'});
    return;
  }

  // Env passcode always overrides claimed fallback hash for admin recovery/ops
  if (verifyEnvAdminPasscode(password)) {
    const token = signSessionToken({
      userId: 'env_admin',
      username: username || 'admin',
      displayName: 'System Administrator',
      role: 'admin',
    });
    addAuditLog(username || 'admin', 'admin', 'auth.login', 'Signed in via ADMIN_PASSCODE.');
    res.json({
      token,
      user: {
        id: 'env_admin',
        username: username || 'admin',
        displayName: 'System Administrator',
        role: 'admin',
      },
    });
    return;
  }

  const db = getDb();
  const user = db.users.find((u) => u.username === username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({error: 'Invalid username or password.'});
    return;
  }

  const token = signSessionToken({
    userId: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  });
  addAuditLog(user.username, user.role, 'auth.login', 'Signed in to dashboard.');

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    },
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({user: req.user});
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) revokeSessionToken(token);
  res.json({ok: true});
});

// ---------- User Management (Admin RBAC) ----------
app.get('/api/users', requireAdmin, (_req: Request, res: Response) => {
  const db = getDb();
  res.json({
    users: db.users.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      createdAt: u.createdAt,
    })),
  });
});

app.post('/api/users', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const displayName = String(req.body?.displayName || '').trim();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'admin' ? 'admin' : 'operator';

  if (username.length < 3 || username.length > 40) {
    res.status(400).json({error: 'Username must be 3–40 characters.'});
    return;
  }
  if (password.length < 8) {
    res.status(400).json({error: 'Password must be at least 8 characters.'});
    return;
  }

  const db = getDb();
  if (db.users.some((u) => u.username === username)) {
    res.status(409).json({error: 'Username already exists.'});
    return;
  }

  const user = {
    id: `usr_${crypto.randomUUID()}`,
    username,
    displayName: displayName || username,
    role: role as 'admin' | 'operator',
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  saveDb();
  addAuditLog(
    req.user!.username,
    req.user!.role,
    'user.create',
    `Created ${role} user "${username}".`
  );

  res.status(201).json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
    },
  });
});

app.delete('/api/users/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({error: 'User not found.'});
    return;
  }
  const target = db.users[idx];
  if (target.id === req.user?.userId) {
    res.status(400).json({error: 'You cannot delete your own account.'});
    return;
  }
  db.users.splice(idx, 1);
  saveDb();
  addAuditLog(
    req.user!.username,
    req.user!.role,
    'user.delete',
    `Removed user "${target.username}".`
  );
  res.json({ok: true});
});

// ---------- Settings ----------
app.get('/api/settings', requireAuth, (_req: Request, res: Response) => {
  res.json({settings: getDb().settings});
});

app.put('/api/settings', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const body = req.body || {};
  if (typeof body.publicGatewayUrl === 'string') {
    const trimmed = body.publicGatewayUrl.trim();
    if (trimmed) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Invalid protocol');
        }
        db.settings.publicGatewayUrl = trimmed.replace(/\/+$/, '');
      } catch {
        res.status(400).json({error: 'Invalid gateway URL format.'});
        return;
      }
    } else {
      db.settings.publicGatewayUrl = '';
    }
  }
  if (typeof body.heartbeatIntervalSec === 'number') {
    db.settings.heartbeatIntervalSec = Math.max(
      10,
      Math.min(120, Math.round(body.heartbeatIntervalSec))
    );
  }
  if (typeof body.reconnectBackoffMaxSec === 'number') {
    db.settings.reconnectBackoffMaxSec = Math.max(
      10,
      Math.min(300, Math.round(body.reconnectBackoffMaxSec))
    );
  }
  if (typeof body.requireUserConfirmationBeforeDial === 'boolean') {
    db.settings.requireUserConfirmationBeforeDial =
      body.requireUserConfirmationBeforeDial;
  }
  if (
    body.defaultSimMode === 'SIM1' ||
    body.defaultSimMode === 'SIM2' ||
    body.defaultSimMode === 'ASK'
  ) {
    db.settings.defaultSimMode = body.defaultSimMode;
  }
  if (typeof body.allowedOrigins === 'string') {
    db.settings.allowedOrigins = body.allowedOrigins.trim().slice(0, 500);
  }
  db.settings.updatedAt = new Date().toISOString();
  saveDb();
  addAuditLog(req.user!.username, req.user!.role, 'settings.update', 'Updated gateway settings.');
  res.json({settings: db.settings});
});

// ---------- Android Device Registration & Heartbeat ----------
app.get('/api/devices', requireAuth, (_req: Request, res: Response) => {
  const db = getDb();
  res.json({devices: db.devices.map(sanitizeDevice)});
});

app.post('/api/devices', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const model = String(req.body?.model || 'Infinix Hot 8').trim().slice(0, 80);
  const androidVersion = String(req.body?.androidVersion || '9 (API 28)')
    .trim()
    .slice(0, 40);

  if (!name) {
    res.status(400).json({error: 'Device name is required.'});
    return;
  }

  const {plainToken, tokenHash, tokenPreview} = generateDeviceToken();
  const device: DeviceRecord = {
    id: `dev_${crypto.randomUUID()}`,
    name,
    model,
    androidVersion,
    tokenHash,
    tokenPreview,
    isOnline: false,
    lastHeartbeatAt: null,
    networkTransport: 'unknown',
    batteryLevel: null,
    isCharging: null,
    appVersion: null,
    batteryOptimizationIgnored: null,
    permissionsGranted: null,
    sims: {
      SIM1: createEmptyStoredSim('SIM1'),
      SIM2: createEmptyStoredSim('SIM2'),
    },
    createdAt: new Date().toISOString(),
  };

  const db = getDb();
  db.devices.push(device);
  saveDb();
  addAuditLog(
    req.user!.username,
    req.user!.role,
    'device.register',
    `Registered Android device "${name}" (${model}, Android ${androidVersion}).`
  );
  broadcastToDashboards('device:status', sanitizeDevice(device));

  res.status(201).json({
    device: sanitizeDevice(device),
    apiKey: plainToken, // Shown once only; stored hashed on server
  });
});

app.post(
  '/api/devices/:id/rotate-token',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const device = db.devices.find((d) => d.id === req.params.id);
    if (!device) {
      res.status(404).json({error: 'Device not found.'});
      return;
    }

    const {plainToken, tokenHash, tokenPreview} = generateDeviceToken();
    device.tokenHash = tokenHash;
    device.tokenPreview = tokenPreview;
    device.isOnline = false;
    saveDb();

    // Disconnect old socket if active
    const existingWs = deviceSockets.get(device.id);
    if (existingWs) {
      existingWs.close(4001, 'Token rotated');
      deviceSockets.delete(device.id);
    }

    addAuditLog(
      req.user!.username,
      req.user!.role,
      'device.rotate_token',
      `Rotated API key for "${device.name}".`
    );
    broadcastToDashboards('device:status', sanitizeDevice(device));

    res.json({
      device: sanitizeDevice(device),
      apiKey: plainToken,
    });
  }
);

app.delete('/api/devices/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const idx = db.devices.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({error: 'Device not found.'});
    return;
  }
  const [removed] = db.devices.splice(idx, 1);
  saveDb();

  const existingWs = deviceSockets.get(removed.id);
  if (existingWs) {
    existingWs.close(4002, 'Device removed');
    deviceSockets.delete(removed.id);
  }
  addAuditLog(
    req.user!.username,
    req.user!.role,
    'device.delete',
    `Deleted device "${removed.name}".`
  );
  broadcastToDashboards('device:removed', {deviceId: removed.id});
  res.json({ok: true});
});

app.post(
  '/api/device/heartbeat',
  requireDevice,
  (req: AuthenticatedRequest, res: Response) => {
    updateDeviceFromHeartbeat(req.device!, req.body || {});
    res.json({
      ok: true,
      serverTime: new Date().toISOString(),
      nextHeartbeatSec: getDb().settings.heartbeatIntervalSec,
    });
  }
);

// ---------- Real SIM State Endpoint (never returns fake SIM info) ----------
app.get('/api/sims', requireAuthOrDevice, (_req: Request, res: Response) => {
  const primary = getPrimaryOnlineDevice();
  if (!primary) {
    res.json({
      connected: false,
      deviceId: null,
      deviceName: null,
      deviceModel: null,
      sims: [createEmptyStoredSim('SIM1'), createEmptyStoredSim('SIM2')],
    });
    return;
  }
  res.json({
    connected: true,
    deviceId: primary.id,
    deviceName: primary.name,
    deviceModel: primary.model,
    lastHeartbeatAt: primary.lastHeartbeatAt,
    sims: [primary.sims.SIM1, primary.sims.SIM2],
  });
});

// ---------- Customers CRUD ----------
app.get('/api/customers', requireAuth, (_req: Request, res: Response) => {
  res.json({customers: getDb().customers});
});

app.post('/api/customers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const phone = String(req.body?.phone || '').trim().slice(0, 40);
  const company = String(req.body?.company || '').trim().slice(0, 120);
  const notes = String(req.body?.notes || '').trim().slice(0, 500);
  const preferredSim =
    req.body?.preferredSim === 'SIM1' || req.body?.preferredSim === 'SIM2'
      ? req.body.preferredSim
      : 'DEFAULT';
  const consentVerified = Boolean(req.body?.consentVerified);

  if (!phone) {
    res.status(400).json({error: 'Customer phone number is required.'});
    return;
  }

  const now = new Date().toISOString();
  const customer = {
    id: `cst_${crypto.randomUUID()}`,
    name: name || phone,
    phone,
    company,
    notes,
    preferredSim: preferredSim as 'DEFAULT' | PhysicalSimSlot,
    consentVerified,
    createdAt: now,
    updatedAt: now,
  };
  const db = getDb();
  db.customers.unshift(customer);
  saveDb();
  broadcastToDashboards('customers:updated', {action: 'create', customer});
  res.status(201).json({customer});
});

app.put('/api/customers/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const customer = db.customers.find((c) => c.id === req.params.id);
  if (!customer) {
    res.status(404).json({error: 'Customer not found.'});
    return;
  }
  if (typeof req.body?.name === 'string') {
    customer.name = req.body.name.trim().slice(0, 120) || customer.phone;
  }
  if (typeof req.body?.phone === 'string' && req.body.phone.trim()) {
    customer.phone = req.body.phone.trim().slice(0, 40);
  }
  if (typeof req.body?.company === 'string') {
    customer.company = req.body.company.trim().slice(0, 120);
  }
  if (typeof req.body?.notes === 'string') {
    customer.notes = req.body.notes.trim().slice(0, 500);
  }
  if (
    req.body?.preferredSim === 'DEFAULT' ||
    req.body?.preferredSim === 'SIM1' ||
    req.body?.preferredSim === 'SIM2'
  ) {
    customer.preferredSim = req.body.preferredSim;
  }
  if (typeof req.body?.consentVerified === 'boolean') {
    customer.consentVerified = req.body.consentVerified;
  }
  customer.updatedAt = new Date().toISOString();
  saveDb();
  broadcastToDashboards('customers:updated', {action: 'update', customer});
  res.json({customer});
});

app.delete('/api/customers/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const idx = db.customers.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({error: 'Customer not found.'});
    return;
  }
  const [removed] = db.customers.splice(idx, 1);
  saveDb();
  broadcastToDashboards('customers:updated', {
    action: 'delete',
    id: removed.id,
  });
  res.json({ok: true});
});

// ---------- Audio Library & MP3/WAV Upload ----------
app.get('/api/audio', requireAuth, (_req: Request, res: Response) => {
  res.json({audioAssets: getDb().audioAssets});
});

app.post(
  '/api/audio/upload',
  requireAuth,
  (req: AuthenticatedRequest, res: Response, next) => {
    audioUpload.single('file')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({
          error:
            err instanceof Error ? err.message : 'Invalid audio upload.',
        });
        return;
      }
      next();
    });
  },
  (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({error: 'No audio file uploaded.'});
      return;
    }

    const validLangs: AudioLanguage[] = ['en', 'ur', 'both'];
    const validCats: AudioCategory[] = [
      'welcome',
      'dtmf_1',
      'dtmf_2',
      'dtmf_3',
      'fallback',
      'general',
    ];
    const language = validLangs.includes(req.body?.language)
      ? (req.body.language as AudioLanguage)
      : 'en';
    const category = validCats.includes(req.body?.category)
      ? (req.body.category as AudioCategory)
      : 'general';
    const title = String(req.body?.title || file.originalname)
      .trim()
      .slice(0, 120);
    const durationNum = Number(req.body?.durationSec);
    const durationSec =
      Number.isFinite(durationNum) && durationNum > 0 ? durationNum : null;

    const asset = {
      id: `audfile_${crypto.randomUUID()}`,
      title: title || 'Uploaded Audio',
      filename: path.basename(file.originalname).slice(0, 140),
      storedName: file.filename,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      language,
      category,
      durationSec,
      uploadedBy: req.user!.username,
      createdAt: new Date().toISOString(),
    };

    const db = getDb();
    db.audioAssets.unshift(asset);
    saveDb();
    addAuditLog(
      req.user!.username,
      req.user!.role,
      'audio.upload',
      `Uploaded "${asset.title}" (${asset.language}, ${asset.category}).`
    );
    broadcastToDashboards('audio:updated', {action: 'create', asset});
    res.status(201).json({asset});
  }
);

app.get('/api/audio/:id/stream', (req: Request, res: Response) => {
  const db = getDb();
  const asset = db.audioAssets.find((a) => a.id === req.params.id);
  if (!asset) {
    res.status(404).json({error: 'Audio asset not found.'});
    return;
  }

  // Allow auth via Bearer header or query token? Keep strictly header or public-read?
  // Require auth header when present or enforce auth check
  const token = extractBearerToken(req);
  if (!token || (!verifySessionToken(token) && !authenticateDeviceToken(token))) {
    res.status(401).json({error: 'Authentication required to stream audio.'});
    return;
  }

  const resolvedPath = path.resolve(UPLOADS_DIR, path.basename(asset.storedName));
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(403).json({error: 'Invalid file path.'});
    return;
  }
  if (!fs.existsSync(resolvedPath)) {
    res.status(404).json({error: 'Audio file missing on disk.'});
    return;
  }
  res.setHeader('Content-Type', asset.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(resolvedPath);
});

app.delete('/api/audio/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const idx = db.audioAssets.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({error: 'Audio asset not found.'});
    return;
  }
  const [removed] = db.audioAssets.splice(idx, 1);

  // Clear references in IVR config
  const ivr = db.ivrConfig;
  if (ivr.welcomeAudioId === removed.id) ivr.welcomeAudioId = null;
  if (ivr.dtmf1AudioId === removed.id) ivr.dtmf1AudioId = null;
  if (ivr.dtmf2AudioId === removed.id) ivr.dtmf2AudioId = null;
  if (ivr.dtmf3AudioId === removed.id) ivr.dtmf3AudioId = null;
  if (ivr.fallbackAudioId === removed.id) ivr.fallbackAudioId = null;

  saveDb();

  const resolvedPath = path.resolve(UPLOADS_DIR, path.basename(removed.storedName));
  if (
    resolvedPath.startsWith(UPLOADS_DIR + path.sep) &&
    fs.existsSync(resolvedPath)
  ) {
    fs.unlinkSync(resolvedPath);
  }
  addAuditLog(
    req.user!.username,
    req.user!.role,
    'audio.delete',
    `Deleted audio "${removed.title}".`
  );
  broadcastToDashboards('audio:updated', {action: 'delete', id: removed.id});
  res.json({ok: true});
});

// ---------- IVR Configuration ----------
app.get('/api/ivr', requireAuth, (_req: Request, res: Response) => {
  res.json({ivrConfig: getDb().ivrConfig});
});

app.put('/api/ivr', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const db = getDb();
  const body = req.body || {};
  const ivr = db.ivrConfig;

  const validAudioIds = new Set(db.audioAssets.map((a) => a.id));
  const checkAudio = (id: unknown): string | null =>
    typeof id === 'string' && validAudioIds.has(id) ? id : null;

  if ('welcomeAudioId' in body) ivr.welcomeAudioId = checkAudio(body.welcomeAudioId);
  if ('dtmf1AudioId' in body) ivr.dtmf1AudioId = checkAudio(body.dtmf1AudioId);
  if ('dtmf2AudioId' in body) ivr.dtmf2AudioId = checkAudio(body.dtmf2AudioId);
  if ('dtmf3AudioId' in body) ivr.dtmf3AudioId = checkAudio(body.dtmf3AudioId);
  if ('fallbackAudioId' in body)
    ivr.fallbackAudioId = checkAudio(body.fallbackAudioId);
  if (body.language === 'en' || body.language === 'ur' || body.language === 'both') {
    ivr.language = body.language;
  }
  if (typeof body.repeatCount === 'number') {
    ivr.repeatCount = Math.max(0, Math.min(5, Math.round(body.repeatCount)));
  }
  if (typeof body.dtmf1Label === 'string')
    ivr.dtmf1Label = body.dtmf1Label.trim().slice(0, 40) || 'Option 1';
  if (typeof body.dtmf2Label === 'string')
    ivr.dtmf2Label = body.dtmf2Label.trim().slice(0, 40) || 'Option 2';
  if (typeof body.dtmf3Label === 'string')
    ivr.dtmf3Label = body.dtmf3Label.trim().slice(0, 40) || 'Option 3';
  if (typeof body.consentRequired === 'boolean')
    ivr.consentRequired = body.consentRequired;
  if (typeof body.recordingConsentRequired === 'boolean')
    ivr.recordingConsentRequired = body.recordingConsentRequired;
  if (typeof body.consentDisclosureText === 'string')
    ivr.consentDisclosureText = body.consentDisclosureText.trim().slice(0, 600);
  if (
    body.gatewayMode === 'gsm_hardware' ||
    body.gatewayMode === 'carrier_sip' ||
    body.gatewayMode === 'android_manual_only'
  ) {
    ivr.gatewayMode = body.gatewayMode;
  }
  ivr.updatedAt = new Date().toISOString();
  saveDb();

  addAuditLog(req.user!.username, req.user!.role, 'ivr.update', 'Updated IVR configuration.');
  broadcastToDashboards('ivr:updated', ivr);
  res.json({ivrConfig: ivr});
});

// ---------- Call Dispatch & History ----------
app.get('/api/calls', requireAuth, (_req: Request, res: Response) => {
  res.json({calls: getDb().callLogs});
});

app.post(
  '/api/calls/log',
  requireAuthOrDevice,
  (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const body = req.body || {};
    const record = {
      id: `call_${crypto.randomUUID()}`,
      number: String(body.number || '').trim().slice(0, 40),
      customerName:
        typeof body.customerName === 'string'
          ? body.customerName.trim().slice(0, 120)
          : null,
      deviceId: req.device?.id ?? (typeof body.deviceId === 'string' ? body.deviceId : null),
      ivr: String(body.ivr || 'Standard Call').slice(0, 160),
      simSlot: (body.simSlot === 'SIM1' || body.simSlot === 'SIM2'
        ? body.simSlot
        : 'UNASSIGNED') as PhysicalSimSlot | 'UNASSIGNED',
      operatorName:
        typeof body.operatorName === 'string' ? body.operatorName.slice(0, 80) : null,
      phoneAccountHandleId:
        typeof body.phoneAccountHandleId === 'string'
          ? body.phoneAccountHandleId.slice(0, 160)
          : null,
      status: (['completed', 'failed', 'stopped', 'initiated', 'rejected'].includes(
        body.status
      )
        ? body.status
        : 'completed') as
        | 'completed'
        | 'failed'
        | 'stopped'
        | 'initiated'
        | 'rejected',
      mode: (body.mode === 'live' ? 'live' : 'simulation') as 'live' | 'simulation',
      durationSec:
        typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
          ? Math.max(0, body.durationSec)
          : 0,
      consentConfirmed: Boolean(body.consentConfirmed),
      initiatedBy: req.user?.username ?? req.device?.name ?? 'device',
      timestamp: new Date().toLocaleTimeString(),
      createdAt: new Date().toISOString(),
    };

    db.callLogs.unshift(record);
    if (db.callLogs.length > 1000) db.callLogs.length = 1000;
    saveDb();
    broadcastToDashboards('call:event', record);
    res.status(201).json({call: record});
  }
);

app.post(
  '/api/call/dial',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const phone = String(req.body?.phone || '').trim();
    const simSlot: PhysicalSimSlot =
      req.body?.simSlot === 'SIM2' ? 'SIM2' : 'SIM1';
    const consentConfirmed = Boolean(req.body?.consentConfirmed);
    const requestedDeviceId =
      typeof req.body?.deviceId === 'string' ? req.body.deviceId : null;

    if (!phone || !/^\+?[0-9][0-9\s\-().]{5,20}$/.test(phone)) {
      res.status(400).json({error: 'Valid phone number is required.'});
      return;
    }

    if (db.ivrConfig.consentRequired && !consentConfirmed) {
      res.status(400).json({
        error: 'Explicit user authorization and consent confirmation is required before dialing.',
      });
      return;
    }

    const device = requestedDeviceId
      ? db.devices.find((d) => d.id === requestedDeviceId && d.isOnline) ?? null
      : getPrimaryOnlineDevice();

    if (!device) {
      res.status(503).json({
        error: 'No Android SIM bridge device is currently connected.',
        code: 'device_offline',
      });
      return;
    }

    const ws = deviceSockets.get(device.id);
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      res.status(503).json({
        error: `Device "${device.name}" WebSocket channel is not active.`,
        code: 'socket_offline',
      });
      return;
    }

    const simInfo = device.sims[simSlot];
    const commandId = `cmd_${crypto.randomUUID()}`;
    safeSend(ws, {
      type: 'call:command',
      action: 'dial',
      commandId,
      phone,
      simSlot,
      slotIndex: simInfo.slotIndex,
      subscriptionId: simInfo.subscriptionId,
      phoneAccountHandleId: simInfo.phoneAccountHandleId,
      consentConfirmed: true,
      requestedBy: req.user!.username,
    });

    addAuditLog(
      req.user!.username,
      req.user!.role,
      'call.dial',
      `Dispatched authorized dial request to ${phone} via ${device.name} (${simSlot}).`
    );

    res.json({
      ok: true,
      commandId,
      deviceId: device.id,
      deviceName: device.name,
      simSlot,
      operatorName: simInfo.operatorName,
    });
  }
);

for (const action of ['hangup', 'mute', 'speaker', 'dtmf'] as const) {
  app.post(
    `/api/call/${action}`,
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const device = getPrimaryOnlineDevice();
      if (!device) {
        res.status(503).json({
          error: 'No connected Android device.',
          code: 'device_offline',
        });
        return;
      }
      const ws = deviceSockets.get(device.id);
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        res.status(503).json({error: 'Device socket is offline.'});
        return;
      }
      safeSend(ws, {
        type: 'call:command',
        action,
        commandId: `cmd_${crypto.randomUUID()}`,
        payload: req.body || {},
      });
      res.json({ok: true, action, deviceId: device.id});
    }
  );
}

app.get('/api/audit-logs', requireAdmin, (_req: Request, res: Response) => {
  res.json({auditLogs: getDb().auditLogs});
});

// ---------- Deliverable Files Viewer (Allowlisted static project artifacts) ----------
const DELIVERABLE_FILES: Record<string, string> = {
  'database/schema.sql': 'database/schema.sql',
  'docs/API_DOCS.md': 'docs/API_DOCS.md',
  'docs/BUILD_AND_DEPLOY.md': 'docs/BUILD_AND_DEPLOY.md',
  '.github/workflows/build-aks-sim-bridge-apk.yml':
    '.github/workflows/build-aks-sim-bridge-apk.yml',
  'android-bridge/gradle.properties': 'android-bridge/gradle.properties',
  'android-bridge/gradle/wrapper/gradle-wrapper.properties':
    'android-bridge/gradle/wrapper/gradle-wrapper.properties',
  'android-bridge/settings.gradle': 'android-bridge/settings.gradle',
  'android-bridge/build.gradle': 'android-bridge/build.gradle',
  'android-bridge/app/build.gradle': 'android-bridge/app/build.gradle',
  'android-bridge/app/proguard-rules.pro': 'android-bridge/app/proguard-rules.pro',
  'android-bridge/app/src/main/AndroidManifest.xml':
    'android-bridge/app/src/main/AndroidManifest.xml',
  'android-bridge/app/src/main/res/values/strings.xml':
    'android-bridge/app/src/main/res/values/strings.xml',
  'android-bridge/app/src/main/res/drawable/ic_launcher.xml':
    'android-bridge/app/src/main/res/drawable/ic_launcher.xml',
  'android-bridge/app/src/main/java/com/aks/freecaller/bridge/MainActivity.java':
    'android-bridge/app/src/main/java/com/aks/freecaller/bridge/MainActivity.java',
  'android-bridge/app/src/main/java/com/aks/freecaller/bridge/DeviceTelemetry.java':
    'android-bridge/app/src/main/java/com/aks/freecaller/bridge/DeviceTelemetry.java',
  'android-bridge/app/src/main/java/com/aks/freecaller/bridge/SimHelper.java':
    'android-bridge/app/src/main/java/com/aks/freecaller/bridge/SimHelper.java',
  'android-bridge/app/src/main/java/com/aks/freecaller/bridge/BridgeForegroundService.java':
    'android-bridge/app/src/main/java/com/aks/freecaller/bridge/BridgeForegroundService.java',
  'android-bridge/app/src/main/java/com/aks/freecaller/bridge/BootReceiver.java':
    'android-bridge/app/src/main/java/com/aks/freecaller/bridge/BootReceiver.java',
};

app.get('/api/bridge/files', (_req: Request, res: Response) => {
  const rootDir = path.resolve(process.cwd());
  const available = Object.keys(DELIVERABLE_FILES).filter((key) => {
    const target = path.resolve(rootDir, DELIVERABLE_FILES[key]);
    return target.startsWith(rootDir + path.sep) && fs.existsSync(target);
  });
  res.json({files: available});
});

app.get('/api/bridge/file', (req: Request, res: Response) => {
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const rel = DELIVERABLE_FILES[name];
  if (!rel) {
    res.status(404).json({error: 'File not found in deliverable manifest.'});
    return;
  }
  const rootDir = path.resolve(process.cwd());
  const target = path.resolve(rootDir, rel);
  if (!target.startsWith(rootDir + path.sep) || !fs.existsSync(target)) {
    res.status(404).json({error: 'File not found.'});
    return;
  }
  res.json({name, content: fs.readFileSync(target, 'utf8')});
});

// ---------- HTTP + WebSocket Server ----------
const server = http.createServer(app);
const wss = new WebSocketServer({server, path: '/ws'});

wss.on('connection', (ws: WebSocket) => {
  let authed = false;
  let role: 'dashboard' | 'device' | null = null;
  let deviceId: string | null = null;
  let isAlive = true;

  const authTimeout = setTimeout(() => {
    if (!authed) {
      ws.close(4000, 'Authentication timeout');
    }
  }, 10000);

  ws.on('pong', () => {
    isAlive = true;
  });

  ws.on('message', (rawData) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
    } catch {
      safeSend(ws, {type: 'error', message: 'Invalid JSON frame.'});
      return;
    }

    if (!authed) {
      if (msg.type !== 'auth' || typeof msg.token !== 'string') {
        safeSend(ws, {type: 'error', message: 'Authenticate first.'});
        return;
      }

      if (msg.role === 'device') {
        const device = authenticateDeviceToken(msg.token);
        if (!device) {
          ws.close(4001, 'Invalid device API key');
          return;
        }
        authed = true;
        role = 'device';
        deviceId = device.id;
        clearTimeout(authTimeout);

        const prev = deviceSockets.get(device.id);
        if (prev && prev !== ws) prev.close(4003, 'Replaced by new connection');
        deviceSockets.set(device.id, ws);
        device.isOnline = true;
        device.lastHeartbeatAt = new Date().toISOString();
        saveDb();

        safeSend(ws, {
          type: 'auth:ok',
          role: 'device',
          deviceId: device.id,
          heartbeatIntervalSec: getDb().settings.heartbeatIntervalSec,
        });
        broadcastToDashboards('device:status', sanitizeDevice(device));
        return;
      }

      const session = verifySessionToken(msg.token);
      if (!session) {
        ws.close(4001, 'Invalid session token');
        return;
      }
      authed = true;
      role = 'dashboard';
      clearTimeout(authTimeout);
      dashboardClients.add(ws);

      const db = getDb();
      const primary = getPrimaryOnlineDevice();
      safeSend(ws, {
        type: 'init',
        role: 'dashboard',
        devices: db.devices.map(sanitizeDevice),
        sims: primary
          ? [primary.sims.SIM1, primary.sims.SIM2]
          : [createEmptyStoredSim('SIM1'), createEmptyStoredSim('SIM2')],
        connectedDeviceId: primary?.id ?? null,
      });
      return;
    }

    // Authenticated device messages
    if (role === 'device' && deviceId) {
      const db = getDb();
      const device = db.devices.find((d) => d.id === deviceId);
      if (!device) return;

      if (msg.type === 'heartbeat' || msg.type === 'sims:report') {
        updateDeviceFromHeartbeat(device, msg);
        safeSend(ws, {type: 'heartbeat:ack', serverTime: new Date().toISOString()});
      } else if (msg.type === 'call:event') {
        const evt = (msg.data || msg) as Record<string, unknown>;
        broadcastToDashboards('call:event', {
          deviceId: device.id,
          deviceName: device.name,
          ...evt,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
      return;
    }

    // Dashboard ping
    if (role === 'dashboard' && msg.type === 'ping') {
      safeSend(ws, {type: 'pong', ts: new Date().toISOString()});
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    if (role === 'dashboard') {
      dashboardClients.delete(ws);
    } else if (role === 'device' && deviceId) {
      if (deviceSockets.get(deviceId) === ws) {
        deviceSockets.delete(deviceId);
        const db = getDb();
        const device = db.devices.find((d) => d.id === deviceId);
        if (device) {
          device.isOnline = false;
          saveDb();
          broadcastToDashboards('device:status', sanitizeDevice(device));
          broadcastToDashboards('sims:updated', {
            deviceId: null,
            deviceName: null,
            sims: [createEmptyStoredSim('SIM1'), createEmptyStoredSim('SIM2')],
          });
        }
      }
    }
  });

  // Track liveness on the socket instance
  (ws as WebSocket & {isAlive?: boolean}).isAlive = isAlive;
});

const wsPingTimer = setInterval(() => {
  for (const ws of wss.clients) {
    const ext = ws as WebSocket & {isAlive?: boolean};
    if (ext.isAlive === false) {
      ws.terminate();
      continue;
    }
    ext.isAlive = false;
    ws.ping();
  }
}, 25000);

wss.on('close', () => {
  clearInterval(wsPingTimer);
});

// Mount Vite middleware in dev or serve built assets in production
async function startServer() {
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/|\/ws).*/, (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AKS Free Caller server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
