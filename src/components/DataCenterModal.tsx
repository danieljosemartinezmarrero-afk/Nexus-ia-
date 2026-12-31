import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  X,
} from 'lucide-react';
import type { AgentProfile } from '../shared/types';

type TabId = 'search' | 'conflicts' | 'permissions' | 'index';
type VerificationStatus = 'verificada' | 'pendiente' | 'contradictoria';
type ReadScope = 'all' | 'own_and_category' | 'own_only' | 'none';

interface SourceMeta {
  kind: string;
  agentId: string;
  agentName: string;
  providerLabel: string;
  model: string;
  round?: number;
  promptContext?: string;
}

interface SearchNode {
  id: string;
  canonicalRawId: string;
  linkedRawIds: string[];
  sourceAgents: Array<{ agentId: string; agentName: string; kind: string; at: number }>;
  primaryCategory: string;
  categories: string[];
  title: string;
  summary: string;
  keywords: string[];
  verificationStatus: VerificationStatus;
  verificationReason: string;
  createdAt: number;
  updatedAt: number;
  accessCount: number;
  relations: Array<{ targetNodeId: string; type: string; score: number; reason: string }>;
  score: number;
  duplicateCount: number;
  canonicalOrigin: SourceMeta | null;
}

interface RawRecord {
  id: string;
  createdAt: number;
  source: SourceMeta;
  title: string;
  fullContent: string;
  category: string;
  tags: string[];
  duplicateOfId?: string;
  charCount: number;
}

interface ConflictItem {
  id: string;
  topic: string;
  reason: string;
  severity: 'alta' | 'media';
  detectedAt: number;
  status: 'abierta' | 'resuelta';
  resolutionNote?: string;
  source: 'automatica' | 'debate_cruzado';
  nodeA: { id: string; title: string; summary: string; origin: SourceMeta | null; fullContent: string } | null;
  nodeB: { id: string; title: string; summary: string; origin: SourceMeta | null; fullContent: string } | null;
}

interface PermissionItem {
  agentId: string;
  agentName: string;
  readScope: ReadScope;
  allowedCategories: string[];
  canWrite: boolean;
  onlyVerified: boolean;
  queryCount: number;
  writeCount: number;
  lastQueryAt?: number;
}

interface OverviewData {
  updatedAt: number;
  totals: {
    rawRecords: number;
    knowledgeNodes: number;
    duplicateRawPreserved: number;
    relations: number;
    openConflicts: number;
    totalConflicts: number;
    totalRawChars: number;
  };
  statusCounts: {
    verificada: number;
    pendiente: number;
    contradictoria: number;
  };
  categories: Array<{ id: string; label: string; count: number }>;
  topTags: Array<{ tag: string; count: number }>;
  agentCounts: Array<{ agentId: string; agentName: string; count: number }>;
  permissions: PermissionItem[];
}

interface DataCenterModalProps {
  open: boolean;
  agents: AgentProfile[];
  onClose: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  coordinacion: 'Coordinación',
  codigo: 'Código',
  investigacion: 'Investigación',
  matematicas: 'Matemáticas',
  creatividad: 'Creatividad',
  idiomas: 'Idiomas',
  estrategia: 'Estrategia',
  aprendizaje: 'Aprendizaje',
  visual: 'Visual y URLs',
  general: 'General',
};

const KIND_LABELS: Record<string, string> = {
  chat: 'Chat general',
  collab_initial: 'Aporte inicial',
  collab_revision: 'Revisión de debate',
  collab_synthesis: 'Síntesis final',
  compare: 'Comparativa',
  manual: 'Nota manual',
};

const RELATION_LABELS: Record<string, string> = {
  relacionado: 'Relacionado',
  corrobora: 'Corrobora',
  amplia: 'Amplía',
  contradice: 'Contradice',
};

function formatDate(ts: number): string {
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

export function DataCenterModal({ open, agents, onClose }: DataCenterModalProps) {
  const [tab, setTab] = useState<TabId>('search');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [results, setResults] = useState<SearchNode[]>([]);
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Search filters
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');

  // Expanded full original record viewer
  const [openRawNodeId, setOpenRawNodeId] = useState<string | null>(null);
  const [loadedRaw, setLoadedRaw] = useState<RawRecord | null>(null);
  const [loadingRaw, setLoadingRaw] = useState(false);

  // Conflict resolution note map
  const [resolveNotes, setResolveNotes] = useState<Record<string, string>>({});

  // Manual record form
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [manualCategory, setManualCategory] = useState('general');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualMessage, setManualMessage] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await fetch('/api/datacenter/overview', { cache: 'no-store' });
    if (!res.ok) throw new Error('No se pudo cargar el resumen del centro de datos.');
    const json = (await res.json()) as OverviewData;
    setOverview(json);
  }, []);

  const runSearch = useCallback(
    async (opts?: { q?: string; category?: string; status?: string; agentId?: string }) => {
      const qs = new URLSearchParams({
        q: opts?.q ?? query,
        category: opts?.category ?? categoryFilter,
        status: opts?.status ?? statusFilter,
        agentId: opts?.agentId ?? agentFilter,
        limit: '40',
      });
      const res = await fetch(`/api/datacenter/search?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Error al buscar en el centro de datos.');
      const json = (await res.json()) as { results: SearchNode[] };
      setResults(json.results || []);
    },
    [query, categoryFilter, statusFilter, agentFilter]
  );

  const loadConflicts = useCallback(async () => {
    const res = await fetch('/api/datacenter/conflicts', { cache: 'no-store' });
    if (!res.ok) throw new Error('No se pudieron cargar las contradicciones.');
    const json = (await res.json()) as { conflicts: ConflictItem[] };
    setConflicts(json.conflicts || []);
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadOverview(), runSearch(), loadConflicts()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar el centro de datos.');
    } finally {
      setLoading(false);
    }
  }, [loadOverview, runSearch, loadConflicts]);

  useEffect(() => {
    if (!open) return;
    void refreshAll();
  }, [open, refreshAll]);

  if (!open) return null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch().catch((err) =>
      setError(err instanceof Error ? err.message : 'Error en la búsqueda.')
    );
  };

  const handleViewRaw = async (nodeId: string, rawId: string) => {
    if (openRawNodeId === nodeId && loadedRaw?.id === rawId) {
      setOpenRawNodeId(null);
      setLoadedRaw(null);
      return;
    }
    setOpenRawNodeId(nodeId);
    setLoadingRaw(true);
    try {
      const res = await fetch(`/api/datacenter/raw/${encodeURIComponent(rawId)}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('No se pudo recuperar el registro original.');
      const raw = (await res.json()) as RawRecord;
      setLoadedRaw(raw);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar registro original.');
    } finally {
      setLoadingRaw(false);
    }
  };

  const handleVerify = async (nodeId: string, status: VerificationStatus) => {
    try {
      const res = await fetch('/api/datacenter/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId, status }),
      });
      if (!res.ok) throw new Error('No se pudo actualizar la verificación.');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al verificar.');
    }
  };

  const handleResolveConflict = async (conflictId: string) => {
    try {
      const note = resolveNotes[conflictId] || '';
      const res = await fetch(`/api/datacenter/conflicts/${encodeURIComponent(conflictId)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      if (!res.ok) throw new Error('No se pudo resolver la contradicción.');
      setResolveNotes((prev) => ({ ...prev, [conflictId]: '' }));
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al resolver contradicción.');
    }
  };

  const handleUpdatePermission = async (
    agentId: string,
    patch: Partial<Pick<PermissionItem, 'readScope' | 'canWrite' | 'onlyVerified'>>
  ) => {
    try {
      const agentName = agents.find((a) => a.id === agentId)?.name;
      const res = await fetch(`/api/datacenter/permissions/${encodeURIComponent(agentId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, agentName }),
      });
      if (!res.ok) throw new Error('No se pudo guardar el permiso.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar permisos.');
    }
  };

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualContent.trim().length < 24) {
      setManualMessage('Escribe al menos 24 caracteres para conservar el registro completo.');
      return;
    }
    setManualBusy(true);
    setManualMessage(null);
    try {
      const res = await fetch('/api/datacenter/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: manualTitle.trim() || undefined,
          content: manualContent.trim(),
          category: manualCategory,
          kind: 'manual',
          agentId: 'nexus-core',
          agentName: 'Registro verificado',
          verificationStatus: 'verificada',
        }),
      });
      const json = (await res.json()) as { ok?: boolean; wasDuplicate?: boolean; newConflicts?: number; error?: string };
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar.');
      setManualTitle('');
      setManualContent('');
      setManualMessage(
        json.wasDuplicate
          ? 'Guardado como copia original enlazada al registro existente (sin perder datos).'
          : json.newConflicts && json.newConflicts > 0
            ? `Guardado. Se detectó ${json.newConflicts} contradicción con registros previos.`
            : 'Registro original guardado y verificado en el centro de datos.'
      );
      await refreshAll();
    } catch (err) {
      setManualMessage(err instanceof Error ? err.message : 'Error al guardar registro.');
    } finally {
      setManualBusy(false);
    }
  };

  const handleExport = () => {
    const a = document.createElement('a');
    a.href = '/api/datacenter/export';
    a.download = 'nexus-core-datacenter.json';
    a.click();
  };

  const openConflictsCount = overview?.totals.openConflicts || 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="datacenter-modal-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-4 dark:border-[#262930]">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div>
              <h2
                id="datacenter-modal-title"
                className="text-[15px] font-semibold text-[#141413] dark:text-[#F2F3F5]"
              >
                Centro de datos de Nexus Core
              </h2>
              <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Memoria colectiva persistente con originales intactos, búsqueda semántica y permisos por IA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void refreshAll()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar centro de datos"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#E5E5E0] bg-[#F7F7F5] px-5 py-2 dark:border-[#262930] dark:bg-[#0E0F12]">
          {(
            [
              { id: 'search', label: 'Explorar' },
              {
                id: 'conflicts',
                label: openConflictsCount > 0 ? `Contradicciones (${openConflictsCount})` : 'Contradicciones',
              },
              { id: 'permissions', label: 'Permisos por IA' },
              { id: 'index', label: 'Índice y respaldo' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex h-8 shrink-0 items-center rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border border-[#E5E5E0] bg-white text-[#1E40AF] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#60A5FA]'
                  : 'border border-transparent text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div className="mb-4 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {error}
            </div>
          )}

          {/* TAB 1: SEARCH & EXPLORE */}
          {tab === 'search' && (
            <div className="space-y-4">
              <form onSubmit={handleSearchSubmit} className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B65]" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Búsqueda semántica (conceptos, temas, cifras, decisiones)…"
                      className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] pl-9 pr-3 text-xs text-[#141413] placeholder:text-[#6B6B65] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex h-9 shrink-0 items-center rounded-lg bg-[#1E40AF] px-3.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                  >
                    Buscar
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      void runSearch({ category: e.target.value });
                    }}
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="all">Todas las categorías</option>
                    {Object.entries(CATEGORY_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      void runSearch({ status: e.target.value });
                    }}
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="all">Cualquier estado</option>
                    <option value="verificada">Verificadas</option>
                    <option value="pendiente">Pendientes</option>
                    <option value="contradictoria">Contradictorias</option>
                  </select>

                  <select
                    value={agentFilter}
                    onChange={(e) => {
                      setAgentFilter(e.target.value);
                      void runSearch({ agentId: e.target.value });
                    }}
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="all">Todas las IAs</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </form>

              {results.length === 0 ? (
                <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-4 py-8 text-center text-xs text-[#5A5A55] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#9CA1AD]">
                  Aún no hay registros que coincidan. Las conversaciones de chat, comparativas y colaboraciones se archivan aquí automáticamente conservando los originales completos.
                </div>
              ) : (
                <div className="space-y-3">
                  {results.map((node) => {
                    const StatusIcon =
                      node.verificationStatus === 'verificada'
                        ? CheckCircle2
                        : node.verificationStatus === 'contradictoria'
                          ? AlertTriangle
                          : Clock;
                    const statusStyle =
                      node.verificationStatus === 'verificada'
                        ? 'text-[#15803D] dark:text-[#4ADE80]'
                        : node.verificationStatus === 'contradictoria'
                          ? 'text-[#B91C1C] dark:text-[#F87171]'
                          : 'text-[#B45309] dark:text-[#FBBF24]';
                    const statusLabel =
                      node.verificationStatus === 'verificada'
                        ? 'Verificada'
                        : node.verificationStatus === 'contradictoria'
                          ? 'Contradicción'
                          : 'Pendiente';

                    const isRawOpen = openRawNodeId === node.id;
                    const originNames = Array.from(new Set(node.sourceAgents.map((s) => s.agentName))).join(', ');

                    return (
                      <article
                        key={node.id}
                        className="rounded-xl border border-[#E5E5E0] bg-white p-4 text-xs dark:border-[#262930] dark:bg-[#16181D]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-[13.5px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                              {node.title}
                            </h3>
                            <p className="mt-0.5 text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                              {CATEGORY_LABELS[node.primaryCategory] || node.primaryCategory} · Origen: {originNames}
                              {node.canonicalOrigin ? ` · ${KIND_LABELS[node.canonicalOrigin.kind] || node.canonicalOrigin.kind}` : ''}
                              {' · '}
                              {formatDate(node.updatedAt)}
                            </p>
                          </div>

                          <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium ${statusStyle}`}>
                            <StatusIcon className="h-3.5 w-3.5" />
                            {statusLabel}
                          </span>
                        </div>

                        <p className="mt-2 leading-relaxed text-[#272724] dark:text-[#DCE0E8]">
                          {node.summary}
                        </p>

                        <p className="mt-1.5 text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                          Estado: {node.verificationReason}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                          <span>Originales enlazados: {node.linkedRawIds.length}</span>
                          {node.duplicateCount > 0 && (
                            <span>({node.duplicateCount} duplicado{node.duplicateCount === 1 ? '' : 's'} conservado{node.duplicateCount === 1 ? '' : 's'} sin borrar)</span>
                          )}
                          <span>Consultas por IAs: {node.accessCount}</span>
                          {node.relations.length > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Link2 className="h-3 w-3" />
                              {node.relations.length} relaci{node.relations.length === 1 ? 'ón' : 'ones'} (
                              {RELATION_LABELS[node.relations[0].type] || node.relations[0].type})
                            </span>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5E5E0] pt-2.5 dark:border-[#262930]">
                          <button
                            type="button"
                            onClick={() => void handleViewRaw(node.id, node.canonicalRawId)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E5E0] px-2.5 text-[11px] font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                          >
                            <FileText className="h-3 w-3" />
                            <span>{isRawOpen ? 'Ocultar original' : 'Ver original completo'}</span>
                          </button>

                          {node.verificationStatus !== 'verificada' && (
                            <button
                              type="button"
                              onClick={() => void handleVerify(node.id, 'verificada')}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E5E0] px-2.5 text-[11px] font-medium text-[#15803D] hover:bg-[#F0FDF4] dark:border-[#262930] dark:text-[#4ADE80] dark:hover:bg-[#14532D]/30"
                            >
                              Marcar verificada
                            </button>
                          )}

                          {node.verificationStatus !== 'pendiente' && (
                            <button
                              type="button"
                              onClick={() => void handleVerify(node.id, 'pendiente')}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E5E0] px-2.5 text-[11px] font-medium text-[#5A5A55] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128]"
                            >
                              Marcar pendiente
                            </button>
                          )}
                        </div>

                        {isRawOpen && (
                          <div className="mt-3 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 dark:border-[#262930] dark:bg-[#0E0F12]">
                            {node.linkedRawIds.length > 1 && (
                              <div className="mb-2 flex flex-wrap gap-1.5">
                                {node.linkedRawIds.map((rid, idx) => (
                                  <button
                                    key={rid}
                                    type="button"
                                    onClick={() => void handleViewRaw(node.id, rid)}
                                    className={`h-6 rounded border px-2 text-[10.5px] font-medium ${
                                      loadedRaw?.id === rid
                                        ? 'border-[#1E40AF] bg-white text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E2128] dark:text-[#60A5FA]'
                                        : 'border-[#E5E5E0] text-[#5A5A55] dark:border-[#262930] dark:text-[#9CA1AD]'
                                    }`}
                                  >
                                    Original #{idx + 1}
                                  </button>
                                ))}
                              </div>
                            )}

                            {loadingRaw ? (
                              <p className="text-[11px] text-[#6B6B65]">Cargando registro intacto…</p>
                            ) : loadedRaw ? (
                              <div className="space-y-2">
                                <p className="font-mono text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                                  ID: {loadedRaw.id} · {loadedRaw.charCount} caracteres · {loadedRaw.source.agentName} ({loadedRaw.source.providerLabel} / {loadedRaw.source.model})
                                  {loadedRaw.duplicateOfId ? ` · Copia vinculada a ${loadedRaw.duplicateOfId}` : ''}
                                </p>
                                {loadedRaw.source.promptContext && (
                                  <p className="text-[11px] text-[#5A5A55] dark:text-[#9CA1AD]">
                                    Contexto de consulta: {loadedRaw.source.promptContext}
                                  </p>
                                )}
                                <pre className="scrollbar-thin max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded border border-[#E5E5E0] bg-white p-2.5 font-sans text-xs leading-relaxed text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#E6E8EE]">
                                  {loadedRaw.fullContent}
                                </pre>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CONFLICTS */}
          {tab === 'conflicts' && (
            <div className="space-y-3">
              {conflicts.length === 0 ? (
                <div className="rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] px-4 py-8 text-center text-xs text-[#5A5A55] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#9CA1AD]">
                  No hay contradicciones detectadas por ahora. Cuando dos registros indiquen cifras o posturas opuestas, o surjan discrepancias en un debate interno, aparecerán aquí para revisión.
                </div>
              ) : (
                conflicts.map((c) => (
                  <article
                    key={c.id}
                    className="rounded-xl border border-[#E5E5E0] bg-white p-4 text-xs dark:border-[#262930] dark:bg-[#16181D]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        {c.topic}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          c.status === 'abierta'
                            ? 'text-[#B91C1C] dark:text-[#F87171]'
                            : 'text-[#15803D] dark:text-[#4ADE80]'
                        }`}
                      >
                        {c.status === 'abierta'
                          ? `Abierta · ${c.source === 'debate_cruzado' ? 'Debate interno' : 'Detección automática'}`
                          : 'Resuelta'}
                      </span>
                    </div>
                    <p className="mt-1 text-[#5A5A55] dark:text-[#9CA1AD]">{c.reason}</p>

                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      {[c.nodeA, c.nodeB].map((side, idx) =>
                        side ? (
                          <div
                            key={`${c.id}-${idx}`}
                            className="rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 dark:border-[#262930] dark:bg-[#0E0F12]"
                          >
                            <p className="text-[11px] font-semibold text-[#141413] dark:text-[#F2F3F5]">
                              {side.origin?.agentName || `Registro ${idx + 1}`}
                            </p>
                            <p className="mt-1 leading-relaxed text-[#272724] dark:text-[#DCE0E8]">
                              {side.summary}
                            </p>
                          </div>
                        ) : null
                      )}
                    </div>

                    {c.status === 'abierta' ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={resolveNotes[c.id] || ''}
                          onChange={(e) =>
                            setResolveNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          placeholder="Nota de resolución o criterio verificado…"
                          className="h-8 min-w-[200px] flex-1 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleResolveConflict(c.id)}
                          className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                        >
                          Marcar resuelta
                        </button>
                      </div>
                    ) : (
                      c.resolutionNote && (
                        <p className="mt-2 text-[11px] text-[#15803D] dark:text-[#4ADE80]">
                          Resolución: {c.resolutionNote}
                        </p>
                      )
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {/* TAB 3: PERMISSIONS */}
          {tab === 'permissions' && overview && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-3.5 text-xs dark:border-[#262930] dark:bg-[#0E0F12]">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                <p className="text-[#5A5A55] dark:text-[#9CA1AD]">
                  Define qué puede consultar y guardar cada inteligencia artificial dentro del centro de datos compartido. Estos permisos se aplican en el servidor antes de cada respuesta.
                </p>
              </div>

              <div className="divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] dark:divide-[#262930] dark:border-[#262930]">
                {overview.permissions.map((perm) => (
                  <div
                    key={perm.agentId}
                    className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 text-xs dark:bg-[#16181D]"
                  >
                    <div className="min-w-[140px]">
                      <p className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        {perm.agentName}
                      </p>
                      <p className="font-mono text-[10.5px] text-[#6B6B65] tabular-nums dark:text-[#888E9B]">
                        Consultas: {perm.queryCount} · Guardados: {perm.writeCount}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <select
                        value={perm.readScope}
                        onChange={(e) =>
                          void handleUpdatePermission(perm.agentId, {
                            readScope: e.target.value as ReadScope,
                          })
                        }
                        className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                      >
                        <option value="all">Lee todo el centro</option>
                        <option value="own_and_category">Propio y categoría</option>
                        <option value="own_only">Solo propio</option>
                        <option value="none">Sin lectura</option>
                      </select>

                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#3A3A36] dark:text-[#C7CBD4]">
                        <input
                          type="checkbox"
                          checked={perm.canWrite}
                          onChange={(e) =>
                            void handleUpdatePermission(perm.agentId, {
                              canWrite: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#1E40AF]"
                        />
                        <span>Guardar</span>
                      </label>

                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#3A3A36] dark:text-[#C7CBD4]">
                        <input
                          type="checkbox"
                          checked={perm.onlyVerified}
                          onChange={(e) =>
                            void handleUpdatePermission(perm.agentId, {
                              onlyVerified: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#1E40AF]"
                        />
                        <span>Solo verificadas</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: INDEX, MANUAL ADD & BACKUP */}
          {tab === 'index' && overview && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {[
                  { label: 'Originales intactos', value: overview.totals.rawRecords },
                  { label: 'Nodos indexados', value: overview.totals.knowledgeNodes },
                  { label: 'Duplicados conservados', value: overview.totals.duplicateRawPreserved },
                  { label: 'Relaciones', value: overview.totals.relations },
                  { label: 'Verificadas', value: overview.statusCounts.verificada },
                  { label: 'Pendientes', value: overview.statusCounts.pendiente },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-2.5 dark:border-[#262930] dark:bg-[#16181D]"
                  >
                    <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">{m.label}</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>

              {overview.topTags.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                    Índice de conceptos clave
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {overview.topTags.map((t) => (
                      <button
                        key={t.tag}
                        type="button"
                        onClick={() => {
                          setQuery(t.tag);
                          setTab('search');
                          void runSearch({ q: t.tag });
                        }}
                        className="rounded-md border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-1 text-[11px] text-[#272724] hover:border-[#1E40AF] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#DCE0E8]"
                      >
                        {t.tag} <span className="font-mono text-[#6B6B65] tabular-nums">({t.count})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Add verified manual record */}
              <form
                onSubmit={handleManualSave}
                className="space-y-2.5 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 dark:border-[#262930] dark:bg-[#0E0F12]"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  <Plus className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />
                  <span>Guardar nota verificada en el centro de datos</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Título breve (opcional)"
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] sm:col-span-2 dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                  />
                  <select
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value)}
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  value={manualContent}
                  onChange={(e) => setManualContent(e.target.value)}
                  rows={3}
                  placeholder="Escribe un dato confirmado, decisión o conocimiento que todas las IAs con permiso deban conservar intacto…"
                  className="w-full rounded-lg border border-[#E5E5E0] bg-white p-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#5A5A55] dark:text-[#9CA1AD]">
                    {manualMessage || 'Se almacena completo y nunca se sobrescribe.'}
                  </span>
                  <button
                    type="submit"
                    disabled={manualBusy}
                    className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    Guardar registro
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 py-3 dark:border-[#262930] dark:bg-[#16181D]">
                <div className="text-xs">
                  <p className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                    Archivo completo descargable
                  </p>
                  <p className="text-[11px] text-[#5A5A55] dark:text-[#9CA1AD]">
                    Incluye todos los registros originales, nodos indexados, relaciones, contradicciones y permisos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exportar JSON</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
