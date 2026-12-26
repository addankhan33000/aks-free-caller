import {useState} from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
} from 'lucide-react';
import type {
  DefaultSimMode,
  GatewayHealth,
  PhysicalSimSlot,
  SimCardInfo,
  SimSettingsMap,
} from '../types';

interface SimManagerViewProps {
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  simSettings: SimSettingsMap;
  onUpdateSimSetting: (
    slot: PhysicalSimSlot,
    patch: Partial<SimSettingsMap[PhysicalSimSlot]>
  ) => void;
  defaultSimMode: DefaultSimMode;
  onDefaultSimModeChange: (mode: DefaultSimMode) => void;
  rememberPreferredSim: boolean;
  onRememberPreferredSimChange: (value: boolean) => void;
  askBeforeOutgoing: boolean;
  onAskBeforeOutgoingChange: (value: boolean) => void;
  gatewayHealth: GatewayHealth;
  simLastSyncedAt: string | null;
  simSyncError: string | null;
  isSyncingSims: boolean;
  onRefreshSims: () => void;
  onTestGateway: () => void;
  onOpenGatewaySettings: () => void;
}

const KOTLIN_BRIDGE_SPEC = `// Android Companion Bridge Reference (Kotlin)
// Uses native SubscriptionManager, TelephonyManager, and TelecomManager APIs
// Permissions: READ_PHONE_STATE, CALL_PHONE, READ_PHONE_NUMBERS (Android 8+)

fun readInstalledSims(context: Context): List<Map<String, Any?>> {
    val subManager = context.getSystemService(SubscriptionManager::class.java)
    val telecom = context.getSystemService(TelecomManager::class.java)
    val telBase = context.getSystemService(TelephonyManager::class.java)

    val activeList = subManager.activeSubscriptionInfoList ?: emptyList()
    val defaultVoiceSubId = SubscriptionManager.getDefaultVoiceSubscriptionId()
    val accounts = telecom.callCapablePhoneAccounts

    return listOf(0, 1).map { slotIndex ->
        val sub = activeList.firstOrNull { it.simSlotIndex == slotIndex }
        if (sub == null) {
            mapOf(
                "slot" to if (slotIndex == 0) "SIM1" else "SIM2",
                "slotIndex" to slotIndex,
                "isPresent" to false,
                "operatorName" to null,
                "networkAvailable" to false,
                "signalLevel" to null,
                "signalDbm" to null,
                "isDefaultVoice" to false,
            )
        } else {
            val tm = telBase.createForSubscriptionId(sub.subscriptionId)
            val serviceState = runCatching { tm.serviceState }.getOrNull()
            val signal = runCatching { tm.signalStrength }.getOrNull()
            val handle = accounts.firstOrNull {
                it.id.contains(sub.subscriptionId.toString()) || it.id == sub.iccId
            }
            val voiceAvailable = serviceState?.state == ServiceState.STATE_IN_SERVICE

            mapOf(
                "slot" to if (slotIndex == 0) "SIM1" else "SIM2",
                "slotIndex" to slotIndex,
                "isPresent" to true,
                "subscriptionId" to sub.subscriptionId,
                "phoneAccountHandleId" to handle?.id,
                "operatorName" to (sub.carrierName?.toString() ?: sub.displayName?.toString()),
                "networkAvailable" to voiceAvailable,
                "networkType" to runCatching { tm.dataNetworkType.toString() }.getOrNull(),
                "signalLevel" to signal?.level,
                "signalDbm" to signal?.cellSignalStrengths?.firstOrNull()?.dbm,
                "isDefaultVoice" to (sub.subscriptionId == defaultVoiceSubId),
            )
        }
    }
}

fun placeCallWithSim(context: Context, number: String, handleId: String) {
    val telecom = context.getSystemService(TelecomManager::class.java)
    val handle = telecom.callCapablePhoneAccounts.firstOrNull { it.id == handleId }
        ?: error("Selected SIM PhoneAccountHandle is unavailable.")
    val extras = Bundle().apply {
        putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
    }
    telecom.placeCall(Uri.fromParts("tel", number, null), extras)
}`;

const JSON_RESPONSE_SPEC = `{
  "sims": [
    {
      "slot": "SIM1",
      "slotIndex": 0,
      "isPresent": true,
      "subscriptionId": 1,
      "phoneAccountHandleId": "899201...",
      "operatorName": "Jazz",
      "networkAvailable": true,
      "networkType": "LTE",
      "signalLevel": 4,
      "signalDbm": -82,
      "isDefaultVoice": true,
      "deviceNote": null
    },
    {
      "slot": "SIM2",
      "slotIndex": 1,
      "isPresent": true,
      "subscriptionId": 2,
      "phoneAccountHandleId": "899203...",
      "operatorName": "Zong",
      "networkAvailable": true,
      "networkType": "LTE",
      "signalLevel": 3,
      "signalDbm": -95,
      "isDefaultVoice": false,
      "deviceNote": null
    }
  ]
}`;

function SignalBars({
  level,
  dbm,
}: {
  level: number | null;
  dbm: number | null;
}) {
  if (level === null) {
    return (
      <span className="text-xs text-slate-500">
        Unavailable (not reported by Android)
      </span>
    );
  }

  const clamped = Math.max(0, Math.min(4, Math.round(level)));
  const bars = [1, 2, 3, 4];

  return (
    <div className="flex items-center gap-2">
      <div
        className="flex items-end gap-0.5 h-4"
        aria-label={`Signal strength ${clamped} of 4 bars`}
      >
        {bars.map((bar) => (
          <span
            key={bar}
            className={`w-1.5 rounded-xs ${
              bar <= clamped
                ? clamped <= 1
                  ? 'bg-red-600'
                  : clamped === 2
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
                : 'bg-slate-200'
            }`}
            style={{height: `${bar * 25}%`}}
          />
        ))}
      </div>
      <span className="text-xs font-mono tabular-nums text-slate-700">
        {clamped}/4{dbm !== null ? ` · ${dbm} dBm` : ''}
      </span>
    </div>
  );
}

export function SimManagerView({
  simCards,
  simSettings,
  onUpdateSimSetting,
  defaultSimMode,
  onDefaultSimModeChange,
  rememberPreferredSim,
  onRememberPreferredSimChange,
  askBeforeOutgoing,
  onAskBeforeOutgoingChange,
  gatewayHealth,
  simLastSyncedAt,
  simSyncError,
  isSyncingSims,
  onRefreshSims,
  onOpenGatewaySettings,
}: SimManagerViewProps) {
  const [showSpec, setShowSpec] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'kotlin' | 'json' | null>(null);

  const slots: PhysicalSimSlot[] = ['SIM1', 'SIM2'];
  const detectedCount = slots.filter((s) => simCards[s].isPresent).length;

  const copySnippet = async (kind: 'kotlin' | 'json', content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Refresh Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Dual SIM Management
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1 tabular-nums">
              <span>
                {gatewayHealth === 'connected'
                  ? 'Live Android Bridge Connected'
                  : 'No Android Bridge Connected'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-medium text-slate-700">
                  {detectedCount}
                </strong>{' '}
                of 2 SIMs detected
              </span>
              {simLastSyncedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Checked {simLastSyncedAt}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {gatewayHealth !== 'connected' && (
              <button
                type="button"
                onClick={onOpenGatewaySettings}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Configure Gateway URL
              </button>
            )}
            <button
              type="button"
              onClick={onRefreshSims}
              disabled={isSyncingSims}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingSims ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh SIM Info
            </button>
          </div>
        </div>

        {/* Honest Platform Notice when no Android bridge is connected */}
        {gatewayHealth !== 'connected' && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex items-start gap-2.5 text-xs text-amber-800">
            <AlertTriangle
              className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-medium text-slate-900">
                Direct browser access to Android SIM hardware is not supported.
              </p>
              <p className="text-slate-600 leading-relaxed">
                This console never displays fabricated SIM information. Connect
                an Android companion gateway exposing{' '}
                <span className="font-mono text-slate-800">GET /api/sims</span>{' '}
                (backed by native{' '}
                <span className="font-mono text-slate-800">
                  SubscriptionManager
                </span>
                ,{' '}
                <span className="font-mono text-slate-800">
                  TelephonyManager
                </span>
                , and{' '}
                <span className="font-mono text-slate-800">
                  TelecomManager
                </span>
                ) to read real installed SIM 1 and SIM 2 cards.
              </p>
            </div>
          </div>
        )}

        {simSyncError && (
          <div className="mt-3 text-xs text-red-700 font-medium">
            {simSyncError}
          </div>
        )}
      </section>

      {/* SIM 1 & SIM 2 Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {slots.map((slot) => {
          const info = simCards[slot];
          const settings = simSettings[slot];
          const isSelectedDefault = defaultSimMode === slot;
          const isActiveOnDevice = info.isDefaultVoice;

          return (
            <section
              key={slot}
              aria-labelledby={`sim-card-${slot}`}
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3
                    id={`sim-card-${slot}`}
                    className="text-base font-semibold text-slate-900"
                  >
                    {slot === 'SIM1' ? 'SIM 1' : 'SIM 2'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                    <span className="font-mono">Slot {info.slotIndex + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        info.isPresent
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {info.isPresent ? 'Detected' : 'Not detected'}
                    </span>
                    {isActiveOnDevice && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">
                          Device Default Voice
                        </span>
                      </>
                    )}
                    {isSelectedDefault && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-900 font-medium">
                          Active Calling Default
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onDefaultSimModeChange(slot)}
                  disabled={isSelectedDefault}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 ${
                    isSelectedDefault
                      ? 'bg-emerald-600 text-white cursor-default'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  {isSelectedDefault
                    ? 'Active Default'
                    : `Switch to ${slot === 'SIM1' ? 'SIM 1' : 'SIM 2'}`}
                </button>
              </div>

              {/* Real Hardware Readout */}
              <dl className="divide-y divide-slate-100 text-sm py-2 flex-1">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">Operator Name</dt>
                  <dd className="font-medium text-slate-900 text-right">
                    {info.operatorName ?? 'Not detected'}
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">
                    Network Availability
                  </dt>
                  <dd
                    className={`text-xs font-medium text-right ${
                      info.networkAvailable === true
                        ? 'text-emerald-700'
                        : info.networkAvailable === false
                          ? 'text-red-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {info.networkAvailable === true
                      ? `In Service${info.networkType ? ` (${info.networkType})` : ''}`
                      : info.networkAvailable === false
                        ? 'No Service / Unavailable'
                        : 'Unknown (No Android bridge)'}
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">Signal Status</dt>
                  <dd className="text-right">
                    <SignalBars
                      level={info.signalLevel}
                      dbm={info.signalDbm}
                    />
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">Subscription ID</dt>
                  <dd className="font-mono tabular-nums text-xs text-slate-700 text-right">
                    {info.subscriptionId !== null ? info.subscriptionId : '—'}
                  </dd>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">PhoneAccountHandle</dt>
                  <dd className="font-mono text-xs text-slate-700 text-right truncate max-w-[200px]">
                    {info.phoneAccountHandleId ?? '—'}
                  </dd>
                </div>
              </dl>

              {info.deviceNote && (
                <p className="text-xs text-amber-700 pb-3">{info.deviceNote}</p>
              )}

              {/* Per-SIM Settings */}
              <div className="pt-4 mt-auto border-t border-slate-100 space-y-3">
                <div>
                  <label
                    htmlFor={`sim-label-${slot}`}
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Custom Label (Optional)
                  </label>
                  <input
                    id={`sim-label-${slot}`}
                    type="text"
                    value={settings.customLabel}
                    onChange={(e) =>
                      onUpdateSimSetting(slot, {customLabel: e.target.value})
                    }
                    placeholder={
                      slot === 'SIM1' ? 'e.g. Sales Line' : 'e.g. Support Line'
                    }
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-medium text-slate-700">
                    Allow outgoing calls on {slot === 'SIM1' ? 'SIM 1' : 'SIM 2'}
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(e) =>
                      onUpdateSimSetting(slot, {enabled: e.target.checked})
                    }
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                  />
                </label>
              </div>
            </section>
          );
        })}
      </div>

      {/* Default Calling SIM & Prompt Settings */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <h3 className="text-base font-semibold text-slate-900">
          Calling Preferences
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Choose how outgoing calls select between SIM 1 and SIM 2 when no
          per-contact override is set.
        </p>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              {
                value: 'SIM1' as DefaultSimMode,
                title: 'Always SIM 1',
                desc: 'Route calls through PhoneAccountHandle for Slot 1.',
              },
              {
                value: 'SIM2' as DefaultSimMode,
                title: 'Always SIM 2',
                desc: 'Route calls through PhoneAccountHandle for Slot 2.',
              },
              {
                value: 'ASK' as DefaultSimMode,
                title: 'Ask Every Time',
                desc: 'Prompt to choose SIM 1 or SIM 2 before dialing.',
              },
            ]
          ).map((option) => {
            const active = defaultSimMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onDefaultSimModeChange(option.value)}
                className={`text-left p-4 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 ${
                  active
                    ? 'border-emerald-600 bg-emerald-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">
                  {option.title}
                </div>
                <div className="text-xs text-slate-600 mt-1">{option.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={rememberPreferredSim}
              onChange={(e) => onRememberPreferredSimChange(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>
              <span className="block text-xs font-medium text-slate-800">
                Remember my preferred SIM
              </span>
              <span className="block text-xs text-slate-500 mt-0.5">
                Saves your default SIM choice in browser storage across
                sessions.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={askBeforeOutgoing}
              onChange={(e) => onAskBeforeOutgoingChange(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>
              <span className="block text-xs font-medium text-slate-800">
                Confirm SIM before every outgoing call
              </span>
              <span className="block text-xs text-slate-500 mt-0.5">
                Always open the SIM chooser before dialing a single contact or
                campaign.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* Android Bridge Spec & Manufacturer Notes */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSpec((prev) => !prev)}
          className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Android Native Bridge Specification &amp; OEM Limitations
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Expected <span className="font-mono">GET /api/sims</span> schema
              and Kotlin reference using SubscriptionManager, TelephonyManager,
              and TelecomManager.
            </p>
          </div>
          {showSpec ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {showSpec && (
          <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-slate-100 space-y-5">
            <div className="text-xs text-slate-600 space-y-1.5 leading-relaxed">
              <p className="font-medium text-slate-800">
                Manufacturer-specific Android notes:
              </p>
              <p>
                Some OEMs (Samsung One UI, Xiaomi HyperOS/MIUI, Oppo/Vivo) alter
                how <span className="font-mono">PhoneAccountHandle.id</span>{' '}
                maps to <span className="font-mono">subscriptionId</span> or
                restrict <span className="font-mono">signalStrength</span>{' '}
                without location/phone permissions. Always match handles via{' '}
                <span className="font-mono">
                  telecomManager.callCapablePhoneAccounts
                </span>{' '}
                and guard <span className="font-mono">SecurityException</span>.
              </p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-700">
                    Kotlin Bridge Reference
                  </span>
                  <button
                    type="button"
                    onClick={() => copySnippet('kotlin', KOTLIN_BRIDGE_SPEC)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {copiedKey === 'kotlin' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 text-[11px] leading-relaxed font-mono bg-slate-900 text-slate-100 rounded-lg overflow-x-auto max-h-80">
                  <code>{KOTLIN_BRIDGE_SPEC}</code>
                </pre>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-700">
                    Expected JSON from GET /api/sims
                  </span>
                  <button
                    type="button"
                    onClick={() => copySnippet('json', JSON_RESPONSE_SPEC)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {copiedKey === 'json' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 text-[11px] leading-relaxed font-mono bg-slate-900 text-slate-100 rounded-lg overflow-x-auto max-h-80">
                  <code>{JSON_RESPONSE_SPEC}</code>
                </pre>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
