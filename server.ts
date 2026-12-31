import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEXUS_AGENTS, PUBLIC_AGENTS, getAgentById } from './src/shared/agents.ts';
import type { ProviderId } from './src/shared/types.ts';
import {
  handleCollaborateRequest,
  handleResynthesizeRequest,
  getOrchestratorHealthSummary,
  streamCollectiveSupportResponse,
} from './serverCollab.ts';
import {
  checkRequestRateLimit,
  classifyError,
  estimateTokens,
  getDiagnosticsSnapshot,
  getGeminiAudioClient,
  invokeUnifiedProvider,
  recordDiagnostic,
  recordProviderFailure,
  recordProviderRetry,
  recordProviderSuccess,
  redactSecrets,
  streamUnifiedProvider,
  type RateLimitRule,
  type UnifiedAttachment,
  type UnifiedMessage,
} from './serverCore.ts';
import {
  ALL_DATA_CATEGORIES,
  buildDataCenterContextForAgent,
  exportFullDataCenterArchive,
  getDataCenterOverview,
  getRawRecordById,
  ingestDataCenterRecord,
  listConflicts,
  resolveConflict,
  searchDataCenter,
  setNodeVerification,
  updateAgentPermission,
  type DataCategory,
  type DataRecordKind,
  type VerificationStatus,
} from './serverDataCenter.ts';
import {
  exportMonitorArchive,
  getDecisionLogById,
  getMonitorSummary,
} from './serverMonitor.ts';
import {
  handleAndroidKitDownload,
  handleLauncherDownload,
  handleTwaManifestDownload,
} from './serverAppKit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const BEYBLADE_TOPIC_RE =
  /\b(beyblade|bey\b|beybattle|battle\s*pass|shoot\s*power|ratchet|x[-\s]?dash|wizard\s*rod|phoenix\s*wing|soar\s*phoenix|dran\s*buster|cobalt\s*dragoon|silver\s*wolf|aero\s*pegasus|impact\s*drake|golem\s*rock|shark\s*edge|tyranno\s*beat|takara\s*tomy|hasbro|blader|estadio\s*x|xtreme\s*stadium|low\s*flat|elevate|hexa|rush\b|ball\b|orb\b|point\b|combo(?:s)?\s+de\s+bey|piezas?\s+de\s+bey|puntas?\s+de\s+bey)\b/i;

const BEYBLADE_GLOBAL_SUFFIX = `

[CONOCIMIENTO GLOBAL BEYBLADE X — VERIFICACIÓN DE FUENTES]
- Tienes acceso a información oficial de Beyblade X (Takara Tomy, Hasbro, reglamentos y catálogos oficiales) así como a discusiones, pruebas reales, teorías, estadísticas estimadas y rumores de comunidades/fans de Beyblade en todo el mundo (aunque contengan información no confirmada o contradictoria).
- Contrasta SIEMPRE lo que dice la comunidad frente a fuentes oficiales y confiables (prioriza páginas oficiales de Takara Tomy, Hasbro, Beyblade X oficiales, bases competitivas y pruebas verificables).
- Separa claramente en tu respuesta:
  1. **Datos oficiales confirmados** (si existen; si no, indica **"En proceso"**).
  2. **Consenso / pruebas reales de la comunidad (fans)** (incluyendo estimaciones numéricas comunitarias y comportamiento real de las puntas/bits en batalla).
  3. **Rumores o información no verificada** (márcala explícitamente como no confirmada).`;

const ALLOWED_CUSTOM_MODELS: Record<string, { providerId: ProviderId; providerLabel: string }> = {
  'gemini-3.5-flash-lite': { providerId: 'google', providerLabel: 'Google' },
  'gemini-helium': { providerId: 'google', providerLabel: 'Google' },
  'DeepSeek-V4.1-Flash-1017': { providerId: 'ovh', providerLabel: 'DeepSeek' },
  'Mistral-Small-3.2-24B-Instruct-2506': { providerId: 'ovh', providerLabel: 'Mistral AI' },
  'Qwen3.6-27B': { providerId: 'ovh', providerLabel: 'Alibaba Qwen' },
  'gpt-oss-120b': { providerId: 'ovh', providerLabel: 'OpenAI OSS' },
  'nemotron3-nano-30b': { providerId: 'ovh', providerLabel: 'NVIDIA' },
  'Olala-v1.0-summarise': { providerId: 'ovh', providerLabel: 'Olala AI' },
  'kilo-auto/free': { providerId: 'kilo', providerLabel: 'Kilo Free' },
  'openai-fast': { providerId: 'pollinations', providerLabel: 'Pollinations' },
};

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'local';
}

function createRateLimitMiddleware(route: RateLimitRule['route']) {
  return (req: Request, res: Response, next: NextFunction) => {
    const check = checkRequestRateLimit(route, getClientKey(req));
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      res.status(429).json({
        error: check.message,
        message: check.message,
        retryAfterSec: check.retryAfterSec,
      });
      return;
    }
    next();
  };
}

function cleanTextForTts(raw: string): string {
  return redactSecrets(raw)
    .replace(/```[\s\S]*?```/g, ' (bloque de código) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s)]+/g, 'enlace')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+\./g, '.')
    .trim()
    .slice(0, 12000);
}

function splitTextForTts(text: string, maxChunkChars = 2200): string[] {
  if (text.length <= maxChunkChars) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= maxChunkChars) {
      chunks.push(remaining.trim());
      break;
    }
    const slice = remaining.slice(0, maxChunkChars);
    let breakAt = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    if (breakAt < maxChunkChars * 0.4) {
      breakAt = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(', '), slice.lastIndexOf(' '));
    }
    if (breakAt < 100) {
      breakAt = maxChunkChars;
    } else {
      breakAt += 1;
    }
    const part = remaining.slice(0, breakAt).trim();
    if (part) chunks.push(part);
    remaining = remaining.slice(breakAt).trim();
  }
  return chunks;
}

function extractWavPcm(buf: Buffer): { header: Buffer; pcm: Buffer } | null {
  if (buf.length < 44 || buf.slice(0, 4).toString('ascii') !== 'RIFF') return null;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.slice(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const pcmStart = offset + 8;
      const pcmEnd = Math.min(buf.length, pcmStart + chunkSize);
      return { header: buf.slice(0, pcmStart), pcm: buf.slice(pcmStart, pcmEnd) };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return null;
}

function concatWavBuffers(wavs: Buffer[]): Buffer {
  if (wavs.length === 1) return wavs[0];
  const first = extractWavPcm(wavs[0]);
  if (!first) return wavs[0];
  const pcmParts: Buffer[] = [first.pcm];
  for (let i = 1; i < wavs.length; i++) {
    const part = extractWavPcm(wavs[i]);
    if (part) pcmParts.push(part.pcm);
  }
  const combinedPcm = Buffer.concat(pcmParts);
  const header = Buffer.from(first.header);
  header.writeUInt32LE(header.length - 8 + combinedPcm.length, 4);
  header.writeUInt32LE(combinedPcm.length, header.length - 4);
  return Buffer.concat([header, combinedPcm]);
}

function formatFriendlyError(err: unknown): string {
  const classified = classifyError(err);
  if (classified.category === 'auth') {
    return 'El servicio principal de IA no está disponible temporalmente. El creador puede revisar su configuración privada.';
  }
  if (classified.category === 'rate_limit') {
    return 'Se alcanzó temporalmente el límite de solicitudes. Espera unos segundos y vuelve a intentarlo.';
  }
  if (classified.category === 'timeout') {
    return 'La respuesta tardó demasiado. Intenta con una pregunta más corta o reintenta.';
  }
  return redactSecrets(classified.message);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '35mb' }));

  app.get('/manifest.webmanifest', (_req, res) => {
    const manifestPath = path.resolve(__dirname, 'public', 'manifest.webmanifest');
    const distManifestPath = path.resolve(__dirname, 'dist', 'manifest.webmanifest');
    const file = fs.existsSync(distManifestPath) && isProduction ? distManifestPath : manifestPath;
    if (!fs.existsSync(file)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(file);
  });

  app.get('/sw.js', (_req, res) => {
    const swPath = path.resolve(__dirname, 'public', 'sw.js');
    const distSwPath = path.resolve(__dirname, 'dist', 'sw.js');
    const file = fs.existsSync(distSwPath) && isProduction ? distSwPath : swPath;
    if (!fs.existsSync(file)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(file);
  });

  app.get('/api/app/twa-manifest', handleTwaManifestDownload);
  app.get('/api/app/launcher', handleLauncherDownload);
  app.get('/api/app/android-kit', (req, res) => {
    void handleAndroidKitDownload(req, res);
  });

  const serverBootVersion = String(Date.now());
  app.get('/api/app/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let version = serverBootVersion;
    try {
      const distIndex = path.resolve(__dirname, 'dist', 'index.html');
      if (isProduction && fs.existsSync(distIndex)) {
        version = `${Math.round(fs.statSync(distIndex).mtimeMs)}`;
      }
    } catch {
      // Keep boot version
    }
    res.json({ version, updatedAt: Date.now() });
  });

  // -------------------------------------------------------------------------
  // Beyblade X Live Parts Updater (AI-verified official + fan battle behavior)
  // -------------------------------------------------------------------------
  app.post('/api/beyblade/update-parts', createRateLimitMiddleware('collaborate'), async (req, res) => {
    try {
      const existingNames = Array.isArray(req.body?.existingNames)
        ? req.body.existingNames
            .filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)
            .slice(0, 80)
        : [];
      const focusQuery =
        typeof req.body?.focusQuery === 'string' && req.body.focusQuery.trim()
          ? redactSecrets(req.body.focusQuery.trim()).slice(0, 240)
          : '';

      const schema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          parts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                kind: { type: 'string', enum: ['blade', 'ratchet', 'bit'] },
                archetype: { type: 'string', enum: ['Ataque', 'Defensa', 'Resistencia', 'Equilibrio'] },
                releaseInfo: { type: 'string' },
                officialStatus: { type: 'string', enum: ['confirmada', 'en_proceso'] },
                attack: { type: 'number' },
                defense: { type: 'number' },
                stamina: { type: 'number' },
                weightGrams: { type: 'number' },
                burstResistance: { type: 'string' },
                dash: { type: 'string' },
                fanBehavior: { type: 'string' },
                fanTags: { type: 'array', items: { type: 'string' } },
                fanAttack: { type: 'number' },
                fanDefense: { type: 'number' },
                fanStamina: { type: 'number' },
                fanBurstControl: { type: 'number' },
                fanDashControl: { type: 'number' },
                fanStatsNotes: { type: 'string' },
              },
              required: ['name', 'kind', 'archetype', 'officialStatus', 'fanBehavior', 'fanTags'],
            },
          },
        },
        required: ['summary', 'parts'],
      };

      const prompt = [
        'Actualiza la base de datos de piezas de Beyblade X (Blades, Ratchets y Bits) hasta los lanzamientos más recientes que conozcas con certeza.',
        focusQuery ? `Prioriza investigar especialmente: ${focusQuery}` : 'Incluye piezas recientes, meta competitivo o faltantes de esta lista.',
        existingNames.length > 0 ? `Piezas ya existentes en la app (puedes actualizar su comportamiento o añadir nuevas): ${existingNames.join(', ')}` : '',
        'Reglas estrictas:',
        '- Devuelve entre 4 y 10 piezas relevantes en español.',
        '- NUNCA inventes estadísticas oficiales: si no tienes confirmación exacta de los números oficiales (ATK/DEF/STA/peso), pon officialStatus="en_proceso" y omite esos números.',
        '- Además incluye SIEMPRE estimaciones de la comunidad/fans basadas en pruebas reales en batalla: fanAttack, fanDefense, fanStamina (escala 0-100), fanBurstControl (0-100), fanDashControl (0-100) y fanStatsNotes.',
        '- En "fanBehavior" describe con precisión el comportamiento real en batalla reportado por jugadores/pruebas (fricción, X-Dash, retroceso, LAD, resistencia al Burst, inclinación, ventajas y debilidades).',
        '- En "fanTags" incluye 2-4 etiquetas cortas en español.',
      ].filter(Boolean).join('\n');

      const aiRes = await invokeUnifiedProvider({
        providerId: 'google',
        providerLabel: 'Google · Actualizador Beyblade X',
        model: 'gemini-3.5-flash-lite',
        systemInstruction:
          'Eres un analista riguroso de Beyblade X. Separas estrictamente estadísticas oficiales confirmadas de piezas aún "en_proceso", incluyes estadísticas estimadas por la comunidad (fans) y documentas el comportamiento real de las puntas, blades y ratchets observado en batallas reales. Respondes siempre en español y devuelves JSON válido.',
        messages: [{ role: 'user', content: prompt }],
        thinkingLevel: 'low',
        supportsUrlContext: true,
        jsonSchema: schema,
        maxRetries: 1,
        route: 'chat',
        allowFallback: false,
      });

      if (!aiRes.ok) {
        res.status(502).json({
          error: redactSecrets(aiRes.errorMessage || 'No se pudo consultar la actualización de piezas ahora.'),
        });
        return;
      }

      let parsed: { summary?: string; parts?: Array<Record<string, unknown>> } | null = null;
      try {
        parsed = JSON.parse(aiRes.text) as { summary?: string; parts?: Array<Record<string, unknown>> };
      } catch {
        const match = aiRes.text.match(/(\{[\s\S]*\})/);
        if (match) {
          parsed = JSON.parse(match[1]) as { summary?: string; parts?: Array<Record<string, unknown>> };
        }
      }

      if (!parsed || !Array.isArray(parsed.parts)) {
        res.status(502).json({ error: 'La IA devolvió un formato incompleto. Intenta de nuevo.' });
        return;
      }

      const validKinds = new Set(['blade', 'ratchet', 'bit']);
      const validArch = new Set(['Ataque', 'Defensa', 'Resistencia', 'Equilibrio']);
      const now = Date.now();

      const normalized = parsed.parts
        .filter((p) => p && typeof p.name === 'string' && validKinds.has(String(p.kind)))
        .slice(0, 12)
        .map((p) => {
          const name = redactSecrets(String(p.name).trim()).slice(0, 60);
          const kind = String(p.kind) as 'blade' | 'ratchet' | 'bit';
          const archRaw = String(p.archetype);
          const archetype = validArch.has(archRaw) ? archRaw : 'Equilibrio';
          const hasConfirmedStats =
            p.officialStatus === 'confirmada' &&
            (Number.isFinite(Number(p.attack)) || Number.isFinite(Number(p.defense)) || Number.isFinite(Number(p.stamina)));
          const officialStatus = hasConfirmedStats ? 'confirmada' : 'en_proceso';
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          return {
            id: `${kind}-${slug || now}`,
            name,
            kind,
            archetype,
            releaseInfo: typeof p.releaseInfo === 'string' ? redactSecrets(p.releaseInfo).slice(0, 80) : undefined,
            officialStatus,
            officialStats: hasConfirmedStats
              ? {
                  attack: Number.isFinite(Number(p.attack)) ? Math.round(Number(p.attack)) : undefined,
                  defense: Number.isFinite(Number(p.defense)) ? Math.round(Number(p.defense)) : undefined,
                  stamina: Number.isFinite(Number(p.stamina)) ? Math.round(Number(p.stamina)) : undefined,
                  weightGrams: Number.isFinite(Number(p.weightGrams)) ? Number(Number(p.weightGrams).toFixed(1)) : undefined,
                  burstResistance: typeof p.burstResistance === 'string' ? p.burstResistance.slice(0, 40) : undefined,
                  dash: typeof p.dash === 'string' ? p.dash.slice(0, 20) : undefined,
                }
              : undefined,
            fanStats:
              Number.isFinite(Number(p.fanAttack)) ||
              Number.isFinite(Number(p.fanDefense)) ||
              Number.isFinite(Number(p.fanStamina))
                ? {
                    attack: Number.isFinite(Number(p.fanAttack)) ? Math.max(0, Math.min(100, Math.round(Number(p.fanAttack)))) : undefined,
                    defense: Number.isFinite(Number(p.fanDefense)) ? Math.max(0, Math.min(100, Math.round(Number(p.fanDefense)))) : undefined,
                    stamina: Number.isFinite(Number(p.fanStamina)) ? Math.max(0, Math.min(100, Math.round(Number(p.fanStamina)))) : undefined,
                    burstControl: Number.isFinite(Number(p.fanBurstControl)) ? Math.max(0, Math.min(100, Math.round(Number(p.fanBurstControl)))) : undefined,
                    dashControl: Number.isFinite(Number(p.fanDashControl)) ? Math.max(0, Math.min(100, Math.round(Number(p.fanDashControl)))) : undefined,
                    notes: typeof p.fanStatsNotes === 'string' ? redactSecrets(p.fanStatsNotes).slice(0, 200) : undefined,
                  }
                : undefined,
            fanBehavior: redactSecrets(String(p.fanBehavior || 'Comportamiento en recopilación.')).slice(0, 420),
            fanTags: Array.isArray(p.fanTags)
              ? p.fanTags.filter((t): t is string => typeof t === 'string').slice(0, 4).map((t) => t.slice(0, 28))
              : [],
            status: hasConfirmedStats ? 'comunidad' : 'en_proceso',
            updatedAt: now,
            sourceNote: hasConfirmedStats
              ? 'Actualizado por IA (oficial + estimación de la comunidad).'
              : 'Estadísticas oficiales en proceso; incluye estimación de fans.',
          };
        });

      res.json({
        ok: true,
        summary: redactSecrets(String(parsed.summary || `Se procesaron ${normalized.length} piezas.`)).slice(0, 280),
        parts: normalized,
      });
    } catch (err) {
      res.status(500).json({
        error: redactSecrets(err instanceof Error ? err.message : 'Error al actualizar piezas.'),
      });
    }
  });

  app.get('/api/health', (_req, res) => {
    const snap = getDiagnosticsSnapshot();
    res.json({
      ok: true,
      agentsCount: NEXUS_AGENTS.length,
      providers: [
        'Google',
        'DeepSeek',
        'Mistral AI',
        'Alibaba Qwen',
        'OpenAI OSS',
        'NVIDIA',
        'Olala AI',
        'Kilo Free',
        'Pollinations',
      ],
      ready: snap.secrets.geminiConfigured,
      uptimeSec: snap.uptimeSec,
      diagnosticsAvailable: true,
    });
  });

  app.get('/api/diagnostics', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getDiagnosticsSnapshot());
  });

  // -------------------------------------------------------------------------
  // NEXUS MONITOR API (Connections, Quality Benchmarks & Decision Logs)
  // -------------------------------------------------------------------------
  app.get('/api/monitor/overview', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...getDiagnosticsSnapshot(),
      ...getMonitorSummary(),
    });
  });

  app.get('/api/monitor/decisions', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ decisions: getMonitorSummary().recentDecisions });
  });

  app.get('/api/monitor/decisions/:sessionId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const log = getDecisionLogById(req.params.sessionId);
    if (!log) {
      res.status(404).json({ error: 'Registro de colaboración no encontrado.' });
      return;
    }
    res.json(log);
  });

  app.get('/api/monitor/export', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-monitor-report.json"');
    res.json(exportMonitorArchive());
  });

  app.get('/api/agents', (_req, res) => {
    res.json({ agents: PUBLIC_AGENTS });
  });

  app.get('/api/collaborate/status', (_req, res) => {
    res.json(getOrchestratorHealthSummary());
  });

  // -------------------------------------------------------------------------
  // Nexus Core Shared Data Center API
  // -------------------------------------------------------------------------
  app.get('/api/datacenter/overview', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getDataCenterOverview());
  });

  app.get('/api/datacenter/search', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const catRaw = typeof req.query.category === 'string' ? req.query.category : 'all';
    const category =
      catRaw === 'all' || ALL_DATA_CATEGORIES.includes(catRaw as DataCategory)
        ? (catRaw as DataCategory | 'all')
        : 'all';
    const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status =
      statusRaw === 'verificada' || statusRaw === 'pendiente' || statusRaw === 'contradictoria'
        ? statusRaw
        : 'all';
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : 'all';
    const forAgentId = typeof req.query.forAgentId === 'string' && req.query.forAgentId.trim()
      ? req.query.forAgentId.trim()
      : undefined;
    const limit = Number(req.query.limit) || 35;

    res.json(searchDataCenter({ query: q, category, status, agentId, forAgentId, limit }));
  });

  app.get('/api/datacenter/raw/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const raw = getRawRecordById(req.params.id);
    if (!raw) {
      res.status(404).json({ error: 'Registro original no encontrado.' });
      return;
    }
    res.json(raw);
  });

  app.get('/api/datacenter/conflicts', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const st = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status = st === 'abierta' || st === 'resuelta' ? st : 'all';
    res.json({ conflicts: listConflicts(status) });
  });

  app.post('/api/datacenter/verify', (req, res) => {
    const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : '';
    const statusRaw = typeof req.body?.status === 'string' ? req.body.status : '';
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    if (
      !nodeId ||
      (statusRaw !== 'verificada' && statusRaw !== 'pendiente' && statusRaw !== 'contradictoria')
    ) {
      res.status(400).json({ error: 'Parámetros de verificación inválidos.' });
      return;
    }
    const updated = setNodeVerification(nodeId, statusRaw as VerificationStatus, note);
    if (!updated) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }
    res.json({ ok: true, node: updated });
  });

  app.post('/api/datacenter/conflicts/:id/resolve', (req, res) => {
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const resolved = resolveConflict(req.params.id, note);
    if (!resolved) {
      res.status(404).json({ error: 'Contradicción no encontrada.' });
      return;
    }
    res.json({ ok: true, conflict: resolved });
  });

  app.put('/api/datacenter/permissions/:agentId', (req, res) => {
    const agentId = req.params.agentId?.trim();
    if (!agentId) {
      res.status(400).json({ error: 'ID de IA inválido.' });
      return;
    }
    const updated = updateAgentPermission(agentId, {
      readScope: req.body?.readScope,
      allowedCategories: req.body?.allowedCategories,
      canWrite: req.body?.canWrite,
      onlyVerified: req.body?.onlyVerified,
      agentName: req.body?.agentName,
    });
    res.json({ ok: true, permission: updated });
  });

  app.post('/api/datacenter/records', (req, res) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const kindRaw = typeof req.body?.kind === 'string' ? req.body.kind : 'manual';
    const validKinds = new Set<DataRecordKind>([
      'chat',
      'collab_initial',
      'collab_revision',
      'collab_synthesis',
      'compare',
      'manual',
    ]);
    const kind: DataRecordKind = validKinds.has(kindRaw as DataRecordKind)
      ? (kindRaw as DataRecordKind)
      : 'manual';
    const agentId = typeof req.body?.agentId === 'string' && req.body.agentId.trim()
      ? req.body.agentId.trim().slice(0, 60)
      : 'nexus-core';
    const agentName = typeof req.body?.agentName === 'string' && req.body.agentName.trim()
      ? req.body.agentName.trim().slice(0, 60)
      : 'Usuario / Nexus Core';
    const providerLabel = typeof req.body?.providerLabel === 'string'
      ? req.body.providerLabel.slice(0, 40)
      : 'Registro directo';
    const model = typeof req.body?.model === 'string' ? req.body.model.slice(0, 60) : 'manual';
    const promptContext = typeof req.body?.promptContext === 'string'
      ? req.body.promptContext.slice(0, 600)
      : undefined;
    const categoryRaw = typeof req.body?.category === 'string' ? req.body.category : undefined;
    const categories =
      categoryRaw && ALL_DATA_CATEGORIES.includes(categoryRaw as DataCategory)
        ? [categoryRaw as DataCategory]
        : undefined;
    const statusRaw = typeof req.body?.verificationStatus === 'string' ? req.body.verificationStatus : undefined;
    const verificationStatus =
      statusRaw === 'verificada' || statusRaw === 'pendiente' || statusRaw === 'contradictoria'
        ? (statusRaw as VerificationStatus)
        : undefined;

    const ingested = ingestDataCenterRecord({
      content,
      title,
      categories,
      verificationStatus,
      skipWritePermissionCheck: kind === 'manual',
      source: {
        kind,
        agentId,
        agentName,
        providerLabel,
        model,
        promptContext,
      },
    });
    if (!ingested) {
      res.status(400).json({ error: 'El contenido es demasiado corto o la IA no tiene permiso de escritura.' });
      return;
    }
    res.status(201).json({
      ok: true,
      rawId: ingested.rawRecord.id,
      nodeId: ingested.node.id,
      wasDuplicate: ingested.wasDuplicate,
      newConflicts: ingested.newConflicts.length,
    });
  });

  app.get('/api/datacenter/export', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-core-datacenter.json"');
    res.json(exportFullDataCenterArchive());
  });

  app.post('/api/collaborate', createRateLimitMiddleware('collaborate'), handleCollaborateRequest);
  app.post(
    '/api/collaborate/synthesize',
    createRateLimitMiddleware('synthesize'),
    handleResynthesizeRequest
  );

  app.post('/api/tts', createRateLimitMiddleware('tts'), async (req, res) => {
    const startedAt = Date.now();
    let retriesUsed = 0;

    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
      const cleanText = cleanTextForTts(rawText);
      if (!cleanText) {
        res.status(400).json({ error: 'No hay texto para leer.' });
        return;
      }

      const audioAi = getGeminiAudioClient();
      if (!audioAi) {
        res.status(503).json({ error: 'Servicio de voz no configurado.' });
        return;
      }

      const chunks = splitTextForTts(cleanText, 2800);
      let mimeType = 'audio/wav';

      const synthesizeChunk = async (chunk: string): Promise<Buffer> => {
        let base64Audio: string | undefined;
        let lastErr: unknown;

        for (let attempt = 0; attempt <= 1; attempt++) {
          try {
            const interaction = (await audioAi.interactions.create({
              model: 'gemini-3.8-flash-lite-tts',
              input: [
                {
                  type: 'text',
                  text: chunk,
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style: 'Voz femenina única, cálida, clara, natural y uniforme en español.',
                    },
                  ],
                },
              ],
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [
                  {
                    language: 'es-ES',
                    voice: 'Kore',
                  },
                ],
              },
              store: false,
            } as Parameters<typeof audioAi.interactions.create>[0])) as {
              output_audio?: { data?: string; mime_type?: string };
            };

            base64Audio = interaction.output_audio?.data;
            if (interaction.output_audio?.mime_type) {
              mimeType = interaction.output_audio.mime_type;
            }
            if (base64Audio) {
              lastErr = undefined;
              break;
            }
            lastErr = new Error('Respuesta de audio vacía.');
          } catch (err) {
            lastErr = err;
            const classified = classifyError(err);
            if (!classified.retryable || attempt >= 1) break;
            retriesUsed += 1;
            recordProviderRetry('google');
            await new Promise((r) => setTimeout(r, 250));
          }
        }

        if (!base64Audio) {
          throw lastErr || new Error('No se pudo generar el audio completo.');
        }
        return Buffer.from(base64Audio, 'base64');
      };

      // Generate chunks concurrently (up to 3 at a time) for much faster voice playback
      const wavBuffers: Buffer[] = new Array(chunks.length);
      let cursor = 0;
      const workerCount = Math.min(3, chunks.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < chunks.length) {
            const idx = cursor++;
            wavBuffers[idx] = await synthesizeChunk(chunks[idx]);
          }
        })
      );

      const finalWav = concatWavBuffers(wavBuffers);
      const durationMs = Date.now() - startedAt;
      recordProviderSuccess('google', durationMs, estimateTokens(cleanText), {
        retries: retriesUsed,
      });
      recordDiagnostic({
        route: 'tts',
        providerId: 'google',
        model: 'gemini-3.8-flash-lite-tts',
        durationMs,
        status: 'ok',
        retries: retriesUsed,
        message: `Audio generado (${chunks.length} fragmento${chunks.length === 1 ? '' : 's'}).`,
      });

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(finalWav.length));
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.status(200).end(finalWav);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const classified = classifyError(err);
      recordProviderFailure('google', durationMs, classified.category, classified.message, retriesUsed);
      recordDiagnostic({
        route: 'tts',
        providerId: 'google',
        model: 'gemini-3.8-flash-lite-tts',
        durationMs,
        status: classified.category === 'rate_limit' ? 'rate_limited' : 'error',
        category: classified.category,
        retries: retriesUsed,
        message: classified.message,
      });
      res
        .status(classified.category === 'rate_limit' ? 429 : 502)
        .json({ error: 'La voz no está disponible temporalmente. Intenta en unos segundos.' });
    }
  });

  app.post('/api/chat', createRateLimitMiddleware('chat'), async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const { agentId, messages, customAgent } = req.body as {
        agentId?: string;
        messages?: UnifiedMessage[];
        customAgent?: {
          name?: string;
          model?: string;
          providerId?: ProviderId;
          thinkingLevel?: string;
          systemInstruction?: string;
          supportsUrlContext?: boolean;
        };
      };

      const builtInAgent = getAgentById(typeof agentId === 'string' ? agentId : '');
      const allowedThinking = new Set(['minimal', 'low', 'medium', 'high']);

      const customModelMeta =
        customAgent?.model && customAgent.model in ALLOWED_CUSTOM_MODELS
          ? ALLOWED_CUSTOM_MODELS[customAgent.model]
          : undefined;

      const agent = builtInAgent
        ? builtInAgent
        : customAgent && typeof customAgent === 'object'
          ? {
              id: typeof agentId === 'string' && agentId.trim() ? agentId.trim() : 'custom',
              name:
                typeof customAgent.name === 'string' && customAgent.name.trim()
                  ? customAgent.name.trim().slice(0, 60)
                  : 'IA personalizada',
              providerId: customModelMeta?.providerId ?? 'google',
              providerLabel: customModelMeta?.providerLabel ?? 'Google',
              model: customModelMeta ? customAgent.model! : 'gemini-3.5-flash-lite',
              modelLabel: customModelMeta ? customAgent.model! : 'Gemini 3.5 Flash Lite',
              thinkingLevel: allowedThinking.has(customAgent.thinkingLevel ?? '')
                ? (customAgent.thinkingLevel as 'minimal' | 'low' | 'medium' | 'high')
                : 'low',
              systemInstruction:
                typeof customAgent.systemInstruction === 'string' &&
                customAgent.systemInstruction.trim()
                  ? customAgent.systemInstruction.trim().slice(0, 4000)
                  : 'Eres una inteligencia artificial útil y especializada dentro de Nexus. Responde en español.',
              supportsUrlContext: Boolean(customAgent.supportsUrlContext),
              supportsImages: (customModelMeta?.providerId ?? 'google') === 'google',
            }
          : undefined;

      if (!agent) {
        writeEvent({ type: 'error', message: 'La inteligencia artificial seleccionada no existe.' });
        res.end();
        return;
      }

      if (!Array.isArray(messages) || messages.length === 0) {
        writeEvent({ type: 'error', message: 'Escribe un mensaje para comenzar.' });
        res.end();
        return;
      }

      const trimmedMessages: UnifiedMessage[] = messages
        .slice(-20)
        .filter((m): m is UnifiedMessage => {
          if (!m || (m.role !== 'user' && m.role !== 'assistant')) return false;
          const hasText = typeof m.content === 'string' && m.content.trim().length > 0;
          const hasImg = Boolean(m.image?.dataUrl);
          const hasAtt = Array.isArray(m.attachments) && m.attachments.length > 0;
          return hasText || hasImg || hasAtt;
        })
        .map((m) => ({
          role: m.role,
          content: redactSecrets(typeof m.content === 'string' ? m.content : ''),
          image: m.image,
          attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 6) : undefined,
        }));

      if (trimmedMessages.length === 0) {
        writeEvent({ type: 'error', message: 'El mensaje está vacío.' });
        res.end();
        return;
      }

      writeEvent({
        type: 'start',
        agentId: agent.id,
        model: agent.model,
        provider: agent.providerLabel,
      });

      const lastUserMsg = [...trimmedMessages].reverse().find((m) => m.role === 'user');
      const lastUserText = lastUserMsg?.content || '';
      const lastUserAttachments: UnifiedAttachment[] = [
        ...(Array.isArray(lastUserMsg?.attachments) ? lastUserMsg!.attachments : []),
        ...(lastUserMsg?.image?.dataUrl && !(lastUserMsg.attachments && lastUserMsg.attachments.length > 0)
          ? [{ name: 'imagen-adjunta', mimeType: lastUserMsg.image.mimeType, kind: 'image' as const, dataUrl: lastUserMsg.image.dataUrl }]
          : []),
      ];

      const reqMeta = req.body as {
        analyzeWithAll?: boolean;
        supportMode?: 'solo' | 'apoyo';
        enableWebSearch?: boolean;
      };
      const analyzeWithAllFlag = reqMeta?.analyzeWithAll;
      const supportMode = reqMeta?.supportMode === 'apoyo' ? 'apoyo' : 'solo';
      const isBeybladeQuery =
        agent.id.startsWith('beyblade-') || BEYBLADE_TOPIC_RE.test(lastUserText);
      const wantWebSearch = Boolean(reqMeta?.enableWebSearch) || isBeybladeQuery;
      const sharedContext = buildDataCenterContextForAgent(agent.id, lastUserText);
      const beySuffix = isBeybladeQuery ? BEYBLADE_GLOBAL_SUFFIX : '';
      const effectiveSystemInstruction = `${agent.systemInstruction}${beySuffix}${sharedContext || ''}`;

      const shouldRunCollective =
        supportMode === 'apoyo' ||
        (lastUserAttachments.length > 0 && analyzeWithAllFlag !== false);

      if (shouldRunCollective) {
        const collective = await streamCollectiveSupportResponse({
          prompt:
            lastUserText ||
            (lastUserAttachments.length > 0
              ? 'Analiza detalladamente los archivos adjuntos.'
              : 'Ayúdame con esta consulta.'),
          attachments: lastUserAttachments,
          targetAgentId: agent.id,
          targetAgentName: agent.name,
          targetAgentInstruction: effectiveSystemInstruction,
          enableWebSearch: wantWebSearch,
          isClosed: () => closed,
          onDelta: (text) => writeEvent({ type: 'delta', text }),
          onStatus: (msg) => writeEvent({ type: 'status', message: msg }),
          onSources: (sources) => writeEvent({ type: 'sources', sources }),
        });

        if (closed) {
          res.end();
          return;
        }
        if (!collective.ok) {
          writeEvent({
            type: 'error',
            message: redactSecrets(collective.errorMessage || 'No se pudo completar el análisis colectivo.'),
          });
          res.end();
          return;
        }

        if (collective.text.trim()) {
          ingestDataCenterRecord({
            content: collective.text,
            source: {
              kind: 'collab_synthesis',
              agentId: agent.id,
              agentName: agent.name,
              providerLabel: collective.servedBy,
              model: collective.model,
              promptContext: lastUserAttachments.length > 0
                ? `${lastUserText || 'Archivo adjunto'} [${lastUserAttachments.map((a) => a.name || a.mimeType).join(', ')}]`
                : `[Modo apoyo] ${lastUserText}`,
            },
          });
        }

        writeEvent({
          type: 'meta',
          servedBy: collective.servedBy,
          model: collective.model,
          fallbackNote: collective.summaryNote,
        });
        writeEvent({ type: 'done' });
        res.end();
        return;
      }

      const result = await streamUnifiedProvider({
        providerId: agent.providerId,
        providerLabel: agent.providerLabel,
        model: agent.model,
        systemInstruction: effectiveSystemInstruction,
        messages: trimmedMessages,
        thinkingLevel: agent.id.startsWith('beyblade-')
          ? 'minimal'
          : agent.thinkingLevel === 'high'
            ? 'low'
            : agent.thinkingLevel,
        maxTokens: 1600,
        timeoutMs: wantWebSearch ? 18_000 : 12_000,
        maxRetries: 0,
        supportsUrlContext: agent.supportsUrlContext || isBeybladeQuery,
        enableWebSearch: wantWebSearch,
        route: 'chat',
        allowFallback: true,
        isClosed: () => closed,
        onDelta: (text) => writeEvent({ type: 'delta', text }),
        onSources: (sources) => writeEvent({ type: 'sources', sources }),
      });

      if (closed) {
        res.end();
        return;
      }

      if (!result.ok) {
        writeEvent({
          type: 'error',
          message: redactSecrets(
            `${agent.providerLabel}: ${result.errorMessage || 'No disponible temporalmente.'} Intenta de nuevo en unos segundos.`
          ),
        });
        res.end();
        return;
      }

      // Preserve complete original response inside Nexus Core Shared Data Center
      if (result.text.trim()) {
        ingestDataCenterRecord({
          content: result.text,
          source: {
            kind: 'chat',
            agentId: agent.id,
            agentName: agent.name,
            providerLabel: result.actualProvider,
            model: result.actualModel,
            promptContext: lastUserText,
          },
        });
      }

      writeEvent({
        type: 'meta',
        servedBy: result.actualProvider,
        model: result.actualModel,
        ...(result.fallbackNote ? { fallbackNote: redactSecrets(result.fallbackNote) } : {}),
      });
      writeEvent({ type: 'done' });
      res.end();
    } catch (err) {
      writeEvent({ type: 'error', message: formatFriendlyError(err) });
      if (!res.writableEnded) res.end();
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Nexus server listening on http://localhost:${PORT} (${NEXUS_AGENTS.length} IAs especializadas multi-proveedor)`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Nexus server:', redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
