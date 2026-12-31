import { useState } from 'react';
import { AlertCircle, ArrowUpRight, Check, Copy, ExternalLink, Trash2 } from 'lucide-react';
import type { AgentProfile, AttachmentFile, AttachmentImage, CompareRound } from '../shared/types';
import { AgentMark } from './AgentMark';
import { MarkdownRenderer } from './MarkdownRenderer';
import { Composer } from './Composer';
import { SpeakButton } from './SpeakButton';
import { AttachmentList } from './AttachmentList';

interface CompareViewProps {
  agents: AgentProfile[];
  selectedAgentIds: string[];
  rounds: CompareRound[];
  isStreaming: boolean;
  onToggleAgent: (agentId: string) => void;
  onApplyPreset: (agentIds: string[]) => void;
  onSend: (prompt: string, image?: AttachmentImage, attachments?: AttachmentFile[]) => void;
  onStop: () => void;
  onClearRounds: () => void;
  onContinueInChat: (agentId: string, prompt: string, answer: string) => void;
}

const COMPARE_STARTERS = [
  'Explica en 4 puntos clave cómo ahorrar mejor sin sacrificar calidad de vida.',
  '¿Qué lenguaje conviene aprender primero para crear aplicaciones web en 2026 y por qué?',
  'Redacta un mensaje profesional para pedir más plazo en un proyecto sin perder confianza.',
];

export function CompareView({
  agents,
  selectedAgentIds,
  rounds,
  isStreaming,
  onToggleAgent,
  onApplyPreset,
  onSend,
  onStop,
  onClearRounds,
  onContinueInChat,
}: CompareViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const presetFour = agents.slice(0, 4).map((a) => a.id);
  const presetSix = agents.slice(0, 6).map((a) => a.id);
  const presetAll = agents.map((a) => a.id);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Agent selection bar */}
      <div className="shrink-0 border-b border-[#E5E5E0] bg-white/80 px-4 py-3 backdrop-blur-sm sm:px-6 dark:border-[#262930] dark:bg-[#16181D]/90">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
              IAs activas en paralelo:{' '}
              <span className="font-mono font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                {selectedAgentIds.length}/{agents.length}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onApplyPreset(presetFour)}
                disabled={isStreaming}
                className="rounded-md border border-[#E5E5E0] bg-transparent px-2.5 py-1 text-xs font-medium text-[#3A3A36] transition-colors hover:bg-[#EFEFEB] disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]"
              >
                Esenciales (4)
              </button>
              <button
                type="button"
                onClick={() => onApplyPreset(presetSix)}
                disabled={isStreaming}
                className="rounded-md border border-[#E5E5E0] bg-transparent px-2.5 py-1 text-xs font-medium text-[#3A3A36] transition-colors hover:bg-[#EFEFEB] disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]"
              >
                Grupo (6)
              </button>
              <button
                type="button"
                onClick={() => onApplyPreset(presetAll)}
                disabled={isStreaming}
                className="rounded-md border border-[#1E40AF]/30 bg-[#1E40AF]/8 px-2.5 py-1 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/15 disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-[#60A5FA]/35 dark:bg-[#60A5FA]/10 dark:text-[#93C5FD] dark:hover:bg-[#60A5FA]/20"
              >
                Todas ({agents.length})
              </button>
              {rounds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearRounds}
                  disabled={isStreaming}
                  title="Limpiar comparaciones"
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#6B6B65] transition-colors hover:bg-[#EFEFEB] hover:text-[#B91C1C] disabled:opacity-40 whitespace-nowrap shrink-0 dark:text-[#888E9B] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Limpiar</span>
                </button>
              )}
            </div>
          </div>

          <div className="scrollbar-thin flex gap-1.5 overflow-x-auto pb-0.5">
            {agents.map((agent) => {
              const selected = selectedAgentIds.includes(agent.id);
              return (
                <button
                  key={agent.id}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onToggleAgent(agent.id)}
                  aria-pressed={selected}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                    selected
                      ? 'border-[#1E40AF]/45 bg-[#EFEFEB] text-[#141413] dark:border-[#60A5FA]/50 dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                      : 'border-[#E5E5E0] bg-transparent text-[#6B6B65] hover:text-[#141413] dark:border-[#262930] dark:text-[#888E9B] dark:hover:text-[#F2F3F5]'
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

      {/* Results area */}
      <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-6xl space-y-8">
          {rounds.length === 0 ? (
            <div className="mx-auto flex max-w-3xl flex-col py-12 text-center">
              <h2 className="text-2xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
                Compara respuestas al mismo tiempo
              </h2>
              <p className="mx-auto mt-2.5 max-w-xl text-[15px] leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                Envía una sola pregunta a 2, 6 o las 10 inteligencias artificiales de Nexus y observa
                cómo responde cada especialista en paralelo.
              </p>

              <div className="mt-7 grid gap-2.5 text-left sm:grid-cols-3">
                {COMPARE_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => onSend(starter)}
                    className="rounded-xl border border-[#E5E5E0] bg-white p-4 text-[13.5px] leading-snug text-[#272724] transition-colors hover:border-[#1E40AF]/45 hover:bg-[#F7F7F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#DCE0E8] dark:hover:border-[#60A5FA]/45 dark:hover:bg-[#1E2128]"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            rounds.map((round) => {
              const gridCols =
                round.agentIds.length <= 2
                  ? 'md:grid-cols-2'
                  : round.agentIds.length <= 4
                    ? 'md:grid-cols-2'
                    : 'md:grid-cols-2 xl:grid-cols-3';

              return (
                <section key={round.id} className="space-y-4">
                  <div className="rounded-xl border border-[#E5E5E0] bg-white px-4 py-3 dark:border-[#262930] dark:bg-[#1E2128]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                        Consulta enviada a{' '}
                        <span className="tabular-nums">{round.agentIds.length}</span> IAs
                      </p>
                      {round.prompt && (
                        <SpeakButton id={`cmp-q:${round.id}`} text={round.prompt} compact />
                      )}
                    </div>
                    <div className="mt-2">
                      <AttachmentList image={round.image} attachments={round.attachments} compact />
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[15px] font-medium text-[#141413] dark:text-[#F2F3F5]">
                      {round.prompt}
                    </p>
                  </div>

                  <div className={`grid gap-3.5 ${gridCols}`}>
                    {round.agentIds.map((agentId) => {
                      const agent = agents.find((a) => a.id === agentId);
                      const answer = round.answers[agentId];
                      if (!agent || !answer) return null;
                      const key = `${round.id}:${agentId}`;
                      const elapsedSec =
                        answer.startedAt && answer.finishedAt
                          ? ((answer.finishedAt - answer.startedAt) / 1000).toFixed(1)
                          : null;

                      return (
                        <article
                          key={key}
                          className="flex min-h-[200px] flex-col rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]"
                        >
                          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E5E5E0] pb-2.5 dark:border-[#262930]">
                            <div className="flex min-w-0 items-center gap-2">
                              <AgentMark agent={agent} size="sm" />
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-semibold leading-tight text-[#141413] dark:text-[#F2F3F5]">
                                  {agent.name}
                                </p>
                                <p className="truncate text-[11.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
                                  {answer.servedBy || agent.providerLabel} · {agent.shortRole}
                                </p>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              {answer.status === 'streaming' && (
                                <span className="text-[11.5px] font-medium text-[#1E40AF] dark:text-[#60A5FA]">
                                  Respondiendo...
                                </span>
                              )}
                              {answer.status === 'done' && elapsedSec && (
                                <span className="font-mono text-[11px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                                  {elapsedSec} s
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="scrollbar-thin max-h-[380px] flex-1 overflow-y-auto pr-1 text-sm">
                            {answer.content ? (
                              <MarkdownRenderer content={answer.content} />
                            ) : answer.status === 'streaming' ? (
                              <div className="space-y-2 py-1">
                                <div className="h-3 w-4/5 rounded bg-[#E5E5E0] dark:bg-[#262930]" />
                                <div className="h-3 w-3/5 rounded bg-[#E5E5E0] dark:bg-[#262930]" />
                                <div className="h-3 w-2/3 rounded bg-[#E5E5E0] dark:bg-[#262930]" />
                              </div>
                            ) : null}

                            {answer.fallbackNote && !answer.error && (
                              <p className="mt-2 text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                                Nota: {answer.fallbackNote}
                              </p>
                            )}

                            {answer.error && (
                              <div className="mt-2 flex items-start gap-2 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] p-2.5 text-xs text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#451A1A]/40 dark:text-[#FCA5A5]">
                                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>{answer.error}</span>
                              </div>
                            )}

                            {answer.sources && answer.sources.length > 0 && (
                              <div className="mt-3 border-t border-[#E5E5E0] pt-2 dark:border-[#262930]">
                                <p className="mb-1 text-[11px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                                  Fuentes ({answer.sources.length})
                                </p>
                                <div className="flex flex-wrap gap-x-3 gap-y-1">
                                  {answer.sources.slice(0, 4).map((src) => (
                                    <a
                                      key={src.url}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11.5px] text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                                    >
                                      <span className="max-w-[140px] truncate">
                                        {src.title || src.url}
                                      </span>
                                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          {answer.content && answer.status !== 'streaming' && (
                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E5E5E0] pt-2.5 dark:border-[#262930]">
                              <div className="flex items-center gap-1">
                                <SpeakButton id={`cmp:${key}`} text={answer.content} />
                                <button
                                  type="button"
                                  onClick={() => handleCopy(key, answer.content)}
                                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                                >
                                  {copiedKey === key ? (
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
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onContinueInChat(agent.id, round.prompt, answer.content)
                                }
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/8 whitespace-nowrap dark:text-[#60A5FA] dark:hover:bg-[#60A5FA]/10"
                              >
                                <span>Seguir en chat</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>

      <Composer
        placeholder={`Escribe una pregunta para ${selectedAgentIds.length} inteligencias artificiales...`}
        onSend={onSend}
        onStop={onStop}
        isStreaming={isStreaming}
        allowImages
        disabled={selectedAgentIds.length === 0}
        attachmentHint="Todas las IAs seleccionadas analizarán el archivo en paralelo con su propia especialidad."
        footerHint="Cada IA responde en paralelo con su propia especialidad · Adjunta fotos, videos o archivos"
      />
    </div>
  );
}
