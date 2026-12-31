import type { Request, Response } from 'express';
import { NEXUS_AGENTS, getAgentById } from './src/shared/agents.ts';
import type {
  AttachmentImage,
  CollabConfig,
  CollabCrossAnalysis,
  CollabDebateRound,
  CollabInitialResponse,
  CollabMetrics,
  CollabParticipantStatus,
  CollabRevisionEntry,
  CollabSynthesis,
  ProviderId,
  TokenBudgetPreset,
} from './src/shared/types.ts';
import {
  classifyError,
  estimateTokens,
  getGeminiClient,
  getProviderHealthSnapshot,
  invokeUnifiedProvider,
  recordDiagnostic,
  recordProviderFailure,
  recordProviderSuccess,
  redactSecrets,
  streamUnifiedProvider,
  type UnifiedAttachment,
} from './serverCore.ts';
import {
  buildDataCenterContextForAgent,
  ingestDataCenterRecord,
  recordDebateContradictions,
} from './serverDataCenter.ts';
import {
  completeActiveTask,
  computeWeightedTotal,
  recordCollaborationDecisionLog,
  registerActiveTask,
  updateActiveTaskPhase,
  type CollaborationEvaluationRecord,
  type DecisionTimelineEntry,
  type QualityRubricScore,
  type TaskAssignmentRecord,
} from './serverMonitor.ts';

const BUDGET_RULES: Record<
  TokenBudgetPreset,
  { initialGuide: string; debateGuide: string; synthesisGuide: string; peerChars: number; maxOpenAiTokens: number }
> = {
  conciso: {
    initialGuide: 'Responde en máximo 100 palabras, directo al grano y con tus datos más importantes.',
    debateGuide: 'Sé muy conciso (máximo 85 palabras en revisedResponse).',
    synthesisGuide: 'Redacta una síntesis ejecutiva clara y bien estructurada (máximo 320 palabras).',
    peerChars: 320,
    maxOpenAiTokens: 520,
  },
  equilibrado: {
    initialGuide: 'Responde de forma clara y completa (entre 120 y 200 palabras) con argumentos concretos.',
    debateGuide: 'Sé claro y completo (entre 100 y 180 palabras en revisedResponse).',
    synthesisGuide: 'Redacta una síntesis integrada, rigurosa y completa (entre 320 y 600 palabras).',
    peerChars: 540,
    maxOpenAiTokens: 920,
  },
  profundo: {
    initialGuide: 'Responde con profundidad analítica, argumentos, cifras o ejemplos clave (hasta 320 palabras).',
    debateGuide: 'Desarrolla a fondo críticas, defensas y revisión (hasta 280 palabras en revisedResponse).',
    synthesisGuide: 'Redacta un informe completo, coherente y exhaustivo sin perder ningún matiz relevante.',
    peerChars: 820,
    maxOpenAiTokens: 1500,
  },
};

function safeParseJson<T>(raw: string): T | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1]) as T;
      } catch {
        // continue
      }
    }
    const braced = trimmed.match(/(\{[\s\S]*\})/);
    if (braced) {
      try {
        return JSON.parse(braced[1]) as T;
      } catch {
        // continue
      }
    }
    return null;
  }
}

function truncateForContext(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars)}…`;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () =>
    next()
  );
  await Promise.all(runners);
  return results;
}

interface ResolvedAgent {
  id: string;
  name: string;
  shortRole: string;
  providerId: ProviderId;
  providerLabel: string;
  model: string;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  systemInstruction: string;
  supportsUrlContext?: boolean;
  supportsImages?: boolean;
}

const DOMAIN_KEYWORDS: Array<{
  terms: RegExp;
  matchAgent: (a: ResolvedAgent) => boolean;
  boost: number;
}> = [
  {
    terms: /\b(c[oó]digo|programar|api|bug|error|typescript|javascript|python|react|sql|base de datos|arquitectura|backend|frontend|app|software|microservicios|deuda t[eé]cnica)\b/i,
    matchAgent: (a) => /c[oó]digo|ingenier|razonam|dev|datos|t[eé]cnic|logic|deepseek/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 32,
  },
  {
    terms: /\b(matem[aá]t|ecuaci[oó]n|probabilidad|estad[ií]st|c[aá]lculo|f[ií]sica|qu[ií]mica|ciencia|f[oó]rmula|algoritmo|optimiz)\b/i,
    matchAgent: (a) => /razonam|ciencia|matem|anal[ií]tic|logic|deepseek|qwen|gpt-oss/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 30,
  },
  {
    terms: /\b(negocio|estrategia|mercado|empresa|coste|costo|presupuesto|roi|monetiz|plan|proyecto|gesti[oó]n|riesgo|inversi[oó]n|marketing|ventas)\b/i,
    matchAgent: (a) => /estrateg|negocio|s[ií]ntesis|an[aá]lis|ejecutiv|plan|mistral|olala|gpt-oss/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 28,
  },
  {
    terms: /\b(redactar|escribir|historia|guion|creativ|copy|poema|tono|estilo|ensayo|art[ií]culo|presentaci[oó]n)\b/i,
    matchAgent: (a) => /creativ|redac|escrit|idioma|mistral|pollinations/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 28,
  },
  {
    terms: /\b(traduc|ingl[eé]s|franc[eé]s|alem[aá]n|portugu[eé]s|japon[eé]s|chino|idioma|gram[aá]tica|ortograf)\b/i,
    matchAgent: (a) => /idioma|traduc|multiling|qwen|mistral/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 32,
  },
  {
    terms: /\b(investig|fuente|estudio|evidencia|dato|actualidad|compar|url|web|referencia|resum|documento)\b/i,
    matchAgent: (a) => Boolean(a.supportsUrlContext) || /investig|resum|s[ií]ntesis|olala|kilo|gemini/i.test(`${a.id} ${a.name} ${a.shortRole}`),
    boost: 26,
  },
  {
    terms: /\b(explic|ense[nñ]|aprend|concepto|f[aá]cil|ejemplo|tutor|estudiar|curso)\b/i,
    matchAgent: (a) => /tutor|pedag|explic|aprend|r[aá]pid|educa|nemotron|nvidia/i.test(`${a.id} ${a.name} ${a.shortRole} ${a.systemInstruction}`),
    boost: 26,
  },
];

export function planTaskDistribution(
  prompt: string,
  agents: ResolvedAgent[],
  options: { hasImage?: boolean; allowFallback?: boolean } = {}
): TaskAssignmentRecord[] {
  const allowFallback = options.allowFallback !== false;

  const scored = agents.map((agent) => {
    const health = getProviderHealthSnapshot(agent.providerId);
    let domainScore = 48;

    for (const rule of DOMAIN_KEYWORDS) {
      if (rule.terms.test(prompt) && rule.matchAgent(agent)) {
        domainScore += rule.boost;
      }
    }
    if (options.hasImage && agent.supportsImages) {
      domainScore += 30;
    }
    if (/https?:\/\//i.test(prompt) && agent.supportsUrlContext) {
      domainScore += 28;
    }
    if (agent.thinkingLevel === 'high') domainScore += 6;
    else if (agent.thinkingLevel === 'medium') domainScore += 3;

    // Live health & latency weighting
    let availabilityScore = health.available ? 15 : -25;
    if (health.circuitState === 'half-open') availabilityScore -= 8;
    availabilityScore += Math.round((health.successRatePct - 70) * 0.25);
    if (health.avgLatencyMs > 0) {
      availabilityScore += health.avgLatencyMs < 3500 ? 6 : health.avgLatencyMs > 9000 ? -6 : 0;
    }
    availabilityScore -= Math.min(health.activeConnections * 3, 9);

    const clampedDomain = Math.max(15, Math.min(99, domainScore));
    const totalRank = clampedDomain + availabilityScore;
    const availabilityState: TaskAssignmentRecord['availabilityState'] = health.available
      ? 'disponible'
      : allowFallback
        ? 'recuperacion'
        : 'omitida';

    return { agent, domainScore: clampedDomain, totalRank, availabilityState };
  });

  scored.sort((a, b) => b.totalRank - a.totalRank);

  const eligible = scored.filter((s) => s.availabilityState !== 'omitida');
  const primary = eligible[0];

  // Pick anti-echo critical verifier from a DIFFERENT provider family when possible
  const antiEchoCandidate =
    eligible.find((s) => s !== primary && s.agent.providerId !== primary?.agent.providerId) ||
    eligible.find((s) => s !== primary);

  const riskCandidate = eligible.find((s) => s !== primary && s !== antiEchoCandidate);

  return scored.map((item) => {
    let assignedRole = 'Perspectiva complementaria';
    let taskFocus = `Aporta ángulos únicos, evidencia práctica y alternativas desde tu especialidad (${item.agent.shortRole}).`;

    if (item.availabilityState === 'omitida') {
      assignedRole = 'Omitida temporalmente';
      taskFocus = 'Proveedor en pausa de recuperación y respaldo automático desactivado.';
    } else if (item === primary) {
      assignedRole = 'Especialista principal';
      taskFocus = `Lidera la respuesta técnica central con máxima precisión, datos concretos y solución ejecutable desde ${item.agent.shortRole}.`;
    } else if (item === antiEchoCandidate) {
      assignedRole = 'Verificador crítico (anti-eco)';
      taskFocus =
        'Cuestiona activamente errores compartidos, cifras sin respaldo y sesgos de consenso; comprueba la lógica antes de dar algo por cierto.';
    } else if (item === riskCandidate) {
      assignedRole = 'Análisis de riesgos y límites';
      taskFocus =
        'Detecta supuestos implícitos, casos límite, trade-offs reales, costes ocultos y escenarios donde la propuesta podría fallar.';
    } else if (item.availabilityState === 'recuperacion') {
      assignedRole = 'Especialista (vía respaldo)';
      taskFocus = `Aporta tu enfoque de ${item.agent.shortRole} operando con ruta de respaldo automático por disponibilidad.`;
    }

    return {
      agentId: item.agent.id,
      agentName: item.agent.name,
      providerId: item.agent.providerId,
      providerLabel: item.agent.providerLabel,
      assignedRole,
      taskFocus,
      domainScore: item.domainScore,
      availabilityState: item.availabilityState,
      status: item.availabilityState === 'omitida' ? 'omitida' : 'completada',
    };
  });
}

function clampScore(v: unknown, fallback = 65): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function scoreTextHeuristically(
  text: string,
  opts: { isCollab?: boolean; correctionsCount?: number; antiEchoCount?: number; contradictionsResolved?: number; multiAgentCount?: number } = {}
): QualityRubricScore {
  const clean = text.trim();
  const words = clean.split(/\s+/).filter(Boolean).length;
  const hasStructure = /(^|\n)\s*(#{1,4}\s|[-*]\s|\d+\.\s|\*\*)/m.test(clean);
  const hasConcreteNumbers = /\d+(?:[.,]\d+)?\s*(?:%|€|\$|ms|s|d[ií]as|meses|a[nñ]os|GB|MB|x|USD|EUR)?/i.test(clean);
  const hasNuance = /\b(sin embargo|no obstante|riesgo|l[ií]mite|depende|condici[oó]n|excepci[oó]n|matiz|alternativa|recomendaci[oó]n|conviene|evitar)\b/i.test(clean);

  const precision = Math.min(
    94,
    58 +
      (hasConcreteNumbers ? 12 : 0) +
      (hasNuance ? 8 : 0) +
      (opts.isCollab ? Math.min((opts.correctionsCount || 0) * 4, 10) : 0)
  );
  const verificacion = Math.min(
    95,
    54 +
      (hasNuance ? 10 : 0) +
      (opts.isCollab ? Math.min((opts.antiEchoCount || 0) * 6 + (opts.contradictionsResolved || 0) * 5 + 6, 26) : 0)
  );
  const completitud = Math.min(
    95,
    46 +
      Math.min(Math.floor(words / 22), 28) +
      (hasStructure ? 8 : 0) +
      (opts.isCollab && (opts.multiAgentCount || 0) >= 2 ? 7 : 0)
  );
  const utilidad = Math.min(
    94,
    56 + (hasStructure ? 12 : 0) + (hasConcreteNumbers ? 8 : 0) + (words >= 120 ? 10 : 4)
  );
  const claridad = Math.min(
    95,
    60 + (hasStructure ? 14 : 0) + (words >= 80 && words <= 850 ? 12 : 4)
  );

  const base = { precision, completitud, claridad, verificacion, utilidad };
  return { ...base, total: computeWeightedTotal(base) };
}

export async function evaluateCollaborationQuality(params: {
  prompt: string;
  initialResponses: CollabInitialResponse[];
  synthesisMarkdown: string;
  contradictionsCount: number;
  correctionsCount: number;
  antiEchoChallengesCount: number;
}): Promise<{
  evaluation: CollaborationEvaluationRecord;
  perAgentScores: Array<{ agentId: string; agentName: string; score: number }>;
  tokens: number;
}> {
  const {
    prompt,
    initialResponses,
    synthesisMarkdown,
    contradictionsCount,
    correctionsCount,
    antiEchoChallengesCount,
  } = params;

  const fallbackEvaluate = (): {
    evaluation: CollaborationEvaluationRecord;
    perAgentScores: Array<{ agentId: string; agentName: string; score: number }>;
    tokens: number;
  } => {
    const scoredAgents = initialResponses.map((r) => ({
      agentId: r.agentId,
      agentName: r.agentName,
      scoreObj: scoreTextHeuristically(r.content),
    }));
    scoredAgents.sort((a, b) => b.scoreObj.total - a.scoreObj.total);
    const best = scoredAgents[0];
    const avgSingleTotal = Math.round(
      scoredAgents.reduce((s, a) => s + a.scoreObj.total, 0) / Math.max(1, scoredAgents.length)
    );
    const collabScore = scoreTextHeuristically(synthesisMarkdown, {
      isCollab: true,
      correctionsCount,
      antiEchoCount: antiEchoChallengesCount,
      contradictionsResolved: contradictionsCount,
      multiAgentCount: initialResponses.length,
    });
    const deltaBest = collabScore.total - best.scoreObj.total;
    const verdict: CollaborationEvaluationRecord['verdict'] =
      deltaBest >= 2 ? 'mejor_colaboracion' : deltaBest <= -2 ? 'mejor_individual' : 'empate';

    return {
      tokens: 0,
      perAgentScores: scoredAgents.map((a) => ({
        agentId: a.agentId,
        agentName: a.agentName,
        score: a.scoreObj.total,
      })),
      evaluation: {
        bestSingleAgentId: best.agentId,
        bestSingleAgentName: best.agentName,
        bestSingleScore: best.scoreObj,
        avgSingleTotal,
        collaborativeScore: collabScore,
        deltaVsBestSingle: deltaBest,
        deltaVsAvgSingle: collabScore.total - avgSingleTotal,
        verdict,
        rationale:
          verdict === 'mejor_colaboracion'
            ? `La síntesis colectiva superó a la mejor respuesta individual (${best.agentName}) al integrar múltiples enfoques y verificaciones.`
            : verdict === 'mejor_individual'
              ? `${best.agentName} obtuvo la puntuación más alta en esta tarea; la síntesis requiere mayor concreción.`
              : `La síntesis colectiva igualó la calidad de ${best.agentName} manteniendo cobertura equilibrada.`,
        errorsPreventedCount: Math.max(0, correctionsCount),
        antiEchoChallengesCount,
        evaluatedBy: 'heuristica-objetiva',
      },
    };
  };

  if (initialResponses.length === 0 || !synthesisMarkdown.trim()) {
    return fallbackEvaluate();
  }

  // Evaluate up to 4 most representative individual answers + final synthesis blindly
  const candidates = [...initialResponses]
    .sort((a, b) => b.content.length - a.content.length)
    .slice(0, Math.min(4, initialResponses.length));

  const rubricSchema = {
    type: 'object',
    properties: {
      agentScores: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            agentId: { type: 'string' },
            precision: { type: 'number' },
            completitud: { type: 'number' },
            claridad: { type: 'number' },
            verificacion: { type: 'number' },
            utilidad: { type: 'number' },
          },
          required: ['agentId', 'precision', 'completitud', 'claridad', 'verificacion', 'utilidad'],
        },
      },
      collaborative: {
        type: 'object',
        properties: {
          precision: { type: 'number' },
          completitud: { type: 'number' },
          claridad: { type: 'number' },
          verificacion: { type: 'number' },
          utilidad: { type: 'number' },
        },
        required: ['precision', 'completitud', 'claridad', 'verificacion', 'utilidad'],
      },
      errorsPreventedCount: { type: 'number' },
      rationale: { type: 'string' },
    },
    required: ['agentScores', 'collaborative', 'errorsPreventedCount', 'rationale'],
  };

  const evalInput = [
    `CONSULTA DEL USUARIO:\n${redactSecrets(prompt)}`,
    `\nRESPUESTAS INDIVIDUALES ORIGINALES (${candidates.length}):`,
    ...candidates.map(
      (c) => `\n[ID: ${c.agentId} · ${c.agentName}]\n${truncateForContext(c.content, 900)}`
    ),
    `\nRESPUESTA FINAL COLABORATIVA:\n${truncateForContext(synthesisMarkdown, 1400)}`,
    `\nCONTEXTO DE VERIFICACIÓN: ${contradictionsCount} contradicciones detectadas, ${correctionsCount} correcciones realizadas, ${antiEchoChallengesCount} comprobaciones anti-eco.`,
  ].join('\n');

  const evalCall = await invokeUnifiedProvider({
    providerId: 'google',
    providerLabel: 'Google · Evaluador de calidad',
    model: 'gemini-3.5-flash-lite',
    systemInstruction:
      'Eres un evaluador independiente y estricto de calidad en español. Puntúa de 0 a 100 cada respuesta individual original y la respuesta final colaborativa según: precision (exactitud factual y ausencia de errores), verificacion (rigor, límites y evidencia), completitud (cobertura de todos los matices), utilidad (aplicabilidad práctica) y claridad (estructura limpia). Sé objetivo: si una respuesta individual fue mejor que la síntesis, puntúala más alto. No regales puntos a la colaboración por defecto.',
    messages: [{ role: 'user', content: evalInput }],
    thinkingLevel: 'minimal',
    jsonSchema: rubricSchema,
    timeoutMs: 7_500,
    maxRetries: 0,
    route: 'collaborate',
    allowFallback: false,
  });

  if (!evalCall.ok) {
    return fallbackEvaluate();
  }

  const parsed = safeParseJson<{
    agentScores?: Array<{
      agentId: string;
      precision: number;
      completitud: number;
      claridad: number;
      verificacion: number;
      utilidad: number;
    }>;
    collaborative?: {
      precision: number;
      completitud: number;
      claridad: number;
      verificacion: number;
      utilidad: number;
    };
    errorsPreventedCount?: number;
    rationale?: string;
  }>(evalCall.text);

  if (!parsed?.collaborative || !Array.isArray(parsed.agentScores) || parsed.agentScores.length === 0) {
    const fb = fallbackEvaluate();
    return { ...fb, tokens: evalCall.estimatedTokens };
  }

  const toRubric = (raw: {
    precision: number;
    completitud: number;
    claridad: number;
    verificacion: number;
    utilidad: number;
  }): QualityRubricScore => {
    const base = {
      precision: clampScore(raw.precision),
      completitud: clampScore(raw.completitud),
      claridad: clampScore(raw.claridad),
      verificacion: clampScore(raw.verificacion),
      utilidad: clampScore(raw.utilidad),
    };
    return { ...base, total: computeWeightedTotal(base) };
  };

  const agentScoreList: Array<{ agentId: string; agentName: string; rubric: QualityRubricScore }> = [];
  for (const cand of candidates) {
    const matched = parsed.agentScores.find((s) => s.agentId === cand.agentId);
    agentScoreList.push({
      agentId: cand.agentId,
      agentName: cand.agentName,
      rubric: matched ? toRubric(matched) : scoreTextHeuristically(cand.content),
    });
  }
  agentScoreList.sort((a, b) => b.rubric.total - a.rubric.total);
  const best = agentScoreList[0];
  const avgSingleTotal = Math.round(
    agentScoreList.reduce((s, a) => s + a.rubric.total, 0) / Math.max(1, agentScoreList.length)
  );
  const collabRubric = toRubric(parsed.collaborative);
  const deltaBest = collabRubric.total - best.rubric.total;
  const verdict: CollaborationEvaluationRecord['verdict'] =
    deltaBest >= 2 ? 'mejor_colaboracion' : deltaBest <= -2 ? 'mejor_individual' : 'empate';

  return {
    tokens: evalCall.estimatedTokens,
    perAgentScores: agentScoreList.map((a) => ({
      agentId: a.agentId,
      agentName: a.agentName,
      score: a.rubric.total,
    })),
    evaluation: {
      bestSingleAgentId: best.agentId,
      bestSingleAgentName: best.agentName,
      bestSingleScore: best.rubric,
      avgSingleTotal,
      collaborativeScore: collabRubric,
      deltaVsBestSingle: deltaBest,
      deltaVsAvgSingle: collabRubric.total - avgSingleTotal,
      verdict,
      rationale:
        typeof parsed.rationale === 'string' && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 340)
          : `Comparación directa frente a ${best.agentName} (${best.rubric.total}/100).`,
      errorsPreventedCount: Math.max(
        0,
        Math.min(20, Math.round(Number(parsed.errorsPreventedCount) || correctionsCount))
      ),
      antiEchoChallengesCount,
      evaluatedBy: 'gemini-evaluador',
    },
  };
}

interface ModelCallResult {
  ok: boolean;
  text: string;
  actualProvider: string;
  actualModel: string;
  usedFallback: boolean;
  fallbackNote?: string;
  failureReason?: string;
  durationMs: number;
  estimatedTokens: number;
}

async function invokeAgent(
  agent: ResolvedAgent,
  prompt: string,
  options: {
    allowFallback: boolean;
    maxOpenAiTokens: number;
    image?: AttachmentImage;
    attachments?: UnifiedAttachment[];
    preferGoogleJsonSchema?: Record<string, unknown>;
    memoryQuery?: string;
    thinkingOverride?: 'minimal' | 'low';
    timeoutOverrideMs?: number;
  }
): Promise<ModelCallResult> {
  const sharedContext = options.memoryQuery
    ? buildDataCenterContextForAgent(agent.id, options.memoryQuery)
    : '';
  const res = await invokeUnifiedProvider({
    providerId: agent.providerId,
    providerLabel: agent.providerLabel,
    model: agent.model,
    systemInstruction: sharedContext
      ? `${agent.systemInstruction}${sharedContext}`
      : agent.systemInstruction,
    messages: [{ role: 'user', content: prompt, image: options.image, attachments: options.attachments }],
    thinkingLevel: options.thinkingOverride ?? (agent.thinkingLevel === 'high' ? 'low' : 'minimal'),
    maxTokens: options.maxOpenAiTokens,
    timeoutMs: options.timeoutOverrideMs ?? (agent.providerId === 'google' ? 12_000 : 9_500),
    maxRetries: 0,
    supportsUrlContext: agent.supportsUrlContext,
    jsonSchema: agent.providerId === 'google' ? options.preferGoogleJsonSchema : undefined,
    route: 'collaborate',
    allowFallback: options.allowFallback,
  });

  return {
    ok: res.ok,
    text: res.text,
    actualProvider: res.actualProvider,
    actualModel: res.actualModel,
    usedFallback: res.usedFallback,
    fallbackNote: res.fallbackNote,
    failureReason: res.errorMessage,
    durationMs: res.durationMs,
    estimatedTokens: res.estimatedTokens,
  };
}

/**
 * Extracts a single shared multimodal understanding of any attached photo, video,
 * audio clip, PDF, or external text/code file so ALL 10 AIs (including text-only
 * providers) can analyze the exact same material in parallel.
 */
async function extractSharedAttachmentDigest(
  prompt: string,
  attachments: UnifiedAttachment[]
): Promise<{ digest: string; binaryAttachments: UnifiedAttachment[]; textSummary: string }> {
  const binaryAttachments = attachments.filter((a) => Boolean(a.dataUrl) && a.kind !== 'text');
  const textParts = attachments
    .filter((a) => typeof a.textContent === 'string' && a.textContent.trim().length > 0)
    .map(
      (a) =>
        `[Archivo: ${a.name || 'archivo'} (${a.mimeType || 'texto'})]\n${redactSecrets(a.textContent!.slice(0, 12000))}`
    );

  const fileNames = attachments.map((a) => `${a.name || 'archivo'} (${a.kind || a.mimeType})`).join(', ');
  let mediaDescription = '';

  if (binaryAttachments.length > 0) {
    const extractRes = await invokeUnifiedProvider({
      providerId: 'google',
      providerLabel: 'Google · Extractor multimodal',
      model: 'gemini-3.5-flash-lite',
      systemInstruction:
        'Eres el analizador multimodal central de Nexus. Inspecciona exhaustivamente cada foto, video, audio o documento PDF adjunto y redacta una descripción objetiva, estructurada y precisa en español: todo texto visible (OCR), objetos, escenas, personas/acciones, marcas de tiempo clave si es video, audio o transcripción si se escucha, cifras, tablas, errores técnicos y detalles relevantes para responder a la consulta del usuario. No inventes nada que no esté presente.',
      messages: [
        {
          role: 'user',
          content: `Consulta del usuario: ${prompt || 'Analiza los archivos adjuntos.'}\nArchivos: ${fileNames}`,
          attachments: binaryAttachments,
        },
      ],
      thinkingLevel: 'low',
      timeoutMs: 24_000,
      maxRetries: 0,
      route: 'collaborate',
      allowFallback: false,
    });
    if (extractRes.ok && extractRes.text.trim()) {
      mediaDescription = extractRes.text.trim();
    }
  }

  const parts: string[] = [];
  if (mediaDescription) {
    parts.push(`[EXTRACCIÓN MULTIMODAL VERIFICADA DE ARCHIVOS ADJUNTOS (${fileNames})]\n${mediaDescription}`);
  }
  if (textParts.length > 0) {
    parts.push(`[CONTENIDO DE ARCHIVOS DE TEXTO/CÓDIGO ADJUNTOS]\n${textParts.join('\n\n')}`);
  }

  return {
    digest: parts.join('\n\n'),
    binaryAttachments,
    textSummary: fileNames,
  };
}

/**
 * Runs ALL 10 Nexus AIs in parallel to either analyze attached files OR answer
 * a question in collective support mode ("Modo apoyo" for Beyblade X physical & theory),
 * streaming back ONE unified, verified answer with optional Google Search web citations.
 */
export async function streamCollectiveSupportResponse(params: {
  prompt: string;
  attachments?: UnifiedAttachment[];
  targetAgentId: string;
  targetAgentName: string;
  targetAgentInstruction: string;
  enableWebSearch?: boolean;
  isClosed: () => boolean;
  onDelta: (text: string) => void;
  onStatus?: (message: string) => void;
  onSources?: (sources: Array<{ url: string; title?: string }>) => void;
}): Promise<{
  ok: boolean;
  text: string;
  servedBy: string;
  model: string;
  summaryNote?: string;
  errorMessage?: string;
  sources: Array<{ url: string; title?: string }>;
}> {
  const {
    prompt,
    attachments = [],
    targetAgentName,
    targetAgentInstruction,
    enableWebSearch,
    isClosed,
    onDelta,
    onStatus,
    onSources,
  } = params;
  const startedAt = Date.now();
  const hasAttachments = attachments.length > 0;
  const normalizedPrompt = redactSecrets(
    prompt.trim() || (hasAttachments ? 'Analiza en detalle los archivos adjuntos.' : '')
  );

  let digest = '';
  let binaryAttachments: UnifiedAttachment[] = [];
  let textSummary = '';

  if (hasAttachments) {
    onStatus?.(`Extrayendo contenido de ${attachments.length} archivo(s) para las ${NEXUS_AGENTS.length} inteligencias…`);
    const extracted = await extractSharedAttachmentDigest(normalizedPrompt, attachments);
    digest = extracted.digest;
    binaryAttachments = extracted.binaryAttachments;
    textSummary = extracted.textSummary;
  }

  if (isClosed()) {
    return { ok: true, text: '', servedBy: 'Nexus Core (10 IAs)', model: 'gemini-helium', sources: [] };
  }

  const allTenAgents: ResolvedAgent[] = NEXUS_AGENTS.map((a) => ({
    id: a.id,
    name: a.name,
    shortRole: a.shortRole,
    providerId: a.providerId,
    providerLabel: a.providerLabel,
    model: a.model,
    thinkingLevel: a.thinkingLevel,
    systemInstruction: a.systemInstruction,
    supportsUrlContext: a.supportsUrlContext,
    supportsImages: true,
  }));

  onStatus?.(
    hasAttachments
      ? `Consultando en paralelo a las ${allTenAgents.length} inteligencias sobre tus archivos…`
      : `Modo apoyo activo: consultando a ${allTenAgents.length} inteligencias en paralelo…`
  );

  const contextBlock = digest
    ? `\n\n${digest}`
    : hasAttachments
      ? `\n\n[Archivos adjuntos: ${textSummary}]`
      : '';

  const agentReports: Array<{ name: string; role: string; text: string }> = [];

  await runWithConcurrency(allTenAgents, 7, async (agent) => {
    if (isClosed()) return;
    const passBinary = agent.providerId === 'google' && binaryAttachments.length > 0 && !digest;
    const res = await invokeAgent(
      agent,
      `CONSULTA DEL USUARIO (${targetAgentName}): ${normalizedPrompt}${contextBlock}\n\nINSTRUCCIÓN: Aporta tu análisis MÁS preciso y útil en español desde tu especialidad (${agent.shortRole}). Sé concreto y directo (máximo 130 palabras). Señala hallazgos clave, errores, datos oficiales frente a opiniones de fans/comunidad o recomendaciones que otras áreas podrían pasar por alto.`,
      {
        allowFallback: agent.providerId !== 'google',
        maxOpenAiTokens: 520,
        attachments: passBinary ? binaryAttachments : undefined,
        thinkingOverride: 'minimal',
        timeoutOverrideMs: agent.providerId === 'google' ? 11_000 : 8_500,
      }
    );
    if (res.ok && res.text.trim()) {
      agentReports.push({
        name: agent.name,
        role: agent.shortRole,
        text: truncateForContext(res.text, 620),
      });
    }
  });

  if (isClosed()) {
    return { ok: true, text: '', servedBy: 'Nexus Core (10 IAs)', model: 'gemini-helium', sources: [] };
  }

  if (agentReports.length === 0 && !digest && hasAttachments) {
    return {
      ok: false,
      text: '',
      servedBy: 'Nexus Core',
      model: 'gemini-3.5-flash-lite',
      errorMessage: 'No se pudo analizar el archivo adjunto en este momento. Verifica el formato o tamaño e intenta de nuevo.',
      sources: [],
    };
  }

  onStatus?.(`Integrando ${agentReports.length} análisis en una sola respuesta precisa…`);

  const reportsText = agentReports
    .map((r) => `### ${r.name} (${r.role})\n${r.text}`)
    .join('\n\n');

  const synthSystem = `Eres el sintetizador maestro de Nexus. Acabas de recibir el apoyo paralelo de ${agentReports.length} inteligencias artificiales especializadas para el chat "${targetAgentName}".
Perfil e instrucciones prioritarias del chat actual:
${targetAgentInstruction.slice(0, 1200)}

REGLAS ESTRICTAS:
1. Entrega UNA SOLA respuesta final integrada, ultra precisa, clara y bien organizada en español.
2. NO enumeres las respuestas una por una ni muestres debates: fusiona todos los hallazgos, correcciones y recomendaciones útiles en un único mensaje coherente.
3. Si el tema involucra Beyblade X, distingue con total claridad entre fuentes/estadísticas oficiales verificadas y opiniones, pruebas o rumores de la comunidad/fans; prioriza siempre fuentes oficiales y confiables.
4. Incluye pasos concretos o conclusiones accionables al final.`;

  const synthPrompt = [
    hasAttachments ? `ARCHIVOS ADJUNTOS: ${textSummary}` : '',
    `CONSULTA DEL USUARIO: ${normalizedPrompt}`,
    digest ? `\n${digest}` : '',
    `\nAPORTES DE LAS ${agentReports.length} INTELIGENCIAS ARTIFICIALES:\n${reportsText || 'Responde directamente usando tu conocimiento y verificación web.'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const synthStream = await streamUnifiedProvider({
    providerId: 'google',
    providerLabel: `Google · Modo apoyo (${agentReports.length} IAs)`,
    model: 'gemini-helium',
    systemInstruction: synthSystem,
    messages: [
      {
        role: 'user',
        content: synthPrompt,
        attachments: binaryAttachments.length > 0 && !digest ? binaryAttachments : undefined,
      },
    ],
    thinkingLevel: 'low',
    enableWebSearch: Boolean(enableWebSearch),
    timeoutMs: enableWebSearch ? 24_000 : 18_000,
    maxRetries: 0,
    route: 'synthesize',
    allowFallback: true,
    isClosed,
    onDelta,
    onSources,
  });

  if (!synthStream.ok) {
    const fallbackText = digest
      ? `**Análisis de archivos (${textSummary})**\n\n${digest}`
      : agentReports[0]?.text || '';
    if (fallbackText) {
      onDelta(fallbackText);
      return {
        ok: true,
        text: fallbackText,
        servedBy: `Modo apoyo (${agentReports.length} IAs)`,
        model: 'gemini-3.5-flash-lite',
        summaryNote: `Completado en ${((Date.now() - startedAt) / 1000).toFixed(1)} s.`,
        sources: [],
      };
    }
    return {
      ok: false,
      text: '',
      servedBy: 'Nexus Core',
      model: 'gemini-helium',
      errorMessage: synthStream.errorMessage || 'Error al sintetizar la respuesta colectiva.',
      sources: [],
    };
  }

  return {
    ok: true,
    text: synthStream.text,
    servedBy: `Modo apoyo (${agentReports.length} IAs)`,
    model: synthStream.actualModel,
    summaryNote: `Integrado con ${agentReports.length}/${allTenAgents.length} IAs en ${((Date.now() - startedAt) / 1000).toFixed(1)} s.`,
    sources: synthStream.sources,
  };
}

export async function streamCollectiveFileAnalysis(params: {
  prompt: string;
  attachments: UnifiedAttachment[];
  targetAgentId: string;
  targetAgentName: string;
  targetAgentInstruction: string;
  enableWebSearch?: boolean;
  isClosed: () => boolean;
  onDelta: (text: string) => void;
  onStatus?: (message: string) => void;
  onSources?: (sources: Array<{ url: string; title?: string }>) => void;
}) {
  return streamCollectiveSupportResponse(params);
}

function setupSse(res: Response): { write: (payload: Record<string, unknown>) => void; isClosed: () => boolean } {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) closed = true;
  });

  return {
    write: (payload: Record<string, unknown>) => {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    },
    isClosed: () => closed,
  };
}

async function generateSynthesis(params: {
  prompt: string;
  participants: CollabParticipantStatus[];
  initialResponses: CollabInitialResponse[];
  crossAnalysis: CollabCrossAnalysis | null;
  debateRounds: CollabDebateRound[];
  tokenBudget: TokenBudgetPreset;
  isClosed: () => boolean;
  write: (payload: Record<string, unknown>) => void;
}): Promise<{ tokens: number; synthesis?: Partial<CollabSynthesis> }> {
  const budget = BUDGET_RULES[params.tokenBudget] || BUDGET_RULES.equilibrado;
  const nonParticipants = params.participants
    .filter((p) => p.status === 'failed' || p.status === 'skipped')
    .map((p) => ({
      agentName: p.agentName,
      provider: p.configuredProvider,
      reason: p.failureReason || 'No disponible',
    }));

  const dossierLines: string[] = [
    `CONSULTA ORIGINAL:\n${redactSecrets(params.prompt)}`,
    `\nRESPUESTAS ORIGINALES RECOPILADAS (${params.initialResponses.length}):`,
  ];

  for (const r of params.initialResponses) {
    dossierLines.push(
      `\n[${r.agentName} · ${r.actualProvider} / ${r.actualModel}${r.usedFallback ? ' (respaldo)' : ''}]\n${truncateForContext(r.content, Math.max(budget.peerChars + 480, 1200))}`
    );
  }

  if (params.crossAnalysis) {
    dossierLines.push(
      `\nANÁLISIS CRUZADO:\n- Coincidencias: ${params.crossAnalysis.agreements.join(' | ') || 'Ninguna registrada'}\n- Contradicciones: ${params.crossAnalysis.contradictions.map((c) => `${c.topic}: ${c.description} (${c.agentsInvolved.join(', ')})`).join(' | ') || 'Ninguna'}\n- Omisiones/errores: ${params.crossAnalysis.omissions.join(' | ') || 'Ninguna'}\n- Evidencias clave: ${params.crossAnalysis.keyEvidence.join(' | ') || 'Ninguna'}`
    );
  }

  if (params.debateRounds.length > 0) {
    dossierLines.push(`\nRONDAS DE DEBATE Y REVISIONES (${params.debateRounds.length}):`);
    for (const round of params.debateRounds) {
      dossierLines.push(`\n--- Ronda ${round.round} (${round.correctionsInRound} correcciones) ---`);
      for (const rev of round.revisions) {
        dossierLines.push(
          `[${rev.agentName}${rev.stanceChanged ? ' · CORRIGIÓ POSTURA' : ''}]\nCrítica: ${truncateForContext(rev.critique, 260)}\nDefensa: ${truncateForContext(rev.defense, 220)}\nAporte nuevo: ${truncateForContext(rev.newInfo, 220)}\n${rev.stanceChanged ? `Corrección: ${rev.correctionSummary}\n` : ''}Postura revisada: ${truncateForContext(rev.revisedResponse, 320)}`
        );
      }
    }
  }

  if (nonParticipants.length > 0) {
    dossierLines.push(
      `\nIAS NO PARTICIPANTES:\n${nonParticipants.map((n) => `- ${n.agentName} (${n.provider}): ${n.reason}`).join('\n')}`
    );
  }

  const dossier = redactSecrets(dossierLines.join('\n'));
  let totalTokens = 0;

  // Step 4a: Structured epilogue metadata (facts / hypotheses / opinions / unresolved / attributions)
  const metaSchema = {
    type: 'object',
    properties: {
      facts: { type: 'array', items: { type: 'string' } },
      hypotheses: { type: 'array', items: { type: 'string' } },
      opinions: { type: 'array', items: { type: 'string' } },
      unresolvedDisagreements: { type: 'array', items: { type: 'string' } },
      attributions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            agentName: { type: 'string' },
            provider: { type: 'string' },
            contribution: { type: 'string' },
          },
          required: ['agentName', 'provider', 'contribution'],
        },
      },
    },
    required: ['facts', 'hypotheses', 'opinions', 'unresolvedDisagreements', 'attributions'],
  };

  // Run Step 4a (structured epilogue metadata) in PARALLEL with Step 4b (streaming final answer)
  // so the user starts reading tokens immediately instead of waiting for metadata JSON first.
  const metaPromise = invokeUnifiedProvider({
    providerId: 'google',
    providerLabel: 'Google · Nexus Core',
    model: 'gemini-3.5-flash-lite',
    systemInstruction:
      'Eres Nexus Core, moderador y sintetizador de conocimiento multiagente. Clasifica con rigor intelectual en español los elementos del expediente sin inventar datos. Distingue hechos verificables, hipótesis/estimaciones y opiniones/enfoques. Conserva todas las discrepancias no resueltas.',
    messages: [{ role: 'user', content: dossier }],
    thinkingLevel: 'minimal',
    jsonSchema: metaSchema,
    timeoutMs: 12_000,
    maxRetries: 0,
    route: 'synthesize',
    allowFallback: false,
  });

  // Step 4b: Stream the coherent final integrated answer in Markdown immediately
  const ai = getGeminiClient();
  let outText = '';
  let streamModel: 'gemini-helium' | 'gemini-3.5-flash-lite' = 'gemini-helium';
  const streamStart = Date.now();
  let usedFallback = false;

  if (!ai) {
    params.write({ type: 'error', message: 'Sin credencial del servidor para generar la síntesis.' });
  } else {
    const synthesisSystem = `Eres Nexus Core, la voz final única de un comité multiagente de inteligencias artificiales que ya debatió internamente.
Tu misión es entregar UNA SOLA RESPUESTA FINAL, concisa, hiperprecisa y completamente integrada en español:
- Fusión total: une en un único texto coherente y definitivo el mejor aporte, dato concreto, matiz técnico, advertencia práctica y conclusión de todas las inteligencias participantes.
- NO enumeres ni pegues respuestas individuales una tras otra.
- NO narres el proceso interno ni menciones "rondas de debate", "en la ronda 1", "análisis cruzado" ni "respaldos". El usuario quiere el resultado final ya depurado, no el debate.
- Elimina redundancias por completo, pero conserva todo dato único, cifra, condición o excepción relevante.
- Si el tema trata de Beyblade X, distingue entre información oficial confirmada y opiniones/pruebas/rumores de la comunidad, priorizando fuentes oficiales y confiables.
- Distingue con precisión entre hechos verificables, estimaciones/hipótesis y recomendaciones de criterio; si persiste un desacuerdo técnico importante, intégralo brevemente con claridad ("Matiz abierto: ...").
- ${budget.synthesisGuide}
- No inventes datos ni fuentes que no estén respaldados por el expediente o conocimiento verificado.`;

    let stream: unknown;
    params.write({
      type: 'synthesis_meta',
      servedBy: 'Google · Nexus Core',
      model: 'gemini-helium',
    });

    try {
      stream = await ai.interactions.create({
        model: 'gemini-helium',
        input: dossier,
        system_instruction: synthesisSystem,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });
    } catch (primaryErr) {
      const primaryClassified = classifyError(primaryErr);
      recordProviderFailure('google', Date.now() - streamStart, primaryClassified.category, primaryClassified.message);
      streamModel = 'gemini-3.5-flash-lite';
      usedFallback = true;
      params.write({
        type: 'synthesis_meta',
        servedBy: 'Google · Flash Lite (respaldo)',
        model: 'gemini-3.5-flash-lite',
      });
      stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: dossier,
        system_instruction: synthesisSystem,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });
    }

    for await (const event of stream as AsyncIterable<Record<string, unknown>>) {
      if (params.isClosed()) break;
      if (event?.event_type === 'step.delta') {
        const delta = event.delta as Record<string, unknown> | undefined;
        if (delta?.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
          outText += delta.text;
          params.write({ type: 'synthesis_delta', text: delta.text });
        }
      }
    }
  }

  let structuredMeta: Partial<CollabSynthesis> = {
    facts: [],
    hypotheses: [],
    opinions: [],
    unresolvedDisagreements: [],
    attributions: params.initialResponses.map((r) => ({
      agentName: r.agentName,
      provider: r.actualProvider,
      contribution: r.shortRole,
    })),
    nonParticipants,
  };

  const metaRes = await metaPromise;
  if (metaRes.ok) {
    totalTokens += metaRes.estimatedTokens;
    const parsed = safeParseJson<Partial<CollabSynthesis>>(metaRes.text);
    if (parsed) {
      structuredMeta = {
        facts: Array.isArray(parsed.facts) ? parsed.facts.slice(0, 10) : [],
        hypotheses: Array.isArray(parsed.hypotheses) ? parsed.hypotheses.slice(0, 8) : [],
        opinions: Array.isArray(parsed.opinions) ? parsed.opinions.slice(0, 8) : [],
        unresolvedDisagreements: Array.isArray(parsed.unresolvedDisagreements)
          ? parsed.unresolvedDisagreements.slice(0, 8)
          : [],
        attributions:
          Array.isArray(parsed.attributions) && parsed.attributions.length > 0
            ? parsed.attributions
            : structuredMeta.attributions,
        nonParticipants,
      };
    }
  }
  params.write({ type: 'synthesis_structured', synthesis: structuredMeta });

  if (!ai) {
    return { tokens: totalTokens, synthesis: structuredMeta };
  }

  const streamDuration = Date.now() - streamStart;
  const streamTokens = estimateTokens(dossier + outText);
  totalTokens += streamTokens;

  recordProviderSuccess('google', streamDuration, streamTokens, { asFallback: usedFallback });
  recordDiagnostic({
    route: 'synthesize',
    providerId: 'google',
    model: streamModel,
    durationMs: streamDuration,
    status: usedFallback ? 'fallback' : 'ok',
    retries: 0,
    message: usedFallback
      ? 'Síntesis entregada con respaldo Flash Lite.'
      : 'Síntesis final generada correctamente.',
  });

  return {
    tokens: totalTokens,
    synthesis: {
      ...structuredMeta,
      markdown: outText,
      servedBy: streamModel === 'gemini-helium' ? 'Google · Nexus Core' : 'Google · Flash Lite',
      model: streamModel,
      generatedAt: Date.now(),
    },
  };
}

export async function handleCollaborateRequest(req: Request, res: Response): Promise<void> {
  const { write, isClosed } = setupSse(res);
  const startedAt = Date.now();
  let collabSessionId: string | null = null;

  try {
    const body = req.body as {
      prompt?: string;
      image?: AttachmentImage;
      attachments?: UnifiedAttachment[];
      config?: Partial<CollabConfig>;
      customAgents?: Array<{
        id: string;
        name: string;
        shortRole?: string;
        providerId?: ProviderId;
        providerLabel?: string;
        model?: string;
        thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
        systemInstruction?: string;
        supportsUrlContext?: boolean;
      }>;
    };

    const incomingAttachments: UnifiedAttachment[] = [
      ...(Array.isArray(body.attachments) ? body.attachments.slice(0, 6) : []),
      ...(body.image?.dataUrl && !(Array.isArray(body.attachments) && body.attachments.length > 0)
        ? [{ name: body.image.name || 'imagen', mimeType: body.image.mimeType, kind: 'image' as const, dataUrl: body.image.dataUrl }]
        : []),
    ];

    const prompt = redactSecrets(typeof body.prompt === 'string' ? body.prompt.trim() : '');
    if (!prompt && incomingAttachments.length === 0) {
      write({ type: 'error', message: 'Escribe una consulta o adjunta un archivo para iniciar la coordinación multiagente.' });
      res.end();
      return;
    }

    const maxRoundsRaw = Number(body.config?.maxRounds);
    const maxRounds: 1 | 2 | 3 = maxRoundsRaw === 2 ? 2 : maxRoundsRaw === 3 ? 3 : 1;
    const adaptiveStop = body.config?.adaptiveStop !== false;
    const allowFallback = body.config?.allowFallback !== false;
    const tokenBudget: TokenBudgetPreset =
      body.config?.tokenBudget === 'conciso' || body.config?.tokenBudget === 'profundo'
        ? body.config.tokenBudget
        : 'equilibrado';
    const budget = BUDGET_RULES[tokenBudget];

    const availablePool: ResolvedAgent[] = NEXUS_AGENTS.filter((a) => a.id !== 'nexus-core').map((a) => ({
      id: a.id,
      name: a.name,
      shortRole: a.shortRole,
      providerId: a.providerId,
      providerLabel: a.providerLabel,
      model: a.model,
      thinkingLevel: a.thinkingLevel,
      systemInstruction: a.systemInstruction,
      supportsUrlContext: a.supportsUrlContext,
      supportsImages: a.supportsImages,
    }));

    if (Array.isArray(body.customAgents)) {
      for (const ca of body.customAgents) {
        if (!ca || typeof ca.id !== 'string' || typeof ca.name !== 'string') continue;
        availablePool.push({
          id: ca.id,
          name: ca.name.slice(0, 60),
          shortRole: (ca.shortRole || 'Personalizada').slice(0, 32),
          providerId:
            ca.providerId === 'ovh' ||
            ca.providerId === 'kilo' ||
            ca.providerId === 'pollinations'
              ? ca.providerId
              : 'google',
          providerLabel: ca.providerLabel || 'Personalizada',
          model: ca.model || 'gemini-3.5-flash-lite',
          thinkingLevel:
            ca.thinkingLevel === 'minimal' ||
            ca.thinkingLevel === 'medium' ||
            ca.thinkingLevel === 'high'
              ? ca.thinkingLevel
              : 'low',
          systemInstruction:
            ca.systemInstruction ||
            `Eres ${ca.name}, especialista dentro de Nexus. Responde en español.`,
          supportsUrlContext: Boolean(ca.supportsUrlContext),
          supportsImages: (ca.providerId || 'google') === 'google',
        });
      }
    }

    const requestedIds = Array.isArray(body.config?.participantIds)
      ? body.config!.participantIds.filter((id) => typeof id === 'string')
      : [];
    const selectedAgents =
      requestedIds.length >= 2
        ? availablePool.filter((a) => requestedIds.includes(a.id))
        : availablePool;

    if (selectedAgents.length < 2) {
      write({
        type: 'error',
        message: 'Selecciona al menos 2 inteligencias artificiales operativas para debatir.',
      });
      res.end();
      return;
    }

    const metrics: CollabMetrics = {
      consultedCount: selectedAgents.length,
      receivedCount: 0,
      fallbackCount: 0,
      failedCount: 0,
      roundsCompleted: 0,
      correctionsCount: 0,
      estimatedTokens: 0,
      elapsedMs: 0,
    };

    const participants: CollabParticipantStatus[] = selectedAgents.map((a) => ({
      agentId: a.id,
      agentName: a.name,
      shortRole: a.shortRole,
      configuredProvider: a.providerLabel,
      configuredModel: a.model,
      status: 'pending',
    }));

    const updateParticipant = (agentId: string, patch: Partial<CollabParticipantStatus>) => {
      const idx = participants.findIndex((p) => p.agentId === agentId);
      if (idx === -1) return;
      participants[idx] = { ...participants[idx], ...patch };
      write({ type: 'participant_update', participant: participants[idx] });
    };

    const collabSessionIdLocal = `col_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
    collabSessionId = collabSessionIdLocal;
    const decisions: DecisionTimelineEntry[] = [];
    const antiEchoChallenges: string[] = [];
    const antiEchoAgentIds = new Set<string>();
    const correctionAgentIds = new Set<string>();

    // Dynamic Coordination: distribute roles by domain expertise & live provider health
    const taskPlan = planTaskDistribution(prompt, selectedAgents, {
      hasImage: incomingAttachments.length > 0,
      allowFallback,
    });
    const assignmentByAgentId = new Map(taskPlan.map((t) => [t.agentId, t]));

    registerActiveTask(collabSessionIdLocal, prompt, 'coordinacion', selectedAgents.length);

    const primaryPlan = taskPlan.find((t) => t.assignedRole === 'Especialista principal');
    const antiEchoPlan = taskPlan.find((t) => t.assignedRole === 'Verificador crítico (anti-eco)');
    decisions.push({
      at: Date.now(),
      phase: 'coordinacion',
      actor: 'Nexus Core',
      decision: primaryPlan
        ? `Asignado ${primaryPlan.agentName} como especialista principal${antiEchoPlan ? ` y ${antiEchoPlan.agentName} como verificador anti-eco` : ''}.`
        : `Coordinación iniciada con ${selectedAgents.length} especialistas.`,
      reason: 'Enrutamiento calculado según afinidad temática, capacidades y disponibilidad real de cada proveedor.',
    });

    const omittedCount = taskPlan.filter((t) => t.availabilityState === 'omitida').length;
    if (omittedCount > 0) {
      decisions.push({
        at: Date.now(),
        phase: 'coordinacion',
        actor: 'Nexus Core',
        decision: `${omittedCount} proveedor(es) omitido(s) temporalmente por indisponibilidad.`,
        reason: 'Circuito de protección abierto y respaldo automático desactivado por el usuario.',
      });
    }

    write({
      type: 'phase',
      phase: 'distributing',
      message: `Distribuyendo tareas según especialidad y disponibilidad entre ${selectedAgents.length} especialistas...`,
    });
    write({ type: 'participants_init', participants });
    write({ type: 'task_plan', taskPlan });
    write({ type: 'metrics', metrics: { ...metrics, elapsedMs: Date.now() - startedAt } });

    // PHASE 1: Parallel Independent Collection (Round 0) via Unified Provider Layer
    const nodeIdsByAgentName = new Map<string, string>();
    const initialResponses: CollabInitialResponse[] = [];

    // Shared multimodal extraction pass if ANY photo, video, audio, PDF, or external file is attached
    let sharedAttachmentDigest = '';
    if (incomingAttachments.length > 0) {
      write({
        type: 'phase',
        phase: 'distributing',
        message: `Extrayendo contenido de ${incomingAttachments.length} archivo(s) para todas las inteligencias…`,
      });
      const extracted = await extractSharedAttachmentDigest(
        prompt || 'Analiza los archivos adjuntos.',
        incomingAttachments
      );
      sharedAttachmentDigest = extracted.digest;
    }

    await runWithConcurrency(selectedAgents, Math.min(7, selectedAgents.length), async (agent) => {
      if (isClosed()) return;
      const plan = assignmentByAgentId.get(agent.id);

      if (plan?.availabilityState === 'omitida') {
        metrics.failedCount += 1;
        updateParticipant(agent.id, {
          status: 'skipped',
          failureReason: 'Proveedor en pausa de recuperación (respaldo desactivado).',
        });
        write({ type: 'metrics', metrics: { ...metrics, elapsedMs: Date.now() - startedAt } });
        return;
      }

      updateParticipant(agent.id, { status: 'querying' });

      const roleFocusSuffix = plan
        ? `\n\nRol asignado en esta tarea colectiva: ${plan.assignedRole}.\nEnfoque específico: ${plan.taskFocus}\nInstrucción: Responde de forma independiente desde tu especialidad única. ${budget.initialGuide} Incluye datos concretos, supuestos claros y tu conclusión.`
        : `\n\nInstrucción de coordinación: Responde de forma independiente desde tu especialidad única. ${budget.initialGuide} Incluye datos concretos, argumentos y tu conclusión clara.`;

      const attachBlock = sharedAttachmentDigest ? `\n\n${sharedAttachmentDigest}` : '';
      const passRawToGoogle = agent.providerId === 'google' && !sharedAttachmentDigest && incomingAttachments.length > 0;

      const result = await invokeAgent(
        agent,
        `${prompt || 'Analiza los archivos adjuntos.'}${attachBlock}${roleFocusSuffix}`,
        {
          allowFallback,
          maxOpenAiTokens: budget.maxOpenAiTokens,
          image: passRawToGoogle ? body.image : undefined,
          attachments: passRawToGoogle ? incomingAttachments : undefined,
          memoryQuery: prompt,
        }
      );

      if (isClosed()) return;
      metrics.estimatedTokens += result.estimatedTokens;

      if (!result.ok) {
        metrics.failedCount += 1;
        if (plan) {
          plan.status = 'fallida';
          plan.durationMs = result.durationMs;
        }
        decisions.push({
          at: Date.now(),
          phase: 'coordinacion',
          actor: agent.name,
          decision: `Sin respuesta de ${agent.name} (${agent.providerLabel}).`,
          reason: result.failureReason || 'Fallo temporal del proveedor; se continúa con el resto.',
        });
        updateParticipant(agent.id, {
          status: 'failed',
          failureReason: result.failureReason || 'Sin respuesta',
          durationMs: result.durationMs,
        });
      } else {
        metrics.receivedCount += 1;
        if (result.usedFallback) {
          metrics.fallbackCount += 1;
          decisions.push({
            at: Date.now(),
            phase: 'coordinacion',
            actor: 'Nexus Core',
            decision: `${agent.name} completado vía respaldo (${result.actualProvider}).`,
            reason: result.fallbackNote || 'Recuperación automática ante indisponibilidad del proveedor principal.',
          });
        }
        if (plan) {
          plan.status = result.usedFallback ? 'respaldo' : 'completada';
          plan.durationMs = result.durationMs;
        }

        const saved: CollabInitialResponse = {
          agentId: agent.id,
          agentName: agent.name,
          shortRole: agent.shortRole,
          actualProvider: result.actualProvider,
          actualModel: result.actualModel,
          usedFallback: result.usedFallback,
          fallbackNote: result.fallbackNote,
          content: result.text,
          estimatedTokens: result.estimatedTokens,
          durationMs: result.durationMs,
          createdAt: Date.now(),
        };
        initialResponses.push(saved);

        // Preserve complete untouched original answer in Nexus Core Data Center
        const archived = ingestDataCenterRecord({
          content: result.text,
          source: {
            kind: 'collab_initial',
            agentId: agent.id,
            agentName: agent.name,
            providerLabel: result.actualProvider,
            model: result.actualModel,
            sessionId: collabSessionIdLocal,
            round: 0,
            promptContext: prompt,
          },
        });
        if (archived) {
          nodeIdsByAgentName.set(agent.name, archived.node.id);
        }

        updateParticipant(agent.id, {
          status: result.usedFallback ? 'fallback' : 'responded',
          actualProvider: result.actualProvider,
          actualModel: result.actualModel,
          fallbackNote: result.fallbackNote,
          durationMs: result.durationMs,
        });
        write({ type: 'initial_response', response: saved });
      }

      metrics.elapsedMs = Date.now() - startedAt;
      write({ type: 'metrics', metrics: { ...metrics } });
    });

    write({ type: 'task_plan', taskPlan });

    if (isClosed()) {
      res.end();
      return;
    }

    if (initialResponses.length === 0) {
      write({
        type: 'error',
        message: 'Ninguna inteligencia artificial pudo responder. Revisa la conexión o activa el respaldo automático.',
      });
      res.end();
      return;
    }

    // PHASE 2: Central Cross-Analysis (Data Center + consensus claim extraction)
    updateActiveTaskPhase(collabSessionIdLocal, 'analisis');
    write({
      type: 'phase',
      phase: 'analyzing',
      message: `Comparando ${initialResponses.length} respuestas para detectar coincidencias, contradicciones y afirmaciones por verificar...`,
    });

    const digestForAnalysis = [
      `CONSULTA ORIGINAL: ${prompt}`,
      ...initialResponses.map(
        (r) =>
          `\n[${r.agentName} (${r.actualProvider})]: ${truncateForContext(r.content, budget.peerChars + 180)}`
      ),
    ].join('\n');

    const analysisSchema = {
      type: 'object',
      properties: {
        agreements: { type: 'array', items: { type: 'string' } },
        consensusClaims: { type: 'array', items: { type: 'string' } },
        contradictions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topic: { type: 'string' },
              description: { type: 'string' },
              agentsInvolved: { type: 'array', items: { type: 'string' } },
            },
            required: ['topic', 'description', 'agentsInvolved'],
          },
        },
        omissions: { type: 'array', items: { type: 'string' } },
        keyEvidence: { type: 'array', items: { type: 'string' } },
        shouldDebate: { type: 'boolean' },
        rationale: { type: 'string' },
      },
      required: ['agreements', 'consensusClaims', 'contradictions', 'omissions', 'keyEvidence', 'shouldDebate', 'rationale'],
    };

    const analysisCall = await invokeUnifiedProvider({
      providerId: 'google',
      providerLabel: 'Google · Analista central',
      model: 'gemini-3.5-flash-lite',
      systemInstruction:
        'Eres el analista central del centro de datos de Nexus Core. Compara las respuestas originales en español y extrae: coincidencias (agreements), afirmaciones compartidas que requieren verificación crítica anti-eco antes de darlas por ciertas (consensusClaims), contradicciones reales, omisiones/posibles errores, evidencias clave y si conviene abrir debate cruzado.',
      messages: [{ role: 'user', content: digestForAnalysis }],
      thinkingLevel: 'minimal',
      jsonSchema: analysisSchema,
      timeoutMs: 8_500,
      maxRetries: 0,
      route: 'collaborate',
      allowFallback: false,
    });

    let crossAnalysis: CollabCrossAnalysis = {
      agreements: [],
      contradictions: [],
      omissions: [],
      keyEvidence: [],
      shouldDebate: initialResponses.length >= 2,
      rationale: 'Análisis inicial listo para revisión cruzada.',
      createdAt: Date.now(),
    };
    let consensusClaims: string[] = [];

    if (analysisCall.ok) {
      metrics.estimatedTokens += analysisCall.estimatedTokens;
      const parsed = safeParseJson<Partial<CollabCrossAnalysis> & { consensusClaims?: string[] }>(
        analysisCall.text
      );
      if (parsed) {
        crossAnalysis = {
          agreements: Array.isArray(parsed.agreements) ? parsed.agreements : [],
          contradictions: Array.isArray(parsed.contradictions) ? parsed.contradictions : [],
          omissions: Array.isArray(parsed.omissions) ? parsed.omissions : [],
          keyEvidence: Array.isArray(parsed.keyEvidence) ? parsed.keyEvidence : [],
          shouldDebate: typeof parsed.shouldDebate === 'boolean' ? parsed.shouldDebate : true,
          rationale: typeof parsed.rationale === 'string' ? parsed.rationale : crossAnalysis.rationale,
          createdAt: Date.now(),
        };
        consensusClaims = Array.isArray(parsed.consensusClaims)
          ? parsed.consensusClaims.filter((c): c is string => typeof c === 'string').slice(0, 6)
          : [];
      }
    }

    if (crossAnalysis.contradictions.length > 0) {
      recordDebateContradictions({
        sessionId: collabSessionIdLocal,
        contradictions: crossAnalysis.contradictions,
        nodeIdsByAgentName,
      });
      decisions.push({
        at: Date.now(),
        phase: 'analisis',
        actor: 'Analista central',
        decision: `Detectadas ${crossAnalysis.contradictions.length} contradicción(es) entre especialistas.`,
        reason: crossAnalysis.contradictions[0].topic || crossAnalysis.rationale,
      });
    } else if (consensusClaims.length > 0) {
      decisions.push({
        at: Date.now(),
        phase: 'analisis',
        actor: 'Analista central',
        decision: `${consensusClaims.length} afirmación(es) de consenso enviadas a verificación anti-eco.`,
        reason: 'Evitar que varias IA repitan sin comprobar un mismo posible error.',
      });
    }

    write({ type: 'cross_analysis', crossAnalysis });
    metrics.elapsedMs = Date.now() - startedAt;
    write({ type: 'metrics', metrics: { ...metrics } });

    // PHASE 3: Collaborative Debate Rounds (internal quality refinement)
    const debateRounds: CollabDebateRound[] = [];
    const latestAnswerByAgent = new Map<string, string>();
    for (const r of initialResponses) {
      latestAnswerByAgent.set(r.agentId, r.content);
    }

    const allDebateCandidates = selectedAgents.filter((a) => latestAnswerByAgent.has(a.id));
    // Smart cap: in fast unified mode, debate with top 5 ranked specialists (always keeping primary + anti-eco + risk)
    const rankedOrder = taskPlan.map((t) => t.agentId);
    const activeDebaters = [...allDebateCandidates]
      .sort((a, b) => rankedOrder.indexOf(a.id) - rankedOrder.indexOf(b.id))
      .slice(0, tokenBudget === 'profundo' ? allDebateCandidates.length : 5);

    const shouldSkipDebate =
      (tokenBudget === 'conciso' && crossAnalysis.contradictions.length === 0) ||
      (!crossAnalysis.shouldDebate && adaptiveStop && crossAnalysis.contradictions.length === 0);

    const canDebate = activeDebaters.length >= 2 && !shouldSkipDebate;

    if (shouldSkipDebate && allDebateCandidates.length >= 2) {
      decisions.push({
        at: Date.now(),
        phase: 'debate',
        actor: 'Nexus Core',
        decision: 'Pase rápido a síntesis final.',
        reason: 'Sin contradicciones críticas tras la ronda paralela; se prioriza velocidad sin perder calidad.',
      });
    }

    if (canDebate) {
      updateActiveTaskPhase(collabSessionIdLocal, 'debate');
      for (let roundNum = 1; roundNum <= maxRounds; roundNum++) {
        if (isClosed()) break;

        write({
          type: 'phase',
          phase: 'debating',
          message: `Verificación cruzada y debate ${roundNum} de ${maxRounds} entre ${activeDebaters.length} especialistas...`,
        });
        write({ type: 'round_start', round: roundNum, maxRounds });

        const roundRecord: CollabDebateRound = {
          round: roundNum,
          startedAt: Date.now(),
          revisions: [],
          correctionsInRound: 0,
          failedAgents: [],
        };

        const revisionSchema = {
          type: 'object',
          properties: {
            critique: { type: 'string' },
            defense: { type: 'string' },
            newInfo: { type: 'string' },
            echoRiskAlert: { type: 'string' },
            stanceChanged: { type: 'boolean' },
            correctionSummary: { type: 'string' },
            revisedResponse: { type: 'string' },
          },
          required: ['critique', 'defense', 'newInfo', 'stanceChanged', 'correctionSummary', 'revisedResponse'],
        };

        await runWithConcurrency(activeDebaters, Math.min(7, activeDebaters.length), async (agent) => {
          if (isClosed()) return;
          const plan = assignmentByAgentId.get(agent.id);
          const isAntiEcho = plan?.assignedRole === 'Verificador crítico (anti-eco)';
          const ownPrev = latestAnswerByAgent.get(agent.id) || '';
          const peersDigest = activeDebaters
            .filter((p) => p.id !== agent.id)
            .map(
              (p) =>
                `- ${p.name} (${p.shortRole}): ${truncateForContext(latestAnswerByAgent.get(p.id) || '', budget.peerChars)}`
            )
            .join('\n');

          const antiEchoMandate = isAntiEcho
            ? `\n\nMANDATO CRÍTICO ANTI-ECO (OBLIGATORIO):
NO des por cierta una afirmación solo porque varios especialistas coincidan. Busca activamente errores compartidos, cifras sin sustento, supuestos implícitos, sesgos de mayoría y casos límite no contemplados. Completa "echoRiskAlert" con la comprobación crítica principal que realizaste.`
            : '';

          const debatePrompt = `CONSULTA ORIGINAL:\n${prompt}

TU RESPUESTA ANTERIOR (conservada en el registro):\n${truncateForContext(ownPrev, budget.peerChars + 220)}

RESPUESTAS DE LOS DEMÁS ESPECIALISTAS:\n${peersDigest}

ANÁLISIS CRUZADO DEL MODERADOR:
- Contradicciones detectadas: ${crossAnalysis.contradictions.map((c) => `${c.topic}: ${c.description}`).join(' | ') || 'Ninguna explícita'}
- Afirmaciones compartidas a verificar (anti-eco): ${consensusClaims.join(' | ') || crossAnalysis.agreements.slice(0, 3).join(' | ') || 'Revisa cualquier supuesto compartido'}
- Omisiones/errores: ${crossAnalysis.omissions.join(' | ') || 'Ninguna explícita'}${antiEchoMandate}

TAREA (Ronda ${roundNum}):
Evalúa críticamente a tus compañeros y a ti mismo desde tu rol (${plan?.assignedRole || agent.shortRole}).
Devuelve EXCLUSIVAMENTE un objeto JSON válido con las claves exactas:
- "critique": errores, vacíos o cuestionamientos concretos a las otras respuestas.
- "defense": defensa argumentada de tus propios puntos sólidos.
- "newInfo": datos o matices nuevos que incorporas tras leer a los demás.
- "echoRiskAlert": alerta sobre posible error compartido o confirmación no verificada (o "Sin riesgo de eco detectado").
- "stanceChanged": true si corregiste o ajustaste tu postura original, false si la mantienes.
- "correctionSummary": qué cambiaste exactamente y por qué (o "Sin cambios sustanciales").
- "revisedResponse": tu versión revisada completa en español. ${budget.debateGuide}`;

          const resDebate = await invokeAgent(agent, debatePrompt, {
            allowFallback,
            maxOpenAiTokens: budget.maxOpenAiTokens,
            preferGoogleJsonSchema: revisionSchema,
          });

          if (isClosed()) return;
          metrics.estimatedTokens += resDebate.estimatedTokens;

          if (!resDebate.ok) {
            roundRecord.failedAgents.push({
              agentId: agent.id,
              agentName: agent.name,
              reason: resDebate.failureReason || 'No respondió en esta ronda',
            });
            return;
          }

          const parsed = safeParseJson<{
            critique?: string;
            defense?: string;
            newInfo?: string;
            echoRiskAlert?: string;
            stanceChanged?: boolean;
            correctionSummary?: string;
            revisedResponse?: string;
          }>(resDebate.text);

          const stanceChanged = Boolean(parsed?.stanceChanged);
          const revisedText = parsed?.revisedResponse?.trim() || resDebate.text.trim();
          const echoAlert = parsed?.echoRiskAlert?.trim();

          if (isAntiEcho) {
            antiEchoAgentIds.add(agent.id);
            const summaryLine =
              echoAlert && !/sin riesgo de eco/i.test(echoAlert)
                ? `${agent.name}: ${echoAlert}`
                : `${agent.name}: ${parsed?.critique?.trim() || 'Verificación cruzada de supuestos compartidos completada.'}`;
            antiEchoChallenges.push(summaryLine.slice(0, 240));
            decisions.push({
              at: Date.now(),
              phase: 'verificacion',
              actor: agent.name,
              decision: 'Comprobación anti-eco ejecutada sobre afirmaciones compartidas.',
              reason: (echoAlert || parsed?.critique || 'Revisión crítica independiente de supuestos.').slice(0, 240),
            });
          } else if (echoAlert && !/sin riesgo de eco/i.test(echoAlert)) {
            antiEchoChallenges.push(`${agent.name}: ${echoAlert}`.slice(0, 240));
          }

          const entry: CollabRevisionEntry = {
            round: roundNum,
            agentId: agent.id,
            agentName: agent.name,
            actualProvider: resDebate.actualProvider,
            actualModel: resDebate.actualModel,
            usedFallback: resDebate.usedFallback,
            fallbackNote: resDebate.fallbackNote,
            critique: parsed?.critique?.trim() || 'Revisión directa de las posturas de los demás especialistas.',
            defense: parsed?.defense?.trim() || 'Se mantienen los argumentos principales con base en la especialidad.',
            newInfo: parsed?.newInfo?.trim() || 'Integración de matices complementarios.',
            stanceChanged,
            correctionSummary:
              parsed?.correctionSummary?.trim() ||
              (stanceChanged ? 'Ajuste incorporado tras el análisis cruzado.' : 'Sin cambios sustanciales.'),
            revisedResponse: revisedText,
            estimatedTokens: resDebate.estimatedTokens,
            durationMs: resDebate.durationMs,
            createdAt: Date.now(),
          };

          roundRecord.revisions.push(entry);
          if (stanceChanged) {
            roundRecord.correctionsInRound += 1;
            metrics.correctionsCount += 1;
            correctionAgentIds.add(agent.id);
            decisions.push({
              at: Date.now(),
              phase: 'debate',
              actor: agent.name,
              decision: `Postura corregida en ronda ${roundNum}.`,
              reason: entry.correctionSummary,
            });
          }
          latestAnswerByAgent.set(agent.id, revisedText);

          // Archive full revision without replacing prior original record
          ingestDataCenterRecord({
            content: `${revisedText}\n\nCrítica: ${entry.critique}\nDefensa: ${entry.defense}${entry.stanceChanged ? `\nCorrección: ${entry.correctionSummary}` : ''}${echoAlert ? `\nVerificación anti-eco: ${echoAlert}` : ''}`,
            source: {
              kind: 'collab_revision',
              agentId: agent.id,
              agentName: agent.name,
              providerLabel: resDebate.actualProvider,
              model: resDebate.actualModel,
              sessionId: collabSessionIdLocal,
              round: roundNum,
              promptContext: prompt,
            },
          });

          write({ type: 'debate_revision', round: roundNum, revision: entry });
          metrics.elapsedMs = Date.now() - startedAt;
          write({ type: 'metrics', metrics: { ...metrics } });
        });

        roundRecord.finishedAt = Date.now();
        debateRounds.push(roundRecord);
        metrics.roundsCompleted = debateRounds.length;
        metrics.elapsedMs = Date.now() - startedAt;

        write({
          type: 'round_end',
          round: roundNum,
          correctionsInRound: roundRecord.correctionsInRound,
          failedAgents: roundRecord.failedAgents,
        });
        write({ type: 'metrics', metrics: { ...metrics } });

        if (adaptiveStop && roundNum < maxRounds && roundRecord.correctionsInRound === 0) {
          decisions.push({
            at: Date.now(),
            phase: 'debate',
            actor: 'Nexus Core',
            decision: `Cierre adaptativo tras ronda ${roundNum}.`,
            reason: 'No se requirieron correcciones adicionales; se evita gasto innecesario.',
          });
          break;
        }
      }
    }

    if (isClosed()) {
      res.end();
      return;
    }

    // PHASE 4: Integrated Final Synthesis by Nexus Core
    updateActiveTaskPhase(collabSessionIdLocal, 'sintesis');
    write({
      type: 'phase',
      phase: 'synthesizing',
      message: 'Nexus Core está construyendo la síntesis final integrada...',
    });

    const synthResult = await generateSynthesis({
      prompt,
      participants,
      initialResponses,
      crossAnalysis,
      debateRounds,
      tokenBudget,
      isClosed,
      write,
    });

    const finalMarkdown = synthResult.synthesis?.markdown?.trim() || '';
    if (finalMarkdown) {
      ingestDataCenterRecord({
        content: finalMarkdown,
        source: {
          kind: 'collab_synthesis',
          agentId: 'nexus-core',
          agentName: 'Nexus Core',
          providerLabel: synthResult.synthesis?.servedBy || 'Google · Nexus Core',
          model: synthResult.synthesis?.model || 'gemini-helium',
          sessionId: collabSessionIdLocal,
          promptContext: prompt,
        },
        verificationStatus:
          (synthResult.synthesis?.unresolvedDisagreements?.length || 0) > 0
            ? 'contradictoria'
            : initialResponses.length >= 2
              ? 'verificada'
              : 'pendiente',
        verificationReason:
          (synthResult.synthesis?.unresolvedDisagreements?.length || 0) > 0
            ? 'Síntesis multiagente con discrepancias abiertas registradas.'
            : `Síntesis integrada a partir de ${initialResponses.length} aportes originales conservados.`,
      });
      decisions.push({
        at: Date.now(),
        phase: 'sintesis',
        actor: 'Nexus Core',
        decision: `Síntesis unificada generada (${synthResult.synthesis?.model || 'gemini-helium'}).`,
        reason: `Integrados ${initialResponses.length} aportes, ${metrics.correctionsCount} correcciones y ${antiEchoChallenges.length} comprobaciones anti-eco.`,
      });
    }

    metrics.estimatedTokens += synthResult.tokens;

    // PHASE 4b: Objective Single-vs-Collective Quality Evaluation & Decision Log
    if (finalMarkdown && !isClosed()) {
      updateActiveTaskPhase(collabSessionIdLocal, 'evaluacion');
      const evalOutcome = await evaluateCollaborationQuality({
        prompt,
        initialResponses,
        synthesisMarkdown: finalMarkdown,
        contradictionsCount: crossAnalysis.contradictions.length,
        correctionsCount: metrics.correctionsCount,
        antiEchoChallengesCount: antiEchoChallenges.length,
      });
      metrics.estimatedTokens += evalOutcome.tokens;
      metrics.elapsedMs = Date.now() - startedAt;

      const ev = evalOutcome.evaluation;
      const verdictText =
        ev.verdict === 'mejor_colaboracion'
          ? `Colaboración superior (${ev.deltaVsBestSingle >= 0 ? '+' : ''}${ev.deltaVsBestSingle} pts vs ${ev.bestSingleAgentName})`
          : ev.verdict === 'mejor_individual'
            ? `Mejor respuesta individual: ${ev.bestSingleAgentName} (${ev.deltaVsBestSingle} pts)`
            : `Empate técnico frente a ${ev.bestSingleAgentName}`;

      decisions.push({
        at: Date.now(),
        phase: 'evaluacion',
        actor: ev.evaluatedBy === 'gemini-evaluador' ? 'Evaluador independiente' : 'Evaluador heurístico',
        decision: verdictText,
        reason: ev.rationale,
      });

      const outcomeSummary = `${ev.collaborativeScore.total}/100 colaborativa vs ${ev.bestSingleScore.total}/100 (${ev.bestSingleAgentName}). ${ev.errorsPreventedCount} error(es) prevenido(s), ${ev.antiEchoChallengesCount} verificación(es) anti-eco.`;

      recordCollaborationDecisionLog(
        {
          sessionId: collabSessionIdLocal,
          timestamp: Date.now(),
          promptSummary: prompt,
          taskPlan,
          sharedClaimsCount: consensusClaims.length || crossAnalysis.agreements.length,
          contradictionsDetected: crossAnalysis.contradictions.length,
          antiEchoChallenges,
          correctionsCount: metrics.correctionsCount,
          decisions,
          evaluation: ev,
          outcomeSummary,
          metrics: {
            consultedCount: metrics.consultedCount,
            receivedCount: metrics.receivedCount,
            fallbackCount: metrics.fallbackCount,
            failedCount: metrics.failedCount,
            roundsCompleted: metrics.roundsCompleted,
            estimatedTokens: metrics.estimatedTokens,
            elapsedMs: metrics.elapsedMs,
            providersUsed: Array.from(new Set(initialResponses.map((r) => r.actualProvider))),
          },
        },
        {
          correctionAgents: Array.from(correctionAgentIds),
          antiEchoAgentIds: Array.from(antiEchoAgentIds),
          perAgentScores: evalOutcome.perAgentScores,
        }
      );

      write({
        type: 'evaluation',
        evaluation: ev,
        decisions,
        antiEchoChallenges,
        taskPlan,
      });
    } else {
      metrics.elapsedMs = Date.now() - startedAt;
    }

    write({ type: 'metrics', metrics: { ...metrics } });
    write({
      type: 'completed',
      phase: 'completed',
      message: 'Síntesis finalizada. Todas las respuestas originales permanecen conservadas.',
    });
    res.end();
  } catch (err) {
    const classified = classifyError(err);
    recordDiagnostic({
      route: 'collaborate',
      providerId: 'system',
      model: 'nexus-core',
      durationMs: Date.now() - startedAt,
      status: 'error',
      category: classified.category,
      retries: 0,
      message: classified.message,
    });
    write({
      type: 'error',
      message: redactSecrets(classified.message || 'Error inesperado en la coordinación multiagente.'),
    });
    if (!res.writableEnded) res.end();
  } finally {
    if (collabSessionId) {
      completeActiveTask(collabSessionId);
    }
  }
}

export async function handleResynthesizeRequest(req: Request, res: Response): Promise<void> {
  const { write, isClosed } = setupSse(res);
  const startedAt = Date.now();
  try {
    const body = req.body as {
      prompt?: string;
      participants?: CollabParticipantStatus[];
      initialResponses?: CollabInitialResponse[];
      crossAnalysis?: CollabCrossAnalysis | null;
      debateRounds?: CollabDebateRound[];
      tokenBudget?: TokenBudgetPreset;
    };

    const initialResponses = Array.isArray(body.initialResponses) ? body.initialResponses : [];
    if (!body.prompt || initialResponses.length === 0) {
      write({
        type: 'error',
        message: 'No hay respuestas originales conservadas para regenerar la síntesis.',
      });
      res.end();
      return;
    }

    write({
      type: 'phase',
      phase: 'synthesizing',
      message: 'Regenerando la síntesis a partir del registro central existente (sin repetir el debate)...',
    });

    await generateSynthesis({
      prompt: redactSecrets(body.prompt),
      participants: Array.isArray(body.participants) ? body.participants : [],
      initialResponses,
      crossAnalysis: body.crossAnalysis ?? null,
      debateRounds: Array.isArray(body.debateRounds) ? body.debateRounds : [],
      tokenBudget:
        body.tokenBudget === 'conciso' || body.tokenBudget === 'profundo'
          ? body.tokenBudget
          : 'equilibrado',
      isClosed,
      write,
    });

    write({ type: 'completed', phase: 'completed', message: 'Síntesis regenerada correctamente.' });
    res.end();
  } catch (err) {
    const classified = classifyError(err);
    recordDiagnostic({
      route: 'synthesize',
      providerId: 'system',
      model: 'nexus-core',
      durationMs: Date.now() - startedAt,
      status: 'error',
      category: classified.category,
      retries: 0,
      message: classified.message,
    });
    write({
      type: 'error',
      message: redactSecrets(classified.message || 'No se pudo regenerar la síntesis.'),
    });
    if (!res.writableEnded) res.end();
  }
}

export function getOrchestratorHealthSummary() {
  const core = getAgentById('nexus-core');
  return {
    moderator: core?.name || 'Nexus Core',
    eligibleSpecialists: NEXUS_AGENTS.filter((a) => a.id !== 'nexus-core').length,
  };
}
