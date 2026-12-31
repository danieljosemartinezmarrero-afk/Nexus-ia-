import type {
  AttachmentFile,
  AttachmentImage,
  CollabConfig,
  CollabCrossAnalysis,
  CollabDecisionEntry,
  CollabEvaluation,
  CollabInitialResponse,
  CollabMetrics,
  CollabParticipantStatus,
  CollabPhase,
  CollabRevisionEntry,
  CollabSession,
  CollabSynthesis,
  CollabTaskAssignment,
} from '../shared/types';
import type { CustomAgentPayload } from './streamChat';

export interface CollaborateRequest {
  prompt: string;
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
  config: CollabConfig;
  customAgents?: Array<CustomAgentPayload & { id: string; shortRole: string; providerLabel: string }>;
}

export interface CollaborateEvent {
  type:
    | 'phase'
    | 'participants_init'
    | 'participant_update'
    | 'task_plan'
    | 'initial_response'
    | 'cross_analysis'
    | 'round_start'
    | 'debate_revision'
    | 'round_end'
    | 'synthesis_delta'
    | 'synthesis_meta'
    | 'synthesis_structured'
    | 'evaluation'
    | 'metrics'
    | 'completed'
    | 'error';
  phase?: CollabPhase;
  message?: string;
  participants?: CollabParticipantStatus[];
  participant?: CollabParticipantStatus;
  taskPlan?: CollabTaskAssignment[];
  response?: CollabInitialResponse;
  crossAnalysis?: CollabCrossAnalysis;
  round?: number;
  maxRounds?: number;
  revision?: CollabRevisionEntry;
  correctionsInRound?: number;
  failedAgents?: Array<{ agentId: string; agentName: string; reason: string }>;
  text?: string;
  servedBy?: string;
  model?: string;
  synthesis?: Partial<CollabSynthesis>;
  evaluation?: CollabEvaluation;
  decisions?: CollabDecisionEntry[];
  antiEchoChallenges?: string[];
  metrics?: CollabMetrics;
}

async function consumeSse(
  response: Response,
  onEvent: (event: CollaborateEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!response.ok) {
    try {
      const data = (await response.json()) as { message?: string; error?: string };
      onEvent({
        type: 'error',
        message: data.message || data.error || `Error del servidor (${response.status}).`,
      });
    } catch {
      onEvent({ type: 'error', message: `Error del servidor (${response.status}).` });
    }
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    onEvent({ type: 'error', message: 'El servidor no admite streaming en tiempo real.' });
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        break;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const line = chunk.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        const json = line.slice(5).trim();
        if (!json) continue;
        try {
          onEvent(JSON.parse(json) as CollaborateEvent);
        } catch {
          // Ignore malformed frame
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function runCollaborationStream(
  payload: CollaborateRequest,
  onEvent: (event: CollaborateEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  try {
    const response = await fetch('/api/collaborate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    await consumeSse(response, onEvent, signal);
  } catch (err) {
    if (signal?.aborted) return;
    onEvent({
      type: 'error',
      message:
        err instanceof Error ? err.message : 'No se pudo conectar con el coordinador Nexus Core.',
    });
  }
}

export async function resynthesizeSessionStream(
  session: CollabSession,
  onEvent: (event: CollaborateEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  try {
    const response = await fetch('/api/collaborate/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: session.prompt,
        participants: session.participants,
        initialResponses: session.initialResponses,
        crossAnalysis: session.crossAnalysis,
        debateRounds: session.debateRounds,
        tokenBudget: session.config.tokenBudget,
      }),
      signal,
    });
    await consumeSse(response, onEvent, signal);
  } catch (err) {
    if (signal?.aborted) return;
    onEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'No se pudo regenerar la síntesis.',
    });
  }
}
