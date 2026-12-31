import { GoogleGenAI } from '@google/genai';
import type { ProviderId } from './src/shared/types.ts';

export type ErrorCategory =
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'upstream_5xx'
  | 'auth'
  | 'invalid_request'
  | 'empty_response'
  | 'unknown';

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface UnifiedAttachment {
  name?: string;
  mimeType: string;
  kind?: 'image' | 'video' | 'audio' | 'document' | 'text';
  sizeBytes?: number;
  dataUrl?: string;
  textContent?: string;
}

export interface UnifiedMessage {
  role: 'user' | 'assistant';
  content: string;
  image?: {
    mimeType: string;
    dataUrl: string;
  };
  attachments?: UnifiedAttachment[];
}

export interface UnifiedSource {
  url: string;
  title?: string;
}

export interface UnifiedProviderRequest {
  providerId: ProviderId;
  providerLabel: string;
  model: string;
  systemInstruction: string;
  messages: UnifiedMessage[];
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  supportsUrlContext?: boolean;
  enableWebSearch?: boolean;
  jsonSchema?: Record<string, unknown>;
  route: 'chat' | 'collaborate' | 'synthesize' | 'tts';
  allowFallback?: boolean;
  isClosed?: () => boolean;
  onDelta?: (text: string) => void;
  onSources?: (sources: UnifiedSource[]) => void;
}

export interface UnifiedProviderResponse {
  ok: boolean;
  text: string;
  providerId: ProviderId;
  actualProvider: string;
  actualModel: string;
  usedFallback: boolean;
  fallbackNote?: string;
  errorCategory?: ErrorCategory;
  errorMessage?: string;
  retries: number;
  durationMs: number;
  estimatedTokens: number;
  sources: UnifiedSource[];
}

export interface ProviderUsageSnapshot {
  providerId: ProviderId;
  providerLabel: string;
  circuitState: CircuitState;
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
  errorsByCategory: Partial<Record<ErrorCategory, number>>;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
}

export interface DiagnosticEntry {
  id: string;
  timestamp: number;
  route: 'chat' | 'collaborate' | 'synthesize' | 'tts' | 'system';
  providerId: string;
  model: string;
  durationMs: number;
  status: 'ok' | 'fallback' | 'error' | 'rate_limited';
  category?: ErrorCategory;
  retries: number;
  message: string;
}

export interface RateLimitRule {
  route: 'chat' | 'collaborate' | 'synthesize' | 'tts';
  limit: number;
  windowMs: number;
}

export const OPENAI_COMPAT_ENDPOINTS: Record<Exclude<ProviderId, 'google'>, string> = {
  ovh: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
  kilo: 'https://api.kilo.ai/api/gateway/chat/completions',
  pollinations: 'https://text.pollinations.ai/openai',
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  google: 'Google Gemini',
  ovh: 'OVHcloud AI',
  kilo: 'Kilo Gateway',
  pollinations: 'Pollinations AI',
};

export const RATE_LIMIT_RULES: Record<RateLimitRule['route'], RateLimitRule> = {
  chat: { route: 'chat', limit: 60, windowMs: 60_000 },
  collaborate: { route: 'collaborate', limit: 16, windowMs: 60_000 },
  synthesize: { route: 'synthesize', limit: 24, windowMs: 60_000 },
  tts: { route: 'tts', limit: 40, windowMs: 60_000 },
};

const STARTED_AT = Date.now();
const MAX_DIAGNOSTICS = 80;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 45_000;
const RATE_LIMIT_COOLDOWN_MS = 35_000;
const SEARCH_TOOL_TIMEOUT_MS = 5_500;
const SEARCH_TOOL_COOLDOWN_MS = 90_000;
let searchToolOpenUntil = 0;

function canAttemptWebSearch(): boolean {
  return Date.now() >= searchToolOpenUntil;
}

function recordWebSearchTimeout(): void {
  searchToolOpenUntil = Date.now() + SEARCH_TOOL_COOLDOWN_MS;
}

function recordWebSearchSuccess(): void {
  searchToolOpenUntil = 0;
}

// ---------------------------------------------------------------------------
// 1. Secret Vault & Redaction (keys stay strictly server-side in process.env)
// ---------------------------------------------------------------------------

const SECRET_ENV_NAMES = [
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY',
  'MISTRAL_API_KEY',
  'GROQ_API_KEY',
  'OVH_API_KEY',
  'KILO_API_KEY',
  'POLLINATIONS_API_KEY',
] as const;

const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[0-9A-Za-z\-_]{16,}/g,
  /sk-proj-[0-9A-Za-z\-_]{16,}/g,
  /gh[pousr]_[0-9A-Za-z]{20,}/g,
  /xox[baprs]-[0-9A-Za-z\-]{10,}/g,
  /(Bearer\s+)[0-9A-Za-z\-_.=]{16,}/gi,
  /((?:api[_-]?key|x-goog-api-key|authorization|token|secret)\s*[:=]\s*['"]?)([0-9A-Za-z\-_.=]{12,})/gi,
];

export function redactSecrets(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let out = input;

  // Scrub exact values of any configured secret env var (never echo them anywhere)
  for (const name of SECRET_ENV_NAMES) {
    const val = process.env[name];
    if (val && val.length >= 8 && out.includes(val)) {
      out = out.split(val).join('[CLAVE_PROTEGIDA]');
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match, prefix?: string) => {
      if (prefix && (pattern.source.includes('Bearer') || pattern.source.includes('api[_-]?key'))) {
        return `${prefix}[CLAVE_PROTEGIDA]`;
      }
      return '[CLAVE_PROTEGIDA]';
    });
  }

  return out;
}

export function getSecretVaultStatus() {
  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
    storageMode: 'Acceso exclusivo del creador (aisladas fuera de la interfaz)',
    redactionActive: true,
    externalProvidersMode: 'Protegidos en servidor',
  };
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey = '';

export function getGeminiAudioClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function parseDataUrl(
  dataUrl?: string,
  fallbackMime?: string
): { mime_type: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const data = match[2];
  // Allow up to ~20 MB raw binary (~28 MB base64) for videos, audio, PDFs, and photos
  if (!data || data.length > 29 * 1024 * 1024) return null;
  return { mime_type: match[1] || fallbackMime || 'application/octet-stream', data };
}

export function hasBinaryAttachment(messages: UnifiedMessage[]): boolean {
  return messages.some((m) => {
    if (m.role !== 'user') return false;
    if (m.image?.dataUrl) return true;
    return (
      Array.isArray(m.attachments) &&
      m.attachments.some((att) => Boolean(att.dataUrl) && att.kind !== 'text')
    );
  });
}

function getAttachmentTextSuffix(msg: UnifiedMessage): string {
  if (!Array.isArray(msg.attachments) || msg.attachments.length === 0) return '';
  const textParts: string[] = [];
  for (const att of msg.attachments) {
    if (att.textContent && att.textContent.trim()) {
      textParts.push(
        `\n\n[Archivo adjunto: ${att.name || 'archivo'} (${att.mimeType || 'texto'})]\n${redactSecrets(att.textContent.slice(0, 18000))}`
      );
    } else if (att.name && att.kind === 'text') {
      textParts.push(`\n\n[Archivo adjunto sin contenido legible: ${att.name}]`);
    }
  }
  return textParts.join('');
}

function withPromiseTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout: ${label} excedió ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function hasUrl(text: string): boolean {
  return /https?:\/\/[^\s)]+/i.test(text);
}

// ---------------------------------------------------------------------------
// 2. Per-Provider Metrics, Circuit Breaker & Diagnostics Ring Buffer
// ---------------------------------------------------------------------------

interface ProviderInternalState {
  providerId: ProviderId;
  requests: number;
  successes: number;
  failures: number;
  fallbacksServed: number;
  retries: number;
  rateLimited: number;
  estimatedTokens: number;
  totalLatencyMs: number;
  latencyCount: number;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  lastLatencyMs: number | null;
  activeConnections: number;
  errorsByCategory: Partial<Record<ErrorCategory, number>>;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
  consecutiveFailures: number;
  circuitState: CircuitState;
  openUntil: number;
}

const providerStates: Record<ProviderId, ProviderInternalState> = {
  google: makeProviderState('google'),
  ovh: makeProviderState('ovh'),
  kilo: makeProviderState('kilo'),
  pollinations: makeProviderState('pollinations'),
};

function makeProviderState(providerId: ProviderId): ProviderInternalState {
  return {
    providerId,
    requests: 0,
    successes: 0,
    failures: 0,
    fallbacksServed: 0,
    retries: 0,
    rateLimited: 0,
    estimatedTokens: 0,
    totalLatencyMs: 0,
    latencyCount: 0,
    minLatencyMs: null,
    maxLatencyMs: null,
    lastLatencyMs: null,
    activeConnections: 0,
    errorsByCategory: {},
    lastSuccessAt: null,
    lastErrorAt: null,
    lastError: null,
    consecutiveFailures: 0,
    circuitState: 'closed',
    openUntil: 0,
  };
}

const diagnosticsBuffer: DiagnosticEntry[] = [];
let diagCounter = 0;

export function recordDiagnostic(entry: Omit<DiagnosticEntry, 'id' | 'timestamp'>): void {
  const safeMessage = redactSecrets(entry.message).slice(0, 260);
  const full: DiagnosticEntry = {
    ...entry,
    id: `diag_${++diagCounter}_${Date.now()}`,
    timestamp: Date.now(),
    message: safeMessage,
  };
  diagnosticsBuffer.unshift(full);
  if (diagnosticsBuffer.length > MAX_DIAGNOSTICS) {
    diagnosticsBuffer.length = MAX_DIAGNOSTICS;
  }
  if (entry.status === 'error' || entry.status === 'rate_limited') {
    console.warn(
      `[Nexus:${entry.route}] ${entry.providerId}/${entry.model} ${entry.status} (${entry.durationMs}ms): ${safeMessage}`
    );
  }
}

export function canAttemptProvider(providerId: ProviderId): boolean {
  const st = providerStates[providerId];
  if (!st) return true;
  if (st.circuitState === 'closed' || st.circuitState === 'half-open') return true;
  if (Date.now() >= st.openUntil) {
    st.circuitState = 'half-open';
    return true;
  }
  return false;
}

export function recordProviderSuccess(
  providerId: ProviderId,
  durationMs: number,
  tokens: number,
  options?: { asFallback?: boolean; retries?: number }
): void {
  const st = providerStates[providerId];
  if (!st) return;
  st.requests += 1;
  st.successes += 1;
  if (options?.asFallback) st.fallbacksServed += 1;
  if (options?.retries) st.retries += options.retries;
  st.estimatedTokens += Math.max(0, tokens);
  st.totalLatencyMs += durationMs;
  st.latencyCount += 1;
  st.minLatencyMs = st.minLatencyMs === null ? durationMs : Math.min(st.minLatencyMs, durationMs);
  st.maxLatencyMs = st.maxLatencyMs === null ? durationMs : Math.max(st.maxLatencyMs, durationMs);
  st.lastLatencyMs = durationMs;
  st.lastSuccessAt = Date.now();
  st.consecutiveFailures = 0;
  st.circuitState = 'closed';
  st.openUntil = 0;
}

export function recordProviderFailure(
  providerId: ProviderId,
  durationMs: number,
  category: ErrorCategory,
  rawError: string,
  retries = 0
): void {
  const st = providerStates[providerId];
  if (!st) return;
  const safeError = redactSecrets(rawError).slice(0, 180);
  st.requests += 1;
  st.failures += 1;
  st.retries += retries;
  st.errorsByCategory[category] = (st.errorsByCategory[category] || 0) + 1;
  if (category === 'rate_limit') st.rateLimited += 1;
  st.lastLatencyMs = durationMs;
  st.lastErrorAt = Date.now();
  st.lastError = safeError;
  st.consecutiveFailures += 1;

  if (category === 'rate_limit') {
    st.circuitState = 'open';
    st.openUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
  } else if (st.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    st.circuitState = 'open';
    st.openUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
  }
}

export function recordProviderRetry(providerId: ProviderId): void {
  const st = providerStates[providerId];
  if (st) st.retries += 1;
}

export function getProviderHealthSnapshot(providerId: ProviderId): {
  available: boolean;
  circuitState: CircuitState;
  avgLatencyMs: number;
  successRatePct: number;
  activeConnections: number;
} {
  const st = providerStates[providerId];
  if (!st) {
    return { available: true, circuitState: 'closed', avgLatencyMs: 0, successRatePct: 100, activeConnections: 0 };
  }
  const now = Date.now();
  const effectiveState: CircuitState =
    st.circuitState === 'open' && now >= st.openUntil ? 'half-open' : st.circuitState;
  const totalAttempts = st.successes + st.failures;
  return {
    available: effectiveState !== 'open',
    circuitState: effectiveState,
    avgLatencyMs: st.latencyCount > 0 ? Math.round(st.totalLatencyMs / st.latencyCount) : 0,
    successRatePct: totalAttempts > 0 ? Math.round((st.successes / totalAttempts) * 100) : 100,
    activeConnections: st.activeConnections,
  };
}

function trackConnectionStart(providerId: ProviderId): void {
  const st = providerStates[providerId];
  if (st) st.activeConnections += 1;
}

function trackConnectionEnd(providerId: ProviderId): void {
  const st = providerStates[providerId];
  if (st) st.activeConnections = Math.max(0, st.activeConnections - 1);
}

// ---------------------------------------------------------------------------
// 3. Sliding-Window Rate Limiter (per client IP + route)
// ---------------------------------------------------------------------------

const rateBuckets = new Map<string, number[]>();
const routeUsageCounters: Record<
  RateLimitRule['route'],
  { requests: number; rateLimited: number; lastRequestAt: number | null }
> = {
  chat: { requests: 0, rateLimited: 0, lastRequestAt: null },
  collaborate: { requests: 0, rateLimited: 0, lastRequestAt: null },
  synthesize: { requests: 0, rateLimited: 0, lastRequestAt: null },
  tts: { requests: 0, rateLimited: 0, lastRequestAt: null },
};

export function checkRequestRateLimit(
  route: RateLimitRule['route'],
  clientKey: string
): { allowed: true } | { allowed: false; retryAfterSec: number; message: string } {
  const rule = RATE_LIMIT_RULES[route];
  const now = Date.now();
  const bucketKey = `${route}:${clientKey || 'local'}`;
  const timestamps = (rateBuckets.get(bucketKey) ?? []).filter((ts) => now - ts < rule.windowMs);

  routeUsageCounters[route].requests += 1;
  routeUsageCounters[route].lastRequestAt = now;

  if (timestamps.length >= rule.limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((rule.windowMs - (now - oldest)) / 1000));
    routeUsageCounters[route].rateLimited += 1;
    recordDiagnostic({
      route,
      providerId: 'system',
      model: 'rate-limiter',
      durationMs: 0,
      status: 'rate_limited',
      category: 'rate_limit',
      retries: 0,
      message: `Límite preventivo (${rule.limit}/min) alcanzado en ${route}. Espera ${retryAfterSec}s.`,
    });
    return {
      allowed: false,
      retryAfterSec,
      message: `Demasiadas solicitudes en poco tiempo. Espera ${retryAfterSec} segundos y vuelve a intentarlo.`,
    };
  }

  timestamps.push(now);
  rateBuckets.set(bucketKey, timestamps);

  // Opportunistic cleanup so the map stays bounded
  if (rateBuckets.size > 400) {
    for (const [k, list] of rateBuckets.entries()) {
      const alive = list.filter((ts) => now - ts < 120_000);
      if (alive.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, alive);
    }
  }

  return { allowed: true };
}

export function getDiagnosticsSnapshot() {
  const now = Date.now();
  const providers: ProviderUsageSnapshot[] = (
    ['google', 'ovh', 'kilo', 'pollinations'] as ProviderId[]
  ).map((id) => {
    const st = providerStates[id];
    const effectiveState: CircuitState =
      st.circuitState === 'open' && now >= st.openUntil ? 'half-open' : st.circuitState;
    const remaining =
      effectiveState === 'open' ? Math.max(0, Math.ceil((st.openUntil - now) / 1000)) : 0;
    return {
      providerId: id,
      providerLabel: PROVIDER_LABELS[id],
      circuitState: effectiveState,
      available: effectiveState !== 'open',
      cooldownRemainingSec: remaining,
      requests: st.requests,
      successes: st.successes,
      failures: st.failures,
      fallbacksServed: st.fallbacksServed,
      retries: st.retries,
      rateLimited: st.rateLimited,
      estimatedTokens: st.estimatedTokens,
      avgLatencyMs: st.latencyCount > 0 ? Math.round(st.totalLatencyMs / st.latencyCount) : 0,
      minLatencyMs: st.minLatencyMs,
      maxLatencyMs: st.maxLatencyMs,
      lastLatencyMs: st.lastLatencyMs,
      successRatePct:
        st.successes + st.failures > 0
          ? Math.round((st.successes / (st.successes + st.failures)) * 100)
          : 100,
      activeConnections: st.activeConnections,
      errorsByCategory: { ...st.errorsByCategory },
      lastSuccessAt: st.lastSuccessAt,
      lastErrorAt: st.lastErrorAt,
      lastError: st.lastError,
    };
  });

  const totals = providers.reduce(
    (acc, p) => ({
      requests: acc.requests + p.requests,
      successes: acc.successes + p.successes,
      failures: acc.failures + p.failures,
      retries: acc.retries + p.retries,
      fallbacks: acc.fallbacks + p.fallbacksServed,
      estimatedTokens: acc.estimatedTokens + p.estimatedTokens,
      activeConnections: acc.activeConnections + p.activeConnections,
    }),
    {
      requests: 0,
      successes: 0,
      failures: 0,
      retries: 0,
      fallbacks: 0,
      estimatedTokens: 0,
      activeConnections: 0,
    }
  );

  return {
    uptimeSec: Math.round((now - STARTED_AT) / 1000),
    secrets: getSecretVaultStatus(),
    rateLimits: Object.values(RATE_LIMIT_RULES).map((r) => ({
      route: r.route,
      limitPerMinute: r.limit,
      requests: routeUsageCounters[r.route].requests,
      rateLimited: routeUsageCounters[r.route].rateLimited,
      lastRequestAt: routeUsageCounters[r.route].lastRequestAt,
    })),
    totals,
    providers,
    recentEvents: diagnosticsBuffer.slice(0, 40),
  };
}

// ---------------------------------------------------------------------------
// 4. Error Classification & Controlled Retry Helper
// ---------------------------------------------------------------------------

export function classifyError(err: unknown, httpStatus?: number): {
  category: ErrorCategory;
  retryable: boolean;
  message: string;
} {
  const raw = redactSecrets(err instanceof Error ? err.message : String(err));
  const lower = raw.toLowerCase();

  if (httpStatus === 429 || httpStatus === 402 || lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('free_limit')) {
    return {
      category: 'rate_limit',
      retryable: false,
      message: 'Límite temporal del proveedor alcanzado.',
    };
  }
  if (httpStatus === 401 || httpStatus === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('missing_api_key')) {
    return {
      category: 'auth',
      retryable: false,
      message: 'Credencial inválida o sin permisos en el servidor.',
    };
  }
  if (httpStatus === 400 || httpStatus === 404 || lower.includes('invalid_argument') || lower.includes('not_found')) {
    return {
      category: 'invalid_request',
      retryable: false,
      message: 'El modelo o formato solicitado no estuvo disponible.',
    };
  }
  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('deadline') || httpStatus === 504) {
    return {
      category: 'timeout',
      retryable: true,
      message: 'Tiempo de espera agotado al contactar al proveedor.',
    };
  }
  if ((httpStatus && httpStatus >= 500) || lower.includes('503') || lower.includes('502') || lower.includes('500') || lower.includes('overloaded')) {
    return {
      category: 'upstream_5xx',
      retryable: true,
      message: 'Fallo temporal del servidor del proveedor.',
    };
  }
  if (lower.includes('fetch failed') || lower.includes('econnreset') || lower.includes('enotfound') || lower.includes('network')) {
    return {
      category: 'network',
      retryable: true,
      message: 'Error de conexión con el proveedor externo.',
    };
  }
  return {
    category: 'unknown',
    retryable: false,
    message: raw.slice(0, 180) || 'Error inesperado al contactar al proveedor.',
  };
}

function collectSourcesFromObject(obj: unknown, map: Map<string, UnifiedSource>): void {
  if (!obj || typeof obj !== 'object') return;
  const record = obj as Record<string, unknown>;
  if (Array.isArray(record.steps)) {
    for (const step of record.steps) collectSourcesFromStep(step, map);
  } else {
    collectSourcesFromStep(obj, map);
  }
}

function collectSourcesFromStep(step: unknown, map: Map<string, UnifiedSource>): void {
  if (!step || typeof step !== 'object') return;
  const s = step as Record<string, unknown>;
  const content = s.content;
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (Array.isArray(b.annotations)) {
          for (const ann of b.annotations) {
            if (ann && typeof ann === 'object') {
              const a = ann as Record<string, unknown>;
              if (a.type === 'url_citation' && typeof a.url === 'string' && a.url.startsWith('http')) {
                if (!map.has(a.url)) {
                  map.set(a.url, {
                    url: a.url,
                    title: typeof a.title === 'string' ? a.title : undefined,
                  });
                }
              }
            }
          }
        }
      }
    }
  }
  if (s.type === 'google_search_result' && Array.isArray(s.result)) {
    for (const item of s.result) {
      if (item && typeof item === 'object') {
        const r = item as Record<string, unknown>;
        if (typeof r.url === 'string' && r.url.startsWith('http') && !map.has(r.url)) {
          map.set(r.url, {
            url: r.url,
            title: typeof r.title === 'string' ? r.title : undefined,
          });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Unified Provider Compatibility Layer (Google + OpenAI-compat adapters)
// ---------------------------------------------------------------------------

async function callOpenAIAdapter(
  req: UnifiedProviderRequest,
  streaming: boolean
): Promise<{
  ok: boolean;
  text: string;
  actualModel: string;
  category?: ErrorCategory;
  errorMessage?: string;
  retryable: boolean;
}> {
  if (req.providerId === 'google') {
    return { ok: false, text: '', actualModel: req.model, category: 'invalid_request', errorMessage: 'Adapter mismatch', retryable: false };
  }
  const endpoint = OPENAI_COMPAT_ENDPOINTS[req.providerId];
  const openAiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: redactSecrets(req.systemInstruction) },
  ];
  for (const m of req.messages) {
    const textSuffix = m.role === 'user' ? getAttachmentTextSuffix(m) : '';
    const clean = `${redactSecrets(typeof m.content === 'string' ? m.content.trim() : '')}${textSuffix}`.trim();
    if (clean) openAiMessages.push({ role: m.role, content: clean });
  }

  const controller = new AbortController();
  const timeoutMs = req.timeoutMs ?? (req.route === 'collaborate' ? 9_500 : 12_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  trackConnectionStart(req.providerId);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: streaming ? 'text/event-stream, application/json' : 'application/json',
      },
      body: JSON.stringify({
        model: req.model,
        messages: openAiMessages,
        max_tokens: req.maxTokens ?? 1400,
        stream: streaming,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const classified = classifyError(`HTTP ${res.status}`, res.status);
      return {
        ok: false,
        text: '',
        actualModel: req.model,
        category: classified.category,
        errorMessage: classified.message,
        retryable: classified.retryable,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!streaming || contentType.includes('application/json') || !res.body) {
      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      if (!text) {
        return {
          ok: false,
          text: '',
          actualModel: data.model || req.model,
          category: 'empty_response',
          errorMessage: 'El proveedor no devolvió texto final.',
          retryable: true,
        };
      }
      if (streaming && req.onDelta) req.onDelta(text);
      return {
        ok: true,
        text,
        actualModel: data.model || req.model,
        retryable: false,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let actualModel = req.model;

    try {
      while (true) {
        if (req.isClosed?.()) {
          await reader.cancel().catch(() => undefined);
          break;
        }
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              model?: string;
              choices?: Array<{
                delta?: { content?: string };
                message?: { content?: string };
              }>;
            };
            if (parsed.model) actualModel = parsed.model;
            const deltaText =
              parsed.choices?.[0]?.delta?.content ??
              parsed.choices?.[0]?.message?.content ??
              '';
            if (typeof deltaText === 'string' && deltaText.length > 0) {
              accumulated += deltaText;
              req.onDelta?.(deltaText);
            }
          } catch {
            // Skip malformed frame
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!accumulated.trim() && !req.isClosed?.()) {
      return {
        ok: false,
        text: '',
        actualModel,
        category: 'empty_response',
        errorMessage: 'Respuesta vacía del proveedor.',
        retryable: true,
      };
    }

    return { ok: true, text: accumulated, actualModel, retryable: false };
  } catch (err) {
    const classified = classifyError(err);
    return {
      ok: false,
      text: '',
      actualModel: req.model,
      category: classified.category,
      errorMessage: classified.message,
      retryable: classified.retryable,
    };
  } finally {
    clearTimeout(timer);
    trackConnectionEnd(req.providerId);
  }
}

async function executeGoogleAttempt(
  ai: GoogleGenAI,
  req: UnifiedProviderRequest,
  payload: Record<string, unknown>,
  targetModel: 'gemini-helium' | 'gemini-3.5-flash-lite',
  streaming: boolean,
  timeoutMs: number,
  onDelta: ((text: string) => void) | undefined
): Promise<{
  ok: boolean;
  text: string;
  actualModel: string;
  sources: UnifiedSource[];
  category?: ErrorCategory;
  errorMessage?: string;
  retryable: boolean;
  streamedAny: boolean;
}> {
  const sourcesMap = new Map<string, UnifiedSource>();
  let streamedAny = false;
  trackConnectionStart('google');
  try {
    if (!streaming) {
      const interaction = (await withPromiseTimeout(
        ai.interactions.create(
          payload as Parameters<typeof ai.interactions.create>[0]
        ) as Promise<{ output_text?: string; steps?: unknown[] }>,
        timeoutMs,
        targetModel
      ));
      collectSourcesFromObject(interaction, sourcesMap);
      const text = interaction.output_text?.trim() || '';
      if (!text) {
        return {
          ok: false,
          text: '',
          actualModel: targetModel,
          sources: Array.from(sourcesMap.values()),
          category: 'empty_response',
          errorMessage: 'El servicio no devolvió texto.',
          retryable: true,
          streamedAny: false,
        };
      }
      return {
        ok: true,
        text,
        actualModel: targetModel,
        sources: Array.from(sourcesMap.values()),
        retryable: false,
        streamedAny: false,
      };
    }

    const stream = (await withPromiseTimeout(
      ai.interactions.create(
        payload as Parameters<typeof ai.interactions.create>[0]
      ) as Promise<AsyncIterable<Record<string, unknown>>>,
      timeoutMs,
      targetModel
    ));
    let accumulated = '';
    const iterator = stream[Symbol.asyncIterator]();
    const firstChunkDeadline = Date.now() + timeoutMs;

    while (true) {
      if (req.isClosed?.()) break;
      const nextResult = !streamedAny
        ? await withPromiseTimeout(
            iterator.next(),
            Math.max(1_500, firstChunkDeadline - Date.now()),
            targetModel
          )
        : await iterator.next();
      if (nextResult.done) break;
      const event = nextResult.value;
      const eventType = event?.event_type;
      if (eventType === 'step.delta') {
        const delta = event.delta as Record<string, unknown> | undefined;
        if (delta?.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
          accumulated += delta.text;
          streamedAny = true;
          onDelta?.(delta.text);
        }
        if (Array.isArray(delta?.annotations)) {
          for (const ann of delta.annotations) {
            if (ann && typeof ann === 'object') {
              const a = ann as Record<string, unknown>;
              if (a.type === 'url_citation' && typeof a.url === 'string' && a.url.startsWith('http')) {
                if (!sourcesMap.has(a.url)) {
                  sourcesMap.set(a.url, {
                    url: a.url,
                    title: typeof a.title === 'string' ? a.title : undefined,
                  });
                }
              }
            }
          }
        }
      } else if (eventType === 'step.stop' && event.step) {
        collectSourcesFromStep(event.step, sourcesMap);
      } else if (eventType === 'interaction.completed' && event.interaction) {
        collectSourcesFromObject(event.interaction, sourcesMap);
      } else if (eventType === 'error' || eventType === 'interaction.failed') {
        const errObj = (event.error || event.message) as unknown;
        const msg =
          errObj && typeof errObj === 'object' && 'message' in (errObj as Record<string, unknown>)
            ? String((errObj as { message: string }).message)
            : String(errObj);
        throw new Error(msg);
      }
    }

    const sources = Array.from(sourcesMap.values());
    if (sources.length > 0 && !req.isClosed?.()) {
      req.onSources?.(sources);
    }

    if (!accumulated.trim() && !req.isClosed?.()) {
      return {
        ok: false,
        text: '',
        actualModel: targetModel,
        sources,
        category: 'empty_response',
        errorMessage: 'La respuesta no generó texto.',
        retryable: true,
        streamedAny,
      };
    }

    return {
      ok: true,
      text: accumulated,
      actualModel: targetModel,
      sources,
      retryable: false,
      streamedAny,
    };
  } catch (err) {
    const classified = classifyError(err);
    return {
      ok: false,
      text: '',
      actualModel: targetModel,
      sources: Array.from(sourcesMap.values()),
      category: classified.category,
      errorMessage: classified.message,
      retryable: classified.retryable,
      streamedAny,
    };
  } finally {
    trackConnectionEnd('google');
  }
}

async function callGoogleAdapter(
  req: UnifiedProviderRequest,
  streaming: boolean
): Promise<{
  ok: boolean;
  text: string;
  actualModel: string;
  sources: UnifiedSource[];
  category?: ErrorCategory;
  errorMessage?: string;
  retryable: boolean;
}> {
  const ai = getGeminiClient();
  const targetModel: 'gemini-helium' | 'gemini-3.5-flash-lite' =
    req.model === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite';

  if (!ai) {
    return {
      ok: false,
      text: '',
      actualModel: targetModel,
      sources: [],
      category: 'auth',
      errorMessage: 'La credencial del servicio de IA no está configurada en el servidor.',
      retryable: false,
    };
  }

  const lastMsg = req.messages[req.messages.length - 1];
  const stepsInput: Array<Record<string, unknown>> = [];
  for (const msg of req.messages) {
    const blocks: Array<Record<string, unknown>> = [];
    if (msg.role === 'user' && msg.image?.dataUrl) {
      const parsed = parseDataUrl(msg.image.dataUrl, msg.image.mimeType);
      if (parsed) {
        blocks.push({ type: 'image', mime_type: parsed.mime_type, data: parsed.data });
      }
    }
    if (msg.role === 'user' && Array.isArray(msg.attachments)) {
      for (const att of msg.attachments) {
        if (att.dataUrl) {
          const parsed = parseDataUrl(att.dataUrl, att.mimeType);
          if (!parsed) continue;
          const mime = parsed.mime_type.toLowerCase();
          if (att.kind === 'image' || mime.startsWith('image/')) {
            blocks.push({ type: 'image', mime_type: parsed.mime_type, data: parsed.data });
          } else if (att.kind === 'video' || mime.startsWith('video/')) {
            blocks.push({ type: 'video', mime_type: parsed.mime_type, data: parsed.data });
          } else if (att.kind === 'audio' || mime.startsWith('audio/')) {
            blocks.push({ type: 'audio', mime_type: parsed.mime_type, data: parsed.data });
          } else if (mime === 'application/pdf' || att.kind === 'document') {
            blocks.push({ type: 'document', mime_type: parsed.mime_type, data: parsed.data });
          } else {
            blocks.push({
              type: 'text',
              text: `[Archivo externo adjunto: ${att.name || 'archivo'} (${parsed.mime_type}). No contiene texto plano directo.]`,
            });
          }
        } else if (att.textContent && att.textContent.trim()) {
          blocks.push({
            type: 'text',
            text: `[Archivo adjunto: ${att.name || 'archivo'} (${att.mimeType || 'texto'})]\n${redactSecrets(att.textContent.slice(0, 22000))}`,
          });
        }
      }
    }
    const text = redactSecrets(typeof msg.content === 'string' ? msg.content.trim() : '');
    if (text) blocks.push({ type: 'text', text });
    if (blocks.length > 0) {
      stepsInput.push({
        type: msg.role === 'user' ? 'user_input' : 'model_output',
        content: blocks,
      });
    }
  }

  const singlePlainText =
    req.messages.length === 1 &&
    !lastMsg?.image?.dataUrl &&
    !(Array.isArray(lastMsg?.attachments) && lastMsg.attachments.length > 0) &&
    typeof lastMsg?.content === 'string';

  const basePayload: Record<string, unknown> = {
    model: targetModel,
    input: singlePlainText ? redactSecrets(lastMsg.content.trim()) : stepsInput,
    system_instruction: redactSecrets(req.systemInstruction),
    generation_config: { thinking_level: req.thinkingLevel || 'low' },
    stream: streaming,
    store: false,
  };

  if (req.jsonSchema) {
    basePayload.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: req.jsonSchema,
    };
  }

  const includeUrlContext = Boolean(
    req.supportsUrlContext && hasUrl(lastMsg?.content || '') && !req.jsonSchema
  );
  const attemptWebSearch = Boolean(
    req.enableWebSearch && !req.jsonSchema && canAttemptWebSearch()
  );

  const googleTimeoutMs = req.timeoutMs ?? (hasBinaryAttachment(req.messages) ? 28_000 : 18_000);

  // Build tools for primary attempt
  const primaryTools: Array<Record<string, unknown>> = [];
  if (attemptWebSearch) {
    primaryTools.push({ type: 'google_search' });
  }
  if (includeUrlContext) {
    primaryTools.push({ type: 'url_context' });
  }
  const primaryPayload: Record<string, unknown> =
    primaryTools.length > 0 ? { ...basePayload, tools: primaryTools } : basePayload;

  const primaryTimeoutMs = attemptWebSearch
    ? Math.min(googleTimeoutMs, SEARCH_TOOL_TIMEOUT_MS)
    : googleTimeoutMs;

  const primaryRes = await executeGoogleAttempt(
    ai,
    req,
    primaryPayload,
    targetModel,
    streaming,
    primaryTimeoutMs,
    req.onDelta
  );

  if (primaryRes.ok) {
    if (attemptWebSearch) recordWebSearchSuccess();
    return primaryRes;
  }

  // If Google Search grounding stalled or was unavailable before any text streamed,
  // open a brief search cooldown and immediately retry directly so chat stays fast.
  if (
    attemptWebSearch &&
    !primaryRes.streamedAny &&
    !req.isClosed?.() &&
    (primaryRes.category === 'timeout' ||
      primaryRes.category === 'upstream_5xx' ||
      primaryRes.category === 'empty_response' ||
      primaryRes.category === 'invalid_request')
  ) {
    if (primaryRes.category === 'timeout') {
      recordWebSearchTimeout();
    }
    recordDiagnostic({
      route: req.route,
      providerId: 'google',
      model: targetModel,
      durationMs: primaryTimeoutMs,
      status: 'fallback',
      category: primaryRes.category,
      retries: 0,
      message: 'Búsqueda web tardó demasiado; respondiendo directamente sin demora.',
    });

    const directPayload: Record<string, unknown> =
      includeUrlContext && primaryRes.category !== 'invalid_request'
        ? { ...basePayload, tools: [{ type: 'url_context' }] }
        : basePayload;

    return executeGoogleAttempt(
      ai,
      req,
      directPayload,
      targetModel,
      streaming,
      Math.max(12_000, googleTimeoutMs),
      req.onDelta
    );
  }

  return primaryRes;
}

function estimatePromptTokens(req: UnifiedProviderRequest): number {
  const sum =
    req.systemInstruction.length +
    req.messages.reduce((acc, m) => acc + (m.content?.length || 0), 0);
  return Math.max(1, Math.ceil(sum / 4));
}

async function executeUnifiedInternal(
  req: UnifiedProviderRequest,
  streaming: boolean
): Promise<UnifiedProviderResponse> {
  const t0 = Date.now();
  const maxRetries = req.maxRetries ?? 1;
  const allowFallback = req.allowFallback !== false;
  const promptTokens = estimatePromptTokens(req);
  const hasMedia = hasBinaryAttachment(req.messages);

  // Binary media attachment (photo, video, audio, PDF) on non-Google provider routes directly to Google multimodal adapter
  if (req.providerId !== 'google' && hasMedia && allowFallback) {
    const fb = await callGoogleAdapter(
      {
        ...req,
        providerId: 'google',
        model: 'gemini-3.5-flash-lite',
        thinkingLevel: 'low',
        timeoutMs: Math.max(req.timeoutMs ?? 0, 28_000),
      },
      streaming
    );
    const durationMs = Date.now() - t0;
    const tokens = promptTokens + estimateTokens(fb.text);
    if (fb.ok) {
      recordProviderSuccess('google', durationMs, tokens, { asFallback: true });
      recordDiagnostic({
        route: req.route,
        providerId: 'google',
        model: fb.actualModel,
        durationMs,
        status: 'fallback',
        retries: 0,
        message: `${req.providerLabel} solo admite texto; archivo multimodal atendido por Google.`,
      });
      return {
        ok: true,
        text: fb.text,
        providerId: 'google',
        actualProvider: 'Google (multimodal)',
        actualModel: fb.actualModel,
        usedFallback: true,
        fallbackNote: `${req.providerLabel} solo admite texto; archivo analizado con Google.`,
        retries: 0,
        durationMs,
        estimatedTokens: tokens,
        sources: fb.sources,
      };
    }
    recordProviderFailure('google', durationMs, fb.category || 'unknown', fb.errorMessage || 'Error de visión');
    recordDiagnostic({
      route: req.route,
      providerId: 'google',
      model: fb.actualModel,
      durationMs,
      status: 'error',
      category: fb.category,
      retries: 0,
      message: fb.errorMessage || 'Error al analizar imagen.',
    });
    return {
      ok: false,
      text: '',
      providerId: 'google',
      actualProvider: 'Google (visión)',
      actualModel: fb.actualModel,
      usedFallback: true,
      errorCategory: fb.category,
      errorMessage: fb.errorMessage,
      retries: 0,
      durationMs,
      estimatedTokens: promptTokens,
      sources: fb.sources,
    };
  }

  let primaryErrorCategory: ErrorCategory = 'unknown';
  let primaryErrorMessage = 'Proveedor no disponible temporalmente.';
  let retriesUsed = 0;
  let skippedByCircuit = false;
  let streamedAny = false;

  const guardedReq: UnifiedProviderRequest = streaming
    ? {
        ...req,
        onDelta: (chunk: string) => {
          if (chunk.length > 0) streamedAny = true;
          req.onDelta?.(chunk);
        },
      }
    : req;

  // Step 1: Try primary provider if its circuit allows attempts
  if (!canAttemptProvider(req.providerId)) {
    skippedByCircuit = true;
    primaryErrorCategory = 'rate_limit';
    primaryErrorMessage = 'Proveedor en pausa temporal por recuperación automática.';
  } else {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (req.isClosed?.()) break;
      const attemptRes =
        req.providerId === 'google'
          ? await callGoogleAdapter(guardedReq, streaming)
          : { ...(await callOpenAIAdapter(guardedReq, streaming)), sources: [] as UnifiedSource[] };

      if (attemptRes.ok) {
        const durationMs = Date.now() - t0;
        const tokens = promptTokens + estimateTokens(attemptRes.text);
        recordProviderSuccess(req.providerId, durationMs, tokens, { retries: retriesUsed });
        recordDiagnostic({
          route: req.route,
          providerId: req.providerId,
          model: attemptRes.actualModel,
          durationMs,
          status: 'ok',
          retries: retriesUsed,
          message: retriesUsed > 0 ? `Recuperado tras ${retriesUsed} reintento(s).` : 'OK',
        });
        return {
          ok: true,
          text: attemptRes.text,
          providerId: req.providerId,
          actualProvider: req.providerLabel,
          actualModel: attemptRes.actualModel,
          usedFallback: false,
          retries: retriesUsed,
          durationMs,
          estimatedTokens: tokens,
          sources: attemptRes.sources,
        };
      }

      primaryErrorCategory = attemptRes.category || 'unknown';
      primaryErrorMessage = attemptRes.errorMessage || 'Fallo del proveedor.';

      // Do not retry if already emitted partial text in streaming mode
      if (!attemptRes.retryable || attempt >= maxRetries || (streaming && (streamedAny || attemptRes.text.length > 0))) {
        break;
      }
      retriesUsed += 1;
      recordProviderRetry(req.providerId);
      const backoffMs = 200 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    }

    recordProviderFailure(
      req.providerId,
      Date.now() - t0,
      primaryErrorCategory,
      primaryErrorMessage,
      retriesUsed
    );
    recordDiagnostic({
      route: req.route,
      providerId: req.providerId,
      model: req.model,
      durationMs: Date.now() - t0,
      status: primaryErrorCategory === 'rate_limit' ? 'rate_limited' : 'error',
      category: primaryErrorCategory,
      retries: retriesUsed,
      message: primaryErrorMessage,
    });
  }

  // Step 2: Automatic fallback (cross-model for Google, or Google Gemini for external providers)
  if (
    req.providerId === 'google' &&
    allowFallback &&
    process.env.GEMINI_API_KEY &&
    !req.isClosed?.() &&
    !streamedAny &&
    primaryErrorCategory !== 'auth' &&
    primaryErrorCategory !== 'rate_limit'
  ) {
    const altModel: 'gemini-helium' | 'gemini-3.5-flash-lite' =
      req.model === 'gemini-helium' ? 'gemini-3.5-flash-lite' : 'gemini-helium';
    const fbStart = Date.now();
    const fbRes = await callGoogleAdapter(
      {
        ...req,
        model: altModel,
        thinkingLevel: 'minimal',
        enableWebSearch: false,
        timeoutMs: Math.max(12_000, hasMedia ? 24_000 : 14_000),
      },
      streaming
    );
    const fbDuration = Date.now() - fbStart;
    if (fbRes.ok) {
      const tokens = promptTokens + estimateTokens(fbRes.text);
      recordProviderSuccess('google', fbDuration, tokens, { asFallback: true });
      const note = `Recuperado automáticamente con ${altModel}.`;
      recordDiagnostic({
        route: req.route,
        providerId: 'google',
        model: fbRes.actualModel,
        durationMs: fbDuration,
        status: 'fallback',
        category: primaryErrorCategory,
        retries: retriesUsed,
        message: note,
      });
      return {
        ok: true,
        text: fbRes.text,
        providerId: 'google',
        actualProvider: req.providerLabel,
        actualModel: fbRes.actualModel,
        usedFallback: true,
        fallbackNote: note,
        retries: retriesUsed,
        durationMs: Date.now() - t0,
        estimatedTokens: tokens,
        sources: fbRes.sources,
      };
    }
  } else if (req.providerId !== 'google' && allowFallback && process.env.GEMINI_API_KEY && !req.isClosed?.() && !streamedAny) {
    const fbStart = Date.now();
    const fbTimeoutMs = Math.max(req.timeoutMs ?? 0, hasMedia ? 28_000 : 18_000);
    const fbReq: UnifiedProviderRequest = {
      ...req,
      providerId: 'google',
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: req.route === 'collaborate' ? 'minimal' : req.thinkingLevel === 'high' ? 'low' : (req.thinkingLevel || 'low'),
      timeoutMs: fbTimeoutMs,
      enableWebSearch: req.enableWebSearch,
      jsonSchema: undefined,
    };

    let fbRetries = 0;
    let fbRes = await callGoogleAdapter(fbReq, streaming);
    if (!fbRes.ok && fbRes.retryable && !req.isClosed?.() && !streamedAny) {
      fbRetries = 1;
      recordProviderRetry('google');
      await new Promise((r) => setTimeout(r, 250));
      if (!req.isClosed?.() && !streamedAny) {
        fbRes = await callGoogleAdapter(fbReq, streaming);
      }
    }

    const fbDuration = Date.now() - fbStart;
    const totalDuration = Date.now() - t0;
    if (fbRes.ok) {
      const tokens = promptTokens + estimateTokens(fbRes.text);
      recordProviderSuccess('google', fbDuration, tokens, { asFallback: true, retries: fbRetries });
      const note = skippedByCircuit
        ? `${req.providerLabel} en recuperación temporal; atendido con respaldo de Google.`
        : `${req.providerLabel}: ${primaryErrorMessage} Atendido con respaldo de Google.`;
      recordDiagnostic({
        route: req.route,
        providerId: 'google',
        model: fbRes.actualModel,
        durationMs: fbDuration,
        status: 'fallback',
        category: primaryErrorCategory,
        retries: retriesUsed + fbRetries,
        message: note,
      });
      return {
        ok: true,
        text: fbRes.text,
        providerId: 'google',
        actualProvider: 'Google (respaldo)',
        actualModel: fbRes.actualModel,
        usedFallback: true,
        fallbackNote: note,
        retries: retriesUsed + fbRetries,
        durationMs: totalDuration,
        estimatedTokens: tokens,
        sources: fbRes.sources,
      };
    }
    recordProviderFailure('google', fbDuration, fbRes.category || 'unknown', fbRes.errorMessage || 'Fallo de respaldo', fbRetries);
    recordDiagnostic({
      route: req.route,
      providerId: 'google',
      model: fbRes.actualModel,
      durationMs: fbDuration,
      status: 'error',
      category: fbRes.category,
      retries: retriesUsed + fbRetries,
      message: `Respaldo falló: ${fbRes.errorMessage || 'sin respuesta'}`,
    });
  }

  return {
    ok: false,
    text: '',
    providerId: req.providerId,
    actualProvider: req.providerLabel,
    actualModel: req.model,
    usedFallback: false,
    errorCategory: primaryErrorCategory,
    errorMessage: primaryErrorMessage,
    retries: retriesUsed,
    durationMs: Date.now() - t0,
    estimatedTokens: promptTokens,
    sources: [],
  };
}

export function invokeUnifiedProvider(req: UnifiedProviderRequest): Promise<UnifiedProviderResponse> {
  return executeUnifiedInternal(req, false);
}

export function streamUnifiedProvider(req: UnifiedProviderRequest): Promise<UnifiedProviderResponse> {
  return executeUnifiedInternal(req, true);
}
