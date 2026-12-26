import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';
import {getDb, type DeviceRecord, type UserRole} from './store.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export interface SessionPayload {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  user?: SessionPayload;
  device?: DeviceRecord;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    return (
      expected.length === actual.length &&
      crypto.timingSafeEqual(expected, actual)
    );
  } catch {
    return false;
  }
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateDeviceToken(): {
  plainToken: string;
  tokenHash: string;
  tokenPreview: string;
} {
  const raw = crypto.randomBytes(24).toString('base64url');
  const plainToken = `aks_dev_${raw}`;
  const tokenHash = hashDeviceToken(plainToken);
  const tokenPreview = `${plainToken.slice(0, 12)}...${plainToken.slice(-4)}`;
  return {plainToken, tokenHash, tokenPreview};
}

function base64UrlEncode(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

const revokedTokens = new Set<string>();

export function signSessionToken(
  user: Omit<SessionPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 12
): string {
  const payload: SessionPayload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (
      typeof payload.exp !== 'number' ||
      payload.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  if (token) revokedTokens.add(token);
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const deviceHeader = req.headers['x-device-key'];
  if (typeof deviceHeader === 'string' && deviceHeader.trim()) {
    return deviceHeader.trim();
  }
  return null;
}

export function authenticateDeviceToken(token: string): DeviceRecord | null {
  if (!token || !token.startsWith('aks_dev_')) return null;
  const hash = hashDeviceToken(token);
  const hashBuf = Buffer.from(hash, 'hex');
  const db = getDb();
  for (const device of db.devices) {
    try {
      const storedBuf = Buffer.from(device.tokenHash, 'hex');
      if (
        storedBuf.length === hashBuf.length &&
        crypto.timingSafeEqual(storedBuf, hashBuf)
      ) {
        return device;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({error: 'Authentication required.'});
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({error: 'Invalid or expired session token.'});
    return;
  }
  req.user = session;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({error: 'Admin privileges required.'});
      return;
    }
    next();
  });
}

export function requireDevice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({error: 'Device API key required.'});
    return;
  }
  const device = authenticateDeviceToken(token);
  if (!device) {
    res.status(401).json({error: 'Invalid device API key.'});
    return;
  }
  req.device = device;
  next();
}

export function requireAuthOrDevice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({error: 'Authentication required.'});
    return;
  }
  const device = authenticateDeviceToken(token);
  if (device) {
    req.device = device;
    next();
    return;
  }
  const session = verifySessionToken(token);
  if (session) {
    req.user = session;
    next();
    return;
  }
  res.status(401).json({error: 'Invalid credentials.'});
}

export function sanitizeDevice(device: DeviceRecord) {
  return {
    id: device.id,
    name: device.name,
    model: device.model,
    androidVersion: device.androidVersion,
    tokenPreview: device.tokenPreview,
    isOnline: device.isOnline,
    lastHeartbeatAt: device.lastHeartbeatAt,
    networkTransport: device.networkTransport,
    batteryLevel: device.batteryLevel,
    isCharging: device.isCharging,
    appVersion: device.appVersion,
    batteryOptimizationIgnored: device.batteryOptimizationIgnored,
    permissionsGranted: device.permissionsGranted,
    sims: device.sims,
    createdAt: device.createdAt,
  };
}
