import {useEffect, useRef, useState} from 'react';
import {AlertTriangle, Mic, Play, Square, Trash2, Upload} from 'lucide-react';
import type {
  AudioAsset,
  AudioCategory,
  AudioLanguage,
  AuthUser,
  IvrConfig,
} from '../types';
import {formatDuration} from '../utils/phone';

interface IvrLibraryViewProps {
  authToken: string | null;
  currentUser: AuthUser | null;
  audioAssets: AudioAsset[];
  ivrConfig: IvrConfig | null;
  onRefresh: () => void;
  onOpenAdminLogin: () => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
}

const CATEGORY_LABELS: Record<AudioCategory, string> = {
  welcome: 'Welcome Message',
  dtmf_1: 'Option 1 Audio',
  dtmf_2: 'Option 2 Audio',
  dtmf_3: 'Option 3 Audio',
  fallback: 'Fallback / Timeout',
  general: 'General Library',
};

const LANG_LABELS: Record<AudioLanguage, string> = {
  en: 'English',
  ur: 'Urdu',
  both: 'Urdu & English',
};

export function IvrLibraryView({
  authToken,
  currentUser,
  audioAssets,
  ivrConfig,
  onRefresh,
  onOpenAdminLogin,
  onToast,
}: IvrLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<AudioLanguage>('both');
  const [category, setCategory] = useState<AudioCategory>('welcome');
  const [uploading, setUploading] = useState(false);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  // Authenticated audio preview
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  // Local editable IVR form
  const [draft, setDraft] = useState<IvrConfig | null>(ivrConfig);
  const [savingIvr, setSavingIvr] = useState(false);

  useEffect(() => {
    setDraft(ivrConfig);
  }, [ivrConfig]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const uploadBlob = async (fileOrBlob: File | Blob, filename: string) => {
    if (!authToken) {
      onOpenAdminLogin();
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', fileOrBlob, filename);
      form.append('title', title.trim() || filename);
      form.append('language', language);
      form.append('category', category);

      const res = await fetch('/api/audio/upload', {
        method: 'POST',
        headers: {Authorization: `Bearer ${authToken}`},
        body: form,
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      setTitle('');
      onToast('Audio uploaded to server library.', 'success');
      onRefresh();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Could not upload audio.',
        'error'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      uploadBlob(file, file.name);
    }
    e.target.value = '';
  };

  const startRecording = async () => {
    if (!authToken) {
      onOpenAdminLogin();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, {type: mime});
        const ext = mime.includes('ogg') ? 'ogg' : 'webm';
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        setIsRecording(false);
        setRecSec(0);
        uploadBlob(blob, `ivr-${category}-${language}-${Date.now()}.${ext}`);
      };
      recorderRef.current = recorder;
      setRecSec(0);
      timerRef.current = window.setInterval(
        () => setRecSec((p) => p + 1),
        1000
      );
      recorder.start();
      setIsRecording(true);
    } catch {
      onToast('Microphone permission denied.', 'error');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handlePreview = async (asset: AudioAsset) => {
    if (!authToken) return;
    setLoadingPreviewId(asset.id);
    try {
      const res = await fetch(`/api/audio/${asset.id}/stream`, {
        headers: {Authorization: `Bearer ${authToken}`},
      });
      if (!res.ok) throw new Error('Unable to load audio preview.');
      const blob = await res.blob();
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setPreviewTitle(asset.title);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Preview failed.',
        'error'
      );
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDelete = async (asset: AudioAsset) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/audio/${asset.id}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${authToken}`},
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      onToast(`Deleted "${asset.title}".`, 'info');
      onRefresh();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Delete failed.',
        'error'
      );
    }
  };

  const handleSaveIvr = async () => {
    if (!authToken || !draft) return;
    setSavingIvr(true);
    try {
      const res = await fetch('/api/ivr', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Failed to save IVR config.');
      onToast('IVR flow and compliance settings saved.', 'success');
      onRefresh();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Could not save IVR settings.',
        'error'
      );
    } finally {
      setSavingIvr(false);
    }
  };

  if (!authToken) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">
          Sign in required for IVR Audio Library
        </h2>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          Upload MP3/WAV prompts, manage Urdu &amp; English welcome messages,
          assign DTMF 1 / 2 / 3 recordings, and configure compliance consent
          settings.
        </p>
        <button
          type="button"
          onClick={onOpenAdminLogin}
          className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          Open Sign In
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Honest Hardware/Carrier Limitation Notice */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3">
        <AlertTriangle
          className="w-5 h-5 text-amber-600 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="text-xs text-slate-600 leading-relaxed space-y-1">
          <p className="font-semibold text-slate-900">
            Cellular IVR Hardware Requirement
          </p>
          <p>
            Ordinary Android cellular calls (including Infinix Hot 8 Android 9)
            do <strong>not</strong> provide a public API for injecting arbitrary
            MP3/WAV audio into the call microphone. Real automated IVR playback
            and DTMF routing require either compatible{' '}
            <strong>GSM/VoIP gateway hardware</strong> (e.g. Yeastar, GoIP,
            Asterisk) or a <strong>carrier-supported SIP/telephony service</strong>.
            Simulated IVR is never reported as live operational audio.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Upload & Record Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Upload or Record Prompt
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports MP3, WAV, WebM, OGG, and M4A (max 10 MB).
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Prompt Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Welcome Message (Urdu)"
              className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as AudioLanguage)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                <option value="both">Urdu &amp; English</option>
                <option value="ur">Urdu</option>
                <option value="en">English</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Slot / Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AudioCategory)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp3,.wav,.webm,.ogg,.m4a,audio/*"
              hidden
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || isRecording}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {uploading ? 'Uploading...' : 'Upload MP3 / WAV'}
            </button>

            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={uploading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                Record Voice
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Stop &amp; Save ({formatDuration(recSec)})
              </button>
            )}
          </div>

          {previewUrl && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <div className="text-xs font-medium text-slate-700 truncate">
                Preview: {previewTitle}
              </div>
              <audio src={previewUrl} controls className="w-full h-10" />
            </div>
          )}
        </section>

        {/* Server Audio Library List */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Server Audio Library ({audioAssets.length})
            </h2>
          </div>

          {audioAssets.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No audio prompts uploaded yet. Upload an MP3/WAV file or record a
              voice prompt on the left.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {audioAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {asset.title}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>{CATEGORY_LABELS[asset.category]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{LANG_LABELS[asset.language]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {(asset.sizeBytes / 1024).toFixed(0)} KB
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePreview(asset)}
                      disabled={loadingPreviewId === asset.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      {loadingPreviewId === asset.id ? 'Loading' : 'Preview'}
                    </button>
                    {currentUser?.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleDelete(asset)}
                        aria-label={`Delete ${asset.title}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* IVR Flow, DTMF Menu (1, 2, 3), Repeat & Compliance Controls */}
      {draft && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                IVR Menu, DTMF Keys 1 / 2 / 3 &amp; Compliance
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign separate recordings for welcome, repeat loop, and keypad
                options 1, 2, and 3.
              </p>
            </div>
            {currentUser?.role === 'admin' && (
              <button
                type="button"
                onClick={handleSaveIvr}
                disabled={savingIvr}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savingIvr ? 'Saving...' : 'Save IVR Configuration'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Welcome Audio
              </label>
              <select
                value={draft.welcomeAudioId ?? ''}
                disabled={currentUser?.role !== 'admin'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    welcomeAudioId: e.target.value || null,
                  })
                }
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">None selected</option>
                {audioAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({LANG_LABELS[a.language]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Audio Language
              </label>
              <select
                value={draft.language}
                disabled={currentUser?.role !== 'admin'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    language: e.target.value as AudioLanguage,
                  })
                }
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="both">Urdu &amp; English</option>
                <option value="ur">Urdu</option>
                <option value="en">English</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Repeat Audio Count
              </label>
              <input
                type="number"
                min={0}
                max={5}
                value={draft.repeatCount}
                disabled={currentUser?.role !== 'admin'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    repeatCount: Math.max(
                      0,
                      Math.min(5, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="w-full h-9 px-3 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Separate recordings for Keypad Options 1, 2, 3 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
            {(
              [
                {
                  key: '1',
                  labelField: 'dtmf1Label',
                  audioField: 'dtmf1AudioId',
                },
                {
                  key: '2',
                  labelField: 'dtmf2Label',
                  audioField: 'dtmf2AudioId',
                },
                {
                  key: '3',
                  labelField: 'dtmf3Label',
                  audioField: 'dtmf3AudioId',
                },
              ] as const
            ).map((opt) => (
              <div key={opt.key} className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Press {opt.key} Menu Label
                </label>
                <input
                  type="text"
                  value={draft[opt.labelField]}
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) =>
                    setDraft({...draft, [opt.labelField]: e.target.value})
                  }
                  className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <select
                  value={draft[opt.audioField] ?? ''}
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      [opt.audioField]: e.target.value || null,
                    })
                  }
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">No recording assigned</option>
                  {audioAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({LANG_LABELS[a.language]})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Gateway Mode & Compliance Controls */}
          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                IVR Execution Mode
              </label>
              <select
                value={draft.gatewayMode}
                disabled={currentUser?.role !== 'admin'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    gatewayMode: e.target.value as IvrConfig['gatewayMode'],
                  })
                }
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="android_manual_only">
                  Android Cellular Only (No auto audio injection)
                </option>
                <option value="gsm_hardware">
                  External GSM / VoIP Gateway Hardware
                </option>
                <option value="carrier_sip">
                  Carrier-Supported SIP / Cloud Telephony
                </option>
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.consentRequired}
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) =>
                    setDraft({...draft, consentRequired: e.target.checked})
                  }
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Require explicit user authorization before every call
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.recordingConsentRequired}
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      recordingConsentRequired: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Require recording consent compliance disclosure
              </label>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Consent &amp; Compliance Disclosure Text
              </label>
              <textarea
                rows={2}
                value={draft.consentDisclosureText}
                disabled={currentUser?.role !== 'admin'}
                onChange={(e) =>
                  setDraft({...draft, consentDisclosureText: e.target.value})
                }
                className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
