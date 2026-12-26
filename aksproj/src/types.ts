export type CallStatus =
  | 'idle'
  | 'dialing'
  | 'ringing'
  | 'connected'
  | 'playing'
  | 'ended';

export type CallLogStatus =
  | 'completed'
  | 'failed'
  | 'stopped'
  | 'initiated'
  | 'rejected';

/** Actual physical SIM slot on dual-SIM hardware */
export type PhysicalSimSlot = 'SIM1' | 'SIM2';

/** User-selectable calling SIM preference */
export type DefaultSimMode = 'SIM1' | 'SIM2' | 'ASK';

/** Per-contact SIM override */
export type ContactSimChoice = 'DEFAULT' | 'SIM1' | 'SIM2';

export type GatewayHealth = 'checking' | 'connected' | 'offline';

export type AppView =
  | 'console'
  | 'customers'
  | 'ivr'
  | 'sim'
  | 'call'
  | 'reports'
  | 'admin';

export type UserRole = 'admin' | 'operator';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface ManagedUser extends AuthUser {
  createdAt: string;
}

/**
 * Real SIM state returned by an Android companion bridge (GET /api/sims or WS).
 * Never populated with mock/fake values when disconnected.
 */
export interface SimCardInfo {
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

export interface RegisteredDevice {
  id: string;
  name: string;
  model: string;
  androidVersion: string;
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
  sims: Record<PhysicalSimSlot, SimCardInfo>;
  createdAt: string;
}

export interface CustomerContact {
  id: string;
  name: string;
  phone: string;
  company: string;
  notes: string;
  preferredSim: ContactSimChoice;
  consentVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AudioLanguage = 'en' | 'ur' | 'both';
export type AudioCategory =
  | 'welcome'
  | 'dtmf_1'
  | 'dtmf_2'
  | 'dtmf_3'
  | 'fallback'
  | 'general';

export interface AudioAsset {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  language: AudioLanguage;
  category: AudioCategory;
  durationSec: number | null;
  uploadedBy: string;
  createdAt: string;
}

export interface IvrConfig {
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

export interface SystemSettings {
  publicGatewayUrl: string;
  heartbeatIntervalSec: number;
  reconnectBackoffMaxSec: number;
  requireUserConfirmationBeforeDial: boolean;
  defaultSimMode: DefaultSimMode;
  allowedOrigins: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  role: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface SimSlotSettings {
  customLabel: string;
  enabled: boolean;
}

export type SimSettingsMap = Record<PhysicalSimSlot, SimSlotSettings>;

export type ContactSimMap = Record<string, ContactSimChoice>;

export interface CallLog {
  id: string;
  number: string;
  ivr: string;
  simSlot: PhysicalSimSlot | 'UNASSIGNED';
  operatorName: string | null;
  phoneAccountHandleId: string | null;
  status: CallLogStatus;
  mode: 'live' | 'simulation';
  durationSec: number;
  timestamp: string;
}

export interface ToastNotice {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export const IVR_PRESETS = [
  {
    label: 'Sales & Support',
    value: 'Press 1: Sales | Press 2: Support | Auto-Loop',
  },
  {
    label: 'Order Confirmation',
    value: 'Press 1: Confirm Order | Press 2: Cancel | Repeat',
  },
  {
    label: 'Reminder Broadcast',
    value: 'Play Message Once | Hangup After Completion',
  },
] as const;

export const SAMPLE_NUMBERS = [
  '+923001234567',
  '+923019876543',
  '+923214567890',
  '+923335550199',
].join('\n');

export const DEFAULT_GATEWAY_URL = '';

export function createEmptySimCard(slot: PhysicalSimSlot): SimCardInfo {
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

export const DEFAULT_SIM_SETTINGS: SimSettingsMap = {
  SIM1: {customLabel: '', enabled: true},
  SIM2: {customLabel: '', enabled: true},
};

export function isSimAvailableForCall(
  info: SimCardInfo,
  settings: SimSlotSettings
): boolean {
  if (!settings.enabled) return false;
  if (!info.isPresent) return false;
  if (info.networkAvailable === false) return false;
  return true;
}
