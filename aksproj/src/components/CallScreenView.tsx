import {useState} from 'react';
import {
  AlertTriangle,
  Grid3x3,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CallStatus,
  PhysicalSimSlot,
  SimCardInfo,
  SimSettingsMap,
} from '../types';
import {isSimAvailableForCall} from '../types';
import {formatDuration} from '../utils/phone';

interface CallScreenViewProps {
  currentNumber: string;
  callStatus: CallStatus;
  elapsedCallSec: number;
  activeSimSlot: PhysicalSimSlot;
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  simSettings: SimSettingsMap;
  isRunning: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  dialedDigits: string;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onPressDtmf: (digit: string) => void;
  onClearDtmfDigits: () => void;
  onEndCall: () => void;
  onStartSingleCall: (number: string) => void;
  onOpenSimManager: () => void;
}

const KEYPAD_KEYS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '*',
  '0',
  '#',
];

const STATUS_LABEL: Record<CallStatus, string> = {
  idle: 'Ready to Dial',
  dialing: 'Dialing...',
  ringing: 'Ringing...',
  connected: 'Connected',
  playing: 'Playing IVR Audio',
  ended: 'Call Ended',
};

export function CallScreenView({
  currentNumber,
  callStatus,
  elapsedCallSec,
  activeSimSlot,
  simCards,
  simSettings,
  isRunning,
  isMuted,
  isSpeakerOn,
  dialedDigits,
  onToggleMute,
  onToggleSpeaker,
  onPressDtmf,
  onClearDtmfDigits,
  onEndCall,
  onStartSingleCall,
  onOpenSimManager,
}: CallScreenViewProps) {
  const [showKeypad, setShowKeypad] = useState(true);
  const [quickNumber, setQuickNumber] = useState('');

  const activeInfo = simCards[activeSimSlot];
  const activeSettings = simSettings[activeSimSlot];
  const activeAvailable = isSimAvailableForCall(activeInfo, activeSettings);
  const slotDisplay = activeSimSlot === 'SIM1' ? 'SIM 1' : 'SIM 2';
  const operatorDisplay = activeInfo.operatorName ?? 'Operator not detected';

  const handleQuickCall = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickNumber.trim();
    if (!cleaned) return;
    onStartSingleCall(cleaned);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Main Active Call Handset Card */}
      <section className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-6 sm:p-8">
        {/* Top SIM Info Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-slate-800 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-emerald-400">
              Calling through {slotDisplay}
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-300">{operatorDisplay}</span>
          </div>
          <button
            type="button"
            onClick={onOpenSimManager}
            className="text-slate-400 hover:text-white underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            Change SIM Settings
          </button>
        </div>

        {/* Warning if active SIM is unavailable */}
        {!activeAvailable && (
          <div className="mt-4 flex items-start gap-2 text-xs text-amber-300">
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>
              {slotDisplay} is currently{' '}
              {!activeSettings.enabled
                ? 'disabled'
                : !activeInfo.isPresent
                  ? 'not detected on a live Android bridge'
                  : 'unavailable on the cellular network'}
              .
            </span>
          </div>
        )}

        {/* Phone Number, Stage, Duration */}
        <div className="py-8 text-center">
          <div className="text-xs font-medium text-slate-400">
            {STATUS_LABEL[callStatus]}
          </div>
          <div className="mt-2 text-3xl sm:text-4xl font-mono font-semibold tracking-tight tabular-nums text-white break-all">
            {currentNumber !== '-' ? currentNumber : 'No Active Call'}
          </div>
          <div className="mt-3 text-xl font-mono tabular-nums text-emerald-400">
            {formatDuration(elapsedCallSec)}
          </div>
          {dialedDigits && (
            <div className="mt-4 flex items-center justify-center gap-3">
              <span className="font-mono text-sm tracking-widest text-slate-200 tabular-nums">
                {dialedDigits}
              </span>
              <button
                type="button"
                onClick={onClearDtmfDigits}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Controls: Speaker, Mute, Keypad */}
        <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            className={`flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              isMuted
                ? 'bg-white text-slate-900 border-white'
                : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            {isMuted ? (
              <MicOff className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Mic className="w-5 h-5" aria-hidden="true" />
            )}
            <span className="text-xs font-medium">
              {isMuted ? 'Muted' : 'Mute'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeypad((prev) => !prev)}
            aria-pressed={showKeypad}
            className={`flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              showKeypad
                ? 'bg-white text-slate-900 border-white'
                : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Grid3x3 className="w-5 h-5" aria-hidden="true" />
            <span className="text-xs font-medium">Keypad</span>
          </button>

          <button
            type="button"
            onClick={onToggleSpeaker}
            aria-pressed={isSpeakerOn}
            className={`flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              isSpeakerOn
                ? 'bg-white text-slate-900 border-white'
                : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            {isSpeakerOn ? (
              <Volume2 className="w-5 h-5" aria-hidden="true" />
            ) : (
              <VolumeX className="w-5 h-5" aria-hidden="true" />
            )}
            <span className="text-xs font-medium">
              {isSpeakerOn ? 'Speaker On' : 'Speaker'}
            </span>
          </button>
        </div>

        {/* DTMF Keypad */}
        {showKeypad && (
          <div className="mt-6 max-w-xs mx-auto grid grid-cols-3 gap-2.5">
            {KEYPAD_KEYS.map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => onPressDtmf(digit)}
                className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-slate-600 border border-slate-700/80 text-lg font-mono font-medium text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {digit}
              </button>
            ))}
          </div>
        )}

        {/* End Call Button */}
        <div className="mt-7 flex justify-center">
          <button
            type="button"
            onClick={onEndCall}
            disabled={!isRunning}
            className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-full bg-red-600 hover:bg-red-700 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <PhoneOff className="w-4 h-4" aria-hidden="true" />
            End Call
          </button>
        </div>
      </section>

      {/* Quick Outgoing Call Form when idle */}
      {!isRunning && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-slate-900">
            Quick Outgoing Call
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Dial a single number using your selected SIM preference or Ask Every
            Time prompt.
          </p>
          <form
            onSubmit={handleQuickCall}
            className="mt-3 flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="tel"
              value={quickNumber}
              onChange={(e) => setQuickNumber(e.target.value)}
              placeholder="+923001234567"
              className="flex-1 h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
            />
            <button
              type="submit"
              disabled={!quickNumber.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 h-10 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              Dial Number
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
