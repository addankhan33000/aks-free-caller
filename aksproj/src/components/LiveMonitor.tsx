import type {
  CallStatus,
  GatewayHealth,
  PhysicalSimSlot,
  SimCardInfo,
} from '../types';
import {formatDuration} from '../utils/phone';

interface LiveMonitorProps {
  currentNumber: string;
  callStatus: CallStatus;
  elapsedCallSec: number;
  currentIndex: number;
  totalQueued: number;
  completedCount: number;
  failedCount: number;
  stoppedCount: number;
  isRunning: boolean;
  gatewayHealth: GatewayHealth;
  activeSimSlot: PhysicalSimSlot;
  activeSimInfo: SimCardInfo;
  onOpenCallScreen: () => void;
}

const CALL_STAGES: Array<{key: Exclude<CallStatus, 'idle'>; label: string}> = [
  {key: 'dialing', label: 'Dialing'},
  {key: 'ringing', label: 'Ringing'},
  {key: 'connected', label: 'Connected'},
  {key: 'playing', label: 'Playing Audio'},
  {key: 'ended', label: 'Ended'},
];

const STAGE_ORDER: Record<CallStatus, number> = {
  idle: -1,
  dialing: 0,
  ringing: 1,
  connected: 2,
  playing: 3,
  ended: 4,
};

export function LiveMonitor({
  currentNumber,
  callStatus,
  elapsedCallSec,
  currentIndex,
  totalQueued,
  completedCount,
  failedCount,
  stoppedCount,
  isRunning,
  gatewayHealth,
  activeSimSlot,
  activeSimInfo,
  onOpenCallScreen,
}: LiveMonitorProps) {
  const activeStageIdx = STAGE_ORDER[callStatus];
  const progressPct =
    totalQueued > 0
      ? Math.min(100, Math.round((currentIndex / totalQueued) * 100))
      : 0;

  const slotLabel = activeSimSlot === 'SIM1' ? 'SIM 1' : 'SIM 2';
  const operatorLabel = activeSimInfo.operatorName ?? 'No operator detected';

  return (
    <section
      aria-label="Live Call Monitor"
      className="bg-slate-900 text-slate-50 rounded-xl p-5 sm:p-6 border border-slate-800"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Active Number, SIM, Operator */}
        <div className="lg:col-span-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="text-emerald-400 font-medium">{slotLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[160px]">{operatorLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              {gatewayHealth === 'connected' ? 'Live Bridge' : 'Simulation'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-4">
            <span className="text-2xl sm:text-3xl font-mono font-semibold tracking-tight tabular-nums text-white truncate">
              {currentNumber}
            </span>
            <span className="text-sm font-mono tabular-nums text-slate-400 shrink-0">
              {formatDuration(elapsedCallSec)}
            </span>
          </div>
        </div>

        {/* Stage Progression */}
        <div className="lg:col-span-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Call Stage</span>
            <button
              type="button"
              onClick={onOpenCallScreen}
              className="text-xs text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Open Call Screen
            </button>
          </div>
          <div
            className="grid grid-cols-5 gap-1.5"
            aria-label={`Current call stage: ${callStatus}`}
          >
            {CALL_STAGES.map((stage, idx) => {
              const isCurrent = idx === activeStageIdx;
              const isDone = activeStageIdx > idx;
              return (
                <div key={stage.key} className="flex flex-col gap-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-colors duration-200 ${
                      isCurrent
                        ? 'bg-emerald-400'
                        : isDone
                          ? 'bg-emerald-700'
                          : 'bg-slate-700'
                    }`}
                  />
                  <span
                    className={`text-[11px] leading-none truncate ${
                      isCurrent
                        ? 'text-emerald-300 font-medium'
                        : isDone
                          ? 'text-slate-300'
                          : 'text-slate-500'
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Counters */}
        <div className="lg:col-span-3 flex items-center lg:justify-end gap-6 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-800">
          <div>
            <div className="text-xs text-slate-400">Completed</div>
            <div className="text-xl font-mono font-semibold tabular-nums text-emerald-400 mt-0.5">
              {completedCount}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Failed</div>
            <div className="text-xl font-mono font-semibold tabular-nums text-red-400 mt-0.5">
              {failedCount}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Stopped</div>
            <div className="text-xl font-mono font-semibold tabular-nums text-slate-300 mt-0.5">
              {stoppedCount}
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Queue Progress Bar when running */}
      {isRunning && totalQueued > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-800 flex items-center gap-3">
          <div className="flex-1 h-1 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-transform duration-300 origin-left"
              style={{transform: `scaleX(${progressPct / 100})`}}
            />
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
            {currentIndex}/{totalQueued} processed
          </span>
        </div>
      )}
    </section>
  );
}
