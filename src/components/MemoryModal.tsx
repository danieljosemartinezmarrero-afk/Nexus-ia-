import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Database, HardDrive, ShieldCheck, Trash2, X } from 'lucide-react';
import type { AgentProfile } from '../shared/types';
import {
  blurAllMemoriesNow,
  clearAgentMemoryShard,
  clearAllMemories,
  formatBytes,
  grantDeviceMemoryPermission,
  loadMemoryOverview,
  revokeDeviceMemoryPermission,
  type MemoryOverview,
} from '../lib/memory';
import { AgentMark } from './AgentMark';

interface MemoryModalProps {
  open: boolean;
  agents: AgentProfile[];
  onClose: () => void;
}

export function MemoryModal({ open, agents, onClose }: MemoryModalProps) {
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void loadMemoryOverview(agents).then((data) => {
      if (active) setOverview(data);
    });
    return () => {
      active = false;
    };
  }, [open, agents]);

  if (!open) return null;

  const handleGrant = async () => {
    setBusy(true);
    try {
      const next = await grantDeviceMemoryPermission(agents);
      setOverview(next);
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    setBusy(true);
    try {
      const next = await revokeDeviceMemoryPermission(agents);
      setOverview(next);
    } finally {
      setBusy(false);
    }
  };

  const handleClearShard = async (agentId: string) => {
    setBusy(true);
    try {
      const next = await clearAgentMemoryShard(agentId, agents);
      setOverview(next);
    } finally {
      setBusy(false);
    }
  };

  const handleClearAll = async () => {
    setBusy(true);
    try {
      const next = await clearAllMemories(agents);
      setOverview(next);
    } finally {
      setBusy(false);
    }
  };

  const handleCompressNow = async () => {
    setBusy(true);
    try {
      blurAllMemoriesNow(agents);
      const next = await loadMemoryOverview(agents);
      setOverview(next);
    } finally {
      setBusy(false);
    }
  };

  const totalPercent = overview
    ? Math.min(100, Math.round((overview.totalUsedBytes / Math.max(1, overview.totalLimitBytes)) * 100))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-modal-title"
    >
      <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-4 dark:border-[#262930]">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div>
              <h2
                id="memory-modal-title"
                className="text-[15px] font-semibold text-[#141413] dark:text-[#F2F3F5]"
              >
                Memoria distribuida de Nexus
              </h2>
              <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Repartida por especialidad con compresión progresiva diaria
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de memoria"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Device storage permission card */}
          <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
            <div className="flex items-start gap-3">
              {overview?.consent === 'granted' ? (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
              ) : (
                <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  {overview?.consent === 'granted'
                    ? 'Memoria y caché del dispositivo activados'
                    : 'Usar memoria y caché de tu celular o equipo'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                  {overview?.consent === 'granted'
                    ? 'Solo con tu permiso, Nexus guarda los fragmentos especializados en el almacenamiento local ampliado y el caché del navegador para conservar más contexto nítido por más días.'
                    : 'Por defecto solo se usa espacio básico limitado. Si accedes, podrás ampliar el espacio usando la memoria y caché local de tu dispositivo. Puedes revocar el permiso en cualquier momento.'}
                </p>

                {overview?.consent === 'granted' &&
                  typeof overview.deviceUsageBytes === 'number' &&
                  typeof overview.deviceQuotaBytes === 'number' && (
                    <p className="mt-1.5 font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                      Dispositivo: {formatBytes(overview.deviceUsageBytes)} usados de{' '}
                      {formatBytes(overview.deviceQuotaBytes)} disponibles
                    </p>
                  )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {overview?.consent === 'granted' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRevoke}
                      className="inline-flex h-8 items-center rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#3A3A36] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 dark:border-[#262930] dark:bg-[#16181D] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]"
                    >
                      Revocar permiso y volver a básico
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleGrant}
                        className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-3 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50"
                      >
                        Permitir memoria y caché
                      </button>
                      {overview?.consent !== 'denied' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleRevoke}
                          className="inline-flex h-8 items-center rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 dark:border-[#262930] dark:bg-[#16181D] dark:text-[#9CA1AD]"
                        >
                          Mantener solo básico
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Global usage summary */}
          {overview && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-[#141413] dark:text-[#F2F3F5]">
                  Espacio total distribuido
                </span>
                <span className="font-mono text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                  {formatBytes(overview.totalUsedBytes)} / {formatBytes(overview.totalLimitBytes)} ({totalPercent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEFEB] dark:bg-[#262930]">
                <div
                  className="h-full rounded-full bg-[#1E40AF] transition-all dark:bg-[#60A5FA]"
                  style={{ width: `${Math.max(overview.totalUsedBytes > 0 ? 2 : 0, totalPercent)}%` }}
                />
              </div>
              <p className="text-[11.5px] text-[#6B6B65] dark:text-[#888E9B]">
                Con el paso de los días los recuerdos pasan de nítidos a resumidos y luego a borrosos para liberar espacio a nuevas conversaciones.
              </p>
            </div>
          )}

          {/* Per-AI shards list */}
          {overview && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Memoria por inteligencia artificial ({agents.length})
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || overview.totalUsedBytes === 0}
                    onClick={handleCompressNow}
                    className="text-xs font-medium text-[#1E40AF] hover:underline disabled:opacity-40 dark:text-[#60A5FA]"
                  >
                    Difuminar antiguos ahora
                  </button>
                  <button
                    type="button"
                    disabled={busy || overview.totalUsedBytes === 0}
                    onClick={handleClearAll}
                    className="text-xs font-medium text-[#B91C1C] hover:underline disabled:opacity-40 dark:text-[#F87171]"
                  >
                    Vaciar todo
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                {agents.map((agent) => {
                  const shard = overview.shards.find((s) => s.agentId === agent.id);
                  const entries = shard?.entries || [];
                  const used = shard?.usedBytes || 0;
                  const limit = shard?.limitBytes || 1;
                  const pct = Math.min(100, Math.round((used / limit) * 100));
                  const sharpCount = entries.filter((e) => e.tier === 'nitida').length;
                  const sumCount = entries.filter((e) => e.tier === 'resumida').length;
                  const blurCount = entries.filter((e) => e.tier === 'borrosa').length;
                  const isExpanded = expandedAgentId === agent.id;

                  return (
                    <div key={agent.id} className="bg-white dark:bg-[#16181D]">
                      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedAgentId(isExpanded ? null : agent.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <AgentMark agent={agent} size="xs" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-[13px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                                {agent.name}
                              </span>
                              <span className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                                {agent.categoryLabel}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2">
                              <div className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-[#EFEFEB] dark:bg-[#262930]">
                                <div
                                  className="h-full rounded-full bg-[#1E40AF] dark:bg-[#60A5FA]"
                                  style={{ width: `${Math.max(used > 0 ? 4 : 0, pct)}%` }}
                                />
                              </div>
                              <span className="truncate font-mono text-[10.5px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                                {formatBytes(used)} · {sharpCount} nít. / {sumCount} res. / {blurCount} bor.
                              </span>
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-[#6B6B65]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#6B6B65]" />
                          )}
                        </button>

                        {entries.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleClearShard(agent.id)}
                            aria-label={`Borrar memoria de ${agent.name}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B65] hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[#E5E5E0] bg-[#F7F7F5] px-3.5 py-2.5 dark:border-[#262930] dark:bg-[#0E0F12]">
                          {entries.length === 0 ? (
                            <p className="text-xs text-[#6B6B65] dark:text-[#888E9B]">
                              Sin recuerdos guardados en esta especialidad todavía.
                            </p>
                          ) : (
                            <ul className="space-y-2">
                              {entries.slice(0, 8).map((entry) => (
                                <li
                                  key={entry.id}
                                  className="rounded-lg border border-[#E5E5E0] bg-white px-3 py-2 text-xs dark:border-[#262930] dark:bg-[#16181D]"
                                >
                                  <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                                    <span className="font-medium capitalize">
                                      {entry.tier === 'nitida'
                                        ? 'Nítida'
                                        : entry.tier === 'resumida'
                                          ? 'Resumida'
                                          : 'Borrosa'}{' '}
                                      ({Math.round(entry.clarity * 100)}%)
                                    </span>
                                    <span>{entry.origin}</span>
                                  </div>
                                  <p
                                    className={`leading-relaxed text-[#272724] dark:text-[#DCE0E8] ${
                                      entry.tier === 'borrosa' ? 'opacity-65 italic' : ''
                                    }`}
                                  >
                                    {entry.text}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
