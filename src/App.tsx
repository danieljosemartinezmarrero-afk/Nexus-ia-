import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Cloud, Database, Menu, Moon, Plus, RefreshCw, Sun, Trash2 } from 'lucide-react';
import { PUBLIC_AGENTS } from './shared/agents';
import type {
  AgentProfile,
  AttachmentFile,
  AttachmentImage,
  ChatMessage,
  CollabConfig,
  CollabSession,
  CollabSynthesis,
  CompareAnswer,
  CompareRound,
  Conversation,
  NexusCoreMode,
  WebSource,
  WorkspaceMode,
} from './shared/types';
import {
  loadActiveAgentId,
  loadCollabConfig,
  loadCollabSessions,
  loadCompareRounds,
  loadConversations,
  loadCustomAgents,
  loadNexusCoreMode,
  loadSelectedCompareIds,
  loadTheme,
  saveActiveAgentId,
  saveCollabConfig,
  saveCollabSessions,
  saveCompareRounds,
  saveConversations,
  saveCustomAgents,
  saveNexusCoreMode,
  saveSelectedCompareIds,
  saveTheme,
} from './lib/storage';
import { streamAgentChat, type CustomAgentPayload } from './lib/streamChat';
import {
  resynthesizeSessionStream,
  runCollaborationStream,
  type CollaborateEvent,
} from './lib/collaborate';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { CompareView } from './components/CompareView';
import { DirectoryView } from './components/DirectoryView';
import { AddAgentModal } from './components/AddAgentModal';
import { AgentMark } from './components/AgentMark';
import { NexusCollabView } from './components/NexusCollabView';
import { MemoryModal } from './components/MemoryModal';
import { NexusMonitorModal } from './components/NexusMonitorModal';
import { DataCenterModal } from './components/DataCenterModal';
import { AppInstallModal } from './components/AppInstallModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { BeybladeXView } from './components/BeybladeXView';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { SyncHubModal } from './components/SyncHubModal';
import { useFirebaseAuth } from './components/FirebaseProvider';
import { useAppAutoUpdate } from './hooks/useAppAutoUpdate';
import {
  applySyncBundleToLocal,
  pullAllFromCloud,
  readIncomingSyncFromUrl,
  type SyncApplyCallbacks,
} from './lib/sync';
import { clearBeyStore } from './lib/beyblade';
import { buildMemoryContextForAgent, recordDistributedMemory } from './lib/memory';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function deriveTitle(
  prompt: string,
  image?: AttachmentImage,
  attachments?: AttachmentFile[]
): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (clean.length > 0) {
    return clean.length > 44 ? `${clean.slice(0, 44)}...` : clean;
  }
  if (attachments && attachments.length > 0) {
    const first = attachments[0];
    const prefix =
      first.kind === 'video'
        ? 'Video'
        : first.kind === 'audio'
          ? 'Audio'
          : first.kind === 'image'
            ? 'Imagen'
            : 'Archivo';
    return attachments.length > 1
      ? `${prefix}: ${first.name.slice(0, 24)} (+${attachments.length - 1})`
      : `${prefix}: ${first.name.slice(0, 32)}`;
  }
  if (image) return `Imagen: ${image.name.slice(0, 32)}`;
  return 'Nueva conversación';
}

function buildCustomPayload(agent?: AgentProfile): CustomAgentPayload | undefined {
  if (!agent?.isCustom) return undefined;
  return {
    name: agent.name,
    model: agent.model,
    providerId: agent.providerId,
    thinkingLevel: agent.thinkingLevel,
    systemInstruction:
      agent.systemInstruction ||
      `Eres ${agent.name}, una inteligencia artificial útil dentro de Nexus. Responde en español.`,
    supportsUrlContext: agent.supportsUrlContext,
  };
}

function emptySynthesis(): CollabSynthesis {
  return {
    markdown: '',
    facts: [],
    hypotheses: [],
    opinions: [],
    unresolvedDisagreements: [],
    attributions: [],
    nonParticipants: [],
  };
}

function applyCollabEventToSession(session: CollabSession, event: CollaborateEvent): CollabSession {
  const now = Date.now();
  switch (event.type) {
    case 'phase':
      return {
        ...session,
        phase: event.phase ?? session.phase,
        statusMessage: event.message ?? session.statusMessage,
        updatedAt: now,
      };
    case 'participants_init':
      return {
        ...session,
        participants: event.participants ?? session.participants,
        metrics: {
          ...session.metrics,
          consultedCount: event.participants?.length ?? session.metrics.consultedCount,
        },
        updatedAt: now,
      };
    case 'participant_update': {
      if (!event.participant) return session;
      const exists = session.participants.some((p) => p.agentId === event.participant!.agentId);
      const participants = exists
        ? session.participants.map((p) =>
            p.agentId === event.participant!.agentId ? event.participant! : p
          )
        : [...session.participants, event.participant!];
      return {
        ...session,
        participants,
        updatedAt: now,
      };
    }
    case 'task_plan':
      return {
        ...session,
        taskPlan: event.taskPlan ?? session.taskPlan,
        updatedAt: now,
      };
    case 'initial_response': {
      if (!event.response) return session;
      const already = session.initialResponses.some(
        (r) => r.agentId === event.response!.agentId
      );
      const initialResponses = already
        ? session.initialResponses
        : [...session.initialResponses, event.response];
      return {
        ...session,
        initialResponses,
        metrics: {
          ...session.metrics,
          receivedCount: initialResponses.length,
        },
        updatedAt: now,
      };
    }
    case 'cross_analysis':
      return {
        ...session,
        crossAnalysis: event.crossAnalysis ?? session.crossAnalysis,
        updatedAt: now,
      };
    case 'round_start': {
      const roundNum = event.round;
      if (!roundNum) return session;
      const exists = session.debateRounds.some((r) => r.round === roundNum);
      if (exists) return session;
      return {
        ...session,
        phase: 'debating',
        debateRounds: [
          ...session.debateRounds,
          {
            round: roundNum,
            startedAt: now,
            revisions: [],
            correctionsInRound: 0,
            failedAgents: [],
          },
        ],
        updatedAt: now,
      };
    }
    case 'debate_revision': {
      if (!event.revision) return session;
      const roundNum = event.revision.round;
      const hasRound = session.debateRounds.some((r) => r.round === roundNum);
      const debateRounds = hasRound
        ? session.debateRounds.map((r) => {
            if (r.round !== roundNum) return r;
            const revExists = r.revisions.some((rev) => rev.agentId === event.revision!.agentId);
            const revisions = revExists ? r.revisions : [...r.revisions, event.revision!];
            return {
              ...r,
              revisions,
              correctionsInRound: revisions.filter((rev) => rev.stanceChanged).length,
            };
          })
        : [
            ...session.debateRounds,
            {
              round: roundNum,
              startedAt: now,
              revisions: [event.revision],
              correctionsInRound: event.revision.stanceChanged ? 1 : 0,
              failedAgents: [],
            },
          ];
      const totalCorrections = debateRounds.reduce(
        (sum, r) => sum + r.revisions.filter((rev) => rev.stanceChanged).length,
        0
      );
      return {
        ...session,
        debateRounds,
        metrics: {
          ...session.metrics,
          correctionsCount: totalCorrections,
        },
        updatedAt: now,
      };
    }
    case 'round_end': {
      const roundNum = event.round;
      if (!roundNum) return session;
      const debateRounds = session.debateRounds.map((r) =>
        r.round === roundNum
          ? {
              ...r,
              finishedAt: now,
              correctionsInRound: event.correctionsInRound ?? r.correctionsInRound,
              failedAgents: event.failedAgents ?? r.failedAgents,
            }
          : r
      );
      return {
        ...session,
        debateRounds,
        metrics: {
          ...session.metrics,
          roundsCompleted: Math.max(session.metrics.roundsCompleted, roundNum),
        },
        updatedAt: now,
      };
    }
    case 'synthesis_meta':
      return {
        ...session,
        synthesis: {
          ...session.synthesis,
          servedBy: event.servedBy ?? session.synthesis.servedBy,
          model: event.model ?? session.synthesis.model,
        },
        updatedAt: now,
      };
    case 'synthesis_structured':
      return {
        ...session,
        synthesis: {
          ...session.synthesis,
          ...(event.synthesis ?? {}),
          markdown: session.synthesis.markdown,
        },
        updatedAt: now,
      };
    case 'synthesis_delta':
      return {
        ...session,
        phase: 'synthesizing',
        synthesis: {
          ...session.synthesis,
          markdown: session.synthesis.markdown + (event.text ?? ''),
          generatedAt: now,
        },
        updatedAt: now,
      };
    case 'evaluation':
      return {
        ...session,
        evaluation: event.evaluation ?? session.evaluation,
        decisions: event.decisions ?? session.decisions,
        antiEchoChallenges: event.antiEchoChallenges ?? session.antiEchoChallenges,
        taskPlan: event.taskPlan ?? session.taskPlan,
        updatedAt: now,
      };
    case 'metrics':
      return {
        ...session,
        metrics: event.metrics ?? session.metrics,
        updatedAt: now,
      };
    case 'completed':
      return {
        ...session,
        phase: 'completed',
        statusMessage: event.message ?? 'Síntesis finalizada.',
        synthesis: {
          ...session.synthesis,
          generatedAt: session.synthesis.generatedAt ?? now,
        },
        updatedAt: now,
      };
    case 'error':
      return {
        ...session,
        phase: 'error',
        error: event.message ?? 'Ocurrió un error en el coordinador.',
        statusMessage: event.message,
        updatedAt: now,
      };
    default:
      return session;
  }
}

export default function App() {
  const [customAgents, setCustomAgents] = useState<AgentProfile[]>(() => loadCustomAgents());
  const agents: AgentProfile[] = useMemo(
    () => [...PUBLIC_AGENTS, ...customAgents],
    [customAgents]
  );
  const specialists: AgentProfile[] = useMemo(
    () => agents.filter((a) => a.id !== 'nexus-core'),
    [agents]
  );
  const defaultAgentId = PUBLIC_AGENTS[0].id;

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [mode, setMode] = useState<WorkspaceMode>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addAgentOpen, setAddAgentOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [dataCenterOpen, setDataCenterOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [beyResetKey, setBeyResetKey] = useState(0);
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const didInitialPullRef = useRef<string | null>(null);

  const { user, profile, isSignedIn, isVerified } = useFirebaseAuth();
  const { updateAvailable, applyUpdate, dismissUpdate } = useAppAutoUpdate();

  const [activeAgentId, setActiveAgentId] = useState<string>(() => {
    const saved = loadActiveAgentId(defaultAgentId);
    return [...PUBLIC_AGENTS, ...loadCustomAgents()].some((a) => a.id === saved)
      ? saved
      : defaultAgentId;
  });

  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isChatStreaming, setIsChatStreaming] = useState(false);

  const [compareAgentIds, setCompareAgentIds] = useState<string[]>(() => {
    const fallback = PUBLIC_AGENTS.slice(0, 4).map((a) => a.id);
    const saved = loadSelectedCompareIds(fallback);
    const allIds = new Set([...PUBLIC_AGENTS, ...loadCustomAgents()].map((a) => a.id));
    const valid = saved.filter((id) => allIds.has(id));
    return valid.length >= 2 ? valid : fallback;
  });
  const [compareRounds, setCompareRounds] = useState<CompareRound[]>(() => loadCompareRounds());
  const [isCompareStreaming, setIsCompareStreaming] = useState(false);

  const [nexusCoreMode, setNexusCoreMode] = useState<NexusCoreMode>(() => loadNexusCoreMode());
  const [collabConfig, setCollabConfig] = useState<CollabConfig>(() => {
    const allSpecialistIds = [...PUBLIC_AGENTS, ...loadCustomAgents()]
      .filter((a) => a.id !== 'nexus-core')
      .map((a) => a.id);
    const defaultConfig: CollabConfig = {
      maxRounds: 1,
      adaptiveStop: true,
      allowFallback: true,
      tokenBudget: 'equilibrado',
      participantIds: allSpecialistIds,
    };
    const loaded = loadCollabConfig(defaultConfig);
    const allowedSet = new Set(allSpecialistIds);
    const validIds = loaded.participantIds.filter((id) => allowedSet.has(id));
    return {
      ...loaded,
      participantIds: validIds.length >= 2 ? validIds : allSpecialistIds,
    };
  });
  const [collabSessions, setCollabSessions] = useState<CollabSession[]>(() => loadCollabSessions());
  const [activeCollabSessionId, setActiveCollabSessionId] = useState<string | null>(null);
  const [isCollabRunning, setIsCollabRunning] = useState(false);

  const [serverReady, setServerReady] = useState(true);

  const chatAbortRef = useRef<AbortController | null>(null);
  const compareAbortRefs = useRef<AbortController[]>([]);
  const collabAbortRef = useRef<AbortController | null>(null);

  const activeAgent = useMemo(
    () => agents.find((a) => a.id === activeAgentId) ?? agents[0],
    [agents, activeAgentId]
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const activeCollabSession = useMemo(
    () => collabSessions.find((s) => s.id === activeCollabSessionId) ?? null,
    [collabSessions, activeCollabSessionId]
  );

  const isCollabView =
    mode === 'chat' && activeAgent.id === 'nexus-core' && nexusCoreMode === 'collaborative';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveCustomAgents(customAgents);
  }, [customAgents]);

  useEffect(() => {
    saveActiveAgentId(activeAgentId);
  }, [activeAgentId]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveCompareRounds(compareRounds);
  }, [compareRounds]);

  useEffect(() => {
    saveSelectedCompareIds(compareAgentIds);
  }, [compareAgentIds]);

  useEffect(() => {
    saveNexusCoreMode(nexusCoreMode);
  }, [nexusCoreMode]);

  useEffect(() => {
    saveCollabConfig(collabConfig);
  }, [collabConfig]);

  useEffect(() => {
    saveCollabSessions(collabSessions);
  }, [collabSessions]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ready?: boolean } | null) => {
        if (mounted && data && typeof data.ready === 'boolean') {
          setServerReady(data.ready);
        }
      })
      .catch(() => {
        // Ignore transient health check failure
      });
    return () => {
      mounted = false;
    };
  }, []);

  const syncApplyCallbacks = useMemo<SyncApplyCallbacks>(
    () => ({
      onApplyTheme: (nextTheme) => setTheme(nextTheme),
      onApplyActiveAgentId: (nextAgentId) => setActiveAgentId(nextAgentId),
      onApplyNexusCoreMode: (nextMode) => setNexusCoreMode(nextMode),
      onApplyCompareIds: (ids) => setCompareAgentIds(ids),
      onApplyCustomAgents: (nextAgents) => setCustomAgents(nextAgents),
      onBeyUpdated: () => setBeyResetKey((k) => k + 1),
    }),
    []
  );

  // Auto-detect 1-click incoming sync payload from another app
  useEffect(() => {
    const incoming = readIncomingSyncFromUrl();
    if (!incoming) return;
    const res = applySyncBundleToLocal(incoming, syncApplyCallbacks);
    setSyncToast(res.summary);
    const t = window.setTimeout(() => setSyncToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [syncApplyCallbacks]);

  // One-time cloud pull when a verified user signs in
  useEffect(() => {
    if (!user || !isVerified) return;
    if (didInitialPullRef.current === user.uid) return;
    didInitialPullRef.current = user.uid;
    void pullAllFromCloud(user.uid, syncApplyCallbacks).catch(() => undefined);
  }, [user, isVerified, syncApplyCallbacks]);

  const stopChatStream = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setIsChatStreaming(false);
    setConversations((prev) =>
      prev.map((c) => ({
        ...c,
        messages: c.messages.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
      }))
    );
  };

  const stopCompareStreams = () => {
    for (const ctrl of compareAbortRefs.current) {
      ctrl.abort();
    }
    compareAbortRefs.current = [];
    setIsCompareStreaming(false);
    setCompareRounds((prev) =>
      prev.map((r) => {
        const nextAnswers: Record<string, CompareAnswer> = { ...r.answers };
        for (const id of Object.keys(nextAnswers)) {
          if (nextAnswers[id].status === 'streaming') {
            nextAnswers[id] = {
              ...nextAnswers[id],
              status: nextAnswers[id].content ? 'done' : 'idle',
              finishedAt: Date.now(),
            };
          }
        }
        return { ...r, answers: nextAnswers };
      })
    );
  };

  const handleAddAgent = (newAgent: AgentProfile) => {
    if (isChatStreaming) stopChatStream();
    setCustomAgents((prev) => [...prev, newAgent]);
    setCollabConfig((prev) =>
      prev.participantIds.includes(newAgent.id)
        ? prev
        : { ...prev, participantIds: [...prev.participantIds, newAgent.id] }
    );
    setActiveAgentId(newAgent.id);
    setActiveConversationId(null);
    setMode('chat');
  };

  const handleDeleteCustomAgent = (agentId: string) => {
    if (isChatStreaming && activeAgentId === agentId) stopChatStream();
    setCustomAgents((prev) => prev.filter((a) => a.id !== agentId));
    setCompareAgentIds((prev) => {
      const next = prev.filter((id) => id !== agentId);
      return next.length >= 2 ? next : PUBLIC_AGENTS.slice(0, 4).map((a) => a.id);
    });
    setCollabConfig((prev) => {
      const next = prev.participantIds.filter((id) => id !== agentId);
      return {
        ...prev,
        participantIds:
          next.length >= 2
            ? next
            : PUBLIC_AGENTS.filter((a) => a.id !== 'nexus-core').map((a) => a.id),
      };
    });
    if (activeAgentId === agentId) {
      setActiveAgentId(defaultAgentId);
      setActiveConversationId(null);
    }
  };

  const handleSelectAgent = (agentId: string) => {
    if (isChatStreaming) stopChatStream();
    setActiveAgentId(agentId);
    setMode('chat');
    if (activeConversation && activeConversation.agentId !== agentId) {
      setActiveConversationId(null);
    }
  };

  const handleNewChat = () => {
    if (isChatStreaming) stopChatStream();
    if (isCollabView) {
      setActiveCollabSessionId(null);
    } else {
      setActiveConversationId(null);
    }
    setMode('chat');
  };

  const handleSelectConversation = (conversationId: string) => {
    if (isChatStreaming) stopChatStream();
    const conv = conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    setActiveConversationId(conv.id);
    setActiveAgentId(conv.agentId);
    setMode('chat');
  };

  const handleDeleteConversation = (conversationId: string) => {
    if (conversationId === activeConversationId && isChatStreaming) {
      stopChatStream();
    }
    setConversations((prev) => prev.filter((c) => c.id !== conversationId));
    if (activeConversationId === conversationId) {
      setActiveConversationId(null);
    }
  };

  const runAssistantTurn = async (
    conversationId: string,
    agentId: string,
    historyForApi: ChatMessage[]
  ) => {
    const targetAgent = agents.find((a) => a.id === agentId);
    const assistantMsgId = createId('msg');
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      agentId,
      createdAt: Date.now(),
      isStreaming: true,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: [...c.messages, assistantPlaceholder],
              updatedAt: Date.now(),
            }
          : c
      )
    );

    const controller = new AbortController();
    chatAbortRef.current = controller;
    setIsChatStreaming(true);

    let fullReplyText = '';
    const lastUserMsg = [...historyForApi].reverse().find((m) => m.role === 'user');
    const memoryContext = lastUserMsg
      ? buildMemoryContextForAgent(agentId, lastUserMsg.content)
      : '';
    const apiMessages = historyForApi.map((m, idx) => {
      const isLastUser = idx === historyForApi.length - 1 && m.role === 'user';
      return {
        role: m.role,
        content:
          isLastUser && memoryContext
            ? `${m.content}\n\n${memoryContext}`
            : m.content,
        image: m.image,
        attachments: m.attachments,
      };
    });

    await streamAgentChat(
      agentId,
      apiMessages,
      {
        onDelta: (text) => {
          fullReplyText += text;
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, content: m.content + text } : m
                    ),
                  }
                : c
            )
          );
        },
        onMeta: (meta) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? { ...m, servedBy: meta.servedBy, fallbackNote: meta.fallbackNote }
                        : m
                    ),
                  }
                : c
            )
          );
        },
        onSources: (sources: WebSource[]) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, sources } : m
                    ),
                  }
                : c
            )
          );
        },
        onStatus: (statusMsg) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, fallbackNote: statusMsg } : m
                    ),
                  }
                : c
            )
          );
        },
        onError: (message) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? { ...m, error: message, fallbackNote: undefined, isStreaming: false }
                        : m
                    ),
                  }
                : c
            )
          );
        },
        onDone: () => {
          if (fullReplyText.trim()) {
            recordDistributedMemory({
              text: `${lastUserMsg?.content || ''}\n\n${fullReplyText}`.trim(),
              agents,
              primaryAgentId: agentId,
              origin: targetAgent?.name || agentId,
            });
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            isStreaming: false,
                            fallbackNote:
                              m.fallbackNote &&
                              /^(Analizando|Procesando|Consultando|Extrayendo|Integrando)/i.test(
                                m.fallbackNote
                              )
                                ? undefined
                                : m.fallbackNote,
                          }
                        : m
                    ),
                  }
                : c
            )
          );
        },
      },
      controller.signal,
      buildCustomPayload(targetAgent)
    );

    if (chatAbortRef.current === controller) {
      chatAbortRef.current = null;
      setIsChatStreaming(false);
    }
  };

  const handleSendMessage = async (
    text: string,
    image?: AttachmentImage,
    attachments?: AttachmentFile[]
  ) => {
    const userMessage: ChatMessage = {
      id: createId('msg'),
      role: 'user',
      content: text,
      image: attachments && attachments.length > 0 ? undefined : image,
      attachments,
      createdAt: Date.now(),
    };

    let targetConversationId = activeConversationId;
    let historyForApi: ChatMessage[] = [];

    if (targetConversationId && activeConversation && activeConversation.agentId === activeAgent.id) {
      historyForApi = [...activeConversation.messages.filter((m) => !m.error), userMessage];
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConversationId
            ? {
                ...c,
                messages: [...c.messages, userMessage],
                updatedAt: Date.now(),
              }
            : c
        )
      );
    } else {
      targetConversationId = createId('conv');
      const newConversation: Conversation = {
        id: targetConversationId,
        title: deriveTitle(text, image, attachments),
        agentId: activeAgent.id,
        messages: [userMessage],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      historyForApi = [userMessage];
      setConversations((prev) => [newConversation, ...prev]);
      setActiveConversationId(targetConversationId);
    }

    await runAssistantTurn(targetConversationId, activeAgent.id, historyForApi);
  };

  const handleRetryLast = async () => {
    if (!activeConversation || isChatStreaming) return;
    const msgs = activeConversation.messages;
    if (msgs.length === 0) return;

    const lastIdx = msgs.length - 1;
    const trimmed =
      msgs[lastIdx].role === 'assistant' ? msgs.slice(0, lastIdx) : msgs;
    const validHistory = trimmed.filter((m) => !m.error);
    if (validHistory.length === 0) return;

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, messages: trimmed, updatedAt: Date.now() }
          : c
      )
    );

    await runAssistantTurn(activeConversation.id, activeConversation.agentId, validHistory);
  };

  const handleToggleCompareAgent = (agentId: string) => {
    setCompareAgentIds((prev) => {
      if (prev.includes(agentId)) {
        if (prev.length <= 2) return prev;
        return prev.filter((id) => id !== agentId);
      }
      return [...prev, agentId];
    });
  };

  const handleSendCompare = async (
    prompt: string,
    image?: AttachmentImage,
    attachments?: AttachmentFile[]
  ) => {
    if (compareAgentIds.length === 0 || isCompareStreaming) return;

    const roundId = createId('cmp');
    const startedAt = Date.now();
    const initialAnswers: Record<string, CompareAnswer> = {};
    for (const id of compareAgentIds) {
      initialAnswers[id] = {
        agentId: id,
        content: '',
        status: 'streaming',
        startedAt,
      };
    }

    const newRound: CompareRound = {
      id: roundId,
      prompt,
      image: attachments && attachments.length > 0 ? undefined : image,
      attachments,
      agentIds: [...compareAgentIds],
      answers: initialAnswers,
      createdAt: startedAt,
    };

    setCompareRounds((prev) => [newRound, ...prev]);
    setIsCompareStreaming(true);
    compareAbortRefs.current = [];

    const tasks = compareAgentIds.map(async (agentId) => {
      const targetAgent = agents.find((a) => a.id === agentId);
      const controller = new AbortController();
      compareAbortRefs.current.push(controller);
      let compareReplyText = '';

      await streamAgentChat(
        agentId,
        [
          {
            role: 'user',
            content: prompt,
            image: attachments && attachments.length > 0 ? undefined : image,
            attachments,
          },
        ],
        {
          onDelta: (text) => {
            compareReplyText += text;
            setCompareRounds((prev) =>
              prev.map((r) =>
                r.id === roundId
                  ? {
                      ...r,
                      answers: {
                        ...r.answers,
                        [agentId]: {
                          ...r.answers[agentId],
                          content: (r.answers[agentId]?.content ?? '') + text,
                        },
                      },
                    }
                  : r
              )
            );
          },
          onMeta: (meta) => {
            setCompareRounds((prev) =>
              prev.map((r) =>
                r.id === roundId
                  ? {
                      ...r,
                      answers: {
                        ...r.answers,
                        [agentId]: {
                          ...r.answers[agentId],
                          servedBy: meta.servedBy,
                          fallbackNote: meta.fallbackNote,
                        },
                      },
                    }
                  : r
              )
            );
          },
          onSources: (sources) => {
            setCompareRounds((prev) =>
              prev.map((r) =>
                r.id === roundId
                  ? {
                      ...r,
                      answers: {
                        ...r.answers,
                        [agentId]: { ...r.answers[agentId], sources },
                      },
                    }
                  : r
              )
            );
          },
          onError: (message) => {
            setCompareRounds((prev) =>
              prev.map((r) =>
                r.id === roundId
                  ? {
                      ...r,
                      answers: {
                        ...r.answers,
                        [agentId]: {
                          ...r.answers[agentId],
                          status: 'error',
                          error: message,
                          finishedAt: Date.now(),
                        },
                      },
                    }
                  : r
              )
            );
          },
          onDone: () => {
            if (compareReplyText.trim()) {
              recordDistributedMemory({
                text: `${prompt}\n\n${compareReplyText}`.trim(),
                agents,
                primaryAgentId: agentId,
                origin: `${targetAgent?.name || agentId} · Comparar`,
              });
              void fetch('/api/datacenter/records', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  content: compareReplyText,
                  kind: 'compare',
                  agentId,
                  agentName: targetAgent?.name || agentId,
                  providerLabel: targetAgent?.providerLabel || 'Comparativa',
                  model: targetAgent?.model || 'desconocido',
                  promptContext: prompt,
                }),
              }).catch(() => undefined);
            }
            setCompareRounds((prev) =>
              prev.map((r) =>
                r.id === roundId
                  ? {
                      ...r,
                      answers: {
                        ...r.answers,
                        [agentId]: {
                          ...r.answers[agentId],
                          status: r.answers[agentId]?.status === 'error' ? 'error' : 'done',
                          finishedAt: Date.now(),
                        },
                      },
                    }
                  : r
              )
            );
          },
        },
        controller.signal,
        buildCustomPayload(targetAgent),
        { analyzeWithAll: false }
      );
    });

    await Promise.allSettled(tasks);
    compareAbortRefs.current = [];
    setIsCompareStreaming(false);
  };

  const handleContinueInChat = (agentId: string, prompt: string, answer: string) => {
    const newId = createId('conv');
    const now = Date.now();
    const conv: Conversation = {
      id: newId,
      title: deriveTitle(prompt),
      agentId,
      messages: [
        { id: createId('msg'), role: 'user', content: prompt, createdAt: now },
        { id: createId('msg'), role: 'assistant', content: answer, agentId, createdAt: now + 1 },
      ],
      createdAt: now,
      updatedAt: now + 1,
    };
    setConversations((prev) => [conv, ...prev]);
    setActiveAgentId(agentId);
    setActiveConversationId(newId);
    if (agentId === 'nexus-core') setNexusCoreMode('fast');
    setMode('chat');
  };

  const stopCollabStream = () => {
    collabAbortRef.current?.abort();
    collabAbortRef.current = null;
    setIsCollabRunning(false);
    setCollabSessions((prev) =>
      prev.map((s) => {
        if (s.id !== activeCollabSessionId) return s;
        if (
          s.phase === 'distributing' ||
          s.phase === 'analyzing' ||
          s.phase === 'debating' ||
          s.phase === 'synthesizing'
        ) {
          return {
            ...s,
            phase: 'stopped',
            statusMessage: 'Proceso detenido por el usuario. Los datos recopilados se conservan.',
            updatedAt: Date.now(),
          };
        }
        return s;
      })
    );
  };

  const handleStartCollab = async (
    prompt: string,
    image?: AttachmentImage,
    attachments?: AttachmentFile[]
  ) => {
    if (isCollabRunning) stopCollabStream();

    const validParticipantIds = collabConfig.participantIds.filter((id) =>
      specialists.some((s) => s.id === id)
    );
    const effectiveConfig: CollabConfig = {
      ...collabConfig,
      participantIds:
        validParticipantIds.length >= 2
          ? validParticipantIds
          : specialists.map((s) => s.id),
    };

    const sessionId = createId('col');
    const now = Date.now();
    const newSession: CollabSession = {
      id: sessionId,
      prompt,
      image: attachments && attachments.length > 0 ? undefined : image,
      attachments,
      config: effectiveConfig,
      phase: 'distributing',
      statusMessage: 'Preparando consulta para las inteligencias participantes…',
      participants: [],
      initialResponses: [],
      crossAnalysis: null,
      debateRounds: [],
      synthesis: emptySynthesis(),
      metrics: {
        consultedCount: effectiveConfig.participantIds.length,
        receivedCount: 0,
        fallbackCount: 0,
        failedCount: 0,
        roundsCompleted: 0,
        correctionsCount: 0,
        estimatedTokens: 0,
        elapsedMs: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    setCollabSessions((prev) => [newSession, ...prev]);
    setActiveCollabSessionId(sessionId);
    setIsCollabRunning(true);

    const controller = new AbortController();
    collabAbortRef.current = controller;

    const customPayload = customAgents
      .filter((a) => effectiveConfig.participantIds.includes(a.id))
      .map((a) => ({
        id: a.id,
        name: a.name,
        shortRole: a.shortRole,
        model: a.model,
        providerId: a.providerId,
        providerLabel: a.providerLabel,
        thinkingLevel: a.thinkingLevel,
        systemInstruction:
          a.systemInstruction ||
          `Eres ${a.name}, una inteligencia artificial especializada en ${a.shortRole} dentro de Nexus. Responde en español.`,
        supportsUrlContext: a.supportsUrlContext,
      }));

    let fullCollabSynthesis = '';
    await runCollaborationStream(
      {
        prompt,
        image: attachments && attachments.length > 0 ? undefined : image,
        attachments,
        config: effectiveConfig,
        customAgents: customPayload.length > 0 ? customPayload : undefined,
      },
      (event) => {
        if (event.type === 'synthesis_delta' && event.text) {
          fullCollabSynthesis += event.text;
        }
        if (event.type === 'completed' && fullCollabSynthesis.trim()) {
          recordDistributedMemory({
            text: `${prompt}\n\n${fullCollabSynthesis}`.trim(),
            agents,
            primaryAgentId: 'nexus-core',
            origin: 'Nexus Core',
          });
        }
        setCollabSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? applyCollabEventToSession(s, event) : s))
        );
      },
      controller.signal
    );

    if (collabAbortRef.current === controller) {
      collabAbortRef.current = null;
      setIsCollabRunning(false);
    }
  };

  const handleResynthesizeCollab = async (session: CollabSession) => {
    if (isCollabRunning || session.initialResponses.length === 0) return;

    setActiveCollabSessionId(session.id);
    setIsCollabRunning(true);
    setCollabSessions((prev) =>
      prev.map((s) =>
        s.id === session.id
          ? {
              ...s,
              phase: 'synthesizing',
              statusMessage: 'Regenerando síntesis a partir del registro original conservado…',
              error: undefined,
              synthesis: emptySynthesis(),
              updatedAt: Date.now(),
            }
          : s
      )
    );

    const controller = new AbortController();
    collabAbortRef.current = controller;

    await resynthesizeSessionStream(
      session,
      (event) => {
        setCollabSessions((prev) =>
          prev.map((s) => (s.id === session.id ? applyCollabEventToSession(s, event) : s))
        );
      },
      controller.signal
    );

    if (collabAbortRef.current === controller) {
      collabAbortRef.current = null;
      setIsCollabRunning(false);
    }
  };

  const handleDeleteCollabSession = (sessionId: string) => {
    if (sessionId === activeCollabSessionId && isCollabRunning) {
      stopCollabStream();
    }
    setCollabSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeCollabSessionId === sessionId) {
      setActiveCollabSessionId(null);
    }
  };

  const headerTitle =
    mode === 'chat'
      ? activeAgent.name
      : mode === 'compare'
        ? 'Comparar inteligencias'
        : mode === 'beyblade'
          ? 'Beyblade X'
          : `Directorio (${agents.length})`;

  const headerSub =
    mode === 'chat'
      ? activeAgent.id === 'nexus-core' && nexusCoreMode === 'collaborative'
        ? 'Coordinación multiagente'
        : activeAgent.shortRole
      : mode === 'compare'
        ? `${compareAgentIds.length} activas en paralelo`
        : mode === 'beyblade'
          ? 'Entrenamiento, Battle Pass y piezas'
          : 'Todas preconfiguradas';

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#F7F7F5] text-[#141413] dark:bg-[#0E0F12] dark:text-[#F2F3F5]">
      <Sidebar
        agents={agents}
        activeAgentId={activeAgent.id}
        mode={mode}
        conversations={conversations}
        activeConversationId={activeConversationId}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSelectMode={(nextMode) => setMode(nextMode)}
        onSelectAgent={handleSelectAgent}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenAddAgent={() => setAddAgentOpen(true)}
        onDeleteCustomAgent={handleDeleteCustomAgent}
        onOpenDataCenter={() => setDataCenterOpen(true)}
        onOpenInstallApp={() => setInstallOpen(true)}
        onOpenSync={() => setSyncOpen(true)}
        syncUserLabel={isSignedIn ? (profile?.displayName?.split(' ')[0] || 'Conectada') : null}
        onOpenPrivacy={() => setPrivacyOpen(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Clean workspace top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E5E5E0] bg-[#FFFFFF]/90 px-4 backdrop-blur-sm sm:px-6 dark:border-[#262930] dark:bg-[#16181D]/90">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E5E0] text-[#141413] hover:bg-[#EFEFEB] lg:hidden dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Menu className="h-4 w-4" />
            </button>

            {mode === 'chat' && <AgentMark agent={activeAgent} size="xs" />}

            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-[15px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]">
                {headerTitle}
              </span>
              <span className="hidden truncate text-xs text-[#6B6B65] sm:inline dark:text-[#888E9B]">
                · {headerSub}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {mode === 'chat' && activeAgent.id === 'nexus-core' && (
              <div
                role="tablist"
                aria-label="Modo de Nexus Core"
                className="inline-flex h-9 shrink-0 items-center rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-0.5 dark:border-[#262930] dark:bg-[#0E0F12]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={nexusCoreMode === 'fast'}
                  onClick={() => setNexusCoreMode('fast')}
                  className={`inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                    nexusCoreMode === 'fast'
                      ? 'bg-white text-[#141413] border border-[#E5E5E0] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                      : 'border border-transparent text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                  }`}
                >
                  Rápido
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={nexusCoreMode === 'collaborative'}
                  onClick={() => setNexusCoreMode('collaborative')}
                  className={`inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                    nexusCoreMode === 'collaborative'
                      ? 'bg-white text-[#1E40AF] border border-[#E5E5E0] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#60A5FA]'
                      : 'border border-transparent text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                  }`}
                >
                  Colaborativo
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMemoryOpen(true)}
              title="Ver memoria distribuida y permisos del dispositivo"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Database className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Memoria</span>
            </button>

            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              title={isSignedIn ? `Cuenta y sincronización (${profile?.displayName || profile?.email || 'Activa'})` : 'Iniciar sesión y sincronizar en 1 clic'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Cloud className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />
              <span className="hidden sm:inline">
                {isSignedIn ? (profile?.displayName?.split(' ')[0] || 'Sincronizar') : 'Sincronizar'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDiagnosticsOpen(true)}
              title="Abrir NEXUS MONITOR: conexiones, calidad y decisiones"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Monitor</span>
            </button>

            <button
              type="button"
              onClick={() => setAddAgentOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Añadir IA</span>
            </button>

            {mode === 'chat' && !isCollabView && activeConversation && (
              <button
                type="button"
                onClick={() => handleDeleteConversation(activeConversation.id)}
                title="Borrar conversación actual"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#B91C1C] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
              title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E5E0] text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Always-visible AI selector strip on mobile & narrow split-screen previews */}
        {mode === 'chat' && (
          <div className="shrink-0 border-b border-[#E5E5E0] bg-white/70 px-3 py-2 lg:hidden dark:border-[#262930] dark:bg-[#16181D]/70">
            <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {agents.map((agent) => {
                const selected = agent.id === activeAgent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => handleSelectAgent(agent.id)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? 'border-[#1E40AF]/45 bg-[#EFEFEB] text-[#141413] dark:border-[#60A5FA]/50 dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                        : 'border-[#E5E5E0] bg-white text-[#5A5A55] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#9CA1AD]'
                    }`}
                  >
                    <AgentMark agent={agent} size="xs" />
                    <span>{agent.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {updateAvailable && (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-b border-[#1E40AF]/25 bg-[#EFF6FF] px-4 py-2 text-xs text-[#1E3A8A] dark:border-[#60A5FA]/25 dark:bg-[#0F1E36] dark:text-[#BFDBFE]">
            <span>Hay una versión más reciente de Nexus lista para ti.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void applyUpdate()}
                className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#1E40AF] px-2.5 font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6]"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Actualizar ahora</span>
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                className="text-[11px] underline underline-offset-2 opacity-80 hover:opacity-100"
              >
                Después
              </button>
            </div>
          </div>
        )}

        {syncToast && (
          <div className="shrink-0 border-b border-[#15803D]/25 bg-[#F0FDF4] px-4 py-2 text-center text-xs text-[#166534] dark:border-[#4ADE80]/25 dark:bg-[#052E16]/40 dark:text-[#86EFAC]">
            {syncToast}
          </div>
        )}

        {!serverReady && (
          <div className="shrink-0 border-b border-[#D97706]/30 bg-[#FFFBEB] px-4 py-2 text-center text-xs text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
            El servicio principal de inteligencia artificial está temporalmente no disponible. El creador puede verificar su estado desde el panel privado.
          </div>
        )}

        {mode === 'chat' && isCollabView && (
          <NexusCollabView
            coreAgent={activeAgent}
            specialists={specialists}
            config={collabConfig}
            sessions={collabSessions}
            activeSession={activeCollabSession}
            isRunning={isCollabRunning}
            onUpdateConfig={setCollabConfig}
            onStartSession={handleStartCollab}
            onStop={stopCollabStream}
            onSelectSession={setActiveCollabSessionId}
            onDeleteSession={handleDeleteCollabSession}
            onResynthesize={handleResynthesizeCollab}
            onOpenDataCenter={() => setDataCenterOpen(true)}
          />
        )}

        {mode === 'chat' && !isCollabView && (
          <ChatView
            agent={activeAgent}
            allAgents={agents}
            messages={
              activeConversation && activeConversation.agentId === activeAgent.id
                ? activeConversation.messages
                : []
            }
            isStreaming={isChatStreaming}
            onSend={handleSendMessage}
            onStop={stopChatStream}
            onRetryLast={handleRetryLast}
            onSelectAgent={handleSelectAgent}
            onOpenAddAgent={() => setAddAgentOpen(true)}
          />
        )}

        {mode === 'compare' && (
          <CompareView
            agents={agents}
            selectedAgentIds={compareAgentIds}
            rounds={compareRounds}
            isStreaming={isCompareStreaming}
            onToggleAgent={handleToggleCompareAgent}
            onApplyPreset={(ids) => setCompareAgentIds(ids)}
            onSend={handleSendCompare}
            onStop={stopCompareStreams}
            onClearRounds={() => setCompareRounds([])}
            onContinueInChat={handleContinueInChat}
          />
        )}

        {mode === 'directory' && (
          <DirectoryView
            agents={agents}
            onStartChat={handleSelectAgent}
            onCompareAll={() => {
              setCompareAgentIds(agents.map((a) => a.id));
              setMode('compare');
            }}
            onOpenAddAgent={() => setAddAgentOpen(true)}
            onDeleteCustomAgent={handleDeleteCustomAgent}
          />
        )}
        {mode === 'beyblade' && <BeybladeXView key={beyResetKey} />}
      </main>

      <AddAgentModal
        open={addAgentOpen}
        onClose={() => setAddAgentOpen(false)}
        onAdd={handleAddAgent}
      />

      <MemoryModal
        open={memoryOpen}
        agents={agents}
        onClose={() => setMemoryOpen(false)}
      />

      <NexusMonitorModal
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
      />

      <DataCenterModal
        open={dataCenterOpen}
        agents={agents}
        onClose={() => setDataCenterOpen(false)}
      />

      <AppInstallModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
        onOpenSync={() => setSyncOpen(true)}
      />

      <SyncHubModal
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        callbacks={syncApplyCallbacks}
      />

      <PrivacyPolicyModal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        onClearBeyData={() => {
          clearBeyStore();
          setBeyResetKey((k) => k + 1);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
