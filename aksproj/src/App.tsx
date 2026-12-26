/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Play, Square, Trash2, X} from 'lucide-react';
import {AdminView} from './components/AdminView';
import {CallScreenView} from './components/CallScreenView';
import {CustomersView} from './components/CustomersView';
import {GatewayPanel} from './components/GatewayPanel';
import {IvrLibraryView} from './components/IvrLibraryView';
import {LiveMonitor} from './components/LiveMonitor';
import {QueueAudioPanel} from './components/QueueAudioPanel';
import {ReportsTable} from './components/ReportsTable';
import {SimManagerView} from './components/SimManagerView';
import {SimPickerModal} from './components/SimPickerModal';
import {
  DEFAULT_GATEWAY_URL,
  DEFAULT_SIM_SETTINGS,
  SAMPLE_NUMBERS,
  createEmptySimCard,
  isSimAvailableForCall,
  type AppView,
  type AudioAsset,
  type AuthUser,
  type CallLog,
  type CallStatus,
  type ContactSimChoice,
  type ContactSimMap,
  type CustomerContact,
  type DefaultSimMode,
  type GatewayHealth,
  type IvrConfig,
  type PhysicalSimSlot,
  type RegisteredDevice,
  type SimCardInfo,
  type SimSettingsMap,
  type SystemSettings,
  type ToastNotice,
} from './types';
import {playDtmfTone} from './utils/dtmf';
import {
  isValidGatewayUrl,
  normalizeGatewayBase,
  parsePhoneQueue,
} from './utils/phone';

const STORAGE_KEYS = {
  apiUrl: 'aks_gateway_url',
  defaultSimMode: 'aks_default_sim_mode',
  rememberPreferredSim: 'aks_remember_preferred_sim',
  askBeforeOutgoing: 'aks_ask_before_outgoing',
  simSettings: 'aks_sim_settings',
  contactSimMap: 'aks_contact_sim_map',
  numbers: 'aks_numbers_queue',
  ivrMode: 'aks_ivr_mode',
  postAudioDelay: 'aks_post_audio_delay',
  logs: 'aks_call_logs',
} as const;

const DEFAULT_IVR_MODE = 'Press 1: Sales | Press 2: Support | Auto-Loop';
const DEFAULT_INITIAL_NUMBERS = '+923001234567\n+923019876543';

function readStoredString(key: string, fallback: string): string {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function readStoredLogs(): CallLog[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.logs);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const rec = item as Partial<CallLog>;
      return {
        id: String(rec.id ?? Date.now()),
        number: String(rec.number ?? '-'),
        ivr: String(rec.ivr ?? 'Default IVR'),
        simSlot:
          rec.simSlot === 'SIM1' || rec.simSlot === 'SIM2'
            ? rec.simSlot
            : 'UNASSIGNED',
        operatorName:
          typeof rec.operatorName === 'string' ? rec.operatorName : null,
        phoneAccountHandleId:
          typeof rec.phoneAccountHandleId === 'string'
            ? rec.phoneAccountHandleId
            : null,
        status:
          rec.status === 'completed' ||
          rec.status === 'failed' ||
          rec.status === 'stopped' ||
          rec.status === 'initiated' ||
          rec.status === 'rejected'
            ? rec.status
            : 'completed',
        mode: rec.mode === 'live' ? 'live' : 'simulation',
        durationSec:
          typeof rec.durationSec === 'number' ? rec.durationSec : 0,
        timestamp: String(rec.timestamp ?? ''),
      };
    });
  } catch {
    return [];
  }
}

function readStoredDefaultSimMode(): DefaultSimMode {
  const remember = readStoredBoolean(STORAGE_KEYS.rememberPreferredSim, true);
  if (!remember) return 'ASK';
  const val = readStoredString(STORAGE_KEYS.defaultSimMode, 'ASK');
  if (val === 'SIM1' || val === 'SIM2' || val === 'ASK') return val;
  return 'ASK';
}

function readStoredSimSettings(): SimSettingsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.simSettings);
    if (!raw) return DEFAULT_SIM_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SimSettingsMap>;
    return {
      SIM1: {
        customLabel:
          typeof parsed.SIM1?.customLabel === 'string'
            ? parsed.SIM1.customLabel
            : '',
        enabled:
          typeof parsed.SIM1?.enabled === 'boolean' ? parsed.SIM1.enabled : true,
      },
      SIM2: {
        customLabel:
          typeof parsed.SIM2?.customLabel === 'string'
            ? parsed.SIM2.customLabel
            : '',
        enabled:
          typeof parsed.SIM2?.enabled === 'boolean' ? parsed.SIM2.enabled : true,
      },
    };
  } catch {
    return DEFAULT_SIM_SETTINGS;
  }
}

function readStoredContactSimMap(): ContactSimMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.contactSimMap);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: ContactSimMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'SIM1' || v === 'SIM2' || v === 'DEFAULT') {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function readStoredDelay(): number {
  const raw = Number(readStoredString(STORAGE_KEYS.postAudioDelay, '1.5'));
  return Number.isFinite(raw) ? Math.max(0, Math.min(60, raw)) : 1.5;
}

function normalizeIncomingSim(
  raw: unknown,
  fallbackSlot: PhysicalSimSlot
): SimCardInfo {
  if (!raw || typeof raw !== 'object') return createEmptySimCard(fallbackSlot);
  const obj = raw as Record<string, unknown>;
  const slot: PhysicalSimSlot =
    obj.slot === 'SIM2' || obj.slotIndex === 1 ? 'SIM2' : 'SIM1';
  return {
    slot,
    slotIndex: slot === 'SIM1' ? 0 : 1,
    isPresent: Boolean(obj.isPresent),
    subscriptionId:
      typeof obj.subscriptionId === 'number' ? obj.subscriptionId : null,
    phoneAccountHandleId:
      typeof obj.phoneAccountHandleId === 'string' &&
      obj.phoneAccountHandleId.trim()
        ? obj.phoneAccountHandleId.trim()
        : null,
    operatorName:
      typeof obj.operatorName === 'string' && obj.operatorName.trim()
        ? obj.operatorName.trim()
        : null,
    networkAvailable:
      typeof obj.networkAvailable === 'boolean' ? obj.networkAvailable : null,
    networkType:
      typeof obj.networkType === 'string' && obj.networkType.trim()
        ? obj.networkType.trim()
        : null,
    signalLevel:
      typeof obj.signalLevel === 'number' && Number.isFinite(obj.signalLevel)
        ? obj.signalLevel
        : null,
    signalDbm:
      typeof obj.signalDbm === 'number' && Number.isFinite(obj.signalDbm)
        ? obj.signalDbm
        : null,
    isDefaultVoice: Boolean(obj.isDefaultVoice),
    deviceNote:
      typeof obj.deviceNote === 'string' && obj.deviceNote.trim()
        ? obj.deviceNote.trim()
        : null,
  };
}

interface PendingDialPrompt {
  title: string;
  targetDescription: string;
  queue: string[];
  initialSlot: PhysicalSimSlot;
  switchToCallScreen: boolean;
}

const NAV_ITEMS: Array<{id: AppView; label: string}> = [
  {id: 'console', label: 'Console'},
  {id: 'customers', label: 'Customers'},
  {id: 'ivr', label: 'IVR Audio'},
  {id: 'sim', label: 'SIMs'},
  {id: 'call', label: 'Call Screen'},
  {id: 'reports', label: 'Reports'},
  {id: 'admin', label: 'Admin'},
];

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('console');

  // Auth session strictly in memory (never stored in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  // Live WebSocket & Backend state
  const [wsConnected, setWsConnected] = useState(false);
  const [devices, setDevices] = useState<RegisteredDevice[]>([]);
  const [customers, setCustomers] = useState<CustomerContact[]>([]);
  const [audioAssets, setAudioAssets] = useState<AudioAsset[]>([]);
  const [ivrConfig, setIvrConfig] = useState<IvrConfig | null>(null);
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(
    null
  );

  // Optional external gateway URL (blank defaults to integrated same-origin backend)
  const [apiUrl, setApiUrl] = useState(() =>
    readStoredString(STORAGE_KEYS.apiUrl, DEFAULT_GATEWAY_URL)
  );
  const [apiKey, setApiKey] = useState('');
  const [gatewayHealth, setGatewayHealth] = useState<GatewayHealth>('offline');
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [checkCounter, setCheckCounter] = useState(0);

  // Real Dual SIM state (never fabricated — empty when no Android bridge connected)
  const [simCards, setSimCards] = useState<
    Record<PhysicalSimSlot, SimCardInfo>
  >(() => ({
    SIM1: createEmptySimCard('SIM1'),
    SIM2: createEmptySimCard('SIM2'),
  }));
  const [isSyncingSims, setIsSyncingSims] = useState(false);
  const [simLastSyncedAt, setSimLastSyncedAt] = useState<string | null>(null);
  const [simSyncError, setSimSyncError] = useState<string | null>(null);

  // Dual SIM Preferences
  const [defaultSimMode, setDefaultSimMode] = useState<DefaultSimMode>(
    readStoredDefaultSimMode
  );
  const [rememberPreferredSim, setRememberPreferredSim] = useState<boolean>(
    () => readStoredBoolean(STORAGE_KEYS.rememberPreferredSim, true)
  );
  const [askBeforeOutgoing, setAskBeforeOutgoing] = useState<boolean>(() =>
    readStoredBoolean(STORAGE_KEYS.askBeforeOutgoing, true)
  );
  const [simSettings, setSimSettings] = useState<SimSettingsMap>(
    readStoredSimSettings
  );
  const [contactSimMap, setContactSimMap] = useState<ContactSimMap>(
    readStoredContactSimMap
  );

  // Queue & IVR settings
  const [numbersText, setNumbersText] = useState(() =>
    readStoredString(STORAGE_KEYS.numbers, DEFAULT_INITIAL_NUMBERS)
  );
  const [ivrMode, setIvrMode] = useState(() =>
    readStoredString(STORAGE_KEYS.ivrMode, DEFAULT_IVR_MODE)
  );
  const [postAudioDelaySec, setPostAudioDelaySec] =
    useState<number>(readStoredDelay);

  // Local audio upload / recording preview
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState('');
  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  const audioUrlRef = useRef<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  // Call runner & Call Screen state
  const [isRunning, setIsRunning] = useState(false);
  const [currentNumber, setCurrentNumber] = useState('-');
  const [activeSimSlot, setActiveSimSlot] = useState<PhysicalSimSlot>('SIM1');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [totalQueued, setTotalQueued] = useState(0);
  const [callStatus, setCallStatus] = useState<CallStatus>('idle');
  const [elapsedCallSec, setElapsedCallSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [dialedDigits, setDialedDigits] = useState('');
  const [logs, setLogs] = useState<CallLog[]>(readStoredLogs);

  const [pendingDial, setPendingDial] = useState<PendingDialPrompt | null>(
    null
  );

  const stopRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const cancelAudioWaitRef = useRef<(() => void) | null>(null);
  const callTimerRef = useRef<number | null>(null);

  const [confirmClear, setConfirmClear] = useState(false);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const pushToast = useCallback(
    (message: string, kind: ToastNotice['kind'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), {id, kind, message}]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4600);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    audioUrlRef.current = audioUrl;
  }, [audioUrl]);

  useEffect(() => {
    if (!isRunning && (defaultSimMode === 'SIM1' || defaultSimMode === 'SIM2')) {
      setActiveSimSlot(defaultSimMode);
    }
  }, [defaultSimMode, isRunning]);

  // Persist non-sensitive UI preferences locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.apiUrl, apiUrl);
    } catch {
      // ignore
    }
  }, [apiUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.rememberPreferredSim,
        String(rememberPreferredSim)
      );
      if (rememberPreferredSim) {
        localStorage.setItem(STORAGE_KEYS.defaultSimMode, defaultSimMode);
      }
    } catch {
      // ignore
    }
  }, [defaultSimMode, rememberPreferredSim]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.askBeforeOutgoing,
        String(askBeforeOutgoing)
      );
    } catch {
      // ignore
    }
  }, [askBeforeOutgoing]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.simSettings,
        JSON.stringify(simSettings)
      );
    } catch {
      // ignore
    }
  }, [simSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.contactSimMap,
        JSON.stringify(contactSimMap)
      );
    } catch {
      // ignore
    }
  }, [contactSimMap]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.numbers, numbersText);
    } catch {
      // ignore
    }
  }, [numbersText]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ivrMode, ivrMode);
    } catch {
      // ignore
    }
  }, [ivrMode]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.postAudioDelay,
        String(postAudioDelaySec)
      );
    } catch {
      // ignore
    }
  }, [postAudioDelaySec]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.logs, JSON.stringify(logs.slice(0, 500)));
    } catch {
      // ignore
    }
  }, [logs]);

  // Cleanup resources on unmount
  useEffect(() => {
    return () => {
      stopRef.current = true;
      abortRef.current?.abort();
      cancelAudioWaitRef.current?.();
      if (callTimerRef.current !== null) window.clearInterval(callTimerRef.current);
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
      }
      if (meterFrameRef.current !== null) {
        cancelAnimationFrame(meterFrameRef.current);
      }
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      audioContextRef.current?.close().catch(() => {});
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  // Load authenticated backend resources
  const refreshBackendData = useCallback(async () => {
    if (!authToken) return;
    const headers = {Authorization: `Bearer ${authToken}`};
    try {
      const [devRes, custRes, audRes, ivrRes, setRes, callRes, simRes] =
        await Promise.all([
          fetch('/api/devices', {headers}),
          fetch('/api/customers', {headers}),
          fetch('/api/audio', {headers}),
          fetch('/api/ivr', {headers}),
          fetch('/api/settings', {headers}),
          fetch('/api/calls', {headers}),
          fetch('/api/sims', {headers}),
        ]);

      if (devRes.ok) {
        const d = (await devRes.json()) as {devices?: RegisteredDevice[]};
        if (Array.isArray(d.devices)) setDevices(d.devices);
      }
      if (custRes.ok) {
        const d = (await custRes.json()) as {customers?: CustomerContact[]};
        if (Array.isArray(d.customers)) setCustomers(d.customers);
      }
      if (audRes.ok) {
        const d = (await audRes.json()) as {audioAssets?: AudioAsset[]};
        if (Array.isArray(d.audioAssets)) setAudioAssets(d.audioAssets);
      }
      if (ivrRes.ok) {
        const d = (await ivrRes.json()) as {ivrConfig?: IvrConfig};
        if (d.ivrConfig) setIvrConfig(d.ivrConfig);
      }
      if (setRes.ok) {
        const d = (await setRes.json()) as {settings?: SystemSettings};
        if (d.settings) setSystemSettings(d.settings);
      }
      if (callRes.ok) {
        const d = (await callRes.json()) as {calls?: CallLog[]};
        if (Array.isArray(d.calls) && d.calls.length > 0) setLogs(d.calls);
      }
      if (simRes.ok) {
        const d = (await simRes.json()) as {
          connected?: boolean;
          sims?: unknown[];
        };
        let next1 = createEmptySimCard('SIM1');
        let next2 = createEmptySimCard('SIM2');
        for (const item of d.sims ?? []) {
          const obj = item as Record<string, unknown>;
          if (obj.slot === 'SIM1' || obj.slotIndex === 0) {
            next1 = normalizeIncomingSim(obj, 'SIM1');
          } else if (obj.slot === 'SIM2' || obj.slotIndex === 1) {
            next2 = normalizeIncomingSim(obj, 'SIM2');
          }
        }
        setSimCards({SIM1: next1, SIM2: next2});
        setSimLastSyncedAt(new Date().toLocaleTimeString());
        setSimSyncError(null);
      }
    } catch {
      // Keep current state cleanly
    }
  }, [authToken]);

  useEffect(() => {
    if (authToken) refreshBackendData();
  }, [authToken, refreshBackendData]);

  // Live WebSocket dashboard connection with automatic exponential-backoff reconnect
  useEffect(() => {
    if (!authToken) {
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        ws?.send(
          JSON.stringify({
            type: 'auth',
            role: 'dashboard',
            token: authToken,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            devices?: RegisteredDevice[];
            sims?: unknown[];
            data?: Record<string, unknown>;
          };

          if (msg.type === 'init') {
            if (Array.isArray(msg.devices)) setDevices(msg.devices);
            if (Array.isArray(msg.sims)) {
              let s1 = createEmptySimCard('SIM1');
              let s2 = createEmptySimCard('SIM2');
              for (const item of msg.sims) {
                const obj = item as Record<string, unknown>;
                if (obj.slot === 'SIM1' || obj.slotIndex === 0)
                  s1 = normalizeIncomingSim(obj, 'SIM1');
                else if (obj.slot === 'SIM2' || obj.slotIndex === 1)
                  s2 = normalizeIncomingSim(obj, 'SIM2');
              }
              setSimCards({SIM1: s1, SIM2: s2});
              setSimLastSyncedAt(new Date().toLocaleTimeString());
            }
          } else if (msg.type === 'device:status' && msg.data) {
            const updated = msg.data as unknown as RegisteredDevice;
            setDevices((prev) => {
              const exists = prev.some((d) => d.id === updated.id);
              return exists
                ? prev.map((d) => (d.id === updated.id ? updated : d))
                : [updated, ...prev];
            });
          } else if (msg.type === 'device:removed' && msg.data) {
            const removedId = String(msg.data.deviceId || '');
            setDevices((prev) => prev.filter((d) => d.id !== removedId));
          } else if (msg.type === 'sims:updated' && msg.data) {
            const list = Array.isArray(msg.data.sims) ? msg.data.sims : [];
            let s1 = createEmptySimCard('SIM1');
            let s2 = createEmptySimCard('SIM2');
            for (const item of list) {
              const obj = item as Record<string, unknown>;
              if (obj.slot === 'SIM1' || obj.slotIndex === 0)
                s1 = normalizeIncomingSim(obj, 'SIM1');
              else if (obj.slot === 'SIM2' || obj.slotIndex === 1)
                s2 = normalizeIncomingSim(obj, 'SIM2');
            }
            setSimCards({SIM1: s1, SIM2: s2});
            setSimLastSyncedAt(new Date().toLocaleTimeString());
          } else if (msg.type === 'call:event' && msg.data) {
            const evt = msg.data as unknown as CallLog;
            if (evt.id && evt.number) {
              setLogs((prev) => {
                if (prev.some((l) => l.id === evt.id)) return prev;
                return [evt, ...prev];
              });
            }
          } else if (
            msg.type === 'customers:updated' ||
            msg.type === 'audio:updated' ||
            msg.type === 'ivr:updated'
          ) {
            refreshBackendData();
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (cancelled) return;
        attempt += 1;
        const delayMs = Math.min(30000, Math.pow(2, Math.min(attempt, 5)) * 1000);
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [authToken, refreshBackendData]);

  // Health check against integrated backend (or custom external URL if provided)
  const fetchRealSims = useCallback(
    async (signal?: AbortSignal) => {
      const useCustom = apiUrl.trim() && isValidGatewayUrl(apiUrl);
      const base = useCustom ? normalizeGatewayBase(apiUrl) : '';
      const tokenToSend = useCustom ? apiKey : authToken;

      setIsSyncingSims(true);
      setSimSyncError(null);
      try {
        const res = await fetch(`${base}/api/sims`, {
          headers: tokenToSend ? {Authorization: `Bearer ${tokenToSend}`} : {},
          signal,
        });
        if (res.status === 401) {
          setSimCards({
            SIM1: createEmptySimCard('SIM1'),
            SIM2: createEmptySimCard('SIM2'),
          });
          setSimLastSyncedAt(new Date().toLocaleTimeString());
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as {sims?: unknown[]} | unknown[];
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.sims)
            ? payload.sims
            : [];

        let nextSim1 = createEmptySimCard('SIM1');
        let nextSim2 = createEmptySimCard('SIM2');
        for (const entry of list) {
          if (!entry || typeof entry !== 'object') continue;
          const obj = entry as Record<string, unknown>;
          if (obj.slot === 'SIM1' || obj.slotIndex === 0)
            nextSim1 = normalizeIncomingSim(obj, 'SIM1');
          else if (obj.slot === 'SIM2' || obj.slotIndex === 1)
            nextSim2 = normalizeIncomingSim(obj, 'SIM2');
        }
        setSimCards({SIM1: nextSim1, SIM2: nextSim2});
        setSimLastSyncedAt(new Date().toLocaleTimeString());
      } catch (err) {
        if ((err as {name?: string})?.name === 'AbortError') return;
        setSimCards({
          SIM1: createEmptySimCard('SIM1'),
          SIM2: createEmptySimCard('SIM2'),
        });
        setSimLastSyncedAt(new Date().toLocaleTimeString());
        setSimSyncError('No live Android device reporting SIM information.');
      } finally {
        setIsSyncingSims(false);
      }
    },
    [apiUrl, apiKey, authToken]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const useCustom = apiUrl.trim() && isValidGatewayUrl(apiUrl);
    const base = useCustom ? normalizeGatewayBase(apiUrl) : '';

    const timer = window.setTimeout(
      async () => {
        if (!active) return;
        setGatewayHealth('checking');
        const timeoutId = window.setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch(`${base}/api/health`, {
            headers: useCustom && apiKey ? {Authorization: `Bearer ${apiKey}`} : {},
            signal: controller.signal,
          });
          if (!active) return;
          if (res.ok) {
            const data = (await res.json()) as {onlineDevices?: number};
            setGatewayHealth(
              (data.onlineDevices ?? 0) > 0 ? 'connected' : 'offline'
            );
            setLastCheckedAt(new Date().toLocaleTimeString());
            await fetchRealSims(controller.signal);
          } else {
            setGatewayHealth('offline');
            setLastCheckedAt(new Date().toLocaleTimeString());
          }
        } catch {
          if (active) {
            setGatewayHealth('offline');
            setLastCheckedAt(new Date().toLocaleTimeString());
          }
        } finally {
          window.clearTimeout(timeoutId);
        }
      },
      checkCounter === 0 ? 350 : 0
    );

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiUrl, apiKey, checkCounter, fetchRealSims]);

  // Reflect online device count directly in gatewayHealth when WS reports status changes
  const onlineDeviceCount = devices.filter((d) => d.isOnline).length;
  useEffect(() => {
    if (onlineDeviceCount > 0) {
      setGatewayHealth('connected');
    }
  }, [onlineDeviceCount]);

  const parsedQueue = useMemo(() => parsePhoneQueue(numbersText), [numbersText]);

  const {completedCount, failedCount, stoppedCount} = useMemo(() => {
    let completed = 0;
    let failed = 0;
    let stopped = 0;
    for (const log of logs) {
      if (log.status === 'completed' || log.status === 'initiated') completed += 1;
      else if (log.status === 'failed' || log.status === 'rejected') failed += 1;
      else stopped += 1;
    }
    return {
      completedCount: completed,
      failedCount: failed,
      stoppedCount: stopped,
    };
  }, [logs]);

  const replaceAudioUrl = useCallback((nextUrl: string | null, name = '') => {
    setAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
    setAudioName(name);
    setAudioDurationSec(null);
  }, []);

  const handleUploadAudio = useCallback(
    (file: File) => {
      const nextUrl = URL.createObjectURL(file);
      replaceAudioUrl(nextUrl, file.name);
      pushToast(`Loaded local preview: ${file.name}`, 'success');
    },
    [replaceAudioUrl, pushToast]
  );

  const handleRemoveAudio = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
    }
    replaceAudioUrl(null, '');
  }, [replaceAudioUrl]);

  const handleAudioLoadedMetadata = useCallback(() => {
    const dur = audioPlayerRef.current?.duration;
    if (typeof dur === 'number' && Number.isFinite(dur)) {
      setAudioDurationSec(dur);
    }
  }, []);

  const cleanupRecordingStreams = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (meterFrameRef.current !== null) {
      cancelAnimationFrame(meterFrameRef.current);
      meterFrameRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    mediaStreamRef.current = null;
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    setMicLevel(0);
    setRecordingSeconds(0);
  }, []);

  const startRecording = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      pushToast('Audio recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, {type: mimeType});
        const ext = mimeType.includes('ogg') ? 'ogg' : 'webm';
        replaceAudioUrl(
          URL.createObjectURL(blob),
          `ivr-recording-${Date.now()}.${ext}`
        );
        cleanupRecordingStreams();
        setIsRecording(false);
        pushToast('Recording saved for preview.', 'success');
      };
      try {
        const ctx = new AudioContext();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const updateMeter = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          setMicLevel(Math.min(1, sum / data.length / 90));
          meterFrameRef.current = requestAnimationFrame(updateMeter);
        };
        updateMeter();
      } catch {
        // ignore meter failure
      }
      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
      recorder.start();
      setIsRecording(true);
    } catch {
      cleanupRecordingStreams();
      pushToast('Microphone permission denied.', 'error');
    }
  }, [cleanupRecordingStreams, pushToast, replaceAudioUrl]);

  const stopRecording = useCallback(() => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingStreams();
      setIsRecording(false);
    }
  }, [cleanupRecordingStreams]);

  const handleImportQueueFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        setNumbersText((prev) =>
          prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()
        );
        pushToast(`Imported numbers from ${file.name}.`, 'success');
      } catch {
        pushToast('Could not read file.', 'error');
      }
    },
    [pushToast]
  );

  const handleDeduplicate = useCallback(() => {
    setNumbersText(parsedQueue.unique.join('\n'));
    pushToast(
      `Removed ${parsedQueue.duplicateCount} duplicate number${parsedQueue.duplicateCount === 1 ? '' : 's'}.`,
      'info'
    );
  }, [parsedQueue, pushToast]);

  const handleUpdateSimSetting = useCallback(
    (slot: PhysicalSimSlot, patch: Partial<SimSettingsMap[PhysicalSimSlot]>) => {
      setSimSettings((prev) => ({
        ...prev,
        [slot]: {...prev[slot], ...patch},
      }));
    },
    []
  );

  const handleContactSimChange = useCallback(
    (num: string, choice: ContactSimChoice) => {
      setContactSimMap((prev) => {
        if (choice === 'DEFAULT') {
          const next = {...prev};
          delete next[num];
          return next;
        }
        return {...prev, [num]: choice};
      });
    },
    []
  );

  const sleepCancellable = (ms: number, signal: AbortSignal) =>
    new Promise<boolean>((resolve) => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const onAbort = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      signal.addEventListener('abort', onAbort, {once: true});
    });

  const playAudioAndWait = async (signal: AbortSignal): Promise<boolean> => {
    if (!audioUrl || !audioPlayerRef.current) {
      return sleepCancellable(2500, signal);
    }
    const el = audioPlayerRef.current;
    el.currentTime = 0;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (completed: boolean) => {
        if (settled) return;
        settled = true;
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('error', onError);
        signal.removeEventListener('abort', onAbort);
        cancelAudioWaitRef.current = null;
        resolve(completed);
      };
      const onEnded = () => finish(true);
      const onError = () => finish(false);
      const onAbort = () => {
        el.pause();
        el.currentTime = 0;
        finish(false);
      };
      cancelAudioWaitRef.current = onAbort;
      el.addEventListener('ended', onEnded);
      el.addEventListener('error', onError);
      signal.addEventListener('abort', onAbort, {once: true});
      el.play().catch(() => {
        pushToast('Browser blocked audio autoplay; continuing preview.', 'warning');
        finish(true);
      });
    });
  };

  const sendGatewayControl = useCallback(
    async (
      endpoint: 'mute' | 'speaker' | 'dtmf',
      payload: Record<string, unknown>
    ) => {
      if (!authToken || onlineDeviceCount === 0) return;
      try {
        await fetch(`/api/call/${endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        });
      } catch {
        // Ignore transient errors
      }
    },
    [authToken, onlineDeviceCount]
  );

  const startCallTimer = () => {
    if (callTimerRef.current !== null) window.clearInterval(callTimerRef.current);
    setElapsedCallSec(0);
    const started = Date.now();
    callTimerRef.current = window.setInterval(() => {
      setElapsedCallSec((Date.now() - started) / 1000);
    }, 250);
    return started;
  };

  const stopCallTimer = () => {
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
  };

  const appendLog = (
    phone: string,
    slot: PhysicalSimSlot,
    status: CallLog['status'],
    mode: 'live' | 'simulation',
    startedAt: number,
    index: number
  ) => {
    const info = simCards[slot];
    const durationSec = Math.max(0, (Date.now() - startedAt) / 1000);
    const entry: CallLog = {
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      number: phone,
      ivr: ivrMode || 'Default IVR',
      simSlot: slot,
      operatorName: info.operatorName,
      phoneAccountHandleId: info.phoneAccountHandleId,
      status,
      mode,
      durationSec,
      timestamp: new Date().toLocaleTimeString(),
    };
    setLogs((prev) => [entry, ...prev]);

    if (authToken) {
      fetch('/api/calls/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({...entry, consentConfirmed: true}),
      }).catch(() => {});
    }
  };

  const executeDialQueue = async (
    queue: string[],
    forcedDefaultSlot: PhysicalSimSlot,
    overrideAllContacts: boolean
  ) => {
    if (isRecording) {
      pushToast('Stop recording before dialing.', 'warning');
      return;
    }

    const isLive = onlineDeviceCount > 0 && Boolean(authToken);
    const mode: 'live' | 'simulation' = isLive ? 'live' : 'simulation';

    if (!isLive) {
      pushToast(
        'No Android SIM bridge connected — running UI preview only (no real cellular call placed).',
        'warning'
      );
    }

    const controller = new AbortController();
    abortRef.current = controller;
    stopRef.current = false;
    setIsRunning(true);
    setTotalQueued(queue.length);
    setCurrentIndex(0);
    setDialedDigits('');
    setIsMuted(false);

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current || controller.signal.aborted) break;

      const phone = queue[i];
      const contactOverride = overrideAllContacts
        ? undefined
        : contactSimMap[phone];
      const chosenSlot: PhysicalSimSlot =
        contactOverride === 'SIM1' || contactOverride === 'SIM2'
          ? contactOverride
          : forcedDefaultSlot;

      const chosenInfo = simCards[chosenSlot];
      const chosenSettings = simSettings[chosenSlot];
      if (!isSimAvailableForCall(chosenInfo, chosenSettings) && isLive) {
        pushToast(
          `Warning: ${chosenSlot} is unavailable or disabled on the connected device.`,
          'warning'
        );
      }

      setActiveSimSlot(chosenSlot);
      setCurrentNumber(phone);
      setCurrentIndex(i);
      setCallStatus('dialing');
      const startedAt = startCallTimer();

      try {
        if (isLive && authToken) {
          const res = await fetch('/api/call/dial', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              phone,
              simSlot: chosenSlot,
              consentConfirmed: true,
            }),
          });
          if (!res.ok) {
            const errBody = (await res.json()) as {error?: string};
            throw new Error(errBody.error || 'Bridge rejected call.');
          }
        }

        if (!(await sleepCancellable(1200, controller.signal))) {
          appendLog(phone, chosenSlot, 'stopped', mode, startedAt, i);
          break;
        }
        setCallStatus('ringing');
        if (!(await sleepCancellable(1400, controller.signal))) {
          appendLog(phone, chosenSlot, 'stopped', mode, startedAt, i);
          break;
        }
        setCallStatus('connected');
        if (!(await sleepCancellable(350, controller.signal))) {
          appendLog(phone, chosenSlot, 'stopped', mode, startedAt, i);
          break;
        }
        setCallStatus('playing');
        const played = await playAudioAndWait(controller.signal);
        if (!played && (stopRef.current || controller.signal.aborted)) {
          appendLog(phone, chosenSlot, 'stopped', mode, startedAt, i);
          break;
        }

        setCallStatus('ended');
        stopCallTimer();
        appendLog(
          phone,
          chosenSlot,
          isLive ? 'initiated' : 'completed',
          mode,
          startedAt,
          i
        );
        setCurrentIndex(i + 1);

        if (!stopRef.current && i < queue.length - 1 && postAudioDelaySec > 0) {
          if (
            !(await sleepCancellable(postAudioDelaySec * 1000, controller.signal))
          ) {
            break;
          }
        }
      } catch (err) {
        stopCallTimer();
        appendLog(phone, chosenSlot, 'failed', mode, startedAt, i);
        if (err instanceof Error) pushToast(err.message, 'error');
        setCurrentIndex(i + 1);
      }
    }

    stopCallTimer();
    const wasStopped = stopRef.current;
    setIsRunning(false);
    setCallStatus('idle');
    setCurrentNumber('-');
    setElapsedCallSec(0);
    abortRef.current = null;

    if (!wasStopped) {
      pushToast(
        queue.length === 1
          ? `Finished ${isLive ? 'dispatching' : 'previewing'} call for ${queue[0]}.`
          : `Queue finished (${queue.length} processed).`,
        'success'
      );
    }
  };

  const requestStartCampaign = () => {
    const queue = parsedQueue.unique;
    if (queue.length === 0) {
      pushToast('Add at least one phone number to start.', 'warning');
      return;
    }
    setPendingDial({
      title: 'Authorize Outgoing Calls & Select SIM',
      targetDescription: `${queue.length} unique number${queue.length === 1 ? '' : 's'} queued`,
      queue,
      initialSlot: defaultSimMode === 'SIM2' ? 'SIM2' : activeSimSlot,
      switchToCallScreen: false,
    });
  };

  const requestSingleCall = (number: string) => {
    const cleaned = number.trim();
    if (!cleaned) return;
    if (isRunning) {
      pushToast('End the active call before dialing another number.', 'warning');
      return;
    }
    const contactOverride = contactSimMap[cleaned];
    const initialSlot: PhysicalSimSlot =
      contactOverride === 'SIM1' || contactOverride === 'SIM2'
        ? contactOverride
        : defaultSimMode === 'SIM2'
          ? 'SIM2'
          : activeSimSlot;

    setPendingDial({
      title: 'Confirm Outgoing Call & SIM',
      targetDescription: cleaned,
      queue: [cleaned],
      initialSlot,
      switchToCallScreen: true,
    });
  };

  const handleConfirmSimPicker = (
    slot: PhysicalSimSlot,
    rememberAsDefault: boolean
  ) => {
    const pending = pendingDial;
    setPendingDial(null);
    if (!pending) return;
    if (rememberAsDefault) {
      setDefaultSimMode(slot);
      setRememberPreferredSim(true);
    }
    if (pending.switchToCallScreen) setActiveView('call');
    executeDialQueue(pending.queue, slot, pending.queue.length === 1);
  };

  const stopCampaign = useCallback(() => {
    if (!isRunning) return;
    stopRef.current = true;
    abortRef.current?.abort();
    cancelAudioWaitRef.current?.();
    stopCallTimer();
    if (authToken && onlineDeviceCount > 0) {
      fetch('/api/call/hangup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
      }).catch(() => {});
    }
    setIsRunning(false);
    setCallStatus('idle');
    setCurrentNumber('-');
    setElapsedCallSec(0);
    pushToast('Call stopped.', 'info');
  }, [isRunning, authToken, onlineDeviceCount, pushToast]);

  const handleLogout = async () => {
    if (authToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {Authorization: `Bearer ${authToken}`},
      }).catch(() => {});
    }
    setAuthToken(null);
    setCurrentUser(null);
    setDevices([]);
    setCustomers([]);
    setAudioAssets([]);
    setIvrConfig(null);
    setSystemSettings(null);
    setWsConnected(false);
    pushToast('Signed out.', 'info');
  };

  const handleClearData = useCallback(() => {
    if (isRunning) stopCampaign();
    if (isRecording) stopRecording();
    setNumbersText('');
    setLogs([]);
    setContactSimMap({});
    setCurrentNumber('-');
    setCurrentIndex(0);
    setTotalQueued(0);
    setElapsedCallSec(0);
    setDialedDigits('');
    handleRemoveAudio();
    setConfirmClear(false);
    pushToast('Cleared local queue, overrides, audio preview, and logs.', 'info');
  }, [
    isRunning,
    isRecording,
    stopCampaign,
    stopRecording,
    handleRemoveAudio,
    pushToast,
  ]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones — Wordmark | nav tabs | 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveView('console')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            style={{fontFamily: 'var(--font-display)'}}
          >
            AKS Free Caller
          </button>

          <nav
            aria-label="Primary sections"
            className="hidden lg:flex items-center gap-5 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-emerald-600'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {!isRunning ? (
              <button
                type="button"
                onClick={requestStartCampaign}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Start
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCampaign}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Stop
              </button>
            )}
          </div>
        </div>

        {/* Mobile / tablet nav strip */}
        <div className="lg:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {activeView === 'console' && 'AKS Free Caller Console'}
              {activeView === 'customers' && 'Customer Call Panel'}
              {activeView === 'ivr' && 'IVR Audio Management'}
              {activeView === 'sim' && 'Dual SIM Management'}
              {activeView === 'call' && 'Active Call Screen'}
              {activeView === 'reports' && 'Call Reports'}
              {activeView === 'admin' && 'Admin Panel & Device Bridge'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {activeView === 'console' &&
                'Target hardware: Infinix Hot 8, Android 9 Dual SIM · Live WebSocket bridge · Authorized outgoing calls only.'}
              {activeView === 'customers' &&
                'Store customer contacts on the server, assign SIM 1 or SIM 2, verify consent, and dial.'}
              {activeView === 'ivr' &&
                'Upload MP3/WAV, record Urdu & English prompts, assign DTMF 1 / 2 / 3 recordings, and configure compliance.'}
              {activeView === 'sim' &&
                'Real SIM 1 and SIM 2 hardware status reported directly by Android SubscriptionManager, TelephonyManager, and TelecomManager.'}
              {activeView === 'call' &&
                'Active call readout with SIM operator, duration, Speaker, Mute, DTMF Keypad, and End Call.'}
              {activeView === 'reports' &&
                'Search, filter, and export call history with SIM slot and real operator name.'}
              {activeView === 'admin' &&
                'Manage secure login, Android device registration, 24/7 connectivity, RBAC users, audit logs, and Java source files.'}
            </p>
          </div>

          {activeView === 'console' && (
            <div className="flex items-center gap-2 shrink-0">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 hover:text-red-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear Data
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-600">
                    Clear local queue &amp; logs?
                  </span>
                  <button
                    type="button"
                    onClick={handleClearData}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {activeView === 'console' && (
          <div className="space-y-6">
            <LiveMonitor
              currentNumber={currentNumber}
              callStatus={callStatus}
              elapsedCallSec={elapsedCallSec}
              currentIndex={currentIndex}
              totalQueued={totalQueued}
              completedCount={completedCount}
              failedCount={failedCount}
              stoppedCount={stoppedCount}
              isRunning={isRunning}
              gatewayHealth={gatewayHealth}
              activeSimSlot={activeSimSlot}
              activeSimInfo={simCards[activeSimSlot]}
              onOpenCallScreen={() => setActiveView('call')}
            />

            <GatewayPanel
              apiUrl={apiUrl}
              onApiUrlChange={setApiUrl}
              apiKey={apiKey}
              onApiKeyChange={setApiKey}
              defaultSimMode={defaultSimMode}
              onDefaultSimModeChange={setDefaultSimMode}
              simCards={simCards}
              health={gatewayHealth}
              lastCheckedAt={lastCheckedAt}
              onTestConnection={() => setCheckCounter((c) => c + 1)}
              onOpenSimManager={() => setActiveView('sim')}
              disabled={isRunning}
            />

            <QueueAudioPanel
              numbersText={numbersText}
              onNumbersTextChange={setNumbersText}
              parsedQueue={parsedQueue}
              contactSimMap={contactSimMap}
              onContactSimChange={handleContactSimChange}
              onCallSingleContact={requestSingleCall}
              simCards={simCards}
              onDeduplicate={handleDeduplicate}
              onLoadSample={() => {
                setNumbersText(SAMPLE_NUMBERS);
                pushToast('Loaded sample phone numbers.', 'info');
              }}
              onImportFile={handleImportQueueFile}
              onClearQueue={() => setNumbersText('')}
              ivrMode={ivrMode}
              onIvrModeChange={setIvrMode}
              postAudioDelaySec={postAudioDelaySec}
              onPostAudioDelayChange={setPostAudioDelaySec}
              audioUrl={audioUrl}
              audioName={audioName}
              audioDurationSec={audioDurationSec}
              audioPlayerRef={audioPlayerRef}
              onAudioLoadedMetadata={handleAudioLoadedMetadata}
              onUploadAudio={handleUploadAudio}
              onRemoveAudio={handleRemoveAudio}
              isRecording={isRecording}
              recordingSeconds={recordingSeconds}
              micLevel={micLevel}
              onStartRecording={startRecording}
              onStopRecording={stopRecording}
              isRunning={isRunning}
            />

            <ReportsTable logs={logs} onClearLogs={() => setLogs([])} />
          </div>
        )}

        {activeView === 'customers' && (
          <CustomersView
            authToken={authToken}
            customers={customers}
            simCards={simCards}
            onRefresh={refreshBackendData}
            onCallCustomer={(c) => {
              if (c.preferredSim === 'SIM1' || c.preferredSim === 'SIM2') {
                setContactSimMap((prev) => ({
                  ...prev,
                  [c.phone]: c.preferredSim,
                }));
              }
              requestSingleCall(c.phone);
            }}
            onOpenAdminLogin={() => setActiveView('admin')}
            onToast={pushToast}
          />
        )}

        {activeView === 'ivr' && (
          <IvrLibraryView
            authToken={authToken}
            currentUser={currentUser}
            audioAssets={audioAssets}
            ivrConfig={ivrConfig}
            onRefresh={refreshBackendData}
            onOpenAdminLogin={() => setActiveView('admin')}
            onToast={pushToast}
          />
        )}

        {activeView === 'sim' && (
          <SimManagerView
            simCards={simCards}
            simSettings={simSettings}
            onUpdateSimSetting={handleUpdateSimSetting}
            defaultSimMode={defaultSimMode}
            onDefaultSimModeChange={(mode) => {
              setDefaultSimMode(mode);
              if (mode === 'SIM1' || mode === 'SIM2') setActiveSimSlot(mode);
            }}
            rememberPreferredSim={rememberPreferredSim}
            onRememberPreferredSimChange={setRememberPreferredSim}
            askBeforeOutgoing={askBeforeOutgoing}
            onAskBeforeOutgoingChange={setAskBeforeOutgoing}
            gatewayHealth={gatewayHealth}
            simLastSyncedAt={simLastSyncedAt}
            simSyncError={simSyncError}
            isSyncingSims={isSyncingSims}
            onRefreshSims={() => setCheckCounter((c) => c + 1)}
            onTestGateway={() => setCheckCounter((c) => c + 1)}
            onOpenGatewaySettings={() => setActiveView('admin')}
          />
        )}

        {activeView === 'call' && (
          <CallScreenView
            currentNumber={currentNumber}
            callStatus={callStatus}
            elapsedCallSec={elapsedCallSec}
            activeSimSlot={activeSimSlot}
            simCards={simCards}
            simSettings={simSettings}
            isRunning={isRunning}
            isMuted={isMuted}
            isSpeakerOn={isSpeakerOn}
            dialedDigits={dialedDigits}
            onToggleMute={() =>
              setIsMuted((prev) => {
                const next = !prev;
                sendGatewayControl('mute', {muted: next});
                return next;
              })
            }
            onToggleSpeaker={() =>
              setIsSpeakerOn((prev) => {
                const next = !prev;
                sendGatewayControl('speaker', {speaker: next});
                return next;
              })
            }
            onPressDtmf={(digit) => {
              playDtmfTone(digit);
              setDialedDigits((prev) => (prev + digit).slice(-24));
              sendGatewayControl('dtmf', {digit});
            }}
            onClearDtmfDigits={() => setDialedDigits('')}
            onEndCall={stopCampaign}
            onStartSingleCall={requestSingleCall}
            onOpenSimManager={() => setActiveView('sim')}
          />
        )}

        {activeView === 'reports' && (
          <ReportsTable logs={logs} onClearLogs={() => setLogs([])} />
        )}

        {activeView === 'admin' && (
          <AdminView
            authToken={authToken}
            currentUser={currentUser}
            wsConnected={wsConnected}
            devices={devices}
            settings={systemSettings}
            onAuthenticated={(token, user) => {
              setAuthToken(token);
              setCurrentUser(user);
            }}
            onLogout={handleLogout}
            onRefreshAll={refreshBackendData}
            onToast={pushToast}
          />
        )}
      </main>

      <SimPickerModal
        key={pendingDial?.targetDescription ?? 'closed'}
        open={pendingDial !== null}
        title={pendingDial?.title ?? 'Select SIM'}
        targetDescription={pendingDial?.targetDescription ?? ''}
        simCards={simCards}
        simSettings={simSettings}
        initialSlot={pendingDial?.initialSlot ?? activeSimSlot}
        onSelect={handleConfirmSimPicker}
        onCancel={() => setPendingDial(null)}
      />

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
        >
          {toasts.map((toast) => {
            const toneClass =
              toast.kind === 'success'
                ? 'bg-slate-900 text-white border-emerald-500/40'
                : toast.kind === 'error'
                  ? 'bg-red-700 text-white border-red-800'
                  : toast.kind === 'warning'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-slate-900 text-white border-slate-700';
            return (
              <div
                key={toast.id}
                className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 text-xs font-medium rounded-lg border shadow-lg ${toneClass}`}
              >
                <span>{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="text-white/75 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
