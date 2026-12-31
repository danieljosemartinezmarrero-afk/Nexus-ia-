import { useState, useMemo } from 'react';
import { ArrowRight, Plus, Search, Trash2 } from 'lucide-react';
import { AGENT_CATEGORIES } from '../shared/agents';
import type { AgentProfile } from '../shared/types';
import { AgentMark } from './AgentMark';

interface DirectoryViewProps {
  agents: AgentProfile[];
  onStartChat: (agentId: string) => void;
  onCompareAll: () => void;
  onOpenAddAgent: () => void;
  onDeleteCustomAgent: (agentId: string) => void;
}

export function DirectoryView({
  agents,
  onStartChat,
  onCompareAll,
  onOpenAddAgent,
  onDeleteCustomAgent,
}: DirectoryViewProps) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((agent) => {
      const matchCat = category === 'all' || agent.category === category;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        agent.name.toLowerCase().includes(q) ||
        agent.role.toLowerCase().includes(q) ||
        agent.description.toLowerCase().includes(q) ||
        agent.capabilities.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [agents, category, query]);

  return (
    <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex flex-col gap-4 border-b border-[#E5E5E0] pb-6 sm:flex-row sm:items-end sm:justify-between dark:border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
              Directorio de {agents.length} inteligencias artificiales
            </h1>
            <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
              Todas están preconfiguradas y conectadas desde el inicio. Elige una especialista para
              conversar, añade una nueva o compáralas en paralelo sin configurar claves.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenAddAgent}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-4 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir IA</span>
            </button>
            <button
              type="button"
              onClick={onCompareAll}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6]"
            >
              <span>Comparar las {agents.length}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Filter & Search bar */}
        <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="scrollbar-thin flex gap-1 overflow-x-auto rounded-lg bg-[#EFEFEB] p-1 dark:bg-[#16181D]">
            {AGENT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`h-8 shrink-0 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                  category === cat.id
                    ? 'bg-white text-[#141413] shadow-xs dark:bg-[#262930] dark:text-[#F2F3F5]'
                    : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B65] dark:text-[#888E9B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar especialidad..."
              aria-label="Buscar inteligencia artificial"
              className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white pl-9 pr-3 text-sm text-[#141413] placeholder:text-[#787872] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5] dark:placeholder:text-[#737884] dark:focus:border-[#60A5FA]"
            />
          </div>
        </div>

        {/* Agent grid */}
        {filtered.length === 0 ? (
          <div className="mt-12 rounded-xl border border-[#E5E5E0] bg-white p-10 text-center dark:border-[#262930] dark:bg-[#16181D]">
            <p className="text-sm font-medium text-[#141413] dark:text-[#F2F3F5]">
              No hay resultados para «{query}».
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('all');
              }}
              className="mt-3 rounded-lg border border-[#E5E5E0] px-4 py-2 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              Mostrar las 10 IAs
            </button>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
            {filtered.map((agent) => (
              <article
                key={agent.id}
                className="flex flex-col rounded-xl border border-[#E5E5E0] bg-white p-5 transition-colors hover:border-[#1E40AF]/35 dark:border-[#262930] dark:bg-[#16181D] dark:hover:border-[#60A5FA]/35"
              >
                <div className="flex items-start gap-3">
                  <AgentMark agent={agent} size="md" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
                      {agent.name}
                    </h2>
                    <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                      {agent.role}
                      <span aria-hidden="true"> · </span>
                      <span>{agent.categoryLabel}</span>
                    </p>
                  </div>
                </div>

                <p className="mt-3 flex-1 text-[13.5px] leading-relaxed text-[#3F3F3B] dark:text-[#C7CBD4]">
                  {agent.description}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B6B65] dark:text-[#888E9B]">
                  {agent.capabilities.map((cap, idx) => (
                    <span key={cap} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span>{cap}</span>
                    </span>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#E5E5E0] pt-3.5 dark:border-[#262930]">
                  <span className="truncate font-mono text-[11.5px] text-[#6B6B65] dark:text-[#888E9B]">
                    {agent.providerLabel} · {agent.modelLabel}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {agent.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomAgent(agent.id)}
                        aria-label={`Eliminar IA ${agent.name}`}
                        title="Eliminar IA"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#6B6B65] transition-colors hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartChat(agent.id)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#E5E5E0] bg-transparent px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                    >
                      <span>Chatear</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
