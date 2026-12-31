import { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  GitBranch,
  History,
  Layers,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  AgentProfile,
  AttachmentFile,
  AttachmentImage,
  CollabConfig,
  CollabSession,
  TokenBudgetPreset,
} from '../shared/types';
import { AgentMark } from './AgentMark';
import { MarkdownRenderer } from './MarkdownRenderer';
import { Composer } from './Composer';
import { SpeakButton } from './SpeakButton';
import { AttachmentList } from './AttachmentList';

interface NexusCollabViewProps {
  coreAgent: AgentProfile;
  specialists: AgentProfile[];
  config: CollabConfig;
  sessions: CollabSession[];
  activeSession: CollabSession | null;
  isRunning: boolean;
  onUpdateConfig: (next: CollabConfig) => void;
  onStartSession: (prompt: string, image?: AttachmentImage, attachments?: AttachmentFile[]) => void;
  onStop: () => void;
  onSelectSession: (sessionId: string | null) => void;
  onDeleteSession: (sessionId: string) => void;
  onResynthesize: (session: CollabSession) => void;
  onOpenDataCenter: () => void;
}

const COLLAB_STARTERS = [
  'Evalúa si conviene crear una aplicación web o una app móvil nativa primero para un negocio local con poco presupuesto.',
  'Diseña un plan realista de 90 días para reducir deuda técnica sin detener nuevas entregas de producto.',
  'Compara las ventajas, riesgos y costes reales de migrar una tienda pequeña de monolito a microservicios.',
];

const BUDGET_LABELS: Array<{ id: TokenBudgetPreset; label: string }> = [
  { id: 'conciso', label: 'Conciso' },
  { id: 'equilibrado', label: 'Equilibrado' },
  { id: 'profundo', label: 'Profundo' },
];

export function NexusCollabView({
  coreAgent,
  specialists,
  config,
  sessions,
  activeSession,
  isRunning,
  onUpdateConfig,
  onStartSession,
  onStop,
  onSelectSession,
  onDeleteSession,
  onResynthesize,
  onOpenDataCenter,
}: NexusCollabViewProps) {
  const [configOpen, setConfigOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setEvalOpen(false);
  }, [activeSession?.id]);

  useEffect(() => {
    if (isRunning && activeSession?.phase === 'synthesizing') {
      bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [activeSession?.synthesis.markdown, activeSession?.phase, isRunning]);

  const toggleParticipant = (agentId: string) => {
    const exists = config.participantIds.includes(agentId);
    if (exists) {
      if (config.participantIds.length <= 2) return;
      onUpdateConfig({
        ...config,
        participantIds: config.participantIds.filter((id) => id !== agentId),
      });
    } else {
      onUpdateConfig({
        ...config,
        participantIds: [...config.participantIds, agentId],
      });
    }
  };

  const handleCopyFinal = async () => {
    if (!activeSession?.synthesis.markdown) return;
    try {
      await navigator.clipboard.writeText(activeSession.synthesis.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportJson = () => {
    if (!activeSession) return;
    const blob = new Blob([JSON.stringify(activeSession, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-core-${activeSession.id.slice(0, 12)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeParticipantCount = config.participantIds.filter((id) =>
    specialists.some((s) => s.id === id)
  ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Compact toolbar */}
      <div className="shrink-0 border-b border-[#E5E5E0] bg-white/80 px-4 py-2.5 sm:px-6 dark:border-[#262930] dark:bg-[#16181D]/85">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
            <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
              Respuesta unificada
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{activeParticipantCount} especialistas</span>
          </div>

          <div className="flex items-center gap-2">
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen((v) => !v);
                  setConfigOpen(false);
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  historyOpen
                    ? 'border-[#1E40AF]/45 bg-[#EFEFEB] text-[#141413] dark:border-[#60A5FA]/50 dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                    : 'border-[#E5E5E0] text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span className="tabular-nums">Historial ({sessions.length})</span>
              </button>
            )}

            {activeSession && !isRunning && (
              <button
                type="button"
                onClick={() => onSelectSession(null)}
                className="inline-flex h-8 items-center rounded-md border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
              >
                Nueva consulta
              </button>
            )}

            <button
              type="button"
              onClick={onOpenDataCenter}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Datos</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setConfigOpen((v) => !v);
                setHistoryOpen(false);
              }}
              disabled={isRunning}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                configOpen
                  ? 'border-[#1E40AF]/45 bg-[#EFEFEB] text-[#141413] dark:border-[#60A5FA]/50 dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                  : 'border-[#E5E5E0] text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Ajustes</span>
            </button>
          </div>
        </div>

        {/* Collapsible Configuration */}
        {configOpen && (
          <div className="mx-auto mt-3 w-full max-w-3xl rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]">
                  Profundidad de contraste interno
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#EFEFEB] p-1 dark:bg-[#16181D]">
                  {([1, 2, 3] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onUpdateConfig({ ...config, maxRounds: r })}
                      className={`h-8 rounded-md text-xs font-medium transition-colors tabular-nums ${
                        config.maxRounds === r
                          ? 'bg-white text-[#141413] shadow-xs dark:bg-[#262930] dark:text-[#F2F3F5]'
                          : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                      }`}
                    >
                      {r} {r === 1 ? 'ronda' : 'rondas'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]">
                  Extensión de la respuesta final
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#EFEFEB] p-1 dark:bg-[#16181D]">
                  {BUDGET_LABELS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onUpdateConfig({ ...config, tokenBudget: b.id })}
                      className={`h-8 rounded-md text-xs font-medium transition-colors ${
                        config.tokenBudget === b.id
                          ? 'bg-white text-[#141413] shadow-xs dark:bg-[#262930] dark:text-[#F2F3F5]'
                          : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-5 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#3A3A36] dark:text-[#C7CBD4]">
                <input
                  type="checkbox"
                  checked={config.adaptiveStop}
                  onChange={(e) => onUpdateConfig({ ...config, adaptiveStop: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E40AF]"
                />
                <span>Detener contraste al alcanzar consenso</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#3A3A36] dark:text-[#C7CBD4]">
                <input
                  type="checkbox"
                  checked={config.allowFallback}
                  onChange={(e) => onUpdateConfig({ ...config, allowFallback: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#1E40AF]"
                />
                <span>Continuar con respaldo si un proveedor alcanza su límite</span>
              </label>
            </div>

            <div className="mt-4 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]">
                  Inteligencias artificiales habilitadas ({activeParticipantCount}/{specialists.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({ ...config, participantIds: specialists.map((s) => s.id) })
                  }
                  className="text-xs font-medium text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                >
                  Seleccionar todas
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {specialists.map((agent) => {
                  const active = config.participantIds.includes(agent.id);
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => toggleParticipant(agent.id)}
                      aria-pressed={active}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#1E40AF]/45 bg-white text-[#141413] dark:border-[#60A5FA]/50 dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                          : 'border-[#E5E5E0] bg-transparent text-[#6B6B65] hover:text-[#141413] dark:border-[#262930] dark:text-[#888E9B]'
                      }`}
                    >
                      <AgentMark agent={agent} size="xs" />
                      <span>{agent.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* History drawer */}
        {historyOpen && sessions.length > 0 && (
          <div className="mx-auto mt-3 w-full max-w-3xl rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-3 dark:border-[#262930] dark:bg-[#0E0F12]">
            <p className="mb-2 text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
              Consultas guardadas
            </p>
            <div className="scrollbar-thin max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {sessions.map((s) => {
                const selected = activeSession?.id === s.id;
                return (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                      selected
                        ? 'border-[#1E40AF]/45 bg-white dark:border-[#60A5FA]/50 dark:bg-[#1E2128]'
                        : 'border-[#E5E5E0] bg-white/70 hover:bg-white dark:border-[#262930] dark:bg-[#16181D]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        setHistoryOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-[13px] font-medium text-[#141413] dark:text-[#F2F3F5]">
                        {s.prompt}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSession(s.id)}
                      aria-label="Eliminar registro"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B65] hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#262930] dark:hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main conversation canvas — clean single final integrated answer only */}
      <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-3xl space-y-6">
          {!activeSession ? (
            <div className="flex min-h-[55vh] flex-col justify-center py-6">
              <div className="flex items-center gap-3.5">
                <AgentMark agent={coreAgent} size="lg" />
                <div className="min-w-0">
                  <h1 className="text-2xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
                    Nexus Core
                  </h1>
                  <p className="text-sm text-[#5A5A55] dark:text-[#9CA1AD]">
                    Una sola respuesta final integrada por {activeParticipantCount} especialistas
                  </p>
                </div>
              </div>

              <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#3F3F3B] dark:text-[#C7CBD4]">
                Tu consulta se envía internamente a todas las inteligencias habilitadas, contrastan
                sus perspectivas en segundo plano y aquí recibes únicamente la respuesta final
                completa y precisa en un solo mensaje.
              </p>

              <div className="mt-7 grid gap-2.5 sm:grid-cols-3">
                {COLLAB_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => onStartSession(starter)}
                    className="flex min-h-[90px] flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-4 text-left text-[13.5px] leading-snug text-[#272724] transition-colors hover:border-[#1E40AF]/45 hover:bg-[#F7F7F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#DCE0E8] dark:hover:border-[#60A5FA]/45 dark:hover:bg-[#1E2128]"
                  >
                    <span>{starter}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* User query message */}
              <div className="flex flex-col items-end gap-1">
                <div className="max-w-[85%] rounded-2xl border border-[#E5E5E0] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#141413] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5]">
                  <AttachmentList
                    image={activeSession.image}
                    attachments={activeSession.attachments}
                  />
                  {activeSession.prompt && (
                    <p className="whitespace-pre-wrap break-words">{activeSession.prompt}</p>
                  )}
                </div>
                {activeSession.prompt && (
                  <SpeakButton id={`collab-q:${activeSession.id}`} text={activeSession.prompt} compact />
                )}
              </div>

              {/* Error banner */}
              {activeSession.error && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#451A1A]/40 dark:text-[#FCA5A5]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{activeSession.error}</span>
                </div>
              )}

              {/* Single integrated final response (never showing raw debate cards) */}
              <article className="flex items-start gap-3 sm:gap-3.5">
                <div className="mt-0.5 shrink-0">
                  <AgentMark agent={coreAgent} size="sm" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-[13.5px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                      Nexus Core
                    </span>
                    <span className="text-[12px] text-[#6B6B65] dark:text-[#888E9B]">
                      {activeSession.synthesis.markdown
                        ? `Respuesta final integrada (${activeSession.initialResponses.length} aportes)`
                        : 'Preparando respuesta final…'}
                    </span>
                  </div>

                  {activeSession.synthesis.markdown ? (
                    <MarkdownRenderer content={activeSession.synthesis.markdown} />
                  ) : isRunning ? (
                    <div className="rounded-xl border border-[#E5E5E0] bg-white px-4 py-3.5 text-sm text-[#5A5A55] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#9CA1AD]">
                      <div className="flex items-center gap-2.5">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#1E40AF] dark:text-[#60A5FA]" />
                        <span>
                          {activeSession.statusMessage ||
                            `Consultando y contrastando a ${activeSession.metrics.consultedCount} inteligencias en segundo plano para entregar una sola respuesta final…`}
                        </span>
                      </div>
                    </div>
                  ) : activeSession.phase === 'stopped' ? (
                    <p className="text-sm text-[#5A5A55] dark:text-[#9CA1AD]">
                      Proceso detenido antes de terminar la respuesta final.
                    </p>
                  ) : null}

                  {!isRunning && activeSession.synthesis.markdown && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <SpeakButton
                        id={`collab-final:${activeSession.id}`}
                        text={activeSession.synthesis.markdown}
                      />
                      <button
                        type="button"
                        onClick={handleCopyFinal}
                        className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                      {activeSession.initialResponses.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onResynthesize(activeSession)}
                          className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Regenerar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleExportJson}
                        title="Descargar archivo completo de respaldo"
                        className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Respaldo JSON</span>
                      </button>
                      {(activeSession.evaluation || (activeSession.taskPlan && activeSession.taskPlan.length > 0)) && (
                        <button
                          type="button"
                          onClick={() => setEvalOpen((v) => !v)}
                          aria-expanded={evalOpen}
                          className={`inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
                            evalOpen
                              ? 'bg-[#EFEFEB] text-[#1E40AF] font-medium dark:bg-[#1E2128] dark:text-[#60A5FA]'
                              : 'text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]'
                          }`}
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                          <span>Evaluación y decisiones</span>
                        </button>
                      )}
                    </div>
                  )}

                  {!isRunning && evalOpen && activeSession.synthesis.markdown && (
                    <div className="mt-3 space-y-3.5 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 text-xs dark:border-[#262930] dark:bg-[#0E0F12]">
                      {activeSession.evaluation && (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                              Comparativa colectiva vs individual
                            </span>
                            <span
                              className={`font-mono text-[11px] font-semibold tabular-nums ${
                                activeSession.evaluation.deltaVsBestSingle > 0
                                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                                  : activeSession.evaluation.deltaVsBestSingle < 0
                                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                                    : 'text-[#5A5A55] dark:text-[#9CA1AD]'
                              }`}
                            >
                              {activeSession.evaluation.collaborativeScore.total}/100 vs {activeSession.evaluation.bestSingleScore.total}/100 ({activeSession.evaluation.deltaVsBestSingle > 0 ? '+' : ''}{activeSession.evaluation.deltaVsBestSingle} pts frente a {activeSession.evaluation.bestSingleAgentName})
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-[#3A3A36] dark:text-[#C7CBD4]">
                            {activeSession.evaluation.rationale}
                          </p>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                            <span>Errores prevenidos: {activeSession.evaluation.errorsPreventedCount}</span>
                            <span>Verificaciones anti-eco: {activeSession.evaluation.antiEchoChallengesCount}</span>
                            <span>Media individual: {activeSession.evaluation.avgSingleTotal}/100</span>
                          </div>
                        </div>
                      )}

                      {activeSession.taskPlan && activeSession.taskPlan.length > 0 && (
                        <div className="space-y-1.5 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                          <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                            Distribución por especialidad y disponibilidad
                          </p>
                          <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-lg border border-[#E5E5E0] bg-white dark:divide-[#262930] dark:border-[#262930] dark:bg-[#16181D]">
                            {activeSession.taskPlan.map((tp) => (
                              <div
                                key={tp.agentId}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11.5px]"
                              >
                                <span className="text-[#141413] dark:text-[#F2F3F5]">
                                  <strong className="font-medium">{tp.agentName}</strong>
                                  <span className="text-[#6B6B65] dark:text-[#888E9B]"> · {tp.assignedRole}</span>
                                </span>
                                <span className="font-mono text-[10.5px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                                  {tp.providerLabel} · {tp.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeSession.antiEchoChallenges && activeSession.antiEchoChallenges.length > 0 && (
                        <div className="space-y-1 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                          <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                            Comprobaciones anti-eco
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-[11.5px] text-[#3A3A36] dark:text-[#C7CBD4]">
                            {activeSession.antiEchoChallenges.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeSession.decisions && activeSession.decisions.length > 0 && (
                        <div className="space-y-1.5 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                          <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                            Registro de decisiones ({activeSession.decisions.length})
                          </p>
                          <div className="space-y-1">
                            {activeSession.decisions.map((d, idx) => (
                              <div key={idx} className="text-[11.5px] leading-snug text-[#3A3A36] dark:text-[#C7CBD4]">
                                <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">{d.actor}:</span>{' '}
                                {d.decision}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </article>

              <div ref={bottomRef} className="h-4" />
            </>
          )}
        </div>
      </div>

      <Composer
        placeholder="Escribe tu consulta o adjunta fotos, videos o archivos…"
        onSend={onStartSession}
        onStop={onStop}
        isStreaming={isRunning}
        allowImages
        footerHint="El contraste interno se realiza en segundo plano · Adjunta fotos, videos, audios o archivos"
      />
    </div>
  );
}
