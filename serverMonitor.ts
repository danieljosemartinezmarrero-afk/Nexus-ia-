import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSecrets } from './serverCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface QualityRubricScore {
  precision: number; // 0..100
  completitud: number; // 0..100
  claridad: number; // 0..100
  verificacion: number; // 0..100
  utilidad: number; // 0..100
  total: number; // weighted average 0..100
}

export interface TaskAssignmentRecord {
  agentId: string;
  agentName: string;
  providerId: string;
  providerLabel: string;
  assignedRole: string;
  taskFocus: string;
  domainScore: number;
  availabilityState: 'disponible' | 'recuperacion' | 'omitida';
  status: 'completada' | 'respaldo' | 'fallida' | 'omitida';
  durationMs?: number;
}

export interface DecisionTimelineEntry {
  at: number;
  phase: 'coordinacion' | 'analisis' | 'verificacion' | 'debate' | 'sintesis' | 'evaluacion';
  actor: string;
  decision: string;
  reason: string;
}

export interface CollaborationEvaluationRecord {
  bestSingleAgentId: string;
  bestSingleAgentName: string;
  bestSingleScore: QualityRubricScore;
  avgSingleTotal: number;
  collaborativeScore: QualityRubricScore;
  deltaVsBestSingle: number; // positive = collaboration outperformed best single AI
  deltaVsAvgSingle: number;
  verdict: 'mejor_colaboracion' | 'empate' | 'mejor_individual';
  rationale: string;
  errorsPreventedCount: number;
  antiEchoChallengesCount: number;
  evaluatedBy: 'gemini-evaluador' | 'heuristica-objetiva';
}

export interface CollaborationDecisionLog {
  sessionId: string;
  timestamp: number;
  promptSummary: string;
  taskPlan: TaskAssignmentRecord[];
  sharedClaimsCount: number;
  contradictionsDetected: number;
  antiEchoChallenges: string[];
  correctionsCount: number;
  decisions: DecisionTimelineEntry[];
  evaluation: CollaborationEvaluationRecord;
  outcomeSummary: string;
  metrics: {
    consultedCount: number;
    receivedCount: number;
    fallbackCount: number;
    failedCount: number;
    roundsCompleted: number;
    estimatedTokens: number;
    elapsedMs: number;
    providersUsed: string[];
  };
}

export interface AgentQualityStats {
  agentId: string;
  agentName: string;
  collaborations: number;
  responsesOk: number;
  fallbacksUsed: number;
  failures: number;
  timesBestSingle: number;
  avgQualityScore: number;
  correctionsMade: number;
  antiEchoChallengesRun: number;
  avgDurationMs: number;
  totalQualitySum: number;
  qualitySamples: number;
  totalDurationSum: number;
  durationSamples: number;
}

interface ActiveTask {
  sessionId: string;
  promptSummary: string;
  phase: string;
  startedAt: number;
  participantsCount: number;
}

interface MonitorStore {
  version: number;
  updatedAt: number;
  decisionLogs: CollaborationDecisionLog[];
  agentStats: Record<string, AgentQualityStats>;
}

const DATA_DIR = path.resolve(__dirname, 'data');
const MONITOR_FILE = path.join(DATA_DIR, 'nexus-monitor.json');
const MAX_LOGS = 80;

const activeTasksMap = new Map<string, ActiveTask>();
let storeCache: MonitorStore | null = null;

function loadStore(): MonitorStore {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(MONITOR_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MONITOR_FILE, 'utf-8')) as Partial<MonitorStore>;
      if (Array.isArray(parsed.decisionLogs)) {
        storeCache = {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          decisionLogs: parsed.decisionLogs,
          agentStats: parsed.agentStats && typeof parsed.agentStats === 'object' ? parsed.agentStats : {},
        };
        return storeCache;
      }
    }
  } catch (err) {
    console.warn(
      '[NexusMonitor] No se pudo leer historial previo:',
      redactSecrets(err instanceof Error ? err.message : String(err))
    );
  }
  storeCache = {
    version: 1,
    updatedAt: Date.now(),
    decisionLogs: [],
    agentStats: {},
  };
  return storeCache;
}

function saveStore(store: MonitorStore): void {
  store.updatedAt = Date.now();
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${MONITOR_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf-8');
    fs.renameSync(tmp, MONITOR_FILE);
  } catch (err) {
    console.warn(
      '[NexusMonitor] Error al guardar registro:',
      redactSecrets(err instanceof Error ? err.message : String(err))
    );
  }
}

export function registerActiveTask(
  sessionId: string,
  promptSummary: string,
  phase: string,
  participantsCount: number
): void {
  activeTasksMap.set(sessionId, {
    sessionId,
    promptSummary: redactSecrets(promptSummary).slice(0, 120),
    phase,
    startedAt: activeTasksMap.get(sessionId)?.startedAt ?? Date.now(),
    participantsCount,
  });
}

export function updateActiveTaskPhase(sessionId: string, phase: string): void {
  const existing = activeTasksMap.get(sessionId);
  if (existing) existing.phase = phase;
}

export function completeActiveTask(sessionId: string): void {
  activeTasksMap.delete(sessionId);
}

export function computeWeightedTotal(score: Omit<QualityRubricScore, 'total'>): number {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const total =
    clamp(score.precision) * 0.28 +
    clamp(score.verificacion) * 0.22 +
    clamp(score.completitud) * 0.22 +
    clamp(score.utilidad) * 0.16 +
    clamp(score.claridad) * 0.12;
  return Math.round(total);
}

function ensureAgentStat(store: MonitorStore, agentId: string, agentName: string): AgentQualityStats {
  if (!store.agentStats[agentId]) {
    store.agentStats[agentId] = {
      agentId,
      agentName,
      collaborations: 0,
      responsesOk: 0,
      fallbacksUsed: 0,
      failures: 0,
      timesBestSingle: 0,
      avgQualityScore: 0,
      correctionsMade: 0,
      antiEchoChallengesRun: 0,
      avgDurationMs: 0,
      totalQualitySum: 0,
      qualitySamples: 0,
      totalDurationSum: 0,
      durationSamples: 0,
    };
  }
  return store.agentStats[agentId];
}

export function recordCollaborationDecisionLog(
  log: CollaborationDecisionLog,
  options?: {
    correctionAgents?: string[];
    antiEchoAgentIds?: string[];
    perAgentScores?: Array<{ agentId: string; agentName: string; score: number }>;
  }
): void {
  const store = loadStore();
  const safeLog: CollaborationDecisionLog = {
    ...log,
    promptSummary: redactSecrets(log.promptSummary).slice(0, 220),
    antiEchoChallenges: log.antiEchoChallenges.map((c) => redactSecrets(c).slice(0, 240)),
    decisions: log.decisions.map((d) => ({
      ...d,
      decision: redactSecrets(d.decision).slice(0, 220),
      reason: redactSecrets(d.reason).slice(0, 260),
    })),
    outcomeSummary: redactSecrets(log.outcomeSummary).slice(0, 320),
    evaluation: {
      ...log.evaluation,
      rationale: redactSecrets(log.evaluation.rationale).slice(0, 360),
    },
  };

  store.decisionLogs.unshift(safeLog);
  if (store.decisionLogs.length > MAX_LOGS) {
    store.decisionLogs.length = MAX_LOGS;
  }

  for (const t of safeLog.taskPlan) {
    const st = ensureAgentStat(store, t.agentId, t.agentName);
    st.collaborations += 1;
    if (t.status === 'completada') st.responsesOk += 1;
    else if (t.status === 'respaldo') {
      st.responsesOk += 1;
      st.fallbacksUsed += 1;
    } else if (t.status === 'fallida') {
      st.failures += 1;
    }
    if (typeof t.durationMs === 'number' && t.durationMs > 0) {
      st.totalDurationSum += t.durationMs;
      st.durationSamples += 1;
      st.avgDurationMs = Math.round(st.totalDurationSum / st.durationSamples);
    }
  }

  const bestId = safeLog.evaluation.bestSingleAgentId;
  if (bestId) {
    const bestStat = ensureAgentStat(store, bestId, safeLog.evaluation.bestSingleAgentName);
    bestStat.timesBestSingle += 1;
  }

  for (const aId of options?.correctionAgents || []) {
    const st = store.agentStats[aId];
    if (st) st.correctionsMade += 1;
  }

  for (const aId of options?.antiEchoAgentIds || []) {
    const st = store.agentStats[aId];
    if (st) st.antiEchoChallengesRun += 1;
  }

  for (const ps of options?.perAgentScores || []) {
    const st = ensureAgentStat(store, ps.agentId, ps.agentName);
    st.totalQualitySum += ps.score;
    st.qualitySamples += 1;
    st.avgQualityScore = Math.round(st.totalQualitySum / st.qualitySamples);
  }

  saveStore(store);
}

export function getMonitorSummary() {
  const store = loadStore();
  const logs = store.decisionLogs;
  const totalCollabs = logs.length;

  let collabWins = 0;
  let ties = 0;
  let singleWins = 0;
  let sumCollab = 0;
  let sumBestSingle = 0;
  let sumAvgSingle = 0;
  let totalErrorsPrevented = 0;
  let totalAntiEcho = 0;
  let totalContradictions = 0;
  let totalCorrections = 0;

  const rubricSum = { precision: 0, completitud: 0, claridad: 0, verificacion: 0, utilidad: 0 };
  const singleRubricSum = { precision: 0, completitud: 0, claridad: 0, verificacion: 0, utilidad: 0 };

  for (const l of logs) {
    const ev = l.evaluation;
    if (ev.verdict === 'mejor_colaboracion') collabWins += 1;
    else if (ev.verdict === 'empate') ties += 1;
    else singleWins += 1;

    sumCollab += ev.collaborativeScore.total;
    sumBestSingle += ev.bestSingleScore.total;
    sumAvgSingle += ev.avgSingleTotal;
    totalErrorsPrevented += ev.errorsPreventedCount;
    totalAntiEcho += ev.antiEchoChallengesCount;
    totalContradictions += l.contradictionsDetected;
    totalCorrections += l.correctionsCount;

    rubricSum.precision += ev.collaborativeScore.precision;
    rubricSum.completitud += ev.collaborativeScore.completitud;
    rubricSum.claridad += ev.collaborativeScore.claridad;
    rubricSum.verificacion += ev.collaborativeScore.verificacion;
    rubricSum.utilidad += ev.collaborativeScore.utilidad;

    singleRubricSum.precision += ev.bestSingleScore.precision;
    singleRubricSum.completitud += ev.bestSingleScore.completitud;
    singleRubricSum.claridad += ev.bestSingleScore.claridad;
    singleRubricSum.verificacion += ev.bestSingleScore.verificacion;
    singleRubricSum.utilidad += ev.bestSingleScore.utilidad;
  }

  const avgCollab = totalCollabs > 0 ? Number((sumCollab / totalCollabs).toFixed(1)) : 0;
  const avgBestSingle = totalCollabs > 0 ? Number((sumBestSingle / totalCollabs).toFixed(1)) : 0;
  const avgSingleAll = totalCollabs > 0 ? Number((sumAvgSingle / totalCollabs).toFixed(1)) : 0;

  const agentLeaderboard = Object.values(store.agentStats)
    .sort((a, b) => b.avgQualityScore - a.avgQualityScore || b.responsesOk - a.responsesOk);

  return {
    activeTasks: Array.from(activeTasksMap.values()),
    collectiveStats: {
      totalCollaborations: totalCollabs,
      collabWins,
      ties,
      singleWins,
      collabWinRatePct: totalCollabs > 0 ? Math.round((collabWins / totalCollabs) * 100) : 0,
      avgCollaborativeScore: avgCollab,
      avgBestSingleScore: avgBestSingle,
      avgSingleScore: avgSingleAll,
      avgGainVsBestSingle: Number((avgCollab - avgBestSingle).toFixed(1)),
      avgGainVsAvgSingle: Number((avgCollab - avgSingleAll).toFixed(1)),
      totalErrorsPrevented,
      totalAntiEchoChallenges: totalAntiEcho,
      totalContradictionsDetected: totalContradictions,
      totalCorrectionsMade: totalCorrections,
      rubricComparison: totalCollabs > 0
        ? [
            {
              axis: 'Precisión',
              collaborative: Math.round(rubricSum.precision / totalCollabs),
              bestSingle: Math.round(singleRubricSum.precision / totalCollabs),
            },
            {
              axis: 'Verificación',
              collaborative: Math.round(rubricSum.verificacion / totalCollabs),
              bestSingle: Math.round(singleRubricSum.verificacion / totalCollabs),
            },
            {
              axis: 'Completitud',
              collaborative: Math.round(rubricSum.completitud / totalCollabs),
              bestSingle: Math.round(singleRubricSum.completitud / totalCollabs),
            },
            {
              axis: 'Utilidad',
              collaborative: Math.round(rubricSum.utilidad / totalCollabs),
              bestSingle: Math.round(singleRubricSum.utilidad / totalCollabs),
            },
            {
              axis: 'Claridad',
              collaborative: Math.round(rubricSum.claridad / totalCollabs),
              bestSingle: Math.round(singleRubricSum.claridad / totalCollabs),
            },
          ]
        : [],
    },
    agentLeaderboard,
    recentDecisions: logs.slice(0, 25),
  };
}

export function getDecisionLogById(sessionId: string): CollaborationDecisionLog | null {
  const store = loadStore();
  return store.decisionLogs.find((l) => l.sessionId === sessionId) || null;
}

export function exportMonitorArchive() {
  const store = loadStore();
  return {
    exportedAt: Date.now(),
    ...getMonitorSummary(),
    allDecisionLogs: store.decisionLogs,
  };
}
