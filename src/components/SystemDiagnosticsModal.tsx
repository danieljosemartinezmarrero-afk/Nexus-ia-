import { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, ShieldCheck, X } from 'lucide-react';

interface DiagnosticsProvider {
  providerId: string;
  providerLabel: string;
  circuitState: 'closed' | 'open' | 'half-open';
  available: boolean;
  cooldownRemainingSec: number;
  requests: number;
  successes: number;
  failures: number;
  fallbacksServed: number;
  retries: number;
  rateLimited: number;
  estimatedTokens: number;
  avgLatencyMs: number;
  lastLatencyMs: number | null;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
}

interface DiagnosticsRateLimit {
  route: 'chat' | 'collaborate' | 'synthesize' | 'tts';
  limitPerMinute: number;
  requests: number;
  rateLimited: number;
  lastRequestAt: number | null;
}

interface DiagnosticsEvent {
  id: string;
  timestamp: number;
  route: string;
  providerId: string;
  model: string;
  durationMs: number;
  status: 'ok' | 'fallback' | 'error' | 'rate_limited';
  category?: string;
  retries: number;
  message: string;
}

interface DiagnosticsSnapshot {
  uptimeSec: number;
  secrets: {
    geminiConfigured: boolean;
    storageMode: string;
    redactionActive: boolean;
    externalProvidersMode: string;
  };
  rateLimits: DiagnosticsRateLimit[];
  totals: {
    requests: number;
    successes: number;
    failures: number;
    retries: number;
    fallbacks: number;
    estimatedTokens: number;
  };
  providers: DiagnosticsProvider[];
  recentEvents: DiagnosticsEvent[];
}

interface SystemDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
}

const ROUTE_LABELS: Record<string, string> = {
  chat: 'Chat',
  collaborate: 'Colaborativo',
  synthesize: 'Síntesis',
  tts: 'Voz',
  system: 'Sistema',
};

function formatDuration(ms: number | null): string {
  if (ms === null || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  return `${hrs} h ${remMin} m`;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SystemDiagnosticsModal({ open, onClose }: SystemDiagnosticsModalProps) {
  const [data, setData] = useState<DiagnosticsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/diagnostics', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('No se pudo obtener el estado técnico del servidor.');
      }
      const json = (await res.json()) as DiagnosticsSnapshot;
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al consultar el diagnóstico del sistema.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadSnapshot();
  }, [open, loadSnapshot]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-diag-title"
    >
      <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-4 dark:border-[#262930]">
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div>
              <h2
                id="system-diag-title"
                className="text-[15px] font-semibold text-[#141413] dark:text-[#F2F3F5]"
              >
                Estado y diagnóstico de Nexus
              </h2>
              <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Capa común multi-proveedor, consumo, límites y registro técnico
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSnapshot()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar diagnóstico del sistema"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          {loading && !data && (
            <p className="py-6 text-center text-xs text-[#6B6B65] dark:text-[#888E9B]">
              Consultando estado técnico…
            </p>
          )}

          {data && (
            <>
              {/* Security protection summary */}
              <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                      Credenciales privadas (solo creador)
                    </p>
                    <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                      Las llaves de acceso a los proveedores de IA permanecen aisladas y bajo control exclusivo del creador. La redacción automática impide que aparezcan en conversaciones, registros, respuestas o archivos descargables.
                    </p>
                  </div>
                </div>
              </div>

              {/* Totals strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {[
                  { label: 'Solicitudes', value: String(data.totals.requests) },
                  { label: 'Completadas', value: String(data.totals.successes) },
                  { label: 'Reintentos', value: String(data.totals.retries) },
                  { label: 'Respaldos', value: String(data.totals.fallbacks) },
                  { label: 'Tokens est.', value: data.totals.estimatedTokens.toLocaleString('es-ES') },
                  { label: 'Tiempo activo', value: formatUptime(data.uptimeSec) },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-2.5 dark:border-[#262930] dark:bg-[#16181D]"
                  >
                    <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">{metric.label}</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Provider table */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Proveedores y recuperación automática
                </p>
                <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                  {data.providers.map((p) => {
                    const stateLabel =
                      p.circuitState === 'open'
                        ? `Pausado (${p.cooldownRemainingSec}s)`
                        : p.circuitState === 'half-open'
                          ? 'Probando'
                          : 'Operativo';
                    const stateClass =
                      p.circuitState === 'open'
                        ? 'text-[#B91C1C] dark:text-[#F87171]'
                        : p.circuitState === 'half-open'
                          ? 'text-[#B45309] dark:text-[#FBBF24]'
                          : 'text-[#15803D] dark:text-[#4ADE80]';

                    return (
                      <div
                        key={p.providerId}
                        className="bg-white px-3.5 py-3 text-xs dark:bg-[#16181D]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                            {p.providerLabel}
                          </span>
                          <span className={`font-medium ${stateClass}`}>{stateLabel}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                          <span>OK: {p.successes}</span>
                          <span>Fallos: {p.failures}</span>
                          <span>Reintentos: {p.retries}</span>
                          <span>Respaldos: {p.fallbacksServed}</span>
                          <span>Tokens: {p.estimatedTokens.toLocaleString('es-ES')}</span>
                          <span>Prom.: {formatDuration(p.avgLatencyMs)}</span>
                          <span>Últ.: {formatDuration(p.lastLatencyMs)}</span>
                        </div>
                        {p.lastError && (
                          <p className="mt-1 truncate text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">
                            Último fallo: {p.lastError}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Rate limits */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Límites preventivos de solicitudes
                </p>
                <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                  {data.rateLimits.map((rl) => (
                    <div
                      key={rl.route}
                      className="flex flex-wrap items-center justify-between gap-2 bg-white px-3.5 py-2.5 text-xs dark:bg-[#16181D]"
                    >
                      <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                        {ROUTE_LABELS[rl.route] || rl.route}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                        Límite: {rl.limitPerMinute}/min · Usadas: {rl.requests} · Limitadas: {rl.rateLimited}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent diagnostic log */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Registro técnico reciente ({data.recentEvents.length})
                </p>
                {data.recentEvents.length === 0 ? (
                  <p className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-4 py-3 text-xs text-[#6B6B65] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#888E9B]">
                    Sin eventos registrados en esta sesión todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                    {data.recentEvents.slice(0, 20).map((ev) => {
                      const statusColor =
                        ev.status === 'error' || ev.status === 'rate_limited'
                          ? 'text-[#B91C1C] dark:text-[#F87171]'
                          : ev.status === 'fallback'
                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                            : 'text-[#15803D] dark:text-[#4ADE80]';
                      const statusLabel =
                        ev.status === 'rate_limited'
                          ? 'Límite'
                          : ev.status === 'error'
                            ? 'Error'
                            : ev.status === 'fallback'
                              ? 'Respaldo'
                              : 'OK';

                      return (
                        <div
                          key={ev.id}
                          className="bg-white px-3.5 py-2.5 text-[11.5px] dark:bg-[#16181D]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                              {formatTime(ev.timestamp)} · {ROUTE_LABELS[ev.route] || ev.route} · {ev.providerId}/{ev.model}
                            </span>
                            <span className={`font-mono text-[10.5px] font-medium tabular-nums ${statusColor}`}>
                              {statusLabel} · {formatDuration(ev.durationMs)}
                              {ev.retries > 0 ? ` · ${ev.retries} reint.` : ''}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[#272724] dark:text-[#DCE0E8]">{ev.message}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
