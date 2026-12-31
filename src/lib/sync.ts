import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { AgentProfile, CollabConfig, Conversation, NexusCoreMode } from '../shared/types';
import {
  loadActiveAgentId,
  loadCollabConfig,
  loadConversations,
  loadCustomAgents,
  loadNexusCoreMode,
  loadSelectedCompareIds,
  loadTheme,
  saveActiveAgentId,
  saveCollabConfig,
  saveCustomAgents,
  saveNexusCoreMode,
  saveSelectedCompareIds,
  saveTheme,
} from './storage';
import {
  DEFAULT_PHYSICAL_PROFILE,
  loadBeyStore,
  saveBeyStore,
  SEED_BEY_PARTS,
  type BeyStoreData,
} from './beyblade';
import { db, handleFirestoreError, OperationType } from './firebase';

export type LinkedAppStage = 'desarrollo' | 'publicada' | 'externa';
export type SyncDirection = 'subida' | 'bajada' | 'vinculo' | 'archivo';
export type SyncSection = 'preferences' | 'beyblade' | 'custom_agents' | 'conversations_index';

export interface LinkedAppRecord {
  id: string;
  name: string;
  url: string;
  stage: LinkedAppStage;
  autoSync: boolean;
  syncCount: number;
  lastSyncedAtMs?: number;
  notes?: string;
}

export interface SyncLogEntry {
  id: string;
  direction: SyncDirection;
  appName: string;
  summary: string;
  createdAtMs: number;
}

export interface SyncBundle {
  nexusSyncVersion: 1;
  exportedAtMs: number;
  sourceApp: string;
  syncCode?: string;
  preferences: {
    theme: 'light' | 'dark';
    activeAgentId: string;
    nexusCoreMode: NexusCoreMode;
    compareAgentIds: string[];
    collabConfig?: Partial<CollabConfig>;
  };
  customAgents: AgentProfile[];
  beyblade: BeyStoreData;
  conversationsIndex: Array<{
    id: string;
    title: string;
    agentId: string;
    messageCount: number;
    updatedAt: number;
    lastPreview: string;
  }>;
  linkedApps: LinkedAppRecord[];
}

export interface SyncApplyCallbacks {
  onApplyTheme?: (theme: 'light' | 'dark') => void;
  onApplyActiveAgentId?: (agentId: string) => void;
  onApplyNexusCoreMode?: (mode: NexusCoreMode) => void;
  onApplyCompareIds?: (ids: string[]) => void;
  onApplyCustomAgents?: (agents: AgentProfile[]) => void;
  onBeyUpdated?: () => void;
}

const LOCAL_LINKED_APPS_KEY = 'nexus.sync.linked_apps.v1';
const LOCAL_LAST_SYNC_KEY = 'nexus.sync.last_sync_at.v1';
const LOCAL_SYNC_LOGS_KEY = 'nexus.sync.logs.v1';
const DEVICE_LABEL_KEY = 'nexus.sync.device_label.v1';

function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function isValidHttpUrl(url: string): boolean {
  return /^https?:\/\/[^/\s]+/i.test(url) && url.length >= 8 && url.length <= 320;
}

function getDeviceLabel(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_LABEL_KEY);
    if (existing && existing.trim()) return existing.slice(0, 80);
    const ua = navigator.userAgent || '';
    const platform = /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/i.test(ua)
        ? 'iOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Mac/i.test(ua)
            ? 'Mac'
            : 'Navegador';
    const label = `${platform} · ${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    window.localStorage.setItem(DEVICE_LABEL_KEY, label);
    return label;
  } catch {
    return 'Navegador';
  }
}

export function getLastSyncAtMs(): number | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_LAST_SYNC_KEY);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

function setLastSyncAtMs(ts: number): void {
  try {
    window.localStorage.setItem(LOCAL_LAST_SYNC_KEY, String(ts));
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalLinkedApps(): LinkedAppRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_LINKED_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is LinkedAppRecord => {
        if (!item || typeof item !== 'object') return false;
        const r = item as Record<string, unknown>;
        return typeof r.id === 'string' && typeof r.name === 'string' && typeof r.url === 'string' && isValidHttpUrl(r.url);
      })
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function saveLocalLinkedApps(apps: LinkedAppRecord[]): void {
  try {
    window.localStorage.setItem(LOCAL_LINKED_APPS_KEY, JSON.stringify(apps.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalSyncLogs(): SyncLogEntry[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_SYNC_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SyncLogEntry[]).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function appendLocalSyncLog(entry: Omit<SyncLogEntry, 'id' | 'createdAtMs'>): SyncLogEntry {
  const full: SyncLogEntry = {
    id: sanitizeId(`log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    direction: entry.direction,
    appName: safeStr(entry.appName, 60, 'Nexus'),
    summary: safeStr(entry.summary, 220, 'Sincronización completada'),
    createdAtMs: Date.now(),
  };
  try {
    const next = [full, ...loadLocalSyncLogs()].slice(0, 20);
    window.localStorage.setItem(LOCAL_SYNC_LOGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return full;
}

/** Remove undefined recursively so Firestore never rejects payloads */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function buildCompactConversationsIndex(conversations: Conversation[]) {
  return conversations.slice(0, 25).map((conv) => {
    const lastMsg = conv.messages[conv.messages.length - 1];
    const preview = safeStr(lastMsg?.content || '', 120);
    return {
      id: sanitizeId(conv.id, 'conv'),
      title: safeStr(conv.title, 70, 'Conversación'),
      agentId: safeStr(conv.agentId, 48, 'nexus-core'),
      messageCount: conv.messages.length,
      updatedAt: Number.isFinite(conv.updatedAt) ? Math.round(conv.updatedAt) : Date.now(),
      lastPreview: preview,
    };
  });
}

function buildCompactCustomAgents(agents: AgentProfile[]) {
  return agents.slice(0, 20).map((a) =>
    stripUndefined({
      id: sanitizeId(a.id, 'custom'),
      name: safeStr(a.name, 50, 'IA'),
      shortRole: safeStr(a.shortRole, 70, 'Asistente'),
      role: safeStr(a.role || a.shortRole, 80, 'Asistente'),
      category: a.category || 'general',
      categoryLabel: safeStr(a.categoryLabel || 'Personalizada', 40, 'Personalizada'),
      providerId: a.providerId,
      providerLabel: safeStr(a.providerLabel, 40, 'Google'),
      model: safeStr(a.model, 80, 'gemini-3.5-flash-lite'),
      modelLabel: safeStr(a.modelLabel || a.model, 80, 'Gemini 3.5 Flash Lite'),
      thinkingLevel: a.thinkingLevel || 'low',
      description: safeStr(a.description, 220, ''),
      systemInstruction: safeStr(a.systemInstruction || '', 1200, ''),
      accentHex: safeStr(a.accentHex, 20, '#1E40AF'),
      monogram: safeStr(a.monogram, 4, 'IA'),
      capabilities: Array.isArray(a.capabilities) ? a.capabilities.slice(0, 6).map((c) => safeStr(c, 40)) : [],
      starters: Array.isArray(a.starters) ? a.starters.slice(0, 4).map((s) => safeStr(s, 120)) : [],
      supportsUrlContext: Boolean(a.supportsUrlContext),
      supportsImages: Boolean(a.supportsImages),
      isCustom: true,
    })
  );
}

function buildCompactBeybladePayload(store: BeyStoreData) {
  const seedIds = new Set(SEED_BEY_PARTS.map((p) => p.id));
  const customOrUpdatedParts = store.parts
    .filter((p) => !seedIds.has(p.id) || p.status !== 'verificada' || p.updatedAt > 1_700_000_000_000)
    .slice(0, 40)
    .map((p) =>
      stripUndefined({
        id: sanitizeId(p.id, p.kind),
        name: safeStr(p.name, 60),
        kind: p.kind,
        archetype: p.archetype,
        releaseInfo: p.releaseInfo ? safeStr(p.releaseInfo, 80) : undefined,
        officialStatus: p.officialStatus,
        officialStats: p.officialStats,
        fanStats: p.fanStats,
        fanBehavior: safeStr(p.fanBehavior, 360),
        fanTags: Array.isArray(p.fanTags) ? p.fanTags.slice(0, 4).map((t) => safeStr(t, 28)) : [],
        status: p.status,
        updatedAt: Math.round(p.updatedAt || Date.now()),
        sourceNote: p.sourceNote ? safeStr(p.sourceNote, 160) : undefined,
      })
    );

  return stripUndefined({
    combos: store.combos.slice(0, 40).map((c) =>
      stripUndefined({
        ...c,
        id: sanitizeId(c.id, 'combo'),
        label: safeStr(c.label, 60),
        bladeName: safeStr(c.bladeName, 60),
        ratchetName: safeStr(c.ratchetName, 30),
        bitName: safeStr(c.bitName, 40),
        notes: safeStr(c.notes || '', 240),
      })
    ),
    parts: customOrUpdatedParts,
    battles: store.battles.slice(0, 40).map((b) =>
      stripUndefined({
        ...b,
        id: sanitizeId(b.id, 'battle'),
        notes: b.notes ? safeStr(b.notes, 180) : undefined,
      })
    ),
    physicalProfile: store.physicalProfile || DEFAULT_PHYSICAL_PROFILE,
    supportModePhysical: store.supportModePhysical === 'apoyo' ? 'apoyo' : 'solo',
    supportModeTheory: store.supportModeTheory === 'apoyo' ? 'apoyo' : 'solo',
    lastAiPartsUpdateAt: store.lastAiPartsUpdateAt || null,
  });
}

export function exportCurrentSyncBundle(syncCode?: string, sourceApp = 'Nexus'): SyncBundle {
  const bey = loadBeyStore();
  const collabDefault: CollabConfig = {
    maxRounds: 1,
    adaptiveStop: true,
    allowFallback: true,
    tokenBudget: 'equilibrado',
    participantIds: [],
  };
  return {
    nexusSyncVersion: 1,
    exportedAtMs: Date.now(),
    sourceApp: safeStr(sourceApp, 80, 'Nexus'),
    syncCode,
    preferences: {
      theme: loadTheme(),
      activeAgentId: loadActiveAgentId('nexus-core'),
      nexusCoreMode: loadNexusCoreMode(),
      compareAgentIds: loadSelectedCompareIds([]),
      collabConfig: loadCollabConfig(collabDefault),
    },
    customAgents: loadCustomAgents(),
    beyblade: bey,
    conversationsIndex: buildCompactConversationsIndex(loadConversations()),
    linkedApps: loadLocalLinkedApps(),
  };
}

function mergeById<T extends { id: string }>(local: T[], remote: T[], maxItems: number): T[] {
  const map = new Map<string, T>();
  for (const item of remote) {
    if (item && typeof item.id === 'string') map.set(item.id, item);
  }
  for (const item of local) {
    if (item && typeof item.id === 'string') {
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const lTime = Number((item as { updatedAt?: number; createdAt?: number }).updatedAt || (item as { createdAt?: number }).createdAt || 0);
        const rTime = Number((existing as { updatedAt?: number; createdAt?: number }).updatedAt || (existing as { createdAt?: number }).createdAt || 0);
        if (lTime >= rTime) map.set(item.id, item);
      }
    }
  }
  return Array.from(map.values()).slice(0, maxItems);
}

export function applySyncBundleToLocal(
  bundle: Partial<SyncBundle>,
  callbacks?: SyncApplyCallbacks
): { mergedItems: number; summary: string } {
  let mergedItems = 0;

  if (bundle.preferences && typeof bundle.preferences === 'object') {
    const p = bundle.preferences;
    if (p.theme === 'light' || p.theme === 'dark') {
      saveTheme(p.theme);
      callbacks?.onApplyTheme?.(p.theme);
      mergedItems += 1;
    }
    if (typeof p.activeAgentId === 'string' && p.activeAgentId.trim()) {
      saveActiveAgentId(p.activeAgentId);
      callbacks?.onApplyActiveAgentId?.(p.activeAgentId);
    }
    if (p.nexusCoreMode === 'fast' || p.nexusCoreMode === 'collaborative') {
      saveNexusCoreMode(p.nexusCoreMode);
      callbacks?.onApplyNexusCoreMode?.(p.nexusCoreMode);
    }
    if (Array.isArray(p.compareAgentIds) && p.compareAgentIds.length >= 2) {
      saveSelectedCompareIds(p.compareAgentIds);
      callbacks?.onApplyCompareIds?.(p.compareAgentIds);
    }
    if (p.collabConfig && typeof p.collabConfig === 'object') {
      const current = loadCollabConfig({
        maxRounds: 1,
        adaptiveStop: true,
        allowFallback: true,
        tokenBudget: 'equilibrado',
        participantIds: [],
      });
      saveCollabConfig({ ...current, ...p.collabConfig });
    }
  }

  if (Array.isArray(bundle.customAgents) && bundle.customAgents.length > 0) {
    const mergedAgents = mergeById(loadCustomAgents(), bundle.customAgents, 20);
    saveCustomAgents(mergedAgents);
    callbacks?.onApplyCustomAgents?.(mergedAgents);
    mergedItems += bundle.customAgents.length;
  }

  if (bundle.beyblade && typeof bundle.beyblade === 'object') {
    const current = loadBeyStore();
    const incoming = bundle.beyblade;
    const nextStore: BeyStoreData = {
      ...current,
      parts: Array.isArray(incoming.parts)
        ? mergeById(current.parts, incoming.parts, 120)
        : current.parts,
      combos: Array.isArray(incoming.combos)
        ? mergeById(current.combos, incoming.combos, 80)
        : current.combos,
      battles: Array.isArray(incoming.battles)
        ? mergeById(current.battles, incoming.battles, 200)
        : current.battles,
      physicalProfile:
        incoming.physicalProfile && typeof incoming.physicalProfile === 'object'
          ? { ...current.physicalProfile, ...incoming.physicalProfile }
          : current.physicalProfile,
      supportModePhysical:
        incoming.supportModePhysical === 'apoyo' || incoming.supportModePhysical === 'solo'
          ? incoming.supportModePhysical
          : current.supportModePhysical,
      supportModeTheory:
        incoming.supportModeTheory === 'apoyo' || incoming.supportModeTheory === 'solo'
          ? incoming.supportModeTheory
          : current.supportModeTheory,
      lastAiPartsUpdateAt: incoming.lastAiPartsUpdateAt ?? current.lastAiPartsUpdateAt,
    };
    saveBeyStore(nextStore);
    callbacks?.onBeyUpdated?.();
    mergedItems +=
      (Array.isArray(incoming.combos) ? incoming.combos.length : 0) +
      (Array.isArray(incoming.battles) ? incoming.battles.length : 0);
  }

  if (Array.isArray(bundle.linkedApps) && bundle.linkedApps.length > 0) {
    const mergedApps = mergeById(loadLocalLinkedApps(), bundle.linkedApps, 30);
    saveLocalLinkedApps(mergedApps);
    mergedItems += bundle.linkedApps.length;
  }

  const now = Date.now();
  setLastSyncAtMs(now);
  const summary = `Se fusionaron datos desde ${safeStr(bundle.sourceApp, 40, 'otra app')} (${mergedItems} elementos).`;
  appendLocalSyncLog({
    direction: 'archivo',
    appName: safeStr(bundle.sourceApp, 60, 'Sincronización'),
    summary,
  });
  return { mergedItems, summary };
}

export function downloadSyncBundleFile(syncCode?: string): void {
  const bundle = exportCurrentSyncBundle(syncCode, 'Nexus');
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-sync-${new Date().toISOString().slice(0, 10)}.json`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function parseSyncBundleText(raw: string): Partial<SyncBundle> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (!obj.preferences && !obj.beyblade && !obj.customAgents && !obj.linkedApps) {
      return null;
    }
    return obj as Partial<SyncBundle>;
  } catch {
    return null;
  }
}

export function buildOneClickSyncUrl(appUrl: string, syncCode: string): string {
  try {
    const parsed = new URL(appUrl);
    parsed.searchParams.set('nexus_sync', '1');
    parsed.searchParams.set('code', syncCode);
    parsed.searchParams.set('from', window.location.origin);
    return parsed.toString();
  } catch {
    return appUrl;
  }
}

export function buildUniversalBridgeSnippet(nexusOrigin: string, syncCode: string): string {
  return `// Sincronización 1-clic con Nexus (pega en tu otra app, publicada o en desarrollo)
export const NEXUS_SYNC = {
  nexusUrl: ${JSON.stringify(nexusOrigin)},
  code: ${JSON.stringify(syncCode)},
  sendToNexus(datos) {
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify({
      nexusSyncVersion: 1,
      sourceApp: document.title || 'Mi App',
      syncCode: this.code,
      ...datos,
    }))));
    return \`\${this.nexusUrl}/#nexus_sync_data=\${payload}\`;
  },
  isIncomingSync() {
    const p = new URLSearchParams(window.location.search);
    return p.get('nexus_sync') === '1' && p.get('code') === this.code;
  },
};`;
}

export function readIncomingSyncFromUrl(): Partial<SyncBundle> | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const match = hash.match(/nexus_sync_data=([^&]+)/);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(escape(atob(decodeURIComponent(match[1]))));
    const parsed = parseSyncBundleText(decoded);
    // Clean hash so it doesn't re-apply on reload
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return parsed;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Firestore Cloud Operations (requires verified authenticated user)
// ---------------------------------------------------------------------------

async function upsertSyncSection(
  uid: string,
  section: SyncSection,
  payload: Record<string, unknown>,
  sourceApp: string
): Promise<void> {
  const path = `users/${uid}/syncState/${section}`;
  const ref = doc(db, 'users', uid, 'syncState', section);
  try {
    const snap = await getDoc(ref);
    const baseData = {
      ownerId: uid,
      section,
      schemaVersion: 1,
      sourceApp: safeStr(sourceApp, 80, 'Nexus'),
      updatedByDevice: getDeviceLabel(),
      payload: stripUndefined(payload),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, {
        schemaVersion: baseData.schemaVersion,
        sourceApp: baseData.sourceApp,
        updatedByDevice: baseData.updatedByDevice,
        payload: baseData.payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      try {
        await setDoc(ref, {
          ...baseData,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Concurrent create may have just finished; update mutable fields without touching createdAt
        await updateDoc(ref, {
          schemaVersion: baseData.schemaVersion,
          sourceApp: baseData.sourceApp,
          updatedByDevice: baseData.updatedByDevice,
          payload: baseData.payload,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function addCloudSyncLog(
  uid: string,
  direction: SyncDirection,
  appName: string,
  summary: string
): Promise<void> {
  const logId = sanitizeId(`log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const path = `users/${uid}/syncLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'syncLogs', logId), {
      ownerId: uid,
      direction,
      appName: safeStr(appName, 60, 'Nexus'),
      summary: safeStr(summary, 220, 'Sincronización realizada.'),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function pushAllToCloud(
  uid: string,
  sourceApp = 'Nexus'
): Promise<{ syncedAtMs: number }> {
  const bey = loadBeyStore();
  const prefsPayload: Record<string, unknown> = {
    theme: loadTheme(),
    activeAgentId: loadActiveAgentId('nexus-core'),
    nexusCoreMode: loadNexusCoreMode(),
    compareAgentIds: loadSelectedCompareIds([]).slice(0, 16),
  };
  const beyPayload = buildCompactBeybladePayload(bey) as Record<string, unknown>;
  const agentsPayload = { items: buildCompactCustomAgents(loadCustomAgents()) };
  const convPayload = { items: buildCompactConversationsIndex(loadConversations()) };

  await Promise.all([
    upsertSyncSection(uid, 'preferences', prefsPayload, sourceApp),
    upsertSyncSection(uid, 'beyblade', beyPayload, sourceApp),
    upsertSyncSection(uid, 'custom_agents', agentsPayload, sourceApp),
    upsertSyncSection(uid, 'conversations_index', convPayload, sourceApp),
  ]);

  const now = Date.now();
  setLastSyncAtMs(now);
  await addCloudSyncLog(
    uid,
    'subida',
    sourceApp,
    `Subidos ajustes, ${bey.combos.length} combos, ${bey.battles.length} batallas y ${loadCustomAgents().length} IAs.`
  ).catch(() => undefined);
  appendLocalSyncLog({
    direction: 'subida',
    appName: sourceApp,
    summary: `Nube actualizada (${bey.combos.length} combos, ${loadCustomAgents().length} IAs).`,
  });

  return { syncedAtMs: now };
}

export async function pullAllFromCloud(
  uid: string,
  callbacks?: SyncApplyCallbacks
): Promise<{ syncedAtMs: number; sectionsFound: number }> {
  const path = `users/${uid}/syncState`;
  try {
    const q = query(collection(db, 'users', uid, 'syncState'), where('ownerId', '==', uid), limit(10));
    const snap = await getDocs(q);
    const bundle: Partial<SyncBundle> = { sourceApp: 'Nube Nexus' };

    snap.forEach((docSnap) => {
      const data = docSnap.data() as { section?: string; payload?: Record<string, unknown> };
      if (!data?.payload) return;
      if (data.section === 'preferences') {
        bundle.preferences = data.payload as unknown as SyncBundle['preferences'];
      } else if (data.section === 'beyblade') {
        bundle.beyblade = data.payload as unknown as BeyStoreData;
      } else if (data.section === 'custom_agents' && Array.isArray(data.payload.items)) {
        bundle.customAgents = data.payload.items as AgentProfile[];
      } else if (data.section === 'conversations_index' && Array.isArray(data.payload.items)) {
        bundle.conversationsIndex = data.payload.items as SyncBundle['conversationsIndex'];
      }
    });

    if (snap.size > 0) {
      applySyncBundleToLocal(bundle, callbacks);
    }
    const now = Date.now();
    setLastSyncAtMs(now);
    return { syncedAtMs: now, sectionsFound: snap.size };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function oneClickCloudSync(
  uid: string,
  callbacks?: SyncApplyCallbacks,
  sourceApp = 'Nexus'
): Promise<{ syncedAtMs: number; pulledSections: number }> {
  const pulled = await pullAllFromCloud(uid, callbacks);
  const pushed = await pushAllToCloud(uid, sourceApp);
  return { syncedAtMs: pushed.syncedAtMs, pulledSections: pulled.sectionsFound };
}

export async function fetchLinkedApps(uid: string): Promise<LinkedAppRecord[]> {
  const path = `users/${uid}/linkedApps`;
  try {
    const q = query(collection(db, 'users', uid, 'linkedApps'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const list: LinkedAppRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Partial<LinkedAppRecord>;
      if (typeof d.name === 'string' && typeof d.url === 'string') {
        list.push({
          id: docSnap.id,
          name: d.name,
          url: d.url,
          stage: d.stage === 'desarrollo' || d.stage === 'publicada' ? d.stage : 'externa',
          autoSync: Boolean(d.autoSync),
          syncCount: typeof d.syncCount === 'number' ? d.syncCount : 0,
          lastSyncedAtMs: typeof d.lastSyncedAtMs === 'number' ? d.lastSyncedAtMs : undefined,
          notes: typeof d.notes === 'string' ? d.notes : undefined,
        });
      }
    });
    saveLocalLinkedApps(list);
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveLinkedApp(
  uid: string | null,
  isVerified: boolean,
  input: { name: string; url: string; stage: LinkedAppStage; autoSync: boolean; notes?: string }
): Promise<LinkedAppRecord> {
  const safeName = safeStr(input.name, 60);
  const safeUrl = safeStr(input.url, 320);
  if (!safeName || !isValidHttpUrl(safeUrl)) {
    throw new Error('Escribe un nombre y una dirección válida que empiece con https:// o http://.');
  }
  const appId = sanitizeId(`app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const record: LinkedAppRecord = {
    id: appId,
    name: safeName,
    url: safeUrl,
    stage: input.stage,
    autoSync: input.autoSync,
    syncCount: 0,
    ...(input.notes?.trim() ? { notes: safeStr(input.notes, 180) } : {}),
  };

  const localNext = [record, ...loadLocalLinkedApps()].slice(0, 30);
  saveLocalLinkedApps(localNext);

  if (uid && isVerified) {
    const path = `users/${uid}/linkedApps/${appId}`;
    try {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        name: record.name,
        url: record.url,
        stage: record.stage,
        autoSync: record.autoSync,
        syncCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (record.notes) payload.notes = record.notes;
      await setDoc(doc(db, 'users', uid, 'linkedApps', appId), payload);
      await addCloudSyncLog(uid, 'vinculo', record.name, `Vinculada app (${record.stage}).`).catch(() => undefined);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }

  appendLocalSyncLog({
    direction: 'vinculo',
    appName: record.name,
    summary: `Vinculada para sincronización rápida (${record.stage}).`,
  });
  return record;
}

export async function recordLinkedAppSync(
  uid: string | null,
  isVerified: boolean,
  app: LinkedAppRecord
): Promise<LinkedAppRecord> {
  const now = Date.now();
  const updated: LinkedAppRecord = {
    ...app,
    syncCount: Math.min(1_000_000, (app.syncCount || 0) + 1),
    lastSyncedAtMs: now,
  };
  saveLocalLinkedApps(
    loadLocalLinkedApps().map((a) => (a.id === app.id ? updated : a))
  );

  if (uid && isVerified) {
    const path = `users/${uid}/linkedApps/${app.id}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'linkedApps', app.id), {
        syncCount: updated.syncCount,
        lastSyncedAtMs: now,
        updatedAt: serverTimestamp(),
      });
      await addCloudSyncLog(uid, 'subida', app.name, 'Abierta y sincronizada en un clic.').catch(() => undefined);
    } catch {
      // Keep local update smoothly if doc was created before verification
    }
  }
  return updated;
}

export async function removeLinkedApp(
  uid: string | null,
  isVerified: boolean,
  appId: string
): Promise<void> {
  saveLocalLinkedApps(loadLocalLinkedApps().filter((a) => a.id !== appId));
  if (uid && isVerified) {
    const path = `users/${uid}/linkedApps/${appId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'linkedApps', appId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}

export async function fetchCloudSyncLogs(uid: string): Promise<SyncLogEntry[]> {
  const path = `users/${uid}/syncLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'syncLogs'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const snap = await getDocs(q);
    const items: SyncLogEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        direction?: SyncDirection;
        appName?: string;
        summary?: string;
        createdAt?: { toMillis?: () => number };
      };
      items.push({
        id: docSnap.id,
        direction: d.direction || 'subida',
        appName: d.appName || 'Nexus',
        summary: d.summary || 'Sincronización',
        createdAtMs: typeof d.createdAt?.toMillis === 'function' ? d.createdAt.toMillis() : Date.now(),
      });
    });
    return items;
  } catch {
    return loadLocalSyncLogs();
  }
}
