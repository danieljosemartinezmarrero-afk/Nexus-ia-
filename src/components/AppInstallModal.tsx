import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Package,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface AppInstallModalProps {
  open: boolean;
  onClose: () => void;
  onOpenPrivacy?: () => void;
  onOpenSync?: () => void;
}

function safeCopyText(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackExecCopy(text));
  }
  return Promise.resolve(fallbackExecCopy(text));
}

function fallbackExecCopy(text: string): boolean {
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

async function downloadFromEndpoint(endpoint: string, filename: string): Promise<void> {
  const response = await fetch(endpoint, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`No se pudo descargar ${filename} (código ${response.status}).`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
}

export function AppInstallModal({ open, onClose, onOpenPrivacy, onOpenSync }: AppInstallModalProps) {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [targetUrl, setTargetUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    setTargetUrl(window.location.origin);
    setFeedback(null);
  }, [open]);

  if (!open) return null;

  const trimmedUrl = targetUrl.trim().replace(/\/+$/, '');
  const isValidUrl = /^https?:\/\/[^/\s]+/i.test(trimmedUrl);
  const isPrivatePreview = /ais-dev-|localhost|127\.0\.0\.1/i.test(trimmedUrl);
  const encodedUrl = encodeURIComponent(isValidUrl ? trimmedUrl : window.location.origin);
  const bubblewrapCmd = `npx @bubblewrap/cli init --manifest=${isValidUrl ? trimmedUrl : window.location.origin}/manifest.webmanifest && npx @bubblewrap/cli build`;

  const handleCopy = async (text: string, key: string, okMsg: string) => {
    const ok = await safeCopyText(text);
    if (ok) {
      setCopiedKey(key);
      setFeedback({ type: 'ok', text: okMsg });
      window.setTimeout(() => setCopiedKey(null), 1800);
    } else {
      setFeedback({
        type: 'err',
        text: 'Tu navegador bloqueó el copiado automático. Selecciona el texto y cópialo manualmente.',
      });
    }
  };

  const handleDownload = async (key: string, endpoint: string, filename: string, okMsg: string) => {
    if (!isValidUrl) {
      setFeedback({
        type: 'err',
        text: 'Escribe una dirección válida que empiece por https:// antes de descargar.',
      });
      return;
    }
    setDownloadingKey(key);
    setFeedback(null);
    try {
      await downloadFromEndpoint(endpoint, filename);
      setFeedback({ type: 'ok', text: okMsg });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo completar la descarga.',
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleInstallNow = async () => {
    setInstalling(true);
    try {
      await install();
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-install-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-3.5 dark:border-[#262930]">
          <div className="flex min-w-0 items-center gap-2.5">
            <Smartphone className="h-5 w-5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div className="min-w-0">
              <h2
                id="app-install-title"
                className="truncate text-[15px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]"
              >
                Instalar Nexus y descargar kit APK
              </h2>
              <p className="truncate text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Descargas directas que funcionan sin enlaces bloqueados
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de instalación"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* App Cover Preview */}
          <div className="flex flex-col items-center gap-4 rounded-xl border border-[#E5E5E0] bg-[#FDFCFB] p-4 sm:flex-row dark:border-[#262930] dark:bg-[#0E0F12]">
            <img
              src="/nexus-cover.png?v=3"
              alt="Portada de la aplicación Nexus"
              className="h-24 w-24 shrink-0 rounded-2xl border border-[#E5E5E0] object-cover dark:border-[#262930]"
            />
            <div className="min-w-0 flex-1 space-y-1 text-center sm:text-left">
              <p className="text-base font-semibold text-[#141413] dark:text-[#F2F3F5]">
                Nexus
              </p>
              <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                Tu portada personalizada e iconos oficiales ya están incluidos. Al añadirla a la pantalla principal abre directamente la app y se actualiza automáticamente con cada mejora nueva.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                <p className="font-mono text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                  Paquete: app.nexus.ai.assistant · Actualización automática
                </p>
                {onOpenSync && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSync();
                    }}
                    className="text-[11px] font-medium text-[#1E40AF] underline underline-offset-2 hover:opacity-80 dark:text-[#60A5FA]"
                  >
                    Abrir cuenta y sincronización
                  </button>
                )}
              </div>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.type === 'ok'
                  ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]'
                  : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Direct Downloadable Files (NO blocked external links!) */}
          <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#1E40AF] dark:text-[#60A5FA]" />
              <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                Descargas directas desde Nexus
              </h3>
            </div>

            {/* Editable Target URL */}
            <div className="space-y-1.5">
              <label
                htmlFor="nexus-apk-url"
                className="block text-[11.5px] font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
              >
                Dirección pública de tu app Nexus (pégala aquí cuando la publiques)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="nexus-apk-url"
                  type="url"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://tu-app-publicada.run.app"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 font-mono text-[11.5px] text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(trimmedUrl, 'url', 'Dirección copiada al portapapeles.')
                  }
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                >
                  {copiedKey === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'url' ? 'Copiada' : 'Copiar'}</span>
                </button>
              </div>
            </div>

            {isPrivatePreview && (
              <div className="flex items-start gap-2 rounded-lg border border-[#D97706]/35 bg-[#FFFBEB] px-3 py-2.5 text-[11.5px] leading-relaxed text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Por eso fallaban las páginas externas: esta URL es la vista previa privada (ais-dev). Primero publica tu app con el botón <strong>Publish</strong> de la barra superior y pega aquí el enlace público para que el APK y cualquier navegador abran Nexus sin bloqueo.
                </span>
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={downloadingKey !== null}
                onClick={() =>
                  void handleDownload(
                    'apk-zip',
                    `/api/app/android-kit?url=${encodedUrl}`,
                    'nexus-android-apk.zip',
                    'Descargado nexus-android-apk.zip con tu portada, iconos y compilador automático de APK.'
                  )
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
              >
                {downloadingKey === 'apk-zip' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Descargar proyecto APK (.zip)</span>
              </button>

              <button
                type="button"
                disabled={downloadingKey !== null}
                onClick={() =>
                  void handleDownload(
                    'launcher',
                    `/api/app/launcher?url=${encodedUrl}`,
                    'Nexus-Acceso-Movil.html',
                    'Descargado Nexus-Acceso-Movil.html con tu portada incrustada.'
                  )
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-white px-4 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5] dark:hover:bg-[#262930]"
              >
                {downloadingKey === 'launcher' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Smartphone className="h-3.5 w-3.5" />
                )}
                <span>Descargar acceso móvil (.html)</span>
              </button>
            </div>

            <button
              type="button"
              disabled={downloadingKey !== null}
              onClick={() =>
                void handleDownload(
                  'twa',
                  `/api/app/twa-manifest?url=${encodedUrl}`,
                  'twa-manifest.json',
                  'Descargado twa-manifest.json configurado para tu enlace.'
                )
              }
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs font-medium text-[#3A3A36] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]"
            >
              {downloadingKey === 'twa' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5" />
              )}
              <span>Descargar configuración TWA (twa-manifest.json)</span>
            </button>

            <div className="space-y-1.5 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 text-[11.5px] leading-relaxed text-[#3A3A36] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#C7CBD4]">
              <p className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                Cómo obtener tu archivo .APK desde el .zip (sin instalar Android Studio):
              </p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>Descomprime <strong>nexus-android-apk.zip</strong> y sube la carpeta a un repositorio de GitHub (puede ser privado).</li>
                <li>Abre la pestaña <strong>Actions</strong> en GitHub: compilará automáticamente el archivo <strong>app-debug.apk</strong> con tu portada e iconos.</li>
                <li>Descarga el artefacto <strong>Nexus-APK</strong> e instálalo en tu teléfono Android.</li>
              </ol>
            </div>
          </section>

          {/* Direct Install on Device */}
          <section className="space-y-2.5 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
              Instalar directo en tu navegador (sin descargar .APK)
            </h3>

            {isInstalled ? (
              <p className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
                Ya estás usando Nexus como aplicación instalada.
              </p>
            ) : isInstallable ? (
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstallNow()}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-50 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{installing ? 'Abriendo instalador…' : 'Instalar Nexus en este dispositivo'}</span>
              </button>
            ) : isIOS ? (
              <div className="flex items-start gap-2 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 py-2 text-xs text-[#272724] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#DCE0E8]">
                <Share className="mt-0.5 h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                <span>
                  En Safari abre tu URL publicada, toca <strong>Compartir</strong> y elige{' '}
                  <strong>Añadir a pantalla de inicio</strong>.
                </span>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                Abre tu URL publicada en <strong>Chrome</strong> para Android{isInIframe ? ' (fuera de la vista previa)' : ''}, toca el menú <strong>⋮</strong> y selecciona <strong>Instalar aplicación</strong>.
              </p>
            )}

            <div className="space-y-1 pt-1">
              <p className="text-[11px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                Comando alternativo para compilar en PC con Bubblewrap:
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 py-2 font-mono text-[10.5px] text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#DCE0E8]">
                  {bubblewrapCmd}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(bubblewrapCmd, 'cmd', 'Comando Bubblewrap copiado.')
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                >
                  {copiedKey === 'cmd' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === 'cmd' ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Security notice */}
          <div className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-3.5 py-2.5 text-xs text-[#5A5A55] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#9CA1AD]">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
              <p className="leading-relaxed">
                Las llaves de acceso pertenecen exclusivamente al creador y nunca se incluyen en el archivo ZIP, HTML ni configuración Android.
              </p>
            </div>
            {onOpenPrivacy && (
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="shrink-0 self-center text-xs font-medium text-[#1E40AF] underline underline-offset-2 hover:opacity-80 dark:text-[#60A5FA]"
              >
                Privacidad y aviso legal
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
