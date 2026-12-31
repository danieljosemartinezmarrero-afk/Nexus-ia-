import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { useFirebaseAuth } from './FirebaseProvider';
import {
  applySyncBundleToLocal,
  buildOneClickSyncUrl,
  buildUniversalBridgeSnippet,
  downloadSyncBundleFile,
  exportCurrentSyncBundle,
  fetchCloudSyncLogs,
  fetchLinkedApps,
  getLastSyncAtMs,
  loadLocalLinkedApps,
  loadLocalSyncLogs,
  oneClickCloudSync,
  parseSyncBundleText,
  recordLinkedAppSync,
  removeLinkedApp,
  saveLinkedApp,
  type LinkedAppRecord,
  type LinkedAppStage,
  type SyncApplyCallbacks,
  type SyncLogEntry,
} from '../lib/sync';

interface SyncHubModalProps {
  open: boolean;
  onClose: () => void;
  callbacks: SyncApplyCallbacks;
  onSyncComplete?: (atMs: number) => void;
}

function safeCopy(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatWhen(ms: number | null | undefined): string {
  if (!ms) return 'Nunca';
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'Reciente';
  }
}

const STAGE_LABELS: Record<LinkedAppStage, string> = {
  desarrollo: 'En desarrollo',
  publicada: 'Publicada',
  externa: 'Externa',
};

export function SyncHubModal({ open, onClose, callbacks, onSyncComplete }: SyncHubModalProps) {
  const {
    authReady,
    user,
    profile,
    isSignedIn,
    isCloudAccount,
    isVerified,
    busy,
    signInWithGoogle,
    signInQuickLocal,
    signOutUser,
  } = useFirebaseAuth();

  const [quickIdentity, setQuickIdentity] = useState('');

  const [syncing, setSyncing] = useState(false);
  const [lastSyncMs, setLastSyncMs] = useState<number | null>(() => getLastSyncAtMs());
  const [linkedApps, setLinkedApps] = useState<LinkedAppRecord[]>(() => loadLocalLinkedApps());
  const [logs, setLogs] = useState<SyncLogEntry[]>(() => loadLocalSyncLogs());
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [appName, setAppName] = useState('');
  const [appUrl, setAppUrl] = useState('');
  const [appStage, setAppStage] = useState<LinkedAppStage>('desarrollo');
  const [appAutoSync, setAppAutoSync] = useState(true);
  const [showAddApp, setShowAddApp] = useState(false);
  const [pasteImport, setPasteImport] = useState('');

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setLastSyncMs(getLastSyncAtMs());
    setLinkedApps(loadLocalLinkedApps());
    setLogs(loadLocalSyncLogs());

    if (user && isVerified) {
      void fetchLinkedApps(user.uid)
        .then(setLinkedApps)
        .catch(() => undefined);
      void fetchCloudSyncLogs(user.uid)
        .then(setLogs)
        .catch(() => undefined);
    }
  }, [open, user, isVerified]);

  if (!open) return null;

  const syncCode = profile?.syncCode || 'NX-LOCAL-SYNC';
  const nexusOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const bridgeSnippet = buildUniversalBridgeSnippet(nexusOrigin, syncCode);

  const copyWithFeedback = async (value: string, key: string, msg: string) => {
    const ok = await safeCopy(value);
    if (ok) {
      setCopiedKey(key);
      setFeedback({ type: 'ok', text: msg });
      window.setTimeout(() => setCopiedKey(null), 1800);
    } else {
      setFeedback({ type: 'err', text: 'No se pudo copiar automáticamente. Cópialo manualmente.' });
    }
  };

  const handleGoogleLogin = async () => {
    setFeedback(null);
    const res = await signInWithGoogle();
    setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message || (res.ok ? 'Listo.' : 'Error.') });
  };

  const handleQuickLocalLogin = (e?: FormEvent) => {
    e?.preventDefault();
    setFeedback(null);
    const res = signInQuickLocal(quickIdentity);
    setQuickIdentity('');
    setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message || 'Sesión iniciada.' });
  };

  const handleOneClickSync = async () => {
    if (!user || !isVerified) {
      setFeedback({
        type: 'err',
        text: !user
          ? 'Inicia sesión con Google o correo verificado para sincronizar en la nube.'
          : 'Verifica tu correo primero para activar la sincronización en la nube.',
      });
      return;
    }
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await oneClickCloudSync(user.uid, callbacks, 'Nexus');
      setLastSyncMs(res.syncedAtMs);
      onSyncComplete?.(res.syncedAtMs);
      const updatedLogs = await fetchCloudSyncLogs(user.uid).catch(() => loadLocalSyncLogs());
      setLogs(updatedLogs);
      setFeedback({
        type: 'ok',
        text:
          res.pulledSections > 0
            ? 'Sincronización completa: se fusionaron los cambios recientes y se guardaron en la nube.'
            : 'Datos subidos a la nube. Ahora tus demás dispositivos y apps verán la última versión.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo completar la sincronización.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleAddApp = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const created = await saveLinkedApp(user?.uid || null, isVerified, {
        name: appName,
        url: appUrl,
        stage: appStage,
        autoSync: appAutoSync,
      });
      setLinkedApps((prev) => [created, ...prev]);
      setAppName('');
      setAppUrl('');
      setShowAddApp(false);
      setFeedback({
        type: 'ok',
        text: `"${created.name}" vinculada. Usa "Abrir y sincronizar" para conectar en un clic.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Revisa el nombre y la URL de la aplicación.',
      });
    }
  };

  const handleOpenAppSync = (app: LinkedAppRecord) => {
    void recordLinkedAppSync(user?.uid || null, isVerified, app).then((updated) => {
      setLinkedApps((prev) => prev.map((item) => (item.id === app.id ? updated : item)));
    });
    if (user && isVerified) {
      void oneClickCloudSync(user.uid, callbacks, `Nexus -> ${app.name}`)
        .then((res) => {
          setLastSyncMs(res.syncedAtMs);
          onSyncComplete?.(res.syncedAtMs);
        })
        .catch(() => undefined);
    }
  };

  const handleDeleteApp = async (appId: string) => {
    try {
      await removeLinkedApp(user?.uid || null, isVerified, appId);
      setLinkedApps((prev) => prev.filter((a) => a.id !== appId));
      setFeedback({ type: 'ok', text: 'Aplicación desvinculada.' });
    } catch {
      setFeedback({ type: 'err', text: 'No se pudo desvincular ahora.' });
    }
  };

  const handleFileImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSyncBundleText(text);
      if (!parsed) {
        setFeedback({ type: 'err', text: 'El archivo no parece ser un paquete de sincronización de Nexus.' });
        return;
      }
      const res = applySyncBundleToLocal(parsed, callbacks);
      setLinkedApps(loadLocalLinkedApps());
      setLogs(loadLocalSyncLogs());
      setLastSyncMs(Date.now());
      setFeedback({ type: 'ok', text: res.summary });
    } catch {
      setFeedback({ type: 'err', text: 'No se pudo leer el archivo.' });
    }
  };

  const handlePasteImport = () => {
    const parsed = parseSyncBundleText(pasteImport.trim());
    if (!parsed) {
      setFeedback({ type: 'err', text: 'Pega un paquete JSON válido exportado desde Nexus u otra app.' });
      return;
    }
    const res = applySyncBundleToLocal(parsed, callbacks);
    setLinkedApps(loadLocalLinkedApps());
    setLogs(loadLocalSyncLogs());
    setLastSyncMs(Date.now());
    setPasteImport('');
    setFeedback({ type: 'ok', text: res.summary });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-hub-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-3.5 dark:border-[#262930]">
          <div className="flex min-w-0 items-center gap-2.5">
            <Cloud className="h-5 w-5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div className="min-w-0">
              <h2
                id="sync-hub-title"
                className="truncate text-[15px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]"
              >
                Cuenta y sincronización a un clic
              </h2>
              <p className="truncate text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Acceso al instante desde aquí o con Google, y conexión en 1 clic con tus otras apps
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cuenta y sincronización"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {feedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                feedback.type === 'ok'
                  ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]'
                  : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Account section */}
          <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-[#FDFCFB] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
            {!authReady ? (
              <div className="flex items-center gap-2 text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Comprobando sesión…</span>
              </div>
            ) : !isSignedIn ? (
              <>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                    Entra al instante en un solo clic
                  </h3>
                  <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                    Sin contraseñas ni pasos externos: elige acceso directo desde aquí o entra con Google para sincronizar en la nube.
                  </p>
                </div>

                {/* Instant zero-config login right inside the app */}
                <form onSubmit={handleQuickLocalLogin} className="space-y-2.5">
                  <input
                    type="text"
                    value={quickIdentity}
                    onChange={(e) => setQuickIdentity(e.target.value)}
                    placeholder="Tu nombre o correo (opcional)"
                    maxLength={160}
                    className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                  >
                    <UserRoundCheck className="h-4 w-4" />
                    <span>Entrar ahora desde aquí (1 clic)</span>
                  </button>
                </form>

                <div className="flex items-center gap-3 text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                  <span className="h-px flex-1 bg-[#E5E5E0] dark:bg-[#262930]" />
                  <span>o sincroniza en la nube</span>
                  <span className="h-px flex-1 bg-[#E5E5E0] dark:bg-[#262930]" />
                </div>

                {/* 1-click Google Sign-In (already active in Firebase) */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleLogin()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] shadow-xs transition-colors hover:bg-[#F7F7F5] disabled:opacity-50 dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5] dark:hover:bg-[#262A34]"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                  <span>Continuar con Google</span>
                </button>
              </>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {profile?.photoURL ? (
                      <img
                        src={profile.photoURL}
                        alt={profile.displayName}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-full border border-[#E5E5E0] object-cover dark:border-[#262930]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1E40AF] text-sm font-semibold text-white dark:bg-[#3B82F6]">
                        {(profile?.displayName || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        {profile?.displayName || user?.email || 'Usuario Nexus'}
                      </p>
                      <p className="truncate text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                        {isCloudAccount
                          ? `${user?.email || ''} · Nube Google activa`
                          : `${profile?.email ? `${profile.email} · ` : ''}Sesión rápida local · Código ${syncCode}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void signOutUser()}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Salir</span>
                  </button>
                </div>

                {isCloudAccount ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                    <div className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                      Última sincronización:{' '}
                      <strong className="text-[#141413] dark:text-[#F2F3F5]">{formatWhen(lastSyncMs)}</strong>
                    </div>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleOneClickSync()}
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                    >
                      {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      <span>{syncing ? 'Sincronizando…' : 'Sincronizar ahora (1 clic)'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                    <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                      Tu sesión ya está lista aquí y puedes pasar tus datos a otras apps abajo con un clic. Si además quieres respaldo automático en la nube entre dispositivos, conecta Google.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGoogleLogin()}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F7F7F5] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5]"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />}
                      <span>Conectar Google</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 1-click Linked Apps section */}
          <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-[#1E40AF] dark:text-[#60A5FA]" />
                <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Tus aplicaciones vinculadas
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddApp((prev) => !prev)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#1E40AF] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showAddApp ? 'Cancelar' : 'Conectar app'}</span>
              </button>
            </div>

            {showAddApp && (
              <form
                onSubmit={(e) => void handleAddApp(e)}
                className="space-y-2.5 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 dark:border-[#262930] dark:bg-[#0E0F12]"
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="Nombre de tu app"
                    className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                  />
                  <select
                    value={appStage}
                    onChange={(e) => setAppStage(e.target.value as LinkedAppStage)}
                    className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                  >
                    <option value="desarrollo">En desarrollo (sin publicar)</option>
                    <option value="publicada">Ya publicada</option>
                    <option value="externa">App externa</option>
                  </select>
                </div>
                <input
                  type="url"
                  required
                  value={appUrl}
                  onChange={(e) => setAppUrl(e.target.value)}
                  placeholder="https://ais-dev-... o https://tu-app.run.app"
                  className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 font-mono text-[11.5px] text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#3A3A36] dark:text-[#C7CBD4]">
                    <input
                      type="checkbox"
                      checked={appAutoSync}
                      onChange={(e) => setAppAutoSync(e.target.checked)}
                      className="rounded border-[#C9C9C2]"
                    />
                    <span>Sincronizar automáticamente al abrir</span>
                  </label>
                  <button
                    type="submit"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3 text-xs font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Guardar vínculo</span>
                  </button>
                </div>
              </form>
            )}

            {linkedApps.length === 0 ? (
              <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                Añade cualquier app creada por ti (publicada o sin publicar) y la abrirás y sincronizarás desde aquí con un solo clic.
              </p>
            ) : (
              <ul className="space-y-2">
                {linkedApps.map((app) => {
                  const syncUrl = buildOneClickSyncUrl(app.url, syncCode);
                  return (
                    <li
                      key={app.id}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#E5E5E0] bg-[#FDFCFB] px-3 py-2.5 dark:border-[#262930] dark:bg-[#0E0F12]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                          {app.name}{' '}
                          <span className="font-normal text-[#6B6B65] dark:text-[#888E9B]">
                            · {STAGE_LABELS[app.stage]}
                          </span>
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-[#6B6B65] dark:text-[#888E9B]">
                          {app.url}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <a
                          href={syncUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => handleOpenAppSync(app)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3 text-[11.5px] font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Abrir y sincronizar</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteApp(app.id)}
                          aria-label={`Desvincular ${app.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E5E0] text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* 1-click code & universal snippet */}
            <div className="space-y-2 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                  Código de enlace único:{' '}
                  <code className="rounded bg-[#F7F7F5] px-1.5 py-0.5 font-mono font-semibold text-[#141413] dark:bg-[#0E0F12] dark:text-[#F2F3F5]">
                    {syncCode}
                  </code>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyWithFeedback(syncCode, 'code', 'Código de enlace copiado.')}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E5E0] px-2 text-[11px] font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                  >
                    {copiedKey === 'code' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>Copiar código</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void copyWithFeedback(
                        bridgeSnippet,
                        'snippet',
                        'Conector copiado. Pégalo en cualquier otra app tuya para sincronizar con Nexus en 1 clic.'
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E5E0] px-2 text-[11px] font-medium text-[#1E40AF] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]"
                  >
                    {copiedKey === 'snippet' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>Copiar conector</span>
                  </button>
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-[#6B6B65] dark:text-[#888E9B]">
                Al añadir tu enlace en cualquier app creada aquí (publicada o sin publicar), podrá recibir y devolver tus datos a Nexus en un solo clic.
              </p>
            </div>
          </section>

          {/* Universal 1-click JSON sync (works even without account) */}
          <section className="space-y-2.5 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
              Sincronizar por archivo o portapapeles
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadSyncBundleFile(syncCode);
                  setFeedback({ type: 'ok', text: 'Paquete de sincronización descargado.' });
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar JSON</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyWithFeedback(
                    JSON.stringify(exportCurrentSyncBundle(syncCode, 'Nexus')),
                    'bundle',
                    'Datos completos copiados. Pégalos en tu otra app.'
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
              >
                {copiedKey === 'bundle' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>Copiar datos</span>
              </button>
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#1E40AF] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]">
                <Upload className="h-3.5 w-3.5" />
                <span>Importar JSON</span>
                <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => void handleFileImport(e)} />
              </label>
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={pasteImport}
                onChange={(e) => setPasteImport(e.target.value)}
                placeholder="O pega aquí datos JSON de otra app…"
                className="h-9 min-w-0 flex-1 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 font-mono text-[11px] text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
              />
              <button
                type="button"
                disabled={!pasteImport.trim()}
                onClick={handlePasteImport}
                className="h-9 shrink-0 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] disabled:opacity-40 dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
              >
                Fusionar
              </button>
            </div>
          </section>

          {/* Recent sync activity */}
          {logs.length > 0 && (
            <section className="space-y-2 rounded-xl border border-[#E5E5E0] bg-[#FDFCFB] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
              <h3 className="text-xs font-semibold text-[#3A3A36] dark:text-[#C7CBD4]">
                Actividad reciente
              </h3>
              <ul className="space-y-1.5 text-[11.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
                {logs.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-2">
                    <span className="truncate">
                      <strong className="text-[#141413] dark:text-[#F2F3F5]">{item.appName}:</strong>{' '}
                      {item.summary}
                    </span>
                    <span className="shrink-0 text-[10.5px] tabular-nums text-[#6B6B65] dark:text-[#888E9B]">
                      {formatWhen(item.createdAtMs)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex items-center gap-2 text-[11.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
            <span>Tus datos en la nube están aislados por tu cuenta y nunca son visibles para otros usuarios.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
