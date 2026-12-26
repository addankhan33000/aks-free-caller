import {useRef, type ChangeEvent, type RefObject} from 'react';
import {Mic, Phone, Square, Trash2, Upload} from 'lucide-react';
import {
  IVR_PRESETS,
  type ContactSimChoice,
  type ContactSimMap,
  type PhysicalSimSlot,
  type SimCardInfo,
} from '../types';
import {formatDuration, type ParsedQueue} from '../utils/phone';

interface QueueAudioPanelProps {
  numbersText: string;
  onNumbersTextChange: (value: string) => void;
  parsedQueue: ParsedQueue;
  contactSimMap: ContactSimMap;
  onContactSimChange: (number: string, choice: ContactSimChoice) => void;
  onCallSingleContact: (number: string) => void;
  simCards: Record<PhysicalSimSlot, SimCardInfo>;
  onDeduplicate: () => void;
  onLoadSample: () => void;
  onImportFile: (file: File) => void;
  onClearQueue: () => void;

  ivrMode: string;
  onIvrModeChange: (value: string) => void;
  postAudioDelaySec: number;
  onPostAudioDelayChange: (value: number) => void;

  audioUrl: string | null;
  audioName: string;
  audioDurationSec: number | null;
  audioPlayerRef: RefObject<HTMLAudioElement | null>;
  onAudioLoadedMetadata: () => void;
  onUploadAudio: (file: File) => void;
  onRemoveAudio: () => void;

  isRecording: boolean;
  recordingSeconds: number;
  micLevel: number;
  onStartRecording: () => void;
  onStopRecording: () => void;

  isRunning: boolean;
}

export function QueueAudioPanel({
  numbersText,
  onNumbersTextChange,
  parsedQueue,
  contactSimMap,
  onContactSimChange,
  onCallSingleContact,
  simCards,
  onDeduplicate,
  onLoadSample,
  onImportFile,
  onClearQueue,
  ivrMode,
  onIvrModeChange,
  postAudioDelaySec,
  onPostAudioDelayChange,
  audioUrl,
  audioName,
  audioDurationSec,
  audioPlayerRef,
  onAudioLoadedMetadata,
  onUploadAudio,
  onRemoveAudio,
  isRecording,
  recordingSeconds,
  micLevel,
  onStartRecording,
  onStopRecording,
  isRunning,
}: QueueAudioPanelProps) {
  const queueFileRef = useRef<HTMLInputElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);

  const handleQueueFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportFile(file);
    }
    e.target.value = '';
  };

  const handleAudioFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadAudio(file);
    }
    e.target.value = '';
  };

  const meterBars = Array.from({length: 12}, (_, index) => {
    const threshold = (index + 1) / 12;
    return micLevel >= threshold - 0.05;
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
      {/* Left Column: Call Queue + Per-Contact SIM Assignment */}
      <section
        id="queue"
        aria-labelledby="queue-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2
              id="queue-heading"
              className="text-base font-semibold text-slate-900"
            >
              Numbers Queue
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
              <span>
                <strong className="font-medium text-slate-700">
                  {parsedQueue.unique.length}
                </strong>{' '}
                unique
              </span>
              {parsedQueue.duplicateCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700">
                    {parsedQueue.duplicateCount} duplicate
                    {parsedQueue.duplicateCount > 1 ? 's' : ''} ignored
                  </span>
                </>
              )}
              {parsedQueue.invalidNumbers.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-700">
                    {parsedQueue.invalidNumbers.length} check format
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={queueFileRef}
              type="file"
              accept=".txt,.csv,text/plain,text/csv"
              onChange={handleQueueFileChange}
              hidden
            />
            <button
              type="button"
              onClick={() => queueFileRef.current?.click()}
              disabled={isRunning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import TXT/CSV
            </button>
          </div>
        </div>

        <label htmlFor="numbers-box" className="sr-only">
          Phone numbers separated by newline, comma, or semicolon
        </label>
        <textarea
          id="numbers-box"
          value={numbersText}
          onChange={(e) => onNumbersTextChange(e.target.value)}
          disabled={isRunning}
          rows={5}
          placeholder={'+923001234567\n+923019876543\n+923214567890'}
          className="mt-4 w-full min-h-[120px] p-3 text-sm font-mono tabular-nums leading-relaxed bg-slate-50/70 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:opacity-70 resize-y transition-colors"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 pb-3 border-b border-slate-100 text-xs">
          <span className="text-slate-500">
            Separate numbers by new line, comma, or semicolon.
          </span>
          <div className="flex items-center gap-3">
            {parsedQueue.duplicateCount > 0 && (
              <button
                type="button"
                onClick={onDeduplicate}
                disabled={isRunning}
                className="font-medium text-amber-700 hover:text-amber-800 hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Remove duplicates
              </button>
            )}
            <button
              type="button"
              onClick={onLoadSample}
              disabled={isRunning}
              className="font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Load sample
            </button>
            <button
              type="button"
              onClick={onClearQueue}
              disabled={isRunning || !numbersText}
              className="font-medium text-slate-500 hover:text-red-700 hover:underline cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Clear list
            </button>
          </div>
        </div>

        {/* Per-Contact SIM Assignment List */}
        {parsedQueue.unique.length > 0 && (
          <div className="pt-3 flex-1 flex flex-col">
            <div className="text-xs font-medium text-slate-700 mb-2">
              Per-Contact SIM Selection
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {parsedQueue.unique.map((num) => {
                const choice = contactSimMap[num] ?? 'DEFAULT';
                return (
                  <div
                    key={num}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <span className="font-mono tabular-nums text-slate-900 truncate">
                      {num}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Select SIM for ${num}`}
                        value={choice}
                        disabled={isRunning}
                        onChange={(e) =>
                          onContactSimChange(
                            num,
                            e.target.value as ContactSimChoice
                          )
                        }
                        className="h-7 px-2 text-xs bg-white border border-slate-300 rounded-md text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 cursor-pointer disabled:opacity-50"
                      >
                        <option value="DEFAULT">Default SIM</option>
                        <option value="SIM1">
                          SIM 1{simCards.SIM1.operatorName ? ` (${simCards.SIM1.operatorName})` : ''}
                        </option>
                        <option value="SIM2">
                          SIM 2{simCards.SIM2.operatorName ? ` (${simCards.SIM2.operatorName})` : ''}
                        </option>
                      </select>
                      <button
                        type="button"
                        onClick={() => onCallSingleContact(num)}
                        disabled={isRunning}
                        aria-label={`Call ${num}`}
                        className="inline-flex items-center gap-1 px-2.5 h-7 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <Phone className="w-3 h-3" aria-hidden="true" />
                        Call
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Right Column: IVR & Audio Recording */}
      <section
        id="audio"
        aria-labelledby="audio-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col"
      >
        <div className="pb-4 border-b border-slate-100">
          <h2
            id="audio-heading"
            className="text-base font-semibold text-slate-900"
          >
            IVR Flow &amp; Audio Recording
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Plays immediately when the call connects, then hangs up after the
            gap delay.
          </p>
        </div>

        <div className="flex flex-col gap-5 pt-4 flex-1">
          {/* IVR Flow Input + Presets */}
          <div>
            <label
              htmlFor="ivr-mode"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              IVR Flow / Prompt
            </label>
            <input
              id="ivr-mode"
              type="text"
              value={ivrMode}
              onChange={(e) => onIvrModeChange(e.target.value)}
              disabled={isRunning}
              placeholder="Press 1: Sales | Press 2: Support | Auto-Loop"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500 transition-colors"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {IVR_PRESETS.map((preset) => {
                const active = ivrMode === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isRunning}
                    onClick={() => onIvrModeChange(preset.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Post-audio hangup delay */}
          <div className="max-w-[240px]">
            <label
              htmlFor="post-audio-delay"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Post-Audio Hangup Gap (sec)
            </label>
            <input
              id="post-audio-delay"
              type="number"
              step="0.5"
              min="0"
              max="60"
              value={postAudioDelaySec}
              onChange={(e) => {
                const next = Number(e.target.value);
                onPostAudioDelayChange(
                  Number.isFinite(next) ? Math.max(0, Math.min(60, next)) : 0
                );
              }}
              disabled={isRunning}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 disabled:bg-slate-50 disabled:text-slate-500 transition-colors"
            />
          </div>

          {/* Recording & Upload Controls */}
          <div className="pt-4 border-t border-slate-100 flex flex-col gap-3 mt-auto">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={audioFileRef}
                type="file"
                accept="audio/*"
                onChange={handleAudioFileChange}
                hidden
              />
              <button
                type="button"
                onClick={() => audioFileRef.current?.click()}
                disabled={isRunning || isRecording}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload Recording
              </button>

              {!isRecording ? (
                <button
                  type="button"
                  onClick={onStartRecording}
                  disabled={isRunning}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                >
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  Record Audio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                  <Square
                    className="w-3.5 h-3.5 fill-current"
                    aria-hidden="true"
                  />
                  Stop Recording ({formatDuration(recordingSeconds)})
                </button>
              )}

              {isRecording && (
                <div
                  className="flex items-end gap-0.5 h-5 ml-1"
                  aria-label="Microphone input level"
                >
                  {meterBars.map((active, i) => (
                    <span
                      key={i}
                      className={`w-1 rounded-sm transition-colors duration-75 ${
                        active
                          ? i >= 9
                            ? 'bg-red-500'
                            : 'bg-emerald-600'
                          : 'bg-slate-200'
                      }`}
                      style={{height: `${35 + (i % 4) * 18}%`}}
                    />
                  ))}
                </div>
              )}
            </div>

            {audioUrl ? (
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-medium text-slate-800 truncate">
                      {audioName}
                    </span>
                    {audioDurationSec !== null && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0">
                          {formatDuration(audioDurationSec)}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onRemoveAudio}
                    disabled={isRunning}
                    aria-label="Remove active audio"
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
                <audio
                  ref={audioPlayerRef}
                  src={audioUrl}
                  controls
                  onLoadedMetadata={onAudioLoadedMetadata}
                  className="w-full h-10"
                />
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No audio loaded. Without a recording, calls simulate a 2.5s
                prompt playback.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
