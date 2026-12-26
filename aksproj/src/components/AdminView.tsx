import {useEffect, useState} from 'react';
import {
  BatteryCharging,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  RotateCw,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AuditLogEntry,
  AuthUser,
  DefaultSimMode,
  ManagedUser,
  RegisteredDevice,
  SystemSettings,
} from '../types';

interface AdminViewProps {
  authToken: string | null;
  currentUser: AuthUser | null;
  wsConnected: boolean;
  devices: RegisteredDevice[];
  settings: SystemSettings | null;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onLogout: () => void;
  onRefreshAll: () => void;
  onToast: (
    message: string,
    kind?: 'info' | 'success' | 'warning' | 'error'
  ) => void;
}

type AdminSection = 'devices' | 'settings' | 'users' | 'audit' | 'deliverables';

export function AdminView({
  authToken,
  currentUser,
  wsConnected,
  devices,
  settings,
  onAuthenticated,
  onLogout,
  onRefreshAll,
  onToast,
}: AdminViewProps) {
  const [section, setSection] = useState<AdminSection>('devices');

  // Auth status & form state
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [envPasscodeActive, setEnvPasscodeActive] = useState(false);
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('Administrator');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Device registration state
  const [devName, setDevName] = useState('Infinix Hot 8 Primary');
  const [devModel, setDevModel] = useState('Infinix Hot 8 (X650C)');
  const [devAndroid, setDevAndroid] = useState('9 (API 28)');
  const [newApiKey, setNewApiKey] = useState<{
    deviceName: string;
    token: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Settings draft
  const [settingsDraft, setSettingsDraft] = useState<SystemSettings | null>(
    settings
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Users & audit logs
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'operator' | 'admin'>('operator');

  // Deliverables browser (Android Java source, SQL schema, docs)
  const [deliverableFiles, setDeliverableFiles] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [copiedFile, setCopiedFile] = useState(false);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (authToken) return;
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then(
        (d: {needsSetup?: boolean; envPasscodeActive?: boolean}) => {
          setNeedsSetup(Boolean(d.needsSetup));
          setEnvPasscodeActive(Boolean(d.envPasscodeActive));
        }
      )
      .catch(() => setNeedsSetup(false));
  }, [authToken]);

  useEffect(() => {
    if (!authToken || currentUser?.role !== 'admin') return;
    if (section === 'users') {
      fetch('/api/users', {headers: {Authorization: `Bearer ${authToken}`}})
        .then((r) => r.json())
        .then((d: {users?: ManagedUser[]}) => {
          if (Array.isArray(d.users)) setUsers(d.users);
        })
        .catch(() => {});
    } else if (section === 'audit') {
      fetch('/api/audit-logs', {
        headers: {Authorization: `Bearer ${authToken}`},
      })
        .then((r) => r.json())
        .then((d: {auditLogs?: AuditLogEntry[]}) => {
          if (Array.isArray(d.auditLogs)) setAuditLogs(d.auditLogs);
        })
        .catch(() => {});
    }
  }, [authToken, currentUser, section]);

  useEffect(() => {
    if (section !== 'deliverables') return;
    fetch('/api/bridge/files')
      .then((r) => r.json())
      .then((d: {files?: string[]}) => {
        if (Array.isArray(d.files) && d.files.length > 0) {
          setDeliverableFiles(d.files);
          setSelectedFile((prev) => prev ?? d.files![0]);
        }
      })
      .catch(() => {});
  }, [section]);

  useEffect(() => {
    if (!selectedFile) return;
    fetch(`/api/bridge/file?name=${encodeURIComponent(selectedFile)}`)
      .then((r) => r.json())
      .then((d: {content?: string}) => setFileContent(d.content ?? ''))
      .catch(() => setFileContent(''));
  }, [selectedFile]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup
        ? {username, displayName, password}
        : {username, password};
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Authentication failed.');
      }
      setPassword('');
      onAuthenticated(data.token, data.user);
      onToast(
        needsSetup
          ? 'Admin account created and signed in.'
          : `Signed in as ${data.user.displayName}.`,
        'success'
      );
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Authentication failed.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    try {
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: devName.trim(),
          model: devModel.trim(),
          androidVersion: devAndroid.trim(),
        }),
      });
      const data = (await res.json()) as {
        device?: RegisteredDevice;
        apiKey?: string;
        error?: string;
      };
      if (!res.ok || !data.device || !data.apiKey) {
        throw new Error(data.error || 'Failed to register device.');
      }
      setNewApiKey({deviceName: data.device.name, token: data.apiKey});
      onToast(`Registered "${data.device.name}". Copy its API key now.`, 'success');
      onRefreshAll();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Registration failed.',
        'error'
      );
    }
  };

  const handleRotateToken = async (device: RegisteredDevice) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/devices/${device.id}/rotate-token`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${authToken}`},
      });
      const data = (await res.json()) as {apiKey?: string; error?: string};
      if (!res.ok || !data.apiKey) {
        throw new Error(data.error || 'Failed to rotate token.');
      }
      setNewApiKey({deviceName: device.name, token: data.apiKey});
      onToast(`Rotated API key for "${device.name}".`, 'info');
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rotation failed.', 'error');
    }
  };

  const handleDeleteDevice = async (device: RegisteredDevice) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/devices/${device.id}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${authToken}`},
      });
      if (!res.ok) throw new Error('Delete failed.');
      onToast(`Removed device "${device.name}".`, 'info');
      onRefreshAll();
    } catch {
      onToast('Could not remove device.', 'error');
    }
  };

  const handleSaveSettings = async () => {
    if (!authToken || !settingsDraft) return;
    setSavingSettings(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(settingsDraft),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Save failed.');
      onToast('Gateway settings updated.', 'success');
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          username: newUsername.trim(),
          displayName: newDisplayName.trim(),
          password: newPassword,
          role: newRole,
        }),
      });
      const data = (await res.json()) as {user?: ManagedUser; error?: string};
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Could not create user.');
      }
      setUsers((prev) => [...prev, data.user!]);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      onToast(`Created ${data.user.role} user "${data.user.username}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Create failed.', 'error');
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${authToken}`},
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setUsers((prev) => prev.filter((item) => item.id !== u.id));
      onToast(`Removed user "${u.username}".`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const copyText = async (value: string, target: 'key' | 'file') => {
    try {
      await navigator.clipboard.writeText(value);
      if (target === 'key') {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 1800);
      } else {
        setCopiedFile(true);
        window.setTimeout(() => setCopiedFile(false), 1800);
      }
    } catch {
      onToast('Clipboard unavailable.', 'warning');
    }
  };

  // Unauthenticated view: First-Run Setup or Sign In
  if (!authToken || !currentUser) {
    return (
      <div className="max-w-md mx-auto">
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {needsSetup ? 'Set Up Admin Account' : 'Admin & Operator Sign In'}
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {needsSetup
                ? 'First-time setup: choose your administrator credentials to unlock device registration, API settings, and RBAC security.'
                : envPasscodeActive
                  ? 'Sign in with your account credentials or the server ADMIN_PASSCODE secret.'
                  : 'Sign in to manage Android SIM bridges, customer contacts, IVR audio, and gateway configuration.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {needsSetup ? 'New Password (min 8 characters)' : 'Password'}
              </label>
              <input
                type="password"
                required
                minLength={needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
              />
            </div>

            {authError && (
              <p className="text-xs font-medium text-red-700">{authError}</p>
            )}

            <button
              type="submit"
              disabled={authBusy || needsSetup === null}
              className="w-full h-10 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {authBusy
                ? 'Please wait...'
                : needsSetup
                  ? 'Create Admin Account'
                  : 'Sign In'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
            Session tokens are kept strictly in memory (never written to{' '}
            <span className="font-mono">localStorage</span>). Device API keys
            are hashed with SHA-256 on the server and never exposed in frontend
            source code.
          </p>
        </section>
      </div>
    );
  }

  const isAdmin = currentUser.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Admin Top Summary Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="text-sm font-semibold text-slate-900">
            {currentUser.displayName}
          </span>
          <span aria-hidden="true">·</span>
          <span className="capitalize font-medium text-emerald-700">
            {currentUser.role}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            WebSocket:{' '}
            <strong
              className={wsConnected ? 'text-emerald-700' : 'text-amber-700'}
            >
              {wsConnected ? 'Connected' : 'Reconnecting'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefreshAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </section>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {(
          [
            {id: 'devices', label: 'Android Devices'},
            {id: 'settings', label: 'API Settings'},
            {id: 'users', label: 'Users (RBAC)'},
            {id: 'audit', label: 'Audit Logs'},
            {id: 'deliverables', label: 'Java Project & Docs'},
          ] as Array<{id: AdminSection; label: string}>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              section === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* One-time generated Device API Key Reveal */}
      {newApiKey && (
        <section className="bg-slate-900 text-white border border-emerald-500/40 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              One-Time Device API Key — {newApiKey.deviceName}
            </div>
            <button
              type="button"
              onClick={() => setNewApiKey(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-300">
            Copy this token and paste it into your Infinix Hot 8{' '}
            <strong>AKS SIM Bridge</strong> app. It is hashed on the server and
            cannot be shown again.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-2.5 text-xs font-mono bg-slate-800 rounded-lg break-all select-all">
              {newApiKey.token}
            </code>
            <button
              type="button"
              onClick={() => copyText(newApiKey.token, 'key')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer shrink-0"
            >
              {copiedKey ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Key
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Devices Section */}
      {section === 'devices' && (
        <div className="space-y-6">
          {isAdmin && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
              <h3 className="text-base font-semibold text-slate-900">
                Register Android Bridge Device
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                SIM cards do not have individual API keys. Register your Infinix
                Hot 8 to generate a secure backend-to-device token.
              </p>
              <form
                onSubmit={handleRegisterDevice}
                className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-3"
              >
                <input
                  type="text"
                  required
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="Device name"
                  className="md:col-span-4 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={devModel}
                  onChange={(e) => setDevModel(e.target.value)}
                  placeholder="Model (e.g. Infinix Hot 8)"
                  className="md:col-span-3 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={devAndroid}
                  onChange={(e) => setDevAndroid(e.target.value)}
                  placeholder="Android version"
                  className="md:col-span-3 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="md:col-span-2 inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Register
                </button>
              </form>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-100">
              <h3 className="text-base font-semibold text-slate-900">
                Registered Devices ({devices.length})
              </h3>
            </div>
            {devices.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                No Android devices registered yet. Register your Infinix Hot 8
                above to pair it over WebSocket.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                        <Smartphone className="w-4 h-4 text-slate-500" />
                        <span>{dev.name}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${dev.isOnline ? 'text-emerald-700' : 'text-slate-500'}`}
                        >
                          {dev.isOnline ? 'Online' : 'Offline'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span>{dev.model}</span>
                        <span aria-hidden="true">·</span>
                        <span>Android {dev.androidVersion}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{dev.tokenPreview}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 pt-1 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {dev.networkTransport === 'wifi' ||
                          dev.networkTransport === 'mobile' ? (
                            <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          Network: {dev.networkTransport}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <BatteryCharging className="w-3.5 h-3.5 text-slate-500" />
                          Battery:{' '}
                          {dev.batteryLevel !== null
                            ? `${dev.batteryLevel}%${dev.isCharging ? ' (Charging)' : ''}`
                            : '—'}
                        </span>
                        <span>
                          Battery Opt Exempt:{' '}
                          {dev.batteryOptimizationIgnored === true
                            ? 'Yes'
                            : dev.batteryOptimizationIgnored === false
                              ? 'No (configure XOS)'
                              : '—'}
                        </span>
                        <span>
                          Last Heartbeat:{' '}
                          {dev.lastHeartbeatAt
                            ? new Date(dev.lastHeartbeatAt).toLocaleTimeString()
                            : 'Never'}
                        </span>
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRotateToken(dev)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          Rotate Key
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDevice(dev)}
                          aria-label={`Remove ${dev.name}`}
                          className="p-2 text-slate-400 hover:text-red-700 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* API Settings Section */}
      {section === 'settings' && settingsDraft && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Gateway &amp; Connectivity Settings
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Controls heartbeat timing, reconnection backoff, and
                authorization requirements.
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={savingSettings}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Public HTTPS Gateway URL
              </label>
              <input
                type="url"
                disabled={!isAdmin}
                value={settingsDraft.publicGatewayUrl}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    publicGatewayUrl: e.target.value,
                  })
                }
                placeholder="https://your-gateway.example.com"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Heartbeat Interval (seconds)
              </label>
              <input
                type="number"
                min={10}
                max={120}
                disabled={!isAdmin}
                value={settingsDraft.heartbeatIntervalSec}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    heartbeatIntervalSec: Number(e.target.value) || 20,
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Max Reconnect Backoff (seconds)
              </label>
              <input
                type="number"
                min={10}
                max={300}
                disabled={!isAdmin}
                value={settingsDraft.reconnectBackoffMaxSec}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    reconnectBackoffMaxSec: Number(e.target.value) || 60,
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Calling SIM Mode
              </label>
              <select
                disabled={!isAdmin}
                value={settingsDraft.defaultSimMode}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    defaultSimMode: e.target.value as DefaultSimMode,
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="ASK">Ask every time</option>
                <option value="SIM1">SIM 1</option>
                <option value="SIM2">SIM 2</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Allowed CORS Origins (comma-separated)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={settingsDraft.allowedOrigins}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    allowedOrigins: e.target.value,
                  })
                }
                placeholder="https://admin.yourdomain.com"
                className="w-full h-10 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-2 pt-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={settingsDraft.requireUserConfirmationBeforeDial}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      requireUserConfirmationBeforeDial: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                Require explicit user confirmation before initiating any call
              </label>
            </div>
          </div>
        </section>
      )}

      {/* RBAC Users Section */}
      {section === 'users' && (
        <div className="space-y-6">
          {!isAdmin ? (
            <section className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-600">
              Admin privileges are required to manage users.
            </section>
          ) : (
            <>
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
                <h3 className="text-base font-semibold text-slate-900">
                  Add Operator or Admin User
                </h3>
                <form
                  onSubmit={handleCreateUser}
                  className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-3"
                >
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="username"
                    className="md:col-span-3 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Display name"
                    className="md:col-span-3 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Password (8+ chars)"
                    className="md:col-span-3 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <select
                    value={newRole}
                    onChange={(e) =>
                      setNewRole(e.target.value as 'operator' | 'admin')
                    }
                    className="md:col-span-2 h-10 px-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="operator">Operator</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="submit"
                    className="md:col-span-1 h-10 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {u.displayName}
                        </span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="font-mono text-slate-600">
                          {u.username}
                        </span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="capitalize text-emerald-700 font-medium">
                          {u.role}
                        </span>
                      </div>
                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* Audit Logs Section */}
      {section === 'audit' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!isAdmin ? (
            <div className="p-6 text-xs text-slate-600">
              Admin privileges are required to view security audit logs.
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No audit events recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2.5 pl-5 pr-3">Time</th>
                    <th className="py-2.5 px-3">Actor</th>
                    <th className="py-2.5 px-3">Action</th>
                    <th className="py-2.5 pl-3 pr-5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pl-5 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                        {a.actor} ({a.role})
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                        {a.action}
                      </td>
                      <td className="py-2 pl-3 pr-5 text-slate-600">
                        {a.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Deliverables Browser: Android Studio Java Project, SQL Schema, API & Deploy Docs */}
      {section === 'deliverables' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {deliverableFiles.map((file) => (
              <button
                key={file}
                type="button"
                onClick={() => setSelectedFile(file)}
                className={`w-full text-left px-4 py-3 text-xs font-mono truncate cursor-pointer transition-colors ${
                  selectedFile === file
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {file}
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
              <span className="text-xs font-mono text-slate-700 truncate">
                {selectedFile ?? 'Select a file'}
              </span>
              {selectedFile && (
                <button
                  type="button"
                  onClick={() => copyText(fileContent, 'file')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded cursor-pointer shrink-0"
                >
                  {copiedFile ? (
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
              )}
            </div>
            <pre className="p-4 text-[11px] leading-relaxed font-mono bg-slate-900 text-slate-100 overflow-auto max-h-[470px] flex-1">
              <code>{fileContent}</code>
            </pre>
          </div>
        </section>
      )}
    </div>
  );
}
