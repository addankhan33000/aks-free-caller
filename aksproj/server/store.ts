import fs from 'node:fs';
import path from 'node:path';

export type UserRole = 'admin' | 'operator';
export type PhysicalSimSlot = 'SIM1' | 'SIM2';
export type AudioLanguage = 'en' | 'ur' | 'both';
export type AudioCategory =
  | 'welcome'
  | 'dtmf_1'
  | 'dtmf_2'
  | 'dtmf_3'
  | 'fallback'
  | 'general';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
}

export interface StoredSimInfo {
  slot: PhysicalSimSlot;
  slotIndex: 0 | 1;
  isPresent: boolean;
  subscriptionId: number | null;
  phoneAccountHandleId: string | null;
  operatorName: string | null;
  networkAvailable: boolean | null;
  networkType: string | null;
  signalLevel: number | null;
  signalDbm: number | null;
  isDefaultVoice: boolean;
  deviceNote: string | null;
}

export interface DeviceRecord {
  id: string;
  name: string;
  model: string;
  androidVersion: string;
  tokenHash: string;
  tokenPreview: string;
  isOnline: boolean;
  lastHeartbeatAt: string | null;
  networkTransport: 'wifi' | 'mobile' | 'offline' | 'unknown';
  batteryLevel: number | null;
  isCharging: boolean | null;
  appVersion: string | null;
  batteryOptimizationIgnored: boolean | null;
  permissionsGranted: {
    readPhoneState: boolean;
    callPhone: boolean;
    notifications: boolean;
  } | null;
  sims: Record<PhysicalSimSlot, StoredSimInfo>;
  createdAt: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  company: string;
  notes: string;
  preferredSim: 'DEFAULT' | PhysicalSimSlot;
  consentVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AudioAssetRecord {
  id: string;
  title: string;
  filename: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  language: AudioLanguage;
  category: AudioCategory;
  durationSec: number | null;
  uploadedBy: string;
  createdAt: string;
}

export interface IvrConfigRecord {
  welcomeAudioId: string | null;
  language: AudioLanguage;
  repeatCount: number;
  dtmf1AudioId: string | null;
  dtmf2AudioId: string | null;
  dtmf3AudioId: string | null;
  dtmf1Label: string;
  dtmf2Label: string;
  dtmf3Label: string;
  fallbackAudioId: string | null;
  consentRequired: boolean;
  consentDisclosureText: string;
  recordingConsentRequired: boolean;
  gatewayMode: 'gsm_hardware' | 'carrier_sip' | 'android_manual_only';
  updatedAt: string;
}

export interface CallLogRecord {
  id: string;
  number: string;
  customerName: string | null;
  deviceId: string | null;
  ivr: string;
  simSlot: PhysicalSimSlot | 'UNASSIGNED';
  operatorName: string | null;
  phoneAccountHandleId: string | null;
  status: 'completed' | 'failed' | 'stopped' | 'initiated' | 'rejected';
  mode: 'live' | 'simulation';
  durationSec: number;
  consentConfirmed: boolean;
  initiatedBy: string;
  timestamp: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actor: string;
  role: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface SystemSettingsRecord {
  publicGatewayUrl: string;
  heartbeatIntervalSec: number;
  reconnectBackoffMaxSec: number;
  requireUserConfirmationBeforeDial: boolean;
  defaultSimMode: 'SIM1' | 'SIM2' | 'ASK';
  allowedOrigins: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  devices: DeviceRecord[];
  customers: CustomerRecord[];
  audioAssets: AudioAssetRecord[];
  ivrConfig: IvrConfigRecord;
  callLogs: CallLogRecord[];
  auditLogs: AuditLogRecord[];
  settings: SystemSettingsRecord;
}

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');

export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

export function createEmptyStoredSim(slot: PhysicalSimSlot): StoredSimInfo {
  return {
    slot,
    slotIndex: slot === 'SIM1' ? 0 : 1,
    isPresent: false,
    subscriptionId: null,
    phoneAccountHandleId: null,
    operatorName: null,
    networkAvailable: null,
    networkType: null,
    signalLevel: null,
    signalDbm: null,
    isDefaultVoice: false,
    deviceNote: null,
  };
}

function createInitialDatabase(): DatabaseSchema {
  const now = new Date().toISOString();
  return {
    users: [],
    devices: [],
    customers: [],
    audioAssets: [],
    ivrConfig: {
      welcomeAudioId: null,
      language: 'both',
      repeatCount: 1,
      dtmf1AudioId: null,
      dtmf2AudioId: null,
      dtmf3AudioId: null,
      dtmf1Label: 'Sales',
      dtmf2Label: 'Support',
      dtmf3Label: 'Billing / Callback',
      fallbackAudioId: null,
      consentRequired: true,
      consentDisclosureText:
        'Calls are only initiated with explicit user authorization and customer consent in accordance with local telecom regulations.',
      recordingConsentRequired: true,
      gatewayMode: 'android_manual_only',
      updatedAt: now,
    },
    callLogs: [],
    auditLogs: [],
    settings: {
      publicGatewayUrl: process.env.APP_URL || '',
      heartbeatIntervalSec: 20,
      reconnectBackoffMaxSec: 60,
      requireUserConfirmationBeforeDial: true,
      defaultSimMode: 'ASK',
      allowedOrigins: '',
      updatedAt: now,
    },
  };
}

let cachedDb: DatabaseSchema | null = null;

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, {recursive: true});
  fs.mkdirSync(UPLOADS_DIR, {recursive: true});
}

export function getDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  ensureDirs();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      const base = createInitialDatabase();
      cachedDb = {
        ...base,
        ...parsed,
        ivrConfig: {...base.ivrConfig, ...(parsed.ivrConfig ?? {})},
        settings: {...base.settings, ...(parsed.settings ?? {})},
        users: Array.isArray(parsed.users) ? parsed.users : [],
        devices: Array.isArray(parsed.devices)
          ? parsed.devices.map((d) => ({...d, isOnline: false}))
          : [],
        customers: Array.isArray(parsed.customers) ? parsed.customers : [],
        audioAssets: Array.isArray(parsed.audioAssets) ? parsed.audioAssets : [],
        callLogs: Array.isArray(parsed.callLogs) ? parsed.callLogs : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
      return cachedDb;
    } catch {
      cachedDb = createInitialDatabase();
      saveDb();
      return cachedDb;
    }
  }
  cachedDb = createInitialDatabase();
  saveDb();
  return cachedDb;
}

export function saveDb(): void {
  if (!cachedDb) return;
  ensureDirs();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function addAuditLog(
  actor: string,
  role: string,
  action: string,
  detail: string
): void {
  const db = getDb();
  db.auditLogs.unshift({
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    actor,
    role,
    action,
    detail,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs.length = 500;
  }
  saveDb();
}
