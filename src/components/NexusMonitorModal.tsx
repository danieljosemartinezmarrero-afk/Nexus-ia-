import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Download,
  GitBranch,
  RefreshCw,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  CollabDecisionEntry,
  CollabEvaluation,
  CollabTaskAssignment,
} from '../shared/types';

interface MonitorProvider {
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
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  lastLatencyMs: number | null;
  successRatePct: number;
  activeConnections: number;
  errorsByCategory: Record<string, number>;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
}

interface MonitorRateLimit {
  route: 'chat' | 'collaborate' | 'synthesize' | 'tts';
  limitPerMinute: number;
  requests: number;
  rateLimited: number;
  lastRequestAt: number | null;
}

interface MonitorEvent {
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

interface ActiveTask {
  sessionId: string;
  promptSummary: string;
  phase: string;
  startedAt: number;
  participantsCount: number;
}

interface DecisionLogEntry {
  sessionId: string;
  timestamp: number;
  promptSummary: string;
  taskPlan: CollabTaskAssignment[];
  sharedClaimsCount: number;
  contradictionsDetected: number;
  antiEchoChallenges: string[];
  correctionsCount: number;
  decisions: CollabDecisionEntry[];
  evaluation: CollabEvaluation;
  outcomeSummary: string;
  metrics: {
    consultedCount: number;
    receivedCount: number;
    fallbackCount: number;
    failedCount: number;
    roundsCompleted: number;
    estimatedTokens: number;
    elapsedMs: number;
    providersUsed: string[];
  };
}

interface AgentLeaderboardEntry {
  agentId: string;
  agentName: string;
  collaborations: number;
  responsesOk: number;
  fallbacksUsed: number;
  failures: number;
  timesBestSingle: number;
  avgQualityScore: number;
  correctionsMade: number;
  antiEchoChallengesRun: number;
  avgDurationMs: number;
}

interface MonitorOverview {
  uptimeSec: number;
  secrets: {
    geminiConfigured: boolean;
    storageMode: string;
    redactionActive: boolean;
    externalProvidersMode: string;
  };
  rateLimits: MonitorRateLimit[];
  totals: {
    requests: number;
    successes: number;
    failures: number;
    retries: number;
    fallbacks: number;
    estimatedTokens: number;
    activeConnections?: number;
  };
  providers: MonitorProvider[];
  recentEvents: MonitorEvent[];
  activeTasks: ActiveTask[];
  collectiveStats: {
    totalCollaborations: number;
    collabWins: number;
    ties: number;
    singleWins: number;
    collabWinRatePct: number;
    avgCollaborativeScore: number;
    avgBestSingleScore: number;
    avgSingleScore: number;
    avgGainVsBestSingle: number;
    avgGainVsAvgSingle: number;
    totalErrorsPrevented: number;
    totalAntiEchoChallenges: number;
    totalContradictionsDetected: number;
    totalCorrectionsMade: number;
    rubricComparison: Array<{
      axis: string;
      collaborative: number;
      bestSingle: number;
    }>;
  };
  agentLeaderboard: AgentLeaderboardEntry[];
  recentDecisions: DecisionLogEntry[];
}

interface NexusMonitorModalProps {
  open: boolean;
  onClose: () => void;
}

type MonitorTab = 'connections' | 'quality' | 'decisions' | 'events';

const ROUTE_LABELS: Record<string, string> = {
  chat: 'Chat',
  collaborate: 'Colaborativo',
  synthesize: 'Síntesis',
  tts: 'Voz',
  system: 'Sistema',
};

const ERROR_CAT_LABELS: Record<string, string> = {
  rate_limit: 'Límite',
  timeout: 'Tiempo',
  network: 'Red',
  upstream_5xx: 'Servidor 5xx',
  auth: 'Credencial',
  invalid_request: 'Solicitud',
  empty_response: 'Vacía',
  unknown: 'Otro',
};

const PHASE_LABELS: Record<string, string> = {
  coordinacion: 'Coordinación',
  analisis: 'Análisis',
  verificacion: 'Anti-eco',
  debate: 'Debate',
  sintesis: 'Síntesis',
  evaluacion: 'Evaluación',
};

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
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

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatDelta(val: number): string {
  if (val > 0) return `+${val}`;
  return String(val);
}

export function NexusMonitorModal({ open, onClose }: NexusMonitorModalProps) {
  const [tab, setTab] = useState<MonitorTab>('connections');
  const [data, setData] = useState<MonitorOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/monitor/overview', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('No se pudo obtener el informe de NEXUS MONITOR.');
      }
      const json = (await res.json()) as MonitorOverview;
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al consultar NEXUS MONITOR.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadSnapshot();
  }, [open, loadSnapshot]);

  const handleExport = () => {
    const a = document.createElement('a');
    a.href = '/api/monitor/export';
    a.download = 'nexus-monitor-report.json';
    a.click();
  };

  if (!open) return null;

  const cs = data?.collectiveStats;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nexus-monitor-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-3.5 dark:border-[#262930]">
          <div className="flex min-w-0 items-center gap-2.5">
            <Activity className="h-5 w-5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div className="min-w-0">
              <h2
                id="nexus-monitor-title"
                className="truncate text-[15px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]"
              >
                NEXUS MONITOR
              </h2>
              <p className="truncate text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Conexiones, calidad colectiva vs individual y registro de decisiones
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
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
              onClick={handleExport}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Exportar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar NEXUS MONITOR"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Secciones de NEXUS MONITOR"
          className="scrollbar-thin flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#E5E5E0] bg-[#F7F7F5] px-4 py-2 dark:border-[#262930] dark:bg-[#0E0F12]"
        >
          {[
            { id: 'connections' as const, label: 'Conexiones y consumo', icon: Activity },
            { id: 'quality' as const, label: 'Calidad comparativa', icon: BarChart3 },
            {
              id: 'decisions' as const,
              label: `Decisiones (${data?.recentDecisions.length ?? 0})`,
              icon: GitBranch,
            },
            {
              id: 'events' as const,
              label: `Eventos (${data?.recentEvents.length ?? 0})`,
              icon: Terminal,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#1E40AF]/40 bg-white text-[#1E40AF] dark:border-[#60A5FA]/40 dark:bg-[#1E2128] dark:text-[#60A5FA]'
                    : 'border-transparent text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#16181D] dark:hover:text-[#F2F3F5]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          {loading && !data && (
            <p className="py-8 text-center text-xs text-[#6B6B65] dark:text-[#888E9B]">
              Consultando métricas en tiempo real…
            </p>
          )}

          {/* TAB 1: CONNECTIONS & CONSUMPTION */}
          {data && tab === 'connections' && (
            <>
              {data.activeTasks.length > 0 && (
                <div className="rounded-xl border border-[#1E40AF]/30 bg-[#EFF6FF] p-3.5 dark:border-[#60A5FA]/30 dark:bg-[#1E3A8A]/20">
                  <p className="text-xs font-semibold text-[#1E40AF] dark:text-[#60A5FA]">
                    Colaboraciones en curso ({data.activeTasks.length})
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {data.activeTasks.map((t) => (
                      <div
                        key={t.sessionId}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#1E3A8A] dark:text-[#BFDBFE]"
                      >
                        <span className="min-w-0 flex-1 truncate">{t.promptSummary}</span>
                        <span className="font-mono text-[11px] tabular-nums">
                          {PHASE_LABELS[t.phase] || t.phase} · {t.participantsCount} IAs
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Totals grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { label: 'Solicitudes', value: String(data.totals.requests) },
                  { label: 'Completadas', value: String(data.totals.successes) },
                  { label: 'Conexiones activas', value: String(data.totals.activeConnections ?? 0) },
                  { label: 'Reintentos', value: String(data.totals.retries) },
                  { label: 'Respaldos', value: String(data.totals.fallbacks) },
                  { label: 'Fallos', value: String(data.totals.failures) },
                  { label: 'Tokens est.', value: data.totals.estimatedTokens.toLocaleString('es-ES') },
                  { label: 'Tiempo activo', value: formatUptime(data.uptimeSec) },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-2.5 dark:border-[#262930] dark:bg-[#0E0F12]"
                  >
                    <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">{metric.label}</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Providers table */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Disponibilidad, latencia y errores por proveedor
                </p>
                <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                  {data.providers.map((p) => {
                    const stateLabel =
                      p.circuitState === 'open'
                        ? `Pausado (${p.cooldownRemainingSec}s)`
                        : p.circuitState === 'half-open'
                          ? 'Recuperando'
                          : 'Operativo';
                    const stateClass =
                      p.circuitState === 'open'
                        ? 'text-[#B91C1C] dark:text-[#F87171]'
                        : p.circuitState === 'half-open'
                          ? 'text-[#B45309] dark:text-[#FBBF24]'
                          : 'text-[#15803D] dark:text-[#4ADE80]';
                    const catEntries = Object.entries(p.errorsByCategory || {}).filter(
                      ([, count]) => count > 0
                    );

                    return (
                      <div key={p.providerId} className="bg-white px-4 py-3 text-xs dark:bg-[#16181D]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                              {p.providerLabel}
                            </span>
                            {p.activeConnections > 0 && (
                              <span className="font-mono text-[10.5px] text-[#1E40AF] tabular-nums dark:text-[#60A5FA]">
                                {p.activeConnections} en curso
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                              Éxito: {p.successRatePct}%
                            </span>
                            <span className={`font-medium ${stateClass}`}>{stateLabel}</span>
                          </div>
                        </div>

                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                          <span>OK: {p.successes}</span>
                          <span>Fallos: {p.failures}</span>
                          <span>Reint.: {p.retries}</span>
                          <span>Respaldos: {p.fallbacksServed}</span>
                          <span>Tokens: {p.estimatedTokens.toLocaleString('es-ES')}</span>
                          <span>Mín: {formatDuration(p.minLatencyMs)}</span>
                          <span>Prom: {formatDuration(p.avgLatencyMs)}</span>
                          <span>Máx: {formatDuration(p.maxLatencyMs)}</span>
                          <span>Últ: {formatDuration(p.lastLatencyMs)}</span>
                        </div>

                        {catEntries.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">
                            {catEntries.map(([cat, count]) => (
                              <span key={cat} className="font-mono tabular-nums">
                                {ERROR_CAT_LABELS[cat] || cat}: {count}
                              </span>
                            ))}
                          </div>
                        )}

                        {p.lastError && (
                          <p className="mt-1 truncate text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">
                            Último error: {p.lastError}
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
                      className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-2.5 text-xs dark:bg-[#16181D]"
                    >
                      <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                        {ROUTE_LABELS[rl.route] || rl.route}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                        Límite: {rl.limitPerMinute}/min · Usadas: {rl.requests} · Bloqueadas: {rl.rateLimited}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Secret protection */}
              <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-3.5 dark:border-[#262930] dark:bg-[#0E0F12]">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
                  <div className="min-w-0 space-y-0.5 text-xs">
                    <p className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                      Credenciales privadas (solo creador)
                    </p>
                    <p className="text-[#5A5A55] dark:text-[#9CA1AD]">
                      Las llaves de acceso de las inteligencias artificiales y la configuración interna permanecen completamente privadas en el servidor. Ningún usuario puede verlas en chats, registros ni descargas.
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: COMPARATIVE QUALITY (SINGLE VS COLLABORATIVE) */}
          {data && cs && tab === 'quality' && (
            <>
              {cs.totalCollaborations === 0 ? (
                <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-5 py-8 text-center dark:border-[#262930] dark:bg-[#0E0F12]">
                  <p className="text-sm font-medium text-[#141413] dark:text-[#F2F3F5]">
                    Aún no hay colaboraciones evaluadas
                  </p>
                  <p className="mt-1 text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                    Envía una consulta en modo Colaborativo de Nexus Core para comparar automáticamente la respuesta colectiva frente a la mejor IA individual.
                  </p>
                </div>
              ) : (
                <>
                  {/* Main comparison KPIs */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-3 dark:border-[#262930] dark:bg-[#0E0F12]">
                      <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">Calidad colectiva</p>
                      <p className="mt-0.5 font-mono text-lg font-semibold text-[#1E40AF] tabular-nums dark:text-[#60A5FA]">
                        {cs.avgCollaborativeScore}/100
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-3 dark:border-[#262930] dark:bg-[#0E0F12]">
                      <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">Mejor IA individual</p>
                      <p className="mt-0.5 font-mono text-lg font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                        {cs.avgBestSingleScore}/100
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-3 dark:border-[#262930] dark:bg-[#0E0F12]">
                      <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">Mejora vs mejor IA</p>
                      <p
                        className={`mt-0.5 font-mono text-lg font-semibold tabular-nums ${
                          cs.avgGainVsBestSingle > 0
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : cs.avgGainVsBestSingle < 0
                              ? 'text-[#B91C1C] dark:text-[#F87171]'
                              : 'text-[#141413] dark:text-[#F2F3F5]'
                        }`}
                      >
                        {formatDelta(cs.avgGainVsBestSingle)} pts
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-3 dark:border-[#262930] dark:bg-[#0E0F12]">
                      <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">Tasa de ventaja</p>
                      <p className="mt-0.5 font-mono text-lg font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                        {cs.collabWinRatePct}%
                      </p>
                    </div>
                  </div>

                  {/* Secondary verification stats */}
                  <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-4 py-3 text-xs text-[#3A3A36] tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#C7CBD4]">
                    <span>
                      <strong>{cs.totalCollaborations}</strong> sesiones ({cs.collabWins} mejor colectiva · {cs.ties} empate · {cs.singleWins} mejor individual)
                    </span>
                    <span>
                      Media individual: <strong>{cs.avgSingleScore}/100</strong> ({formatDelta(cs.avgGainVsAvgSingle)} pts)
                    </span>
                    <span>
                      Errores prevenidos: <strong>{cs.totalErrorsPrevented}</strong>
                    </span>
                    <span>
                      Verificaciones anti-eco: <strong>{cs.totalAntiEchoChallenges}</strong>
                    </span>
                    <span>
                      Contradicciones detectadas: <strong>{cs.totalContradictionsDetected}</strong>
                    </span>
                  </div>

                  {/* Rubric paired comparison bars */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        Comparativa por criterio (colectiva vs mejor IA individual)
                      </span>
                      <div className="flex items-center gap-3 text-[11px] text-[#5A5A55] dark:text-[#9CA1AD]">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-xs bg-[#1E40AF] dark:bg-[#60A5FA]" />
                          Colectiva
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-xs bg-[#A3A39E] dark:bg-[#525866]" />
                          Mejor individual
                        </span>
                      </div>
                    </div>
                    <div className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
                      {cs.rubricComparison.map((row) => (
                        <div key={row.axis} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                              {row.axis}
                            </span>
                            <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                              {row.collaborative} vs {row.bestSingle} ({formatDelta(row.collaborative - row.bestSingle)})
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEB] dark:bg-[#262930]">
                              <div
                                className="h-full rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
                                style={{ width: `${Math.min(100, row.collaborative)}%` }}
                              />
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEB] dark:bg-[#262930]">
                              <div
                                className="h-full rounded-full bg-[#A3A39E] dark:bg-[#525866]"
                                style={{ width: `${Math.min(100, row.bestSingle)}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Individual AI leaderboard */}
                  {data.agentLeaderboard.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        Rendimiento individual por IA
                      </p>
                      <div className="overflow-x-auto rounded-xl border border-[#E5E5E0] dark:border-[#262930]">
                        <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                          <thead className="bg-[#F7F7F5] text-[11px] text-[#5A5A55] dark:bg-[#0E0F12] dark:text-[#9CA1AD]">
                            <tr>
                              <th className="px-3.5 py-2 font-medium">IA</th>
                              <th className="px-3 py-2 font-medium text-right">Calidad</th>
                              <th className="px-3 py-2 font-medium text-right">Mejor 1v1</th>
                              <th className="px-3 py-2 font-medium text-right">Anti-eco</th>
                              <th className="px-3 py-2 font-medium text-right">Correcciones</th>
                              <th className="px-3 py-2 font-medium text-right">Latencia</th>
                              <th className="px-3.5 py-2 font-medium text-right">OK / Fallos</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E5E0] bg-white font-mono text-[11.5px] tabular-nums dark:divide-[#262930] dark:bg-[#16181D]">
                            {data.agentLeaderboard.map((a) => (
                              <tr key={a.agentId}>
                                <td className="px-3.5 py-2.5 font-sans font-medium text-[#141413] dark:text-[#F2F3F5]">
                                  {a.agentName}
                                </td>
                                <td className="px-3 py-2.5 text-right text-[#141413] dark:text-[#F2F3F5]">
                                  {a.avgQualityScore > 0 ? `${a.avgQualityScore}/100` : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {a.timesBestSingle}
                                </td>
                                <td className="px-3 py-2.5 text-right text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {a.antiEchoChallengesRun}
                                </td>
                                <td className="px-3 py-2.5 text-right text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {a.correctionsMade}
                                </td>
                                <td className="px-3 py-2.5 text-right text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {formatDuration(a.avgDurationMs)}
                                </td>
                                <td className="px-3.5 py-2.5 text-right text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {a.responsesOk} / {a.failures}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* TAB 3: COLLABORATION DECISION LOGS */}
          {data && tab === 'decisions' && (
            <>
              {data.recentDecisions.length === 0 ? (
                <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-5 py-8 text-center dark:border-[#262930] dark:bg-[#0E0F12]">
                  <p className="text-sm font-medium text-[#141413] dark:text-[#F2F3F5]">
                    Sin registros de colaboración todavía
                  </p>
                  <p className="mt-1 text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                    Cada sesión colaborativa guardará aquí la asignación de tareas, comprobaciones anti-eco, decisiones y resultados.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.recentDecisions.map((log) => {
                    const isOpen = expandedSessionId === log.sessionId;
                    const ev = log.evaluation;
                    const verdictColor =
                      ev.verdict === 'mejor_colaboracion'
                        ? 'text-[#15803D] dark:text-[#4ADE80]'
                        : ev.verdict === 'mejor_individual'
                          ? 'text-[#B91C1C] dark:text-[#F87171]'
                          : 'text-[#5A5A55] dark:text-[#9CA1AD]';
                    const verdictLabel =
                      ev.verdict === 'mejor_colaboracion'
                        ? `Colectiva mejor (${formatDelta(ev.deltaVsBestSingle)} pts)`
                        : ev.verdict === 'mejor_individual'
                          ? `Individual mejor (${formatDelta(ev.deltaVsBestSingle)} pts)`
                          : `Empate (${formatDelta(ev.deltaVsBestSingle)} pts)`;

                    return (
                      <div
                        key={log.sessionId}
                        className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white dark:border-[#262930] dark:bg-[#16181D]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionId(isOpen ? null : log.sessionId)
                          }
                          className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F7F7F5] dark:hover:bg-[#1E2128]"
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            {isOpen ? (
                              <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[#6B6B65]" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#6B6B65]" />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                                {log.promptSummary}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                                {formatDateTime(log.timestamp)} · {log.metrics.receivedCount}/{log.metrics.consultedCount} IAs · {formatDuration(log.metrics.elapsedMs)} · {log.decisions.length} decisiones
                              </p>
                            </div>
                          </div>
                          <span className={`shrink-0 font-mono text-[11px] font-medium tabular-nums ${verdictColor}`}>
                            {verdictLabel}
                          </span>
                        </button>

                        {isOpen && (
                          <div className="space-y-4 border-t border-[#E5E5E0] bg-[#F7F7F5]/60 px-4 py-3.5 text-xs dark:border-[#262930] dark:bg-[#0E0F12]/60">
                            <p className="leading-relaxed text-[#272724] dark:text-[#DCE0E8]">
                              {log.outcomeSummary} {ev.rationale}
                            </p>

                            {/* Task plan */}
                            {log.taskPlan.length > 0 && (
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                                  Asignación por capacidad y disponibilidad
                                </p>
                                <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-lg border border-[#E5E5E0] bg-white dark:divide-[#262930] dark:border-[#262930] dark:bg-[#16181D]">
                                  {log.taskPlan.map((tp) => (
                                    <div
                                      key={tp.agentId}
                                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11.5px]"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                                          {tp.agentName}
                                        </span>
                                        <span className="text-[#6B6B65] dark:text-[#888E9B]">
                                          {' '}· {tp.assignedRole}
                                        </span>
                                      </div>
                                      <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                                        {tp.providerLabel} · {tp.status}
                                        {tp.durationMs ? ` · ${formatDuration(tp.durationMs)}` : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Anti-echo checks */}
                            {log.antiEchoChallenges.length > 0 && (
                              <div className="space-y-1">
                                <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                                  Verificaciones anti-eco
                                </p>
                                <ul className="space-y-1 pl-4 text-[11.5px] text-[#3A3A36] list-disc dark:text-[#C7CBD4]">
                                  {log.antiEchoChallenges.map((c, idx) => (
                                    <li key={idx}>{c}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* Decisions timeline */}
                            <div className="space-y-1.5">
                              <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                                Registro de decisiones
                              </p>
                              <div className="space-y-1.5">
                                {log.decisions.map((d, idx) => (
                                  <div
                                    key={idx}
                                    className="rounded-lg border border-[#E5E5E0] bg-white px-3 py-2 text-[11.5px] dark:border-[#262930] dark:bg-[#16181D]"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                                        {d.decision}
                                      </span>
                                      <span className="font-mono text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                                        {PHASE_LABELS[d.phase] || d.phase} · {d.actor}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 text-[#5A5A55] dark:text-[#9CA1AD]">
                                      {d.reason}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* TAB 4: TECHNICAL EVENTS */}
          {data && tab === 'events' && (
            <div className="space-y-2">
              {data.recentEvents.length === 0 ? (
                <p className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-4 py-6 text-center text-xs text-[#6B6B65] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#888E9B]">
                  Sin eventos técnicos registrados en esta sesión todavía.
                </p>
              ) : (
                <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                  {data.recentEvents.slice(0, 40).map((ev) => {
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
                      <div key={ev.id} className="bg-white px-4 py-2.5 text-[11.5px] dark:bg-[#16181D]">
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
          )}
        </div>
      </div>
    </div>
  );
}
