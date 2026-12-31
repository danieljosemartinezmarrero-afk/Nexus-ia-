import type { AgentProfile } from '../shared/types';

export type DeviceStorageConsent = 'unset' | 'granted' | 'denied';
export type MemoryClarityTier = 'nitida' | 'resumida' | 'borrosa';

export interface MemoryEntry {
  id: string;
  agentId: string;
  topicTag: string;
  text: string; // Stored text shrinks as clarity decays
  keywords: string[];
  createdAt: number;
  lastAccessedAt: number;
  clarity: number; // 0..1
  tier: MemoryClarityTier;
  origin: string; // e.g. 'Atlas', 'Nexus Core', 'Comparar'
  bytes: number;
}

export interface MemoryShard {
  agentId: string;
  entries: MemoryEntry[];
  usedBytes: number;
  limitBytes: number;
  updatedAt: number;
}

export interface MemoryOverview {
  consent: DeviceStorageConsent;
  persisted: boolean;
  totalUsedBytes: number;
  totalLimitBytes: number;
  deviceUsageBytes?: number;
  deviceQuotaBytes?: number;
  shards: MemoryShard[];
}

const CONSENT_KEY = 'nexus.memory.consent.v1';
const SHARD_PREFIX = 'nexus.memory.shard.';
const IDB_NAME = 'nexus-distributed-memory';
const IDB_VERSION = 1;
const IDB_STORE = 'shards';
const CACHE_NAME = 'nexus-memory-cache-v1';

// Budgets: compact without device permission, expanded with explicit opt-in
export const BASIC_SHARD_LIMIT_BYTES = 24 * 1024; // 24 KB per AI (~240 KB total across 10)
export const DEVICE_SHARD_LIMIT_BYTES = 256 * 1024; // 256 KB per AI (~2.5 MB+ total)

const HALF_LIFE_DAYS = 6; // Clarity naturally fades day by day

const SPECIALTY_KEYWORDS: Record<string, string[]> = {
  atlas: [
    'codigo', 'código', 'programacion', 'programación', 'typescript', 'javascript', 'python',
    'sql', 'api', 'funcion', 'función', 'error', 'bug', 'react', 'node', 'html', 'css',
    'servidor', 'base de datos', 'database', 'docker', 'git', 'endpoint', 'json', 'algoritmo',
    'software', 'app', 'web', 'compile', 'script', 'variable', 'query', 'backend', 'frontend',
  ],
  lira: [
    'historia', 'cuento', 'poema', 'novela', 'personaje', 'escena', 'creativo', 'redaccion',
    'redacción', 'guion', 'guión', 'dialogo', 'diálogo', 'estilo', 'narrativa', 'carta',
    'copy', 'eslogan', 'slogan', 'mensaje', 'texto', 'literatura', 'metáfora', 'metafora',
  ],
  solido: [
    'matematicas', 'matemáticas', 'calculo', 'cálculo', 'ecuacion', 'ecuación', 'logica',
    'lógica', 'probabilidad', 'estadistica', 'estadística', 'porcentaje', 'formula', 'fórmula',
    'numero', 'número', 'algebra', 'álgebra', 'geometria', 'geometría', 'prueba', 'promedio',
    'interes', 'interés', 'tasa', 'fraccion', 'fracción', 'ratio', 'teorema',
  ],
  krono: [
    'negocio', 'estrategia', 'empresa', 'venta', 'ventas', 'precio', 'presupuesto', 'costo',
    'coste', 'roi', 'mercado', 'cliente', 'clientes', 'marketing', 'inversion', 'inversión',
    'ingreso', 'ingresos', 'emprender', 'modelo de negocio', 'producto', 'finanzas', 'plan',
    'margen', 'monetizar', 'competencia', 'rentabilidad',
  ],
  mentor: [
    'aprender', 'explica', 'explicar', 'ensena', 'enseña', 'enseñar', 'ejemplo', 'curso',
    'estudio', 'estudiar', 'concepto', 'principiante', 'tutorial', 'paso a paso', 'clase',
    'guia', 'guía', 'practica', 'práctica', 'ejercicio', 'examen', 'definicion', 'definición',
  ],
  pulso: [
    'resumen', 'resume', 'resumir', 'sintesis', 'síntesis', 'puntos clave', 'conclusion',
    'conclusión', 'extracto', 'tldr', 'breve', 'idea principal', 'esencial', 'lista',
  ],
  vega: [
    'compara', 'comparar', 'comparacion', 'comparación', 'ventajas', 'desventajas', 'riesgo',
    'riesgos', 'analisis', 'análisis', 'investiga', 'investigacion', 'investigación', 'evalua',
    'evalúa', 'evaluar', 'diferencia', 'pros', 'contras', 'alternativa', 'opcion', 'opción',
    'evidencia', 'fuente', 'criterio',
  ],
  orbita: [
    'http', 'https', 'www', 'url', 'enlace', 'link', 'imagen', 'foto', 'captura', 'pantalla',
    'diseño', 'visual', 'sitio web', 'pagina', 'página', 'articulo', 'artículo', 'pdf',
  ],
  poliglota: [
    'traduce', 'traducir', 'traduccion', 'traducción', 'ingles', 'inglés', 'frances', 'francés',
    'aleman', 'alemán', 'portugues', 'portugués', 'italiano', 'idioma', 'gramatica', 'gramática',
    'ortografia', 'ortografía', 'pronunciacion', 'pronunciación', 'sinonimo', 'sinónimo',
    'redacta en', 'español',
  ],
  'nexus-core': [
    'agenda', 'horario', 'rutina', 'prioridad', 'prioridades', 'tarea', 'tareas', 'semana',
    'dia', 'día', 'organiza', 'organizar', 'coordinacion', 'coordinación', 'objetivo',
    'metas', 'cronograma', 'calendario', 'planificacion', 'planificación',
  ],
};

const STOP_WORDS = new Set([
  'para', 'como', 'pero', 'sobre', 'entre', 'hasta', 'desde', 'cuando', 'donde', 'quien',
  'esta', 'este', 'estos', 'estas', 'todo', 'toda', 'todos', 'todas', 'algo', 'nada', 'mucho',
  'poco', 'mas', 'más', 'menos', 'muy', 'solo', 'sólo', 'puede', 'puedes', 'hacer', 'tener',
  'estar', 'sera', 'será', 'sido', 'esta', 'está', 'esto', 'esos', 'esas', 'aqui', 'aquí',
  'porque', 'tambien', 'también', 'bien', 'mal', 'uno', 'una', 'unos', 'unas', 'que', 'qué',
  'con', 'sin', 'por', 'del', 'las', 'los', 'sus', 'mis', 'tus', 'nos', 'les', 'fue', 'son',
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function byteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

function extractKeywords(raw: string, max = 8): string[] {
  const words = normalizeText(raw)
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const counts = new Map<string, number>();
  for (const w of words) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([w]) => w);
}

function compactToSummary(text: string, maxChars = 260): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) {
    const pick = `${sentences[0]} ${sentences[sentences.length - 1]}`.trim();
    if (pick.length <= maxChars) return pick;
    return `${pick.slice(0, maxChars).replace(/\s+\S*$/, '')}…`;
  }
  return `${clean.slice(0, maxChars).replace(/\s+\S*$/, '')}…`;
}

function compactToGist(text: string, keywords: string[]): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const maxLead = Math.max(24, Math.min(72, Math.floor(clean.length * 0.55)));
  const lead = clean.slice(0, maxLead).replace(/\s+\S*$/, '').trim();
  const kwText = keywords.slice(0, 3).join(', ');
  const candidate = kwText ? `${lead}… [${kwText}]` : `${lead}…`;
  return candidate.length < clean.length ? candidate : `${lead}…`;
}

function tierFromClarity(clarity: number): MemoryClarityTier {
  if (clarity >= 0.72) return 'nitida';
  if (clarity >= 0.38) return 'resumida';
  return 'borrosa';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getDeviceStorageConsent(): DeviceStorageConsent {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (raw === 'granted' || raw === 'denied') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'unset';
}

export function setDeviceStorageConsentSync(value: DeviceStorageConsent): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // Ignore storage errors
  }
}

function getShardLimitBytes(consent = getDeviceStorageConsent()): number {
  return consent === 'granted' ? DEVICE_SHARD_LIMIT_BYTES : BASIC_SHARD_LIMIT_BYTES;
}

function openMemoryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'agentId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeShardToDeviceDb(shard: MemoryShard): Promise<void> {
  const db = await openMemoryDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(shard);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }

  // Also mirror compact snapshot in Cache API when available & permitted
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const response = new Response(JSON.stringify(shard), {
        headers: { 'Content-Type': 'application/json' },
      });
      await cache.put(`/memory-shard/${encodeURIComponent(shard.agentId)}`, response);
    } catch {
      // Ignore cache quota failures gracefully
    }
  }
}

async function readShardFromDeviceDb(agentId: string): Promise<MemoryShard | null> {
  const db = await openMemoryDb();
  if (db) {
    const result = await new Promise<MemoryShard | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(agentId);
        req.onsuccess = () => resolve((req.result as MemoryShard) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (result) return result;
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const matched = await cache.match(`/memory-shard/${encodeURIComponent(agentId)}`);
      if (matched) return (await matched.json()) as MemoryShard;
    } catch {
      // Ignore
    }
  }
  return null;
}

async function clearDeviceMemoryStores(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(IDB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(CACHE_NAME);
    } catch {
      // Ignore
    }
  }
}

function readShardLocal(agentId: string): MemoryShard {
  const limitBytes = getShardLimitBytes();
  try {
    const raw = window.localStorage.getItem(`${SHARD_PREFIX}${agentId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as MemoryShard;
      if (Array.isArray(parsed.entries)) {
        return {
          ...parsed,
          agentId,
          limitBytes,
        };
      }
    }
  } catch {
    // Ignore parse error
  }
  return {
    agentId,
    entries: [],
    usedBytes: 0,
    limitBytes,
    updatedAt: Date.now(),
  };
}

function persistShard(shard: MemoryShard): void {
  const consent = getDeviceStorageConsent();
  const limitBytes = getShardLimitBytes(consent);
  shard.limitBytes = limitBytes;
  shard.updatedAt = Date.now();

  // Save compact copy to localStorage (always safe within basic quota)
  try {
    window.localStorage.setItem(`${SHARD_PREFIX}${shard.agentId}`, JSON.stringify(shard));
  } catch {
    // If localStorage is full, blur/prune oldest entries and retry once
    const trimmed = enforceBudget({ ...shard, limitBytes: Math.min(limitBytes, BASIC_SHARD_LIMIT_BYTES) });
    try {
      window.localStorage.setItem(`${SHARD_PREFIX}${shard.agentId}`, JSON.stringify(trimmed));
    } catch {
      // Rely on IndexedDB/Cache if granted
    }
  }

  // Only write to expanded device IndexedDB + Cache API when user explicitly granted permission
  if (consent === 'granted') {
    void writeShardToDeviceDb(shard);
  }
}

/**
 * Applies real day-by-day memory decay: older memories progressively become
 * shorter summaries and then faint keyword gists to make room for new knowledge.
 */
function applyDecayToEntry(entry: MemoryEntry, now: number): MemoryEntry {
  const ageDays = Math.max(0, (now - entry.lastAccessedAt) / (1000 * 60 * 60 * 24));
  const decayedClarity = Math.max(0.08, Math.pow(0.5, ageDays / HALF_LIFE_DAYS));
  const clarity = Math.min(entry.clarity, Number(decayedClarity.toFixed(3)));
  const tier = tierFromClarity(clarity);

  let text = entry.text;
  if (tier === 'resumida' && text.length > 180) {
    text = compactToSummary(text, 160);
  } else if (tier === 'borrosa' && text.length > 60) {
    text = compactToGist(text, entry.keywords);
  }

  const next: MemoryEntry = {
    ...entry,
    clarity,
    tier,
    text,
  };
  next.bytes = byteLength(JSON.stringify(next));
  return next;
}

function enforceBudget(shard: MemoryShard): MemoryShard {
  const now = Date.now();
  const limitBytes = getShardLimitBytes();
  let entries = shard.entries.map((e) => applyDecayToEntry(e, now));

  let total = entries.reduce((sum, e) => sum + e.bytes, 0);

  // Stage 1: Progressively blur lowest-clarity oldest memories when over 90% budget
  if (total > limitBytes * 0.9) {
    entries.sort((a, b) => a.clarity - b.clarity || a.lastAccessedAt - b.lastAccessedAt);
    for (let i = 0; i < entries.length && total > limitBytes * 0.85; i++) {
      const e = entries[i];
      if (e.tier === 'nitida') {
        const blurred = {
          ...e,
          clarity: Math.min(e.clarity, 0.55),
          tier: 'resumida' as MemoryClarityTier,
          text: compactToSummary(e.text, 200),
        };
        blurred.bytes = byteLength(JSON.stringify(blurred));
        total += blurred.bytes - e.bytes;
        entries[i] = blurred;
      } else if (e.tier === 'resumida') {
        const blurred = {
          ...e,
          clarity: Math.min(e.clarity, 0.25),
          tier: 'borrosa' as MemoryClarityTier,
          text: compactToGist(e.text, e.keywords),
        };
        blurred.bytes = byteLength(JSON.stringify(blurred));
        total += blurred.bytes - e.bytes;
        entries[i] = blurred;
      }
    }
  }

  // Stage 2: If still over hard limit, evict the faintest/oldest entries first
  entries.sort((a, b) => a.clarity - b.clarity || a.lastAccessedAt - b.lastAccessedAt);
  while (total > limitBytes && entries.length > 0) {
    const removed = entries.shift();
    if (removed) total -= removed.bytes;
  }

  // Keep newest / clearest first for fast display
  entries.sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);

  return {
    agentId: shard.agentId,
    entries,
    usedBytes: entries.reduce((sum, e) => sum + e.bytes, 0),
    limitBytes,
    updatedAt: now,
  };
}

/**
 * Classifies text across available AI specialists by matching domain terms so
 * every piece of a conversation is stored inside the shard matching its specialty.
 */
function pickTargetSpecialists(
  text: string,
  agents: AgentProfile[],
  primaryAgentId?: string
): Array<{ agentId: string; topicTag: string; score: number }> {
  const norm = normalizeText(text);
  const scored: Array<{ agentId: string; topicTag: string; score: number }> = [];

  for (const agent of agents) {
    const baseKeywords = SPECIALTY_KEYWORDS[agent.id] || [];
    const customKeywords = agent.isCustom
      ? extractKeywords(`${agent.role} ${agent.shortRole} ${agent.description}`, 8)
      : [];
    const kwList = [...baseKeywords, ...customKeywords];

    let score = 0;
    for (const kw of kwList) {
      if (norm.includes(normalizeText(kw))) score += 1;
    }

    if (agent.id === primaryAgentId) {
      score += 1.5;
    }

    if (score > 0) {
      scored.push({
        agentId: agent.id,
        topicTag: agent.categoryLabel || agent.shortRole,
        score,
      });
    }
  }

  if (scored.length === 0) {
    const fallback = agents.find((a) => a.id === primaryAgentId) || agents[0];
    if (fallback) {
      scored.push({
        agentId: fallback.id,
        topicTag: fallback.categoryLabel || fallback.shortRole,
        score: 1,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2); // Store in primary specialist + 1 secondary domain if relevant
}

function splitIntoTopicSegments(text: string): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 24);
  if (paragraphs.length <= 1) {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length >= 20 ? [clean] : [];
  }
  return paragraphs.slice(0, 6);
}

/**
 * Distributes a conversation snippet across matching AI specialist memory shards.
 * Automatically compresses/blurs older memories when a shard approaches its limit.
 */
export function recordDistributedMemory(params: {
  text: string;
  agents: AgentProfile[];
  primaryAgentId?: string;
  origin: string;
}): void {
  const segments = splitIntoTopicSegments(params.text);
  if (segments.length === 0) return;

  const now = Date.now();
  const touched = new Map<string, MemoryShard>();

  for (const segment of segments) {
    const targets = pickTargetSpecialists(segment, params.agents, params.primaryAgentId);
    const keywords = extractKeywords(segment, 8);
    const textForStorage = segment.length > 680 ? compactToSummary(segment, 640) : segment;

    for (const target of targets) {
      const shard = touched.get(target.agentId) || readShardLocal(target.agentId);
      const id = `mem_${now}_${Math.random().toString(36).slice(2, 7)}`;

      // Check for strong keyword overlap -> refresh existing memory clarity instead of duplicating
      const duplicateIdx = shard.entries.findIndex((existing) => {
        if (existing.keywords.length === 0 || keywords.length === 0) return false;
        const shared = existing.keywords.filter((k) => keywords.includes(k)).length;
        return shared >= 4;
      });

      if (duplicateIdx !== -1) {
        const existing = shard.entries[duplicateIdx];
        const merged: MemoryEntry = {
          ...existing,
          text: textForStorage.length >= existing.text.length ? textForStorage : existing.text,
          keywords: Array.from(new Set([...keywords, ...existing.keywords])).slice(0, 10),
          lastAccessedAt: now,
          clarity: Math.min(1, existing.clarity + 0.35),
          tier: 'nitida',
        };
        merged.bytes = byteLength(JSON.stringify(merged));
        shard.entries[duplicateIdx] = merged;
      } else {
        const entry: MemoryEntry = {
          id,
          agentId: target.agentId,
          topicTag: target.topicTag,
          text: textForStorage,
          keywords,
          createdAt: now,
          lastAccessedAt: now,
          clarity: 1,
          tier: 'nitida',
          origin: params.origin,
          bytes: 0,
        };
        entry.bytes = byteLength(JSON.stringify(entry));
        shard.entries.unshift(entry);
      }

      touched.set(target.agentId, shard);
    }
  }

  for (const shard of touched.values()) {
    const compacted = enforceBudget(shard);
    persistShard(compacted);
  }
}

/**
 * Retrieves compact relevant memories from an AI's own specialty shard
 * (marking faint/blurred memories honestly so the AI treats them carefully).
 */
export function buildMemoryContextForAgent(agentId: string, query: string): string {
  const shard = enforceBudget(readShardLocal(agentId));
  if (shard.entries.length === 0) return '';

  const queryKws = extractKeywords(query, 8);
  const scored = shard.entries
    .map((entry) => {
      const overlap = queryKws.filter((k) => entry.keywords.includes(k)).length;
      return { entry, score: overlap * 2 + entry.clarity };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .filter((x) => x.score >= 0.45);

  if (scored.length === 0) return '';

  const lines = scored.map(({ entry }) => {
    const label =
      entry.tier === 'nitida'
        ? 'claro'
        : entry.tier === 'resumida'
          ? 'resumido'
          : 'recuerdo borroso';
    return `- [${label}] ${entry.text}`;
  });

  return `[Memoria especializada previa en ${agentId}]\n${lines.join('\n')}`;
}

export async function loadMemoryOverview(agents: AgentProfile[]): Promise<MemoryOverview> {
  const consent = getDeviceStorageConsent();
  const limitBytes = getShardLimitBytes(consent);
  const shards: MemoryShard[] = [];

  for (const agent of agents) {
    let shard = readShardLocal(agent.id);
    if (consent === 'granted' && shard.entries.length === 0) {
      const fromDb = await readShardFromDeviceDb(agent.id);
      if (fromDb) shard = fromDb;
    }
    const compacted = enforceBudget({ ...shard, limitBytes });
    shards.push(compacted);
  }

  let persisted = false;
  let deviceUsageBytes: number | undefined;
  let deviceQuotaBytes: number | undefined;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (consent === 'granted' && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        deviceUsageBytes = est.usage;
        deviceQuotaBytes = est.quota;
      }
    } catch {
      // Ignore unsupported StorageManager API
    }
  }

  return {
    consent,
    persisted,
    totalUsedBytes: shards.reduce((s, sh) => s + sh.usedBytes, 0),
    totalLimitBytes: shards.reduce((s, sh) => s + sh.limitBytes, 0),
    deviceUsageBytes,
    deviceQuotaBytes,
    shards,
  };
}

export async function grantDeviceMemoryPermission(agents: AgentProfile[]): Promise<MemoryOverview> {
  setDeviceStorageConsentSync('granted');
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Permission still granted for IndexedDB + Cache API
    }
  }

  // Migrate existing localStorage shards into expanded IndexedDB + Cache API
  for (const agent of agents) {
    const localShard = readShardLocal(agent.id);
    const expanded = enforceBudget({ ...localShard, limitBytes: DEVICE_SHARD_LIMIT_BYTES });
    await writeShardToDeviceDb(expanded);
    persistShard(expanded);
  }

  return loadMemoryOverview(agents);
}

export async function revokeDeviceMemoryPermission(agents: AgentProfile[]): Promise<MemoryOverview> {
  setDeviceStorageConsentSync('denied');
  await clearDeviceMemoryStores();

  // Compact existing shards back down to basic localStorage budget
  for (const agent of agents) {
    const localShard = readShardLocal(agent.id);
    const shrunk = enforceBudget({ ...localShard, limitBytes: BASIC_SHARD_LIMIT_BYTES });
    persistShard(shrunk);
  }

  return loadMemoryOverview(agents);
}

export async function clearAgentMemoryShard(agentId: string, agents: AgentProfile[]): Promise<MemoryOverview> {
  try {
    window.localStorage.removeItem(`${SHARD_PREFIX}${agentId}`);
  } catch {
    // Ignore
  }
  if (getDeviceStorageConsent() === 'granted') {
    await writeShardToDeviceDb({
      agentId,
      entries: [],
      usedBytes: 0,
      limitBytes: DEVICE_SHARD_LIMIT_BYTES,
      updatedAt: Date.now(),
    });
  }
  return loadMemoryOverview(agents);
}

export async function clearAllMemories(agents: AgentProfile[]): Promise<MemoryOverview> {
  for (const agent of agents) {
    try {
      window.localStorage.removeItem(`${SHARD_PREFIX}${agent.id}`);
    } catch {
      // Ignore
    }
  }
  await clearDeviceMemoryStores();
  return loadMemoryOverview(agents);
}

export function blurAllMemoriesNow(agents: AgentProfile[]): void {
  const now = Date.now();
  for (const agent of agents) {
    const shard = readShardLocal(agent.id);
    if (shard.entries.length === 0) continue;
    const nextEntries = shard.entries.map((entry) => {
      const nextClarity = Math.max(0.12, Number((entry.clarity * 0.6).toFixed(3)));
      const tier = tierFromClarity(nextClarity);
      const text =
        tier === 'resumida'
          ? compactToSummary(entry.text, 220)
          : compactToGist(entry.text, entry.keywords);
      const updated: MemoryEntry = {
        ...entry,
        clarity: nextClarity,
        tier,
        text,
      };
      updated.bytes = byteLength(JSON.stringify(updated));
      return updated;
    });
    persistShard(enforceBudget({ ...shard, entries: nextEntries, updatedAt: now }));
  }
}
