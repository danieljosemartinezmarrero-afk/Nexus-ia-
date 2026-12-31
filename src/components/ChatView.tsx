import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, Plus, RotateCcw } from 'lucide-react';
import type { AgentProfile, AttachmentFile, AttachmentImage, ChatMessage } from '../shared/types';
import { AgentMark } from './AgentMark';
import { MarkdownRenderer } from './MarkdownRenderer';
import { Composer } from './Composer';
import { SpeakButton } from './SpeakButton';
import { AttachmentList } from './AttachmentList';

interface ChatViewProps {
  agent: AgentProfile;
  allAgents: AgentProfile[];
  messages: ChatMessage[];
  isStreaming: boolean;
  onSend: (text: string, image?: AttachmentImage, attachments?: AttachmentFile[]) => void;
  onStop: () => void;
  onRetryLast: () => void;
  onSelectAgent: (agentId: string) => void;
  onOpenAddAgent: () => void;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function ChatView({
  agent,
  allAgents,
  messages,
  isStreaming,
  onSend,
  onStop,
  onRetryLast,
  onSelectAgent,
  onOpenAddAgent,
}: ChatViewProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-thin flex-1 overflow-y-auto px-4 sm:px-6">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center py-8 sm:py-10">
            <div className="flex items-center gap-3.5">
              <AgentMark agent={agent} size="lg" />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
                  {agent.name}
                </h1>
                <p className="text-sm text-[#5A5A55] dark:text-[#9CA1AD]">
                  {agent.role}
                  <span aria-hidden="true"> · </span>
                  <span className="font-medium text-[#141413] dark:text-[#E5E7EB]">
                    {agent.providerLabel}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono text-[12px]">{agent.modelLabel}</span>
                </p>
              </div>
            </div>

            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#3F3F3B] dark:text-[#C7CBD4]">
              {agent.description}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B6B65] dark:text-[#888E9B]">
              {agent.capabilities.map((cap, idx) => (
                <span key={cap} className="inline-flex items-center gap-2">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{cap}</span>
                </span>
              ))}
            </div>

            <div className="mt-7 grid gap-2.5 sm:grid-cols-3">
              {agent.starters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => onSend(starter)}
                  className="flex min-h-[84px] flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-4 text-left text-[13.5px] leading-snug text-[#272724] transition-colors hover:border-[#1E40AF]/45 hover:bg-[#F7F7F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#DCE0E8] dark:hover:border-[#60A5FA]/45 dark:hover:bg-[#1E2128]"
                >
                  <span>{starter}</span>
                </button>
              ))}
            </div>

            <div className="mt-8 border-t border-[#E5E5E0] pt-5 dark:border-[#262930]">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                  Todas las inteligencias disponibles ({allAgents.length})
                </p>
                <button
                  type="button"
                  onClick={onOpenAddAgent}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/8 whitespace-nowrap shrink-0 dark:text-[#60A5FA] dark:hover:bg-[#60A5FA]/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Añadir IA</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                {allAgents.map((other) => {
                  const selected = other.id === agent.id;
                  return (
                    <button
                      key={other.id}
                      type="button"
                      onClick={() => onSelectAgent(other.id)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                        selected
                          ? 'border-[#1E40AF]/50 bg-[#EFEFEB] dark:border-[#60A5FA]/50 dark:bg-[#1E2128]'
                          : 'border-[#E5E5E0] bg-white hover:border-[#1E40AF]/35 hover:bg-[#F7F7F5] dark:border-[#262930] dark:bg-[#16181D] dark:hover:border-[#60A5FA]/35 dark:hover:bg-[#1E2128]'
                      }`}
                    >
                      <AgentMark agent={other} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold leading-tight text-[#141413] dark:text-[#F2F3F5]">
                          {other.name}
                        </p>
                        <p className="truncate text-[10.5px] leading-tight text-[#6B6B65] dark:text-[#888E9B]">
                          {other.providerLabel}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl space-y-6 py-6 sm:py-8">
            {messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex flex-col items-end gap-1">
                    <div className="max-w-[85%] rounded-2xl border border-[#E5E5E0] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#141413] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5]">
                      <AttachmentList image={msg.image} attachments={msg.attachments} />
                      {msg.content && (
                        <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      )}
                    </div>
                    {msg.content && (
                      <SpeakButton id={`chat:${msg.id}`} text={msg.content} compact />
                    )}
                  </div>
                );
              }

              const msgAgent = allAgents.find((a) => a.id === msg.agentId) || agent;
              return (
                <article key={msg.id} className="flex items-start gap-3 sm:gap-3.5">
                  <div className="mt-0.5 shrink-0">
                    <AgentMark agent={msgAgent} size="sm" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[13.5px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        {msgAgent.name}
                      </span>
                      <span className="text-[12px] text-[#6B6B65] dark:text-[#888E9B]">
                        {msg.servedBy || msgAgent.providerLabel} · {msgAgent.shortRole}
                      </span>
                      {msg.isStreaming && (
                        <span className="text-[12px] font-medium text-[#1E40AF] dark:text-[#60A5FA]">
                          · Escribiendo...
                        </span>
                      )}
                    </div>

                    {msg.content ? (
                      <MarkdownRenderer content={msg.content} />
                    ) : msg.isStreaming ? (
                      <div className="space-y-2 py-1" aria-label="Generando respuesta">
                        {msg.fallbackNote && (
                          <p className="text-xs font-medium text-[#1E40AF] dark:text-[#60A5FA]">
                            {msg.fallbackNote}
                          </p>
                        )}
                        <div className="h-3.5 w-3/4 rounded bg-[#E5E5E0] dark:bg-[#262930]" />
                        <div className="h-3.5 w-1/2 rounded bg-[#E5E5E0] dark:bg-[#262930]" />
                      </div>
                    ) : null}

                    {msg.error && (
                      <div className="mt-2.5 flex flex-col gap-2 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] p-3 text-sm text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#451A1A]/40 dark:text-[#FCA5A5]">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>{msg.error}</span>
                        </div>
                        {isLast && (
                          <div>
                            <button
                              type="button"
                              onClick={onRetryLast}
                              className="inline-flex items-center gap-1.5 rounded-md border border-[#DC2626]/30 bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] dark:border-[#F87171]/40 dark:bg-transparent dark:text-[#FCA5A5] dark:hover:bg-[#F87171]/10"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reintentar</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {msg.fallbackNote && !msg.error && (
                      <p className="mt-2 text-[11.5px] text-[#6B6B65] dark:text-[#888E9B]">
                        Nota: {msg.fallbackNote}
                      </p>
                    )}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3.5 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                        <p className="mb-1.5 text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                          Fuentes consultadas ({msg.sources.length})
                        </p>
                        <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                          {msg.sources.map((src) => (
                            <li key={src.url}>
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                              >
                                <span className="max-w-[220px] truncate">
                                  {src.title || getHostname(src.url)}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {!msg.isStreaming && msg.content && !msg.error && (
                      <div className="mt-2.5 flex items-center gap-3">
                        <SpeakButton id={`chat:${msg.id}`} text={msg.content} />
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                        >
                          {copiedId === msg.id ? (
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
                        {isLast && (
                          <button
                            type="button"
                            onClick={onRetryLast}
                            className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Regenerar</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            <div ref={bottomRef} className="h-4" />
          </div>
        )}
      </div>

      <Composer
        placeholder={`Pregúntale algo a ${agent.name}...`}
        onSend={onSend}
        onStop={onStop}
        isStreaming={isStreaming}
        allowImages
        footerHint={
          agent.supportsUrlContext
            ? 'Pega enlaces o adjunta fotos, videos, audios o archivos (analizados por las 10 IAs)'
            : 'Adjunta fotos, videos, audios o archivos (analizados por las 10 IAs) · Enter para enviar'
        }
      />
    </div>
  );
}
