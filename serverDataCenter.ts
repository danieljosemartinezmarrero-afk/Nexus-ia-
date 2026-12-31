import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEXUS_AGENTS } from './src/shared/agents.ts';
import { estimateTokens, redactSecrets } from './serverCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type DataCategory =
  | 'coordinacion'
  | 'codigo'
  | 'investigacion'
  | 'matematicas'
  | 'creatividad'
  | 'idiomas'
  | 'estrategia'
  | 'aprendizaje'
  | 'visual'
  | 'general';

export type DataRecordKind =
  | 'chat'
  | 'collab_initial'
  | 'collab_revision'
  | 'collab_synthesis'
  | 'compare'
  | 'manual';

export type VerificationStatus = 'verificada' | 'pendiente' | 'contradictoria';

export type ReadScope = 'all' | 'own_and_category' | 'own_only' | 'none';

export type RelationType = 'relacionado' | 'corrobora' | 'amplia' | 'contradice';

export interface DataSourceMeta {
  kind: DataRecordKind;
  agentId: string;
  agentName: string;
  providerLabel: string;
  model: string;
  conversationId?: string;
  sessionId?: string;
  round?: number;
  promptContext?: string;
}

export interface DataCenterRawRecord {
  id: string;
  contentHash: string;
  createdAt: number;
  source: DataSourceMeta;
  title: string;
  fullContent: string; // Immutable complete original text (redacted for secrets only)
  category: DataCategory;
  tags: string[];
  duplicateOfId?: string;
  similarityScore?: number;
  charCount: number;
  estimatedTokens: number;
}

export interface NumericFact {
  value: string;
  num: number;
  unit: string;
  context: string;
}

export interface KnowledgeRelation {
  targetNodeId: string;
  type: RelationType;
  score: number;
  reason: string;
}

export interface KnowledgeNode {
  id: string;
  canonicalRawId: string;
  linkedRawIds: string[];
  sourceAgents: Array<{ agentId: string; agentName: string; kind: DataRecordKind; at: number }>;
  primaryCategory: DataCategory;
  categories: DataCategory[];
  title: string;
  summary: string;
  statement: string;
  keywords: string[];
  vector: Record<string, number>;
  numericFacts: NumericFact[];
  polarity: 'positiva' | 'negativa' | 'neutra';
  verificationStatus: VerificationStatus;
  verificationReason: string;
  manualVerification?: boolean;
  verifiedAt?: number;
  verifiedBy?: string;
  createdAt: number;
  updatedAt: number;
  accessCount: number;
  lastAccessedAt: number;
  relations: KnowledgeRelation[];
}

export interface DataConflict {
  id: string;
  nodeAId: string;
  nodeBId: string;
  rawAId: string;
  rawBId: string;
  topic: string;
  reason: string;
  severity: 'alta' | 'media';
  detectedAt: number;
  status: 'abierta' | 'resuelta';
  resolutionNote?: string;
  resolvedAt?: number;
  source: 'automatica' | 'debate_cruzado';
}

export interface DataCenterPermission {
  agentId: string;
  agentName: string;
  readScope: ReadScope;
  allowedCategories: DataCategory[];
  canWrite: boolean;
  onlyVerified: boolean;
  queryCount: number;
  writeCount: number;
  lastQueryAt?: number;
}

interface DataCenterStore {
  version: number;
  updatedAt: number;
  rawRecords: DataCenterRawRecord[];
  knowledgeNodes: KnowledgeNode[];
  conflicts: DataConflict[];
  permissions: Record<string, DataCenterPermission>;
}

interface InvertedIndexes {
  byCategory: Record<string, string[]>;
  byAgent: Record<string, string[]>;
  byTag: Record<string, string[]>;
  byStatus: Record<VerificationStatus, string[]>;
}

export const ALL_DATA_CATEGORIES: DataCategory[] = [
  'coordinacion',
  'codigo',
  'investigacion',
  'matematicas',
  'creatividad',
  'idiomas',
  'estrategia',
  'aprendizaje',
  'visual',
  'general',
];

export const DATA_CATEGORY_LABELS: Record<DataCategory, string> = {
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

const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'nexus-datacenter.json');
const MAX_RAW_RECORDS = 1500;
const MAX_KNOWLEDGE_NODES = 1000;

const CATEGORY_KEYWORDS: Record<DataCategory, string[]> = {
  codigo: [
    'codigo', 'programacion', 'typescript', 'javascript', 'python', 'sql', 'api', 'funcion',
    'error', 'bug', 'react', 'node', 'html', 'css', 'servidor', 'database', 'docker', 'git',
    'endpoint', 'json', 'algoritmo', 'software', 'compile', 'script', 'backend', 'frontend',
    'hook', 'postgres', 'sqlite', 'mongodb', 'express', 'vite', 'interfaz', 'arquitectura',
  ],
  matematicas: [
    'matematicas', 'calculo', 'ecuacion', 'logica', 'probabilidad', 'estadistica', 'porcentaje',
    'formula', 'algebra', 'geometria', 'teorema', 'promedio', 'derivada', 'integral', 'bayes',
    'matriz', 'interes compuesto', 'tasa', 'fraccion', 'ratio', 'fisica', 'demostracion',
  ],
  creatividad: [
    'historia', 'cuento', 'poema', 'novela', 'personaje', 'escena', 'creativo', 'redaccion',
    'guion', 'dialogo', 'estilo', 'narrativa', 'copy', 'copywriting', 'eslogan', 'slogan',
    'literatura', 'metafora', 'campaña', 'anuncio', 'correo persuasivo', 'portada',
  ],
  idiomas: [
    'traduce', 'traducir', 'traduccion', 'ingles', 'frances', 'aleman', 'portugues', 'italiano',
    'idioma', 'gramatica', 'ortografia', 'pronunciacion', 'sinonimo', 'registro formal', 'verbo',
  ],
  estrategia: [
    'negocio', 'estrategia', 'empresa', 'venta', 'ventas', 'precio', 'pricing', 'presupuesto',
    'costo', 'coste', 'roi', 'mercado', 'cliente', 'marketing', 'inversion', 'ingreso',
    'emprender', 'monetizar', 'margen', 'competencia', 'rentabilidad', 'okr', 'kpi', 'foda',
    'proveedor', 'producto', 'lanzamiento',
  ],
  aprendizaje: [
    'aprender', 'explica', 'ensena', 'analogia', 'curso', 'estudio', 'estudiar', 'concepto',
    'principiante', 'tutorial', 'paso a paso', 'clase', 'guia', 'practica', 'ejercicio', 'examen',
  ],
  investigacion: [
    'compara', 'comparar', 'comparativa', 'ventajas', 'desventajas', 'riesgo', 'riesgos',
    'analisis', 'investiga', 'investigacion', 'evalua', 'diferencia', 'pros', 'contras',
    'alternativa', 'evidencia', 'fuente', 'reporte', 'estudio de caso', 'hallazgo', 'tabla',
  ],
  visual: [
    'http', 'https', 'url', 'enlace', 'imagen', 'foto', 'captura', 'pantalla', 'diseño',
    'visual', 'sitio web', 'pagina web', 'articulo', 'pdf', 'colores', 'tipografia',
  ],
  coordinacion: [
    'agenda', 'horario', 'rutina', 'prioridad', 'tarea', 'semana', 'organiza', 'organizar',
    'coordinacion', 'objetivo', 'metas', 'cronograma', 'calendario', 'planificacion', 'sintesis',
    'resumen', 'plan semanal', 'reunion', 'hoja de ruta',
  ],
  general: [],
};

// Lightweight bilingual semantic synonym groups for conceptual search matching
const SEMANTIC_SYNONYMS: string[][] = [
  ['codigo', 'programacion', 'software', 'desarrollo', 'script', 'app', 'sistema'],
  ['database', 'base', 'datos', 'sql', 'postgres', 'sqlite', 'mongodb', 'almacenamiento', 'registro'],
  ['precio', 'coste', 'costo', 'presupuesto', 'inversion', 'tarifa', 'dinero', 'valor', 'gasto'],
  ['velocidad', 'rapido', 'latencia', 'rendimiento', 'performance', 'tiempo', 'respuesta'],
  ['seguridad', 'clave', 'token', 'proteccion', 'privacidad', 'cifrado', 'permiso', 'acceso'],
  ['error', 'fallo', 'problema', 'bug', 'excepcion', 'caida', 'interrupcion'],
  ['riesgo', 'desventaja', 'contra', 'limitacion', 'peligro', 'advertencia'],
  ['ventaja', 'beneficio', 'pro', 'mejora', 'oportunidad', 'fortaleza'],
  ['ia', 'inteligencia', 'modelo', 'agente', 'asistente', 'proveedor'],
  ['resumen', 'sintesis', 'conclusion', 'extracto', 'esencial', 'compendio'],
  ['memoria', 'historial', 'archivo', 'contexto', 'conocimiento', 'dato', 'recuerdo'],
  ['contradiccion', 'conflicto', 'discrepancia', 'opuesto', 'diferencia', 'incoherencia'],
  ['web', 'navegador', 'pagina', 'sitio', 'enlace', 'url', 'pwa'],
  ['movil', 'celular', 'telefono', 'android', 'apk', 'nativa'],
  ['cliente', 'usuario', 'consumidor', 'audiencia', 'publico'],
  ['plan', 'hoja', 'ruta', 'estrategia', 'cronograma', 'agenda', 'objetivo'],
  ['prueba', 'test', 'verificacion', 'comprobar', 'validar', 'evidencia', 'confirmar'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SEMANTIC_SYNONYMS) {
  for (const term of group) {
    SYNONYM_LOOKUP.set(term, group);
  }
}

const STOP_WORDS = new Set([
  'para', 'como', 'pero', 'sobre', 'entre', 'hasta', 'desde', 'cuando', 'donde', 'quien',
  'esta', 'este', 'estos', 'estas', 'todo', 'toda', 'todos', 'todas', 'algo', 'nada', 'mucho',
  'poco', 'mas', 'menos', 'muy', 'solo', 'puede', 'puedes', 'hacer', 'tener', 'estar', 'sera',
  'sido', 'esto', 'esos', 'esas', 'aqui', 'porque', 'tambien', 'bien', 'mal', 'unos', 'unas',
  'que', 'con', 'sin', 'por', 'del', 'las', 'los', 'sus', 'mis', 'tus', 'nos', 'les', 'fue',
  'son', 'una', 'uno', 'hay', 'ser', 'ver', 'eso', 'ese', 'esa', 'cada', 'cual', 'cuales',
  'ademas', 'aunque', 'mientras', 'entonces', 'siempre', 'nunca', 'hacia', 'segun', 'bajo',
]);

const POSITIVE_MARKERS = [
  'conviene', 'recomendable', 'recomendado', 'es mejor', 'si es', 'permitido', 'permite',
  'seguro', 'funciona', 'verdadero', 'correcto', 'viable', 'rentable', 'efectivo', 'obligatorio',
  'debe usarse', 'vale la pena',
];

const NEGATIVE_MARKERS = [
  'no conviene', 'no recomendable', 'no recomendado', 'no es mejor', 'no es', 'prohibido',
  'impide', 'no permite', 'inseguro', 'no funciona', 'falso', 'incorrecto', 'inviable',
  'no rentable', 'inefectivo', 'innecesario', 'no debe', 'evitar', 'no vale la pena',
];

const AGENT_DEFAULT_CATEGORY: Record<string, DataCategory> = {
  'nexus-core': 'coordinacion',
  atlas: 'codigo',
  lira: 'creatividad',
  solido: 'matematicas',
  krono: 'estrategia',
  mentor: 'aprendizaje',
  pulso: 'coordinacion',
  vega: 'investigacion',
  orbita: 'visual',
  poliglota: 'idiomas',
};

function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(normalize(text).replace(/\s+/g, ' ').trim()).digest('hex');
}

function tokenize(raw: string): string[] {
  return normalize(raw)
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function extractTags(raw: string, max = 10): string[] {
  const tokens = tokenize(raw).filter((w) => w.length >= 4);
  const counts = new Map<string, number>();
  for (const t of tokens) {
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => w);
}

/**
 * Builds a normalized semantic vector with light synonym expansion so conceptually
 * related queries match even when exact words differ.
 */
function buildSemanticVector(text: string, expandSynonyms = true): Record<string, number> {
  const tokens = tokenize(text);
  const rawCounts = new Map<string, number>();
  for (const t of tokens) {
    rawCounts.set(t, (rawCounts.get(t) || 0) + 1);
  }

  const weights = new Map<string, number>();
  for (const [t, count] of rawCounts.entries()) {
    // Sublinear TF prevents repeated boilerplate from drowning out key domain concepts
    const tf = 1 + Math.log(count);
    weights.set(t, tf);
    if (expandSynonyms) {
      let group = SYNONYM_LOOKUP.get(t);
      if (!group) {
        for (const [term, g] of SYNONYM_LOOKUP.entries()) {
          if (term.length >= 5 && t.startsWith(term)) {
            group = g;
            break;
          }
        }
      }
      if (group) {
        const canonical = group[0];
        weights.set(`~${canonical}`, (weights.get(`~${canonical}`) || 0) + tf * 0.75);
      }
    }
  }

  let normSq = 0;
  for (const v of weights.values()) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;

  const out: Record<string, number> = {};
  const top = Array.from(weights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 64);
  for (const [k, v] of top) {
    out[k] = Number((v / norm).toFixed(4));
  }
  return out;
}

function cosineSimilarity(a: Record<string, number>, b: Record<string, number>): number {
  let dot = 0;
  for (const k of Object.keys(a)) {
    if (k in b) dot += a[k] * b[k];
  }
  return Math.min(1, Math.max(0, dot));
}

function classifyCategories(text: string, agentId: string): DataCategory[] {
  const norm = normalize(text);
  const scored: Array<{ cat: DataCategory; score: number }> = [];

  for (const cat of ALL_DATA_CATEGORIES) {
    if (cat === 'general') continue;
    const kws = CATEGORY_KEYWORDS[cat];
    let score = 0;
    for (const kw of kws) {
      if (norm.includes(kw)) score += 1;
    }
    if (AGENT_DEFAULT_CATEGORY[agentId] === cat) {
      score += 1.6;
    }
    if (score > 0) scored.push({ cat, score });
  }

  if (scored.length === 0) {
    const fallback = AGENT_DEFAULT_CATEGORY[agentId] || 'general';
    return [fallback];
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((s) => s.cat);
}

function deriveTitle(text: string, promptContext?: string): string {
  const candidate = (promptContext || text).replace(/\s+/g, ' ').trim();
  const firstSentence = candidate.split(/(?<=[.!?])\s+/)[0] || candidate;
  return firstSentence.length > 76 ? `${firstSentence.slice(0, 75).trim()}…` : firstSentence;
}

function deriveSummary(text: string, maxChars = 280): string {
  const clean = text.replace(/```[\s\S]*?```/g, '[bloque de código]').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length >= 2) {
    const joined = `${sentences[0]} ${sentences[sentences.length - 1]}`.trim();
    if (joined.length <= maxChars) return joined;
    return `${joined.slice(0, maxChars).replace(/\s+\S*$/, '')}…`;
  }
  return `${clean.slice(0, maxChars).replace(/\s+\S*$/, '')}…`;
}

function detectPolarity(text: string): 'positiva' | 'negativa' | 'neutra' {
  const norm = normalize(text.slice(0, 900));
  let pos = 0;
  let neg = 0;
  for (const m of NEGATIVE_MARKERS) {
    if (norm.includes(m)) neg += 1;
  }
  for (const m of POSITIVE_MARKERS) {
    if (norm.includes(m)) pos += 1;
  }
  if (neg >= 1 && neg >= pos) return 'negativa';
  if (pos >= 1 && pos > neg) return 'positiva';
  return 'neutra';
}

function extractNumericFacts(text: string): NumericFact[] {
  const norm = normalize(text).slice(0, 1600);
  const pattern =
    /\b(\d{1,6}(?:[.,]\d{1,2})?)\s*(%|por ciento|anos|meses|dias|horas|minutos|segundos|ms|usd|dolares|euros|gb|mb|kb|tb|veces)(?=$|[\s.,;:!?)])/g;
  const out: NumericFact[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(norm)) !== null && out.length < 8) {
    const rawNum = match[1].replace(',', '.');
    const num = Number.parseFloat(rawNum);
    if (!Number.isFinite(num)) continue;
    let unit = match[2];
    if (unit === 'por ciento') unit = '%';
    if (unit === 'dolares') unit = 'usd';
    const start = Math.max(0, match.index - 28);
    const end = Math.min(norm.length, match.index + match[0].length + 28);
    const context = norm.slice(start, end).trim();
    const key = `${rawNum}:${unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ value: `${rawNum} ${unit}`, num, unit, context });
  }
  return out;
}

function defaultPermissions(): Record<string, DataCenterPermission> {
  const perms: Record<string, DataCenterPermission> = {};
  for (const agent of NEXUS_AGENTS) {
    const globalReader = agent.id === 'nexus-core' || agent.id === 'vega';
    const defaultCat = AGENT_DEFAULT_CATEGORY[agent.id] || 'general';
    perms[agent.id] = {
      agentId: agent.id,
      agentName: agent.name,
      readScope: globalReader ? 'all' : 'own_and_category',
      allowedCategories: globalReader
        ? [...ALL_DATA_CATEGORIES]
        : Array.from(new Set([defaultCat, 'coordinacion', 'general'])),
      canWrite: true,
      onlyVerified: false,
      queryCount: 0,
      writeCount: 0,
    };
  }
  return perms;
}

let memoryStore: DataCenterStore | null = null;
let indexes: InvertedIndexes = {
  byCategory: {},
  byAgent: {},
  byTag: {},
  byStatus: { verificada: [], pendiente: [], contradictoria: [] },
};

function rebuildIndexes(store: DataCenterStore): void {
  const next: InvertedIndexes = {
    byCategory: {},
    byAgent: {},
    byTag: {},
    byStatus: { verificada: [], pendiente: [], contradictoria: [] },
  };

  const pushUnique = (bucket: Record<string, string[]>, key: string, nodeId: string) => {
    if (!bucket[key]) bucket[key] = [];
    if (!bucket[key].includes(nodeId)) bucket[key].push(nodeId);
  };

  for (const node of store.knowledgeNodes) {
    for (const cat of node.categories) pushUnique(next.byCategory, cat, node.id);
    for (const src of node.sourceAgents) pushUnique(next.byAgent, src.agentId, node.id);
    for (const tag of node.keywords) pushUnique(next.byTag, tag, node.id);
    next.byStatus[node.verificationStatus].push(node.id);
  }

  indexes = next;
}

function loadStore(): DataCenterStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DataCenterStore>;
      if (Array.isArray(parsed.rawRecords) && Array.isArray(parsed.knowledgeNodes)) {
        const mergedPerms = { ...defaultPermissions(), ...(parsed.permissions || {}) };
        memoryStore = {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          rawRecords: parsed.rawRecords,
          knowledgeNodes: parsed.knowledgeNodes,
          conflicts: Array.isArray(parsed.conflicts) ? parsed.conflicts : [],
          permissions: mergedPerms,
        };
        rebuildIndexes(memoryStore);
        return memoryStore;
      }
    }
  } catch (err) {
    console.warn(
      '[DataCenter] No se pudo leer el archivo previo, iniciando almacén limpio:',
      redactSecrets(err instanceof Error ? err.message : String(err))
    );
  }

  memoryStore = {
    version: 1,
    updatedAt: Date.now(),
    rawRecords: [],
    knowledgeNodes: [],
    conflicts: [],
    permissions: defaultPermissions(),
  };
  rebuildIndexes(memoryStore);
  return memoryStore;
}

function saveStore(store: DataCenterStore): void {
  store.updatedAt = Date.now();
  rebuildIndexes(store);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store), 'utf-8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.warn(
      '[DataCenter] Error al guardar en disco:',
      redactSecrets(err instanceof Error ? err.message : String(err))
    );
  }
}

function ensurePermission(store: DataCenterStore, agentId: string, agentName?: string): DataCenterPermission {
  if (!store.permissions[agentId]) {
    const defaultCat = AGENT_DEFAULT_CATEGORY[agentId] || 'general';
    store.permissions[agentId] = {
      agentId,
      agentName: agentName || agentId,
      readScope: 'own_and_category',
      allowedCategories: Array.from(new Set([defaultCat, 'coordinacion', 'general'])),
      canWrite: true,
      onlyVerified: false,
      queryCount: 0,
      writeCount: 0,
    };
  }
  return store.permissions[agentId];
}

function addRelation(
  node: KnowledgeNode,
  targetNodeId: string,
  type: RelationType,
  score: number,
  reason: string
): void {
  if (node.id === targetNodeId) return;
  const existingIdx = node.relations.findIndex((r) => r.targetNodeId === targetNodeId);
  const rel: KnowledgeRelation = {
    targetNodeId,
    type,
    score: Number(score.toFixed(3)),
    reason,
  };
  if (existingIdx !== -1) {
    // Never downgrade a contradiction relation automatically
    if (node.relations[existingIdx].type === 'contradice' && type !== 'contradice') return;
    node.relations[existingIdx] = rel;
  } else {
    node.relations.unshift(rel);
    if (node.relations.length > 10) node.relations.length = 10;
  }
}

function detectNodeConflict(
  a: KnowledgeNode,
  b: KnowledgeNode,
  similarity: number
): { topic: string; reason: string; severity: 'alta' | 'media' } | null {
  if (similarity < 0.22) return null;
  const keywordOverlap = a.keywords.filter((k) => b.keywords.includes(k));
  const vectorOverlap = Object.keys(a.vector).filter(
    (k) => !k.startsWith('~') && k.length >= 4 && k in b.vector && !keywordOverlap.includes(k)
  );
  const sharedKeywords = [...keywordOverlap, ...vectorOverlap];
  if (sharedKeywords.length < 2) return null;

  // Check 1: Numeric fact mismatch on same unit when texts talk about the same topic
  for (const fa of a.numericFacts) {
    for (const fb of b.numericFacts) {
      if (fa.unit !== fb.unit) continue;
      if (Math.abs(fa.num - fb.num) === 0) continue;
      const denom = Math.max(Math.abs(fa.num), Math.abs(fb.num), 1);
      const relativeDiff = Math.abs(fa.num - fb.num) / denom;
      if (relativeDiff >= 0.25 && similarity >= 0.3) {
        return {
          topic: sharedKeywords.slice(0, 3).join(', '),
          reason: `Cifras distintas sobre "${sharedKeywords[0]}": un registro indica ${fa.value} y otro indica ${fb.value}.`,
          severity: relativeDiff >= 0.5 ? 'alta' : 'media',
        };
      }
    }
  }

  // Check 2: Opposite polarity on strongly overlapping statements
  if (
    similarity >= 0.42 &&
    sharedKeywords.length >= 3 &&
    ((a.polarity === 'positiva' && b.polarity === 'negativa') ||
      (a.polarity === 'negativa' && b.polarity === 'positiva'))
  ) {
    return {
      topic: sharedKeywords.slice(0, 3).join(', '),
      reason: `Posturas opuestas sobre "${sharedKeywords.slice(0, 2).join(' / ')}" entre dos registros relacionados.`,
      severity: 'media',
    };
  }

  return null;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

export interface IngestRecordInput {
  content: string;
  source: DataSourceMeta;
  title?: string;
  categories?: DataCategory[];
  verificationStatus?: VerificationStatus;
  verificationReason?: string;
  skipWritePermissionCheck?: boolean;
}

export interface IngestRecordResult {
  rawRecord: DataCenterRawRecord;
  node: KnowledgeNode;
  wasDuplicate: boolean;
  newConflicts: DataConflict[];
}

/**
 * Ingests a complete original record into the immutable raw archive AND links/indexes
 * it inside the shared knowledge graph (deduplicating without ever deleting originals).
 */
export function ingestDataCenterRecord(input: IngestRecordInput): IngestRecordResult | null {
  const cleanFull = redactSecrets(typeof input.content === 'string' ? input.content.trim() : '');
  if (cleanFull.length < 24) return null;

  const store = loadStore();
  const perm = ensurePermission(store, input.source.agentId, input.source.agentName);
  if (!input.skipWritePermissionCheck && !perm.canWrite) {
    return null;
  }

  const now = Date.now();
  const safePromptContext = input.source.promptContext
    ? redactSecrets(input.source.promptContext).slice(0, 600)
    : undefined;
  const contentHash = sha256(cleanFull);
  const categories =
    input.categories && input.categories.length > 0
      ? input.categories
      : classifyCategories(`${safePromptContext || ''} ${cleanFull}`, input.source.agentId);
  const tags = extractTags(`${safePromptContext || ''} ${cleanFull}`, 10);
  const title = deriveTitle(input.title || cleanFull, safePromptContext);
  const summary = deriveSummary(cleanFull, 280);
  const vector = buildSemanticVector(`${title} ${tags.join(' ')} ${cleanFull}`);
  const numericFacts = extractNumericFacts(cleanFull);
  const polarity = detectPolarity(cleanFull);

  // 1. Check exact hash match & high semantic overlap BEFORE appending raw record
  const exactMatchRaw = store.rawRecords.find((r) => r.contentHash === contentHash);
  let targetNode: KnowledgeNode | undefined;
  let wasDuplicate = false;
  let bestSim = 0;

  if (exactMatchRaw) {
    wasDuplicate = true;
    bestSim = 1;
    targetNode = store.knowledgeNodes.find(
      (n) => n.canonicalRawId === exactMatchRaw.id || n.linkedRawIds.includes(exactMatchRaw.id)
    );
  } else {
    let bestCandidate: KnowledgeNode | undefined;
    for (const node of store.knowledgeNodes) {
      const sim = cosineSimilarity(vector, node.vector);
      if (sim > bestSim) {
        bestSim = sim;
        bestCandidate = node;
      }
    }
    // High semantic similarity without contradiction -> link as duplicate preserving BOTH originals
    if (bestCandidate && bestSim >= 0.72) {
      const conflictProbe = detectNodeConflict(
        {
          ...bestCandidate,
          keywords: tags,
          numericFacts,
          polarity,
        },
        bestCandidate,
        bestSim
      );
      if (!conflictProbe) {
        wasDuplicate = true;
        targetNode = bestCandidate;
      }
    }
  }

  // 2. ALWAYS append the immutable complete original record to rawRecords
  const rawRecord: DataCenterRawRecord = {
    id: makeId('raw'),
    contentHash,
    createdAt: now,
    source: {
      ...input.source,
      promptContext: safePromptContext,
    },
    title,
    fullContent: cleanFull,
    category: categories[0],
    tags,
    duplicateOfId:
      wasDuplicate && targetNode ? targetNode.canonicalRawId : exactMatchRaw?.id,
    similarityScore: wasDuplicate ? Number(bestSim.toFixed(3)) : undefined,
    charCount: cleanFull.length,
    estimatedTokens: estimateTokens(cleanFull),
  };

  store.rawRecords.unshift(rawRecord);
  if (store.rawRecords.length > MAX_RAW_RECORDS) {
    store.rawRecords.length = MAX_RAW_RECORDS;
  }

  const newConflicts: DataConflict[] = [];

  if (targetNode) {
    // Link new raw record without destroying prior record or summary
    if (!targetNode.linkedRawIds.includes(rawRecord.id)) {
      targetNode.linkedRawIds.push(rawRecord.id);
    }
    const alreadyFromAgent = targetNode.sourceAgents.some(
      (s) => s.agentId === input.source.agentId && s.kind === input.source.kind
    );
    if (!alreadyFromAgent) {
      targetNode.sourceAgents.push({
        agentId: input.source.agentId,
        agentName: input.source.agentName,
        kind: input.source.kind,
        at: now,
      });
    }
    targetNode.categories = Array.from(new Set([...targetNode.categories, ...categories])).slice(0, 3);
    targetNode.keywords = Array.from(new Set([...targetNode.keywords, ...tags])).slice(0, 14);
    targetNode.updatedAt = now;

    // Upgrade verification automatically when >= 2 distinct AIs corroborate without open contradiction
    const distinctAgents = new Set(targetNode.sourceAgents.map((s) => s.agentId));
    if (
      !targetNode.manualVerification &&
      targetNode.verificationStatus === 'pendiente' &&
      distinctAgents.size >= 2
    ) {
      targetNode.verificationStatus = 'verificada';
      targetNode.verificationReason = `Corroborada por ${distinctAgents.size} IAs distintas (${Array.from(distinctAgents).join(', ')}).`;
      targetNode.verifiedAt = now;
      targetNode.verifiedBy = 'consenso-multiagente';
    }
  } else {
    // Create new indexed knowledge node pointing strictly to rawRecord as canonical original
    const defaultStatus: VerificationStatus =
      input.verificationStatus ??
      (input.source.kind === 'manual' ? 'verificada' : 'pendiente');
    const defaultReason =
      input.verificationReason ??
      (input.source.kind === 'manual'
        ? 'Registrada manualmente como referencia verificada.'
        : input.source.kind === 'collab_synthesis'
          ? 'Síntesis multiagente; pendiente de validación adicional o contraste.'
          : 'Pendiente de comprobación cruzada con otra fuente o IA.');

    const node: KnowledgeNode = {
      id: makeId('kn'),
      canonicalRawId: rawRecord.id,
      linkedRawIds: [rawRecord.id],
      sourceAgents: [
        {
          agentId: input.source.agentId,
          agentName: input.source.agentName,
          kind: input.source.kind,
          at: now,
        },
      ],
      primaryCategory: categories[0],
      categories,
      title,
      summary,
      statement: cleanFull.slice(0, 420),
      keywords: tags,
      vector,
      numericFacts,
      polarity,
      verificationStatus: defaultStatus,
      verificationReason: defaultReason,
      manualVerification: input.source.kind === 'manual' || Boolean(input.verificationStatus === 'verificada'),
      verifiedAt: defaultStatus === 'verificada' ? now : undefined,
      verifiedBy:
        defaultStatus === 'verificada'
          ? input.source.kind === 'manual'
            ? 'usuario'
            : input.source.agentId
          : undefined,
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
      lastAccessedAt: now,
      relations: [],
    };

    // Build semantic relations & detect contradictions against existing nodes
    const candidates = store.knowledgeNodes
      .slice(0, 180)
      .map((existing) => ({ existing, sim: cosineSimilarity(node.vector, existing.vector) }))
      .filter((c) => c.sim >= 0.2)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 6);

    for (const { existing, sim } of candidates) {
      const conflict = detectNodeConflict(node, existing, sim);
      if (conflict) {
        const conflictRec: DataConflict = {
          id: makeId('cnf'),
          nodeAId: existing.id,
          nodeBId: node.id,
          rawAId: existing.canonicalRawId,
          rawBId: node.canonicalRawId,
          topic: conflict.topic,
          reason: conflict.reason,
          severity: conflict.severity,
          detectedAt: now,
          status: 'abierta',
          source: 'automatica',
        };
        store.conflicts.unshift(conflictRec);
        newConflicts.push(conflictRec);

        addRelation(node, existing.id, 'contradice', sim, conflict.reason);
        addRelation(existing, node.id, 'contradice', sim, conflict.reason);

        if (!node.manualVerification) {
          node.verificationStatus = 'contradictoria';
          node.verificationReason = `Contradicción detectada: ${conflict.reason}`;
        }
        if (!existing.manualVerification) {
          existing.verificationStatus = 'contradictoria';
          existing.verificationReason = `Contradicción detectada: ${conflict.reason}`;
        }
      } else {
        const relType: RelationType =
          sim >= 0.5 ? 'corrobora' : sim >= 0.34 ? 'amplia' : 'relacionado';
        const reason =
          relType === 'corrobora'
            ? `Alta afinidad semántica (${Math.round(sim * 100)}%).`
            : relType === 'amplia'
              ? `Amplía el mismo tema (${Math.round(sim * 100)}%).`
              : `Tema relacionado (${Math.round(sim * 100)}%).`;
        addRelation(node, existing.id, relType, sim, reason);
        addRelation(existing, node.id, relType, sim, reason);

        if (
          relType === 'corrobora' &&
          !existing.manualVerification &&
          existing.verificationStatus === 'pendiente' &&
          existing.sourceAgents.some((s) => s.agentId !== input.source.agentId)
        ) {
          existing.verificationStatus = 'verificada';
          existing.verificationReason = `Confirmada por ${input.source.agentName} y ${existing.sourceAgents[0].agentName}.`;
          existing.verifiedAt = now;
          existing.verifiedBy = 'consenso-multiagente';
        }
      }
    }

    store.knowledgeNodes.unshift(node);
    if (store.knowledgeNodes.length > MAX_KNOWLEDGE_NODES) {
      store.knowledgeNodes.length = MAX_KNOWLEDGE_NODES;
    }
    targetNode = node;
  }

  perm.writeCount += 1;
  saveStore(store);

  return { rawRecord, node: targetNode, wasDuplicate, newConflicts };
}

/**
 * Registers explicit contradictions detected during Nexus Core cross-analysis debates.
 */
export function recordDebateContradictions(params: {
  sessionId: string;
  contradictions: Array<{ topic: string; description: string; agentsInvolved: string[] }>;
  nodeIdsByAgentName: Map<string, string>;
}): number {
  if (!params.contradictions.length) return 0;
  const store = loadStore();
  let added = 0;

  for (const c of params.contradictions.slice(0, 6)) {
    const involvedNodes: KnowledgeNode[] = [];
    for (const name of c.agentsInvolved || []) {
      const nodeId = params.nodeIdsByAgentName.get(name);
      if (nodeId) {
        const found = store.knowledgeNodes.find((n) => n.id === nodeId);
        if (found) involvedNodes.push(found);
      }
    }
    if (involvedNodes.length < 2) continue;

    const [nodeA, nodeB] = involvedNodes;
    const exists = store.conflicts.some(
      (cf) =>
        (cf.nodeAId === nodeA.id && cf.nodeBId === nodeB.id) ||
        (cf.nodeAId === nodeB.id && cf.nodeBId === nodeA.id)
    );
    if (exists) continue;

    const conflict: DataConflict = {
      id: makeId('cnf'),
      nodeAId: nodeA.id,
      nodeBId: nodeB.id,
      rawAId: nodeA.canonicalRawId,
      rawBId: nodeB.canonicalRawId,
      topic: redactSecrets(c.topic || 'Discrepancia técnica').slice(0, 100),
      reason: redactSecrets(c.description || 'Diferencia detectada en contraste multiagente.').slice(0, 320),
      severity: 'alta',
      detectedAt: Date.now(),
      status: 'abierta',
      source: 'debate_cruzado',
    };
    store.conflicts.unshift(conflict);
    addRelation(nodeA, nodeB.id, 'contradice', 0.8, conflict.reason);
    addRelation(nodeB, nodeA.id, 'contradice', 0.8, conflict.reason);
    if (!nodeA.manualVerification) {
      nodeA.verificationStatus = 'contradictoria';
      nodeA.verificationReason = `Contradicción detectada: ${conflict.topic}`;
    }
    if (!nodeB.manualVerification) {
      nodeB.verificationStatus = 'contradictoria';
      nodeB.verificationReason = `Contradicción detectada: ${conflict.topic}`;
    }
    added += 1;
  }

  if (added > 0) saveStore(store);
  return added;
}

function canAgentReadNode(perm: DataCenterPermission, node: KnowledgeNode): boolean {
  if (perm.readScope === 'none') return false;
  if (perm.onlyVerified && node.verificationStatus !== 'verificada') return false;

  const isOwn = node.sourceAgents.some((s) => s.agentId === perm.agentId);
  if (perm.readScope === 'own_only') return isOwn;

  if (perm.readScope === 'all') {
    if (perm.allowedCategories.length === 0) return true;
    return isOwn || node.categories.some((c) => perm.allowedCategories.includes(c));
  }

  // 'own_and_category'
  if (isOwn) return true;
  return node.categories.some((c) => perm.allowedCategories.includes(c));
}

export interface SearchDataCenterParams {
  query?: string;
  category?: DataCategory | 'all';
  status?: VerificationStatus | 'all';
  agentId?: string;
  forAgentId?: string;
  limit?: number;
}

export interface EnrichedKnowledgeNode extends Omit<KnowledgeNode, 'vector'> {
  score: number;
  duplicateCount: number;
  canonicalOrigin: DataSourceMeta | null;
}

export function searchDataCenter(params: SearchDataCenterParams): {
  results: EnrichedKnowledgeNode[];
  totalMatched: number;
  usedPermissionScope?: ReadScope;
} {
  const store = loadStore();
  const limit = Math.min(80, Math.max(1, params.limit ?? 30));
  const q = (params.query || '').trim();
  const queryVector = q ? buildSemanticVector(q, true) : null;
  const queryLower = normalize(q);

  let perm: DataCenterPermission | undefined;
  if (params.forAgentId) {
    perm = ensurePermission(store, params.forAgentId);
    perm.queryCount += 1;
    perm.lastQueryAt = Date.now();
  }

  // Use inverted index to narrow candidates fast when filters are active
  let candidateIds: Set<string> | null = null;
  const applyFilter = (current: Set<string> | null, list: string[]): Set<string> => {
    const next = new Set(list);
    if (current === null) return next;
    const out = new Set<string>();
    for (const id of current) {
      if (next.has(id)) out.add(id);
    }
    return out;
  };

  if (params.category && params.category !== 'all') {
    candidateIds = applyFilter(candidateIds, indexes.byCategory[params.category] || []);
  }
  if (params.status && params.status !== 'all') {
    candidateIds = applyFilter(candidateIds, indexes.byStatus[params.status] || []);
  }
  if (params.agentId && params.agentId !== 'all') {
    candidateIds = applyFilter(candidateIds, indexes.byAgent[params.agentId] || []);
  }

  const rawMap = new Map(store.rawRecords.map((r) => [r.id, r]));

  const scored: Array<{ node: KnowledgeNode; score: number }> = [];
  for (const node of store.knowledgeNodes) {
    if (candidateIds !== null && !candidateIds.has(node.id)) continue;
    if (perm && !canAgentReadNode(perm, node)) continue;

    let score = 0.25;
    if (queryVector) {
      const semSim = cosineSimilarity(queryVector, node.vector);
      const exactBonus =
        normalize(`${node.title} ${node.summary} ${node.keywords.join(' ')}`).includes(queryLower)
          ? 0.28
          : 0;
      const rawBonus =
        exactBonus === 0 &&
        normalize(rawMap.get(node.canonicalRawId)?.fullContent || '').includes(queryLower)
          ? 0.16
          : 0;
      score = semSim * 0.85 + exactBonus + rawBonus;
      if (score < 0.12) continue;
    } else {
      const ageDays = Math.max(0, (Date.now() - node.updatedAt) / 86_400_000);
      score = 1 / (1 + ageDays * 0.12);
    }

    if (node.verificationStatus === 'verificada') score += 0.08;
    scored.push({ node, score });
  }

  scored.sort((a, b) => b.score - a.score || b.node.updatedAt - a.node.updatedAt);

  const slice = scored.slice(0, limit);
  const results: EnrichedKnowledgeNode[] = slice.map(({ node, score }) => {
    const { vector: _vec, ...rest } = node;
    const canonical = rawMap.get(node.canonicalRawId) || null;
    return {
      ...rest,
      score: Number(score.toFixed(3)),
      duplicateCount: Math.max(0, node.linkedRawIds.length - 1),
      canonicalOrigin: canonical ? canonical.source : null,
    };
  });

  if (perm) saveStore(store);

  return {
    results,
    totalMatched: scored.length,
    usedPermissionScope: perm?.readScope,
  };
}

/**
 * Retrieves concise, permission-scoped, origin-attributed long-term knowledge
 * to inject invisibly into an AI's system prompt before answering.
 */
export function buildDataCenterContextForAgent(agentId: string, query: string): string {
  const cleanQuery = (query || '').trim();
  if (cleanQuery.length < 10) return '';

  const store = loadStore();
  if (store.knowledgeNodes.length === 0) return '';

  const perm = ensurePermission(store, agentId);
  if (perm.readScope === 'none') return '';

  const { results } = searchDataCenter({
    query: cleanQuery,
    forAgentId: agentId,
    limit: 4,
  });

  const relevant = results.filter((r) => r.score >= 0.2);
  if (relevant.length === 0) return '';

  let touched = false;
  const now = Date.now();
  const lines = relevant.map((item) => {
    const live = store.knowledgeNodes.find((n) => n.id === item.id);
    if (live) {
      live.accessCount += 1;
      live.lastAccessedAt = now;
      touched = true;
    }
    const statusLabel =
      item.verificationStatus === 'verificada'
        ? 'Verificada'
        : item.verificationStatus === 'contradictoria'
          ? 'Contradicción detectada'
          : 'Pendiente de comprobar';
    const origins = Array.from(new Set(item.sourceAgents.map((s) => s.agentName))).join(', ');
    return `- [${statusLabel} · Origen: ${origins} · ${DATA_CATEGORY_LABELS[item.primaryCategory]}] ${item.summary}`;
  });

  if (touched) saveStore(store);

  return `\n\n[Centro de datos compartido Nexus Core — Memoria a largo plazo]\nUsa estos registros previos si son relevantes; respeta siempre si algo está marcado como "Pendiente de comprobar" o "Contradicción detectada" y adviértelo con honestidad:\n${lines.join('\n')}`;
}

export function getRawRecordById(id: string): DataCenterRawRecord | null {
  const store = loadStore();
  return store.rawRecords.find((r) => r.id === id) || null;
}

export function listConflicts(status?: 'abierta' | 'resuelta' | 'all') {
  const store = loadStore();
  const rawMap = new Map(store.rawRecords.map((r) => [r.id, r]));
  const nodeMap = new Map(store.knowledgeNodes.map((n) => [n.id, n]));

  return store.conflicts
    .filter((c) => !status || status === 'all' || c.status === status)
    .map((c) => {
      const rawA = rawMap.get(c.rawAId);
      const rawB = rawMap.get(c.rawBId);
      const nodeA = nodeMap.get(c.nodeAId);
      const nodeB = nodeMap.get(c.nodeBId);
      return {
        ...c,
        nodeA: nodeA
          ? { id: nodeA.id, title: nodeA.title, summary: nodeA.summary, origin: rawA?.source || null, fullContent: rawA?.fullContent || '' }
          : null,
        nodeB: nodeB
          ? { id: nodeB.id, title: nodeB.title, summary: nodeB.summary, origin: rawB?.source || null, fullContent: rawB?.fullContent || '' }
          : null,
      };
    });
}

export function setNodeVerification(
  nodeId: string,
  status: VerificationStatus,
  note?: string
): KnowledgeNode | null {
  const store = loadStore();
  const node = store.knowledgeNodes.find((n) => n.id === nodeId);
  if (!node) return null;
  node.verificationStatus = status;
  node.manualVerification = true;
  node.verifiedAt = Date.now();
  node.verifiedBy = 'usuario';
  node.verificationReason = redactSecrets(
    note?.trim() ||
      (status === 'verificada'
        ? 'Marcada manualmente como información verificada.'
        : status === 'pendiente'
          ? 'Marcada manualmente como pendiente de comprobar.'
          : 'Marcada manualmente con contradicción pendiente.')
  ).slice(0, 260);
  node.updatedAt = Date.now();
  saveStore(store);
  return node;
}

export function resolveConflict(conflictId: string, resolutionNote?: string) {
  const store = loadStore();
  const conflict = store.conflicts.find((c) => c.id === conflictId);
  if (!conflict) return null;
  conflict.status = 'resuelta';
  conflict.resolvedAt = Date.now();
  conflict.resolutionNote = redactSecrets(
    resolutionNote?.trim() || 'Resuelta manualmente por el usuario.'
  ).slice(0, 320);

  for (const nid of [conflict.nodeAId, conflict.nodeBId]) {
    const node = store.knowledgeNodes.find((n) => n.id === nid);
    if (!node) continue;
    const stillOpen = store.conflicts.some(
      (other) =>
        other.status === 'abierta' && (other.nodeAId === nid || other.nodeBId === nid)
    );
    if (!stillOpen && node.verificationStatus === 'contradictoria') {
      node.verificationStatus = 'verificada';
      node.manualVerification = true;
      node.verificationReason = `Conflicto resuelto: ${conflict.resolutionNote}`;
      node.verifiedAt = Date.now();
      node.verifiedBy = 'usuario';
    }
  }

  saveStore(store);
  return conflict;
}

export function updateAgentPermission(
  agentId: string,
  patch: Partial<Pick<DataCenterPermission, 'readScope' | 'allowedCategories' | 'canWrite' | 'onlyVerified' | 'agentName'>>
): DataCenterPermission {
  const store = loadStore();
  const perm = ensurePermission(store, agentId, patch.agentName);
  if (
    patch.readScope === 'all' ||
    patch.readScope === 'own_and_category' ||
    patch.readScope === 'own_only' ||
    patch.readScope === 'none'
  ) {
    perm.readScope = patch.readScope;
  }
  if (Array.isArray(patch.allowedCategories)) {
    const valid = patch.allowedCategories.filter((c): c is DataCategory =>
      ALL_DATA_CATEGORIES.includes(c)
    );
    perm.allowedCategories = Array.from(new Set(valid));
  }
  if (typeof patch.canWrite === 'boolean') perm.canWrite = patch.canWrite;
  if (typeof patch.onlyVerified === 'boolean') perm.onlyVerified = patch.onlyVerified;
  if (typeof patch.agentName === 'string' && patch.agentName.trim()) {
    perm.agentName = patch.agentName.trim().slice(0, 60);
  }
  saveStore(store);
  return perm;
}

export function getDataCenterOverview() {
  const store = loadStore();
  const duplicateRawCount = store.rawRecords.filter((r) => Boolean(r.duplicateOfId)).length;
  const openConflictsCount = store.conflicts.filter((c) => c.status === 'abierta').length;
  const totalRawBytes = store.rawRecords.reduce((sum, r) => sum + r.charCount, 0);

  const categories = ALL_DATA_CATEGORIES.map((cat) => ({
    id: cat,
    label: DATA_CATEGORY_LABELS[cat],
    count: (indexes.byCategory[cat] || []).length,
  })).filter((c) => c.count > 0 || c.id !== 'general');

  const topTags = Object.entries(indexes.byTag)
    .map(([tag, ids]) => ({ tag, count: ids.length }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 18);

  const statusCounts = {
    verificada: indexes.byStatus.verificada.length,
    pendiente: indexes.byStatus.pendiente.length,
    contradictoria: indexes.byStatus.contradictoria.length,
  };

  const agentCounts = Object.entries(indexes.byAgent)
    .map(([agentId, ids]) => ({
      agentId,
      agentName: store.permissions[agentId]?.agentName || agentId,
      count: ids.length,
    }))
    .sort((a, b) => b.count - a.count);

  const totalRelations = Math.floor(
    store.knowledgeNodes.reduce((sum, n) => sum + n.relations.length, 0) / 2
  );

  return {
    updatedAt: store.updatedAt,
    totals: {
      rawRecords: store.rawRecords.length,
      knowledgeNodes: store.knowledgeNodes.length,
      duplicateRawPreserved: duplicateRawCount,
      relations: totalRelations,
      openConflicts: openConflictsCount,
      totalConflicts: store.conflicts.length,
      totalRawChars: totalRawBytes,
    },
    statusCounts,
    categories,
    topTags,
    agentCounts,
    permissions: Object.values(store.permissions),
  };
}

export function exportFullDataCenterArchive() {
  const store = loadStore();
  return {
    exportedAt: Date.now(),
    version: store.version,
    totals: {
      rawRecords: store.rawRecords.length,
      knowledgeNodes: store.knowledgeNodes.length,
      conflicts: store.conflicts.length,
    },
    rawRecords: store.rawRecords,
    knowledgeNodes: store.knowledgeNodes.map(({ vector: _vec, ...rest }) => rest),
    conflicts: store.conflicts,
    permissions: store.permissions,
  };
}
