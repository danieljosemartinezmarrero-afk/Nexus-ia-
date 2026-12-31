import {
  Cloud,
  Columns2,
  Layers,
  LayoutGrid,
  MessageSquarePlus,
  MessagesSquare,
  Plus,
  ShieldCheck,
  Smartphone,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentProfile, Conversation, WorkspaceMode } from '../shared/types';
import { AgentMark } from './AgentMark';

interface SidebarProps {
  agents: AgentProfile[];
  activeAgentId: string;
  mode: WorkspaceMode;
  conversations: Conversation[];
  activeConversationId: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectMode: (mode: WorkspaceMode) => void;
  onSelectAgent: (agentId: string) => void;
  onNewChat: () => void;
  onSelectConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onOpenAddAgent: () => void;
  onDeleteCustomAgent: (agentId: string) => void;
  onOpenDataCenter: () => void;
  onOpenInstallApp: () => void;
  onOpenSync: () => void;
  syncUserLabel?: string | null;
  onOpenPrivacy: () => void;
}

export function Sidebar({
  agents,
  activeAgentId,
  mode,
  conversations,
  activeConversationId,
  mobileOpen,
  onCloseMobile,
  onSelectMode,
  onSelectAgent,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onOpenAddAgent,
  onDeleteCustomAgent,
  onOpenDataCenter,
  onOpenInstallApp,
  onOpenSync,
  syncUserLabel,
  onOpenPrivacy,
}: SidebarProps) {
  const sidebarBody = (
    <div className="flex h-full w-[272px] flex-col border-r border-[#E5E5E0] bg-[#FFFFFF] dark:border-[#262930] dark:bg-[#16181D]">
      {/* Brand row */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E5E5E0] px-4 dark:border-[#262930]">
        <button
          type="button"
          onClick={() => {
            onSelectMode('chat');
            onCloseMobile();
          }}
          className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#141413] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] rounded dark:text-[#F2F3F5]"
        >
          <img
            src="/nexus-cover.png?v=3"
            alt="Portada de Nexus"
            className="h-8 w-8 rounded-lg border border-[#E5E5E0] object-cover dark:border-[#262930]"
          />
          <span>Nexus</span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Cerrar menú"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#5A5A55] hover:bg-[#EFEFEB] lg:hidden dark:text-[#9CA1AD] dark:hover:bg-[#1E2128]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode selector */}
      <div className="shrink-0 px-3 pt-3">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#EFEFEB] p-1 dark:bg-[#0E0F12]">
          <button
            type="button"
            onClick={() => {
              onSelectMode('chat');
              onCloseMobile();
            }}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
              mode === 'chat'
                ? 'bg-white text-[#141413] shadow-xs dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
            }`}
          >
            <MessagesSquare className="h-3.5 w-3.5 shrink-0" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectMode('compare');
              onCloseMobile();
            }}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
              mode === 'compare'
                ? 'bg-white text-[#141413] shadow-xs dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" />
            <span>Comparar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectMode('directory');
              onCloseMobile();
            }}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
              mode === 'directory'
                ? 'bg-white text-[#141413] shadow-xs dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
            <span className="tabular-nums">{agents.length} IAs</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="mt-2.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-transparent px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
          <span>Nueva conversación</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectMode('beyblade');
            onCloseMobile();
          }}
          className={`mt-1.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
            mode === 'beyblade'
              ? 'border-[#1E40AF]/45 bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA]/50 dark:bg-[#60A5FA]/15 dark:text-[#60A5FA]'
              : 'border-[#E5E5E0] bg-transparent text-[#141413] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]'
          }`}
        >
          <Swords className="h-3.5 w-3.5 shrink-0" />
          <span>Beyblade X</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenDataCenter();
            onCloseMobile();
          }}
          className="mt-1.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]"
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>Centro de datos</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSync();
            onCloseMobile();
          }}
          className="mt-1.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-transparent px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
          <span className="truncate">{syncUserLabel ? `Sincronizar · ${syncUserLabel}` : 'Cuenta y sincronizar'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenInstallApp();
            onCloseMobile();
          }}
          className="mt-1.5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E0] bg-transparent px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>Instalar / APK</span>
        </button>
      </div>

      {/* Scrollable roster + history */}
      <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4 pt-4">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[12px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
            Inteligencias ({agents.length})
          </span>
          <button
            type="button"
            onClick={() => {
              onOpenAddAgent();
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/10 whitespace-nowrap dark:text-[#60A5FA] dark:hover:bg-[#60A5FA]/15"
          >
            <Plus className="h-3 w-3" />
            <span>Añadir</span>
          </button>
        </div>

        <ul className="space-y-0.5">
          {agents.map((agent) => {
            const isActive = mode === 'chat' && activeAgentId === agent.id;
            return (
              <li key={agent.id} className="group relative flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    onSelectAgent(agent.id);
                    onCloseMobile();
                  }}
                  className={`flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                    agent.isCustom ? 'pr-8' : ''
                  } ${
                    isActive
                      ? 'bg-[#EFEFEB] text-[#141413] dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                      : 'text-[#3A3A36] hover:bg-[#F7F7F5] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]/60'
                  }`}
                >
                  <AgentMark agent={agent} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-1.5">
                      <p className="truncate text-[13px] font-semibold leading-tight text-[#141413] dark:text-[#F2F3F5]">
                        {agent.name}
                      </p>
                      <span className="shrink-0 text-[10px] font-medium text-[#6B6B65] dark:text-[#888E9B]">
                        {agent.providerLabel}
                      </span>
                    </div>
                    <p className="truncate text-[11.5px] leading-snug text-[#5A5A55] dark:text-[#9CA1AD]">
                      {agent.shortRole}
                    </p>
                  </div>
                </button>
                {agent.isCustom && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCustomAgent(agent.id);
                    }}
                    aria-label={`Eliminar IA ${agent.name}`}
                    title="Eliminar IA"
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B6B65] opacity-0 transition-opacity hover:bg-[#E5E5E0] hover:text-[#B91C1C] group-hover:opacity-100 focus:opacity-100 dark:text-[#888E9B] dark:hover:bg-[#262930] dark:hover:text-[#F87171]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        {conversations.length > 0 && (
          <div className="mt-5 border-t border-[#E5E5E0] pt-4 dark:border-[#262930]">
            <p className="mb-2 px-2 text-[12px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
              Conversaciones recientes
            </p>
            <ul className="space-y-0.5">
              {conversations.slice(0, 15).map((conv) => {
                const isSelected = mode === 'chat' && conv.id === activeConversationId;
                const convAgent = agents.find((a) => a.id === conv.agentId);
                return (
                  <li key={conv.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full min-w-0 flex-col rounded-lg px-2 py-2 pr-8 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                        isSelected
                          ? 'bg-[#EFEFEB] text-[#141413] dark:bg-[#1E2128] dark:text-[#F2F3F5]'
                          : 'text-[#3A3A36] hover:bg-[#F7F7F5] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]/60'
                      }`}
                    >
                      <span className="truncate text-[12.5px] font-medium leading-tight">
                        {conv.title}
                      </span>
                      <span className="mt-0.5 truncate text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                        {convAgent?.name || 'Nexus'} ·{' '}
                        <span className="tabular-nums">{conv.messages.length}</span> msg
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConversation(conv.id);
                      }}
                      aria-label={`Eliminar conversación ${conv.title}`}
                      title="Eliminar"
                      className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B6B65] opacity-0 transition-opacity hover:bg-[#E5E5E0] hover:text-[#B91C1C] group-hover:opacity-100 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#888E9B] dark:hover:bg-[#262930] dark:hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {/* Subtle footer legal link */}
      <div className="shrink-0 border-t border-[#E5E5E0] px-3 py-2.5 dark:border-[#262930]">
        <button
          type="button"
          onClick={() => {
            onOpenPrivacy();
            onCloseMobile();
          }}
          className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-xs font-medium text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>Privacidad y aviso legal</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden h-full shrink-0 lg:block">{sidebarBody}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/40 transition-opacity"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full">{sidebarBody}</aside>
        </div>
      )}
    </>
  );
}
