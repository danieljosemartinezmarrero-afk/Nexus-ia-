import type {
  AgentProfile,
  CollabConfig,
  CollabSession,
  CompareRound,
  Conversation,
} from '../shared/types';
import { compactAttachmentForStorage } from './attachments';

const KEYS = {
  conversations: 'nexus.conversations.v1',
  compareRounds: 'nexus.compare_rounds.v1',
  theme: 'nexus.theme.v1',
  activeAgentId: 'nexus.active_agent.v1',
  selectedCompareIds: 'nexus.compare_agents.v1',
  customAgents: 'nexus.custom_agents.v1',
  collabSessions: 'nexus.collab_sessions.v1',
  collabConfig: 'nexus.collab_config.v1',
  nexusCoreMode: 'nexus.core_mode.v2',
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadConversations(): Conversation[] {
  const data = safeRead<Conversation[]>(KEYS.conversations, []);
  if (!Array.isArray(data)) return [];
  return data.map((conv) => ({
    ...conv,
    messages: Array.isArray(conv.messages)
      ? conv.messages.map((m) => ({ ...m, isStreaming: false }))
      : [],
  }));
}

export function saveConversations(conversations: Conversation[]): void {
  const sanitized = conversations.slice(0, 40).map((conv) => ({
    ...conv,
    messages: conv.messages.map((m) => ({
      ...m,
      image: m.image && m.image.dataUrl.length > 160_000 ? undefined : m.image,
      attachments: m.attachments?.map(compactAttachmentForStorage),
    })),
  }));
  safeWrite(KEYS.conversations, sanitized);
}

export function loadCompareRounds(): CompareRound[] {
  const data = safeRead<CompareRound[]>(KEYS.compareRounds, []);
  if (!Array.isArray(data)) return [];
  return data.map((round) => {
    const cleanedAnswers = { ...round.answers };
    for (const key of Object.keys(cleanedAnswers)) {
      if (cleanedAnswers[key]?.status === 'streaming') {
        cleanedAnswers[key] = {
          ...cleanedAnswers[key],
          status: cleanedAnswers[key].content ? 'done' : 'idle',
        };
      }
    }
    return { ...round, answers: cleanedAnswers };
  });
}

export function saveCompareRounds(rounds: CompareRound[]): void {
  const sanitized = rounds.slice(0, 20).map((r) => ({
    ...r,
    image: r.image && r.image.dataUrl.length > 160_000 ? undefined : r.image,
    attachments: r.attachments?.map(compactAttachmentForStorage),
  }));
  safeWrite(KEYS.compareRounds, sanitized);
}

export function loadTheme(): 'light' | 'dark' {
  const stored = safeRead<string | null>(KEYS.theme, null);
  if (stored === 'dark' || stored === 'light') return stored;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  safeWrite(KEYS.theme, theme);
}

export function loadActiveAgentId(defaultId: string): string {
  const id = safeRead<string | null>(KEYS.activeAgentId, null);
  return typeof id === 'string' && id.length > 0 ? id : defaultId;
}

export function saveActiveAgentId(id: string): void {
  safeWrite(KEYS.activeAgentId, id);
}

export function loadSelectedCompareIds(fallback: string[]): string[] {
  const ids = safeRead<string[] | null>(KEYS.selectedCompareIds, null);
  return Array.isArray(ids) && ids.length >= 2 ? ids : fallback;
}

export function saveSelectedCompareIds(ids: string[]): void {
  safeWrite(KEYS.selectedCompareIds, ids);
}

export function loadCustomAgents(): AgentProfile[] {
  const data = safeRead<AgentProfile[]>(KEYS.customAgents, []);
  if (!Array.isArray(data)) return [];
  return data.filter(
    (a) => a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.model === 'string'
  );
}

export function saveCustomAgents(agents: AgentProfile[]): void {
  safeWrite(KEYS.customAgents, agents);
}

export function loadCollabSessions(): CollabSession[] {
  const data = safeRead<CollabSession[]>(KEYS.collabSessions, []);
  if (!Array.isArray(data)) return [];
  return data.map((session) => ({
    ...session,
    phase:
      session.phase === 'distributing' ||
      session.phase === 'analyzing' ||
      session.phase === 'debating' ||
      session.phase === 'synthesizing'
        ? session.synthesis?.markdown
          ? 'completed'
          : 'stopped'
        : session.phase,
  }));
}

export function saveCollabSessions(sessions: CollabSession[]): void {
  const sanitized = sessions.slice(0, 15).map((s) => ({
    ...s,
    image: s.image && s.image.dataUrl.length > 160_000 ? undefined : s.image,
    attachments: s.attachments?.map(compactAttachmentForStorage),
  }));
  safeWrite(KEYS.collabSessions, sanitized);
}

export function loadCollabConfig(fallback: CollabConfig): CollabConfig {
  const saved = safeRead<Partial<CollabConfig> | null>(KEYS.collabConfig, null);
  if (!saved || typeof saved !== 'object') return fallback;
  const maxRounds =
    saved.maxRounds === 1 || saved.maxRounds === 2 || saved.maxRounds === 3
      ? saved.maxRounds
      : fallback.maxRounds;
  const tokenBudget =
    saved.tokenBudget === 'conciso' ||
    saved.tokenBudget === 'equilibrado' ||
    saved.tokenBudget === 'profundo'
      ? saved.tokenBudget
      : fallback.tokenBudget;
  return {
    maxRounds,
    adaptiveStop: typeof saved.adaptiveStop === 'boolean' ? saved.adaptiveStop : fallback.adaptiveStop,
    allowFallback:
      typeof saved.allowFallback === 'boolean' ? saved.allowFallback : fallback.allowFallback,
    tokenBudget,
    participantIds:
      Array.isArray(saved.participantIds) && saved.participantIds.length >= 2
        ? saved.participantIds
        : fallback.participantIds,
  };
}

export function saveCollabConfig(config: CollabConfig): void {
  safeWrite(KEYS.collabConfig, config);
}

export function loadNexusCoreMode(): 'fast' | 'collaborative' {
  const m = safeRead<string | null>(KEYS.nexusCoreMode, null);
  return m === 'fast' || m === 'collaborative' ? m : 'collaborative';
}

export function saveNexusCoreMode(mode: 'fast' | 'collaborative'): void {
  safeWrite(KEYS.nexusCoreMode, mode);
}
