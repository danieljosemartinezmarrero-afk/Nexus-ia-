export type AgentCategory =
  | 'general'
  | 'codigo'
  | 'investigacion'
  | 'creatividad'
  | 'estrategia'
  | 'aprendizaje';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export type ProviderId = 'google' | 'ovh' | 'kilo' | 'pollinations';

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  shortRole: string;
  category: AgentCategory;
  categoryLabel: string;
  description: string;
  providerId: ProviderId;
  providerLabel: string;
  model: string;
  modelLabel: string;
  thinkingLevel: ThinkingLevel;
  capabilities: string[];
  accentHex: string;
  monogram: string;
  supportsWebSearch?: boolean;
  supportsUrlContext?: boolean;
  supportsImages?: boolean;
  starters: string[];
  isCustom?: boolean;
  systemInstruction?: string;
}

export interface WebSource {
  url: string;
  title?: string;
}

export type AttachmentKind = 'image' | 'video' | 'audio' | 'document' | 'text';

export interface AttachmentImage {
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface AttachmentFile {
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  sizeBytes?: number;
  dataUrl?: string;
  textContent?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  agentId?: string;
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
  sources?: WebSource[];
  servedBy?: string;
  fallbackNote?: string;
  createdAt: number;
  error?: string;
  isStreaming?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  agentId: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface CompareAnswer {
  agentId: string;
  content: string;
  sources?: WebSource[];
  servedBy?: string;
  fallbackNote?: string;
  status: 'idle' | 'streaming' | 'done' | 'error';
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface CompareRound {
  id: string;
  prompt: string;
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
  agentIds: string[];
  answers: Record<string, CompareAnswer>;
  createdAt: number;
}

export type WorkspaceMode = 'chat' | 'compare' | 'directory' | 'beyblade';

export type NexusCoreMode = 'fast' | 'collaborative';

export type TokenBudgetPreset = 'conciso' | 'equilibrado' | 'profundo';

export interface CollabConfig {
  maxRounds: 1 | 2 | 3;
  adaptiveStop: boolean;
  allowFallback: boolean;
  tokenBudget: TokenBudgetPreset;
  participantIds: string[];
}

export type CollabParticipantState =
  | 'pending'
  | 'querying'
  | 'responded'
  | 'fallback'
  | 'failed'
  | 'skipped';

export interface CollabParticipantStatus {
  agentId: string;
  agentName: string;
  shortRole: string;
  configuredProvider: string;
  configuredModel: string;
  actualProvider?: string;
  actualModel?: string;
  status: CollabParticipantState;
  failureReason?: string;
  fallbackNote?: string;
  durationMs?: number;
}

export interface CollabInitialResponse {
  agentId: string;
  agentName: string;
  shortRole: string;
  actualProvider: string;
  actualModel: string;
  usedFallback: boolean;
  fallbackNote?: string;
  content: string;
  sources?: WebSource[];
  estimatedTokens: number;
  durationMs: number;
  createdAt: number;
}

export interface CollabContradiction {
  topic: string;
  description: string;
  agentsInvolved: string[];
}

export interface CollabCrossAnalysis {
  agreements: string[];
  contradictions: CollabContradiction[];
  omissions: string[];
  keyEvidence: string[];
  shouldDebate: boolean;
  rationale: string;
  createdAt: number;
}

export interface CollabRevisionEntry {
  round: number;
  agentId: string;
  agentName: string;
  actualProvider: string;
  actualModel: string;
  usedFallback: boolean;
  fallbackNote?: string;
  critique: string;
  defense: string;
  newInfo: string;
  stanceChanged: boolean;
  correctionSummary: string;
  revisedResponse: string;
  estimatedTokens: number;
  durationMs: number;
  createdAt: number;
}

export interface CollabDebateRound {
  round: number;
  startedAt: number;
  finishedAt?: number;
  revisions: CollabRevisionEntry[];
  correctionsInRound: number;
  failedAgents: Array<{ agentId: string; agentName: string; reason: string }>;
}

export interface CollabAttribution {
  agentName: string;
  provider: string;
  contribution: string;
}

export interface CollabSynthesis {
  markdown: string;
  facts: string[];
  hypotheses: string[];
  opinions: string[];
  unresolvedDisagreements: string[];
  attributions: CollabAttribution[];
  nonParticipants: Array<{ agentName: string; provider: string; reason: string }>;
  servedBy?: string;
  model?: string;
  generatedAt?: number;
}

export interface CollabMetrics {
  consultedCount: number;
  receivedCount: number;
  fallbackCount: number;
  failedCount: number;
  roundsCompleted: number;
  correctionsCount: number;
  estimatedTokens: number;
  elapsedMs: number;
}

export type CollabPhase =
  | 'idle'
  | 'distributing'
  | 'analyzing'
  | 'debating'
  | 'synthesizing'
  | 'completed'
  | 'stopped'
  | 'error';

export interface CollabTaskAssignment {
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

export interface CollabQualityScore {
  precision: number;
  completitud: number;
  claridad: number;
  verificacion: number;
  utilidad: number;
  total: number;
}

export interface CollabEvaluation {
  bestSingleAgentId: string;
  bestSingleAgentName: string;
  bestSingleScore: CollabQualityScore;
  avgSingleTotal: number;
  collaborativeScore: CollabQualityScore;
  deltaVsBestSingle: number;
  deltaVsAvgSingle: number;
  verdict: 'mejor_colaboracion' | 'empate' | 'mejor_individual';
  rationale: string;
  errorsPreventedCount: number;
  antiEchoChallengesCount: number;
  evaluatedBy: 'gemini-evaluador' | 'heuristica-objetiva';
}

export interface CollabDecisionEntry {
  at: number;
  phase: 'coordinacion' | 'analisis' | 'verificacion' | 'debate' | 'sintesis' | 'evaluacion';
  actor: string;
  decision: string;
  reason: string;
}

export interface CollabSession {
  id: string;
  prompt: string;
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
  config: CollabConfig;
  phase: CollabPhase;
  statusMessage?: string;
  participants: CollabParticipantStatus[];
  taskPlan?: CollabTaskAssignment[];
  initialResponses: CollabInitialResponse[];
  crossAnalysis: CollabCrossAnalysis | null;
  debateRounds: CollabDebateRound[];
  synthesis: CollabSynthesis;
  evaluation?: CollabEvaluation;
  decisions?: CollabDecisionEntry[];
  antiEchoChallenges?: string[];
  metrics: CollabMetrics;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

