import {useState} from 'react';
import {Eye, EyeOff, RefreshCw} from 'lucide-react';
import type {
  DefaultSimMode,
  GatewayHealth,
  PhysicalSimSlot,
  SimCardInfo,
} from '../types';

interface GatewayPanelProps {
  apiUrl: string;
  onApiUrlChange: (value: string) => void;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
  defaultSimMode: DefaultSimMode;
  onDefaultSimModeChange: (value: DefaultSimMode) => void;
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  health: GatewayHealth;
  lastCheckedAt: string | null;
  onTestConnection: () => void;
  onOpenSimManager: () => void;
  disabled?: boolean;
}

export function GatewayPanel({
  apiUrl,
  onApiUrlChange,
  apiKey,
  onApiKeyChange,
  defaultSimMode,
  onDefaultSimModeChange,
  simCards,
  health,
  lastCheckedAt,
  onTestConnection,
  onOpenSimManager,
  disabled = false,
}: GatewayPanelProps) {
  const [showKey, setShowKey] = useState(false);

  const detectedCount =
    (simCards.SIM1.isPresent ? 1 : 0) + (simCards.SIM2.isPresent ? 1 : 0);

  const statusLabel =
    health === 'connected'
      ? 'Connected (Live)'
      : health === 'checking'
        ? 'Checking gateway...'
        : 'Offline / No Bridge';

  const statusColorClass =
    health === 'connected'
      ? 'text-emerald-700'
      : health === 'checking'
        ? 'text-amber-700'
        : 'text-slate-600';

  const dotClass =
    health === 'connected'
      ? 'bg-emerald-600'
      : health === 'checking'
        ? 'bg-amber-500 animate-pulse'
        : 'bg-slate-400';

  return (
    <section
      id="gateway"
      aria-labelledby="gateway-heading"
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <h2
            id="gateway-heading"
            className="text-base font-semibold text-slate-900"
          >
            Android SIM Gateway Connection
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Checks <span className="font-mono">/api/health</span> &amp;{' '}
            <span className="font-mono">/api/sims</span>
            <span aria-hidden="true"> · </span>
            {detectedCount} of 2 SIMs detected
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`}
              aria-hidden="true"
            />
            <span className={`font-medium ${statusColorClass}`}>
              {statusLabel}
            </span>
            {lastCheckedAt && (
              <>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-500 font-mono tabular-nums">
                  {lastCheckedAt}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenSimManager}
            className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            Manage SIMs
          </button>

          <button
            type="button"
            onClick={onTestConnection}
            disabled={health === 'checking'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${health === 'checking' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-4">
        <div className="md:col-span-6">
          <label
            htmlFor="gateway-url"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Gateway API URL
          </label>
          <input
            id="gateway-url"
            type="url"
            value={apiUrl}
            onChange={(e) => onApiUrlChange(e.target.value)}
            disabled={disabled}
            placeholder="https://your-sim-gateway.example.com"
            className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500 transition-colors"
          />
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="gateway-key"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            API Key (Optional)
          </label>
          <div className="relative">
            <input
              id="gateway-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
              disabled={disabled}
              placeholder="Bearer token"
              autoComplete="off"
              className="w-full h-10 pl-3 pr-9 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500 transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 rounded"
            >
              {showKey ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="sim-slot"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Default Calling SIM
          </label>
          <select
            id="sim-slot"
            value={defaultSimMode}
            onChange={(e) =>
              onDefaultSimModeChange(e.target.value as DefaultSimMode)
            }
            disabled={disabled}
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500 transition-colors cursor-pointer"
          >
            <option value="SIM1">
              SIM 1{simCards.SIM1.operatorName ? ` (${simCards.SIM1.operatorName})` : ''}
            </option>
            <option value="SIM2">
              SIM 2{simCards.SIM2.operatorName ? ` (${simCards.SIM2.operatorName})` : ''}
            </option>
            <option value="ASK">Ask every time</option>
          </select>
        </div>
      </div>
    </section>
  );
}
