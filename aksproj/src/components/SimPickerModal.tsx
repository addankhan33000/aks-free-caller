import {useState} from 'react';
import {AlertTriangle, Phone, X} from 'lucide-react';
import type {
  PhysicalSimSlot,
  SimCardInfo,
  SimSettingsMap,
} from '../types';
import {isSimAvailableForCall} from '../types';

interface SimPickerModalProps {
  open: boolean;
  title: string;
  targetDescription: string;
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  simSettings: SimSettingsMap;
  initialSlot: PhysicalSimSlot;
  onSelect: (slot: PhysicalSimSlot, rememberAsDefault: boolean) => void;
  onCancel: () => void;
}

export function SimPickerModal({
  open,
  title,
  targetDescription,
  simCards,
  simSettings,
  initialSlot,
  onSelect,
  onCancel,
}: SimPickerModalProps) {
  const [selected, setSelected] = useState<PhysicalSimSlot>(initialSlot);
  const [remember, setRemember] = useState(false);
  const [consentChecked, setConsentChecked] = useState(true);

  if (!open) return null;

  const slots: PhysicalSimSlot[] = ['SIM1', 'SIM2'];
  const selectedInfo = simCards[selected];
  const selectedSettings = simSettings[selected];
  const selectedAvailable = isSimAvailableForCall(
    selectedInfo,
    selectedSettings
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sim-picker-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div>
            <h2
              id="sim-picker-title"
              className="text-base font-semibold text-slate-900"
            >
              {title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono truncate">
              {targetDescription}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close SIM chooser"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          {slots.map((slot) => {
            const info = simCards[slot];
            const settings = simSettings[slot];
            const available = isSimAvailableForCall(info, settings);
            const active = selected === slot;
            const customLabel = settings.customLabel.trim();

            return (
              <button
                key={slot}
                type="button"
                onClick={() => setSelected(slot)}
                className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 ${
                  active
                    ? 'border-emerald-600 bg-emerald-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {slot === 'SIM1' ? 'SIM 1' : 'SIM 2'}
                      {customLabel ? ` · ${customLabel}` : ''}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {info.operatorName ?? 'Operator not detected'}
                      <span aria-hidden="true"> · </span>
                      <span>Slot {info.slotIndex + 1}</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      available ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {available ? 'Ready' : 'Unavailable'}
                  </span>
                </div>
              </button>
            );
          })}

          {!selectedAvailable && (
            <div className="flex items-start gap-2 pt-1 text-xs text-amber-800">
              <AlertTriangle
                className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                {selected === 'SIM1' ? 'SIM 1' : 'SIM 2'} is currently{' '}
                {!selectedSettings.enabled
                  ? 'disabled in SIM Management'
                  : !selectedInfo.isPresent
                    ? 'not detected (no live Android bridge connected)'
                    : 'reporting no cellular service'}
                . Proceeding will notify you rather than faking live calls.
              </span>
            </div>
          )}

          <label className="flex items-start gap-2 pt-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-emerald-600 rounded cursor-pointer"
            />
            <span>
              I confirm this outgoing call is explicitly authorized and
              complies with recipient consent requirements.
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            Remember as my preferred default SIM
          </label>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!consentChecked}
            onClick={() => onSelect(selected, remember)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" aria-hidden="true" />
            Call via {selected === 'SIM1' ? 'SIM 1' : 'SIM 2'}
          </button>
        </div>
      </div>
    </div>
  );
}
