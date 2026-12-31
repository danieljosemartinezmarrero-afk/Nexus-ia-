import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Users,
  Zap,
} from 'lucide-react';
import type { AttachmentFile, AttachmentImage, ChatMessage } from '../shared/types';
import {
  buildPhysicalTrainerInstruction,
  buildTheoryCoachInstruction,
  computeBeyMetrics,
  computeComboStats,
  loadBeyStore,
  parseImportedBattleData,
  saveBeyStore,
  type BeyArchetype,
  type BeyBattleRecord,
  type BeyCombo,
  type BeyPart,
  type BeyPartKind,
  type BeyPartStatus,
  type BeyPhysicalProfile,
  type BeyStoreData,
} from '../lib/beyblade';
import { streamAgentChat } from '../lib/streamChat';
import { Composer } from './Composer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SpeakButton } from './SpeakButton';
import { AttachmentList } from './AttachmentList';

type BeyTab = 'combos' | 'parts' | 'physical' | 'theory';

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice: (options: { acceptAllDevices: boolean }) => Promise<{ name?: string; id?: string }>;
  };
};

const ARCHETYPES: BeyArchetype[] = ['Ataque', 'Defensa', 'Resistencia', 'Equilibrio'];
const FINISH_TYPES: NonNullable<BeyBattleRecord['finishType']>[] = [
  'Xtreme',
  'Over',
  'Burst',
  'Spin',
  'Otro',
];

const PHYSICAL_STARTERS = [
  'Crea mi rutina semanal adaptada a mi estilo de juego y tipo de lanzador.',
  '¿Qué ejercicios de muñeca, antebrazo y hombro suben mi Shoot Power sin lesionarme?',
  'Diseña un calentamiento rápido de 5 minutos antes de un torneo de Beyblade X.',
];

const THEORY_STARTERS = [
  'Analiza mis combos guardados y dime qué punta/bit cambiarías según mi historial.',
  '¿Qué piezas de mi catálogo siguen en proceso y qué comportamiento real tienen sus bits?',
  'Propón un deck de 3 combos sin repetir piezas usando mi base actualizada.',
];

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function BeybladeXView() {
  const [store, setStore] = useState<BeyStoreData>(() => loadBeyStore());
  const [tab, setTab] = useState<BeyTab>('combos');

  // Battle Pass connector states
  const [btStatus, setBtStatus] = useState<string | null>(null);
  const [btScanning, setBtScanning] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Quick combo form
  const [showComboForm, setShowComboForm] = useState(false);
  const [comboLabel, setComboLabel] = useState('');
  const [comboBlade, setComboBlade] = useState('');
  const [comboRatchet, setComboRatchet] = useState('');
  const [comboBit, setComboBit] = useState('');
  const [comboArchetype, setComboArchetype] = useState<BeyArchetype>('Ataque');
  const [comboNotes, setComboNotes] = useState('');

  // Quick battle form
  const [battleComboId, setBattleComboId] = useState('');
  const [battleCustomCombo, setBattleCustomCombo] = useState('');
  const [battleResult, setBattleResult] = useState<BeyBattleRecord['result']>('victoria');
  const [battleFinish, setBattleFinish] = useState<NonNullable<BeyBattleRecord['finishType']>>('Xtreme');
  const [battlePower, setBattlePower] = useState('');
  const [battleRpm, setBattleRpm] = useState('');
  const [battleVelocity, setBattleVelocity] = useState('');
  const [battleConsistency, setBattleConsistency] = useState('');
  const [battleOpponent, setBattleOpponent] = useState('');
  const [battleNotes, setBattleNotes] = useState('');

  // Parts catalog states
  const [partQuery, setPartQuery] = useState('');
  const [partKindFilter, setPartKindFilter] = useState<'todos' | BeyPartKind>('todos');
  const [partStatusFilter, setPartStatusFilter] = useState<'todos' | BeyPartStatus>('todos');
  const [aiFocusQuery, setAiFocusQuery] = useState('');
  const [updatingParts, setUpdatingParts] = useState(false);
  const [partsNotice, setPartsNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showPartForm, setShowPartForm] = useState(false);
  const [newPartName, setNewPartName] = useState('');
  const [newPartKind, setNewPartKind] = useState<BeyPartKind>('bit');
  const [newPartArch, setNewPartArch] = useState<BeyArchetype>('Ataque');
  const [newPartOfficialStatus, setNewPartOfficialStatus] = useState<'confirmada' | 'en_proceso'>('en_proceso');
  const [newPartAtk, setNewPartAtk] = useState('');
  const [newPartDef, setNewPartDef] = useState('');
  const [newPartSta, setNewPartSta] = useState('');
  const [newPartWeight, setNewPartWeight] = useState('');
  const [newPartFanAtk, setNewPartFanAtk] = useState('');
  const [newPartFanDef, setNewPartFanDef] = useState('');
  const [newPartFanSta, setNewPartFanSta] = useState('');
  const [newPartBehavior, setNewPartBehavior] = useState('');
  const [newPartTags, setNewPartTags] = useState('');

  // Custom-name toggle for combo builder part selectors
  const [customBladeInput, setCustomBladeInput] = useState(false);
  const [customRatchetInput, setCustomRatchetInput] = useState(false);
  const [customBitInput, setCustomBitInput] = useState(false);

  // Physical profile editor toggle
  const [showProfileEditor, setShowProfileEditor] = useState(true);

  // Streaming chat states
  const [physicalStreaming, setPhysicalStreaming] = useState(false);
  const [theoryStreaming, setTheoryStreaming] = useState(false);
  const physicalAbortRef = useRef<AbortController | null>(null);
  const theoryAbortRef = useRef<AbortController | null>(null);
  const physicalEndRef = useRef<HTMLDivElement>(null);
  const theoryEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    saveBeyStore(store);
  }, [store]);

  useEffect(() => {
    if (tab === 'physical') {
      physicalEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [store.physicalChat.length, tab]);

  useEffect(() => {
    if (tab === 'theory') {
      theoryEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [store.theoryChat.length, tab]);

  useEffect(() => {
    return () => {
      physicalAbortRef.current?.abort();
      theoryAbortRef.current?.abort();
    };
  }, []);

  const metrics = useMemo(() => computeBeyMetrics(store), [store]);

  const bladeNames = useMemo(
    () => store.parts.filter((p) => p.kind === 'blade').map((p) => p.name),
    [store.parts]
  );
  const ratchetNames = useMemo(
    () => store.parts.filter((p) => p.kind === 'ratchet').map((p) => p.name),
    [store.parts]
  );
  const bitNames = useMemo(
    () => store.parts.filter((p) => p.kind === 'bit').map((p) => p.name),
    [store.parts]
  );

  const liveComboStats = useMemo(
    () => computeComboStats(comboBlade, comboRatchet, comboBit, store.parts),
    [comboBlade, comboRatchet, comboBit, store.parts]
  );

  const filteredParts = useMemo(() => {
    const q = partQuery.trim().toLowerCase();
    return store.parts.filter((pt) => {
      if (partKindFilter !== 'todos' && pt.kind !== partKindFilter) return false;
      if (partStatusFilter !== 'todos' && pt.status !== partStatusFilter) return false;
      if (!q) return true;
      return (
        pt.name.toLowerCase().includes(q) ||
        pt.fanBehavior.toLowerCase().includes(q) ||
        pt.archetype.toLowerCase().includes(q) ||
        pt.fanTags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [store.parts, partQuery, partKindFilter, partStatusFilter]);

  const handleBluetoothScan = async () => {
    const btNav = navigator as BluetoothNavigator;
    if (!btNav.bluetooth || typeof btNav.bluetooth.requestDevice !== 'function') {
      setBtStatus(
        'Este navegador o vista previa no admite Web Bluetooth. Usa el registro manual o la importación CSV/JSON.'
      );
      return;
    }
    setBtScanning(true);
    setBtStatus(null);
    try {
      const device = await btNav.bluetooth.requestDevice({ acceptAllDevices: true });
      const label = device.name || 'Dispositivo sin nombre';
      setBtStatus(
        `Dispositivo detectado: "${label}". El protocolo de lectura del Beybattle Pass y la app oficial de Beyblade X es cerrado y propietario, por lo que no permite extraer Shoot Power/RPM automáticamente. Puedes registrar tus datos abajo o importarlos.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/cancel/i.test(msg)) {
        setBtStatus('Búsqueda Bluetooth cancelada.');
      } else {
        setBtStatus(
          'No se pudo iniciar la búsqueda Bluetooth en este dispositivo. Usa el registro manual o importa tus datos.'
        );
      }
    } finally {
      setBtScanning(false);
    }
  };

  const handleImportData = () => {
    const records = parseImportedBattleData(importText);
    if (records.length === 0) {
      setImportNotice(
        'No se detectaron registros válidos. Prueba formato CSV ("Combo, victoria, 11200, 14500, 88"), JSON o texto con "power" / "RPM".'
      );
      return;
    }
    setStore((prev) => ({
      ...prev,
      battles: [...records, ...prev.battles],
    }));
    setImportText('');
    setImportNotice(`Se importaron ${records.length} registro(s) al historial de Battle Pass.`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setShowImport(true);
        setImportNotice(`Archivo "${file.name}" cargado. Pulsa "Importar registros" para guardarlo.`);
      }
    };
    reader.readAsText(file);
  };

  const handleAddCombo = (e: React.FormEvent) => {
    e.preventDefault();
    const blade = comboBlade.trim();
    const ratchet = comboRatchet.trim();
    const bit = comboBit.trim();
    if (!blade || !ratchet || !bit) return;
    const label = comboLabel.trim() || `${blade} ${ratchet}${bit}`;
    const newCombo: BeyCombo = {
      id: makeId('combo'),
      label,
      bladeName: blade,
      ratchetName: ratchet,
      bitName: bit,
      archetype: comboArchetype,
      notes: comboNotes.trim(),
      wins: 0,
      losses: 0,
      draws: 0,
      createdAt: Date.now(),
    };
    setStore((prev) => ({ ...prev, combos: [newCombo, ...prev.combos] }));
    setComboLabel('');
    setComboBlade('');
    setComboRatchet('');
    setComboBit('');
    setComboNotes('');
    setCustomBladeInput(false);
    setCustomRatchetInput(false);
    setCustomBitInput(false);
    setShowComboForm(false);
  };

  const handleQuickComboStat = (comboId: string, field: 'wins' | 'losses' | 'draws') => {
    setStore((prev) => ({
      ...prev,
      combos: prev.combos.map((c) => (c.id === comboId ? { ...c, [field]: c[field] + 1 } : c)),
    }));
  };

  const handleDeleteCombo = (comboId: string) => {
    setStore((prev) => ({
      ...prev,
      combos: prev.combos.filter((c) => c.id !== comboId),
    }));
    if (battleComboId === comboId) setBattleComboId('');
  };

  const handleAddBattle = (e: React.FormEvent) => {
    e.preventDefault();
    const chosenCombo = store.combos.find((c) => c.id === battleComboId);
    const label = chosenCombo?.label || battleCustomCombo.trim() || 'Combo sin nombre';
    const powerNum = Number(battlePower);
    const rpmNum = Number(battleRpm);
    const velNum = Number(battleVelocity);
    const consNum = Number(battleConsistency);

    const record: BeyBattleRecord = {
      id: makeId('bat'),
      comboId: chosenCombo?.id,
      comboLabel: label,
      result: battleResult,
      finishType: battleFinish,
      opponent: battleOpponent.trim() || undefined,
      launchPower: Number.isFinite(powerNum) && powerNum > 0 ? Math.round(powerNum) : undefined,
      rpm: Number.isFinite(rpmNum) && rpmNum > 0 ? Math.round(rpmNum) : undefined,
      velocityMs: Number.isFinite(velNum) && velNum > 0 ? Number(velNum.toFixed(1)) : undefined,
      consistencyPct:
        Number.isFinite(consNum) && consNum >= 0 ? Math.min(100, Math.round(consNum)) : undefined,
      source: 'manual',
      notes: battleNotes.trim() || undefined,
      createdAt: Date.now(),
    };

    setStore((prev) => ({
      ...prev,
      battles: [record, ...prev.battles],
      combos: chosenCombo
        ? prev.combos.map((c) => {
            if (c.id !== chosenCombo.id) return c;
            if (battleResult === 'victoria') return { ...c, wins: c.wins + 1 };
            if (battleResult === 'derrota') return { ...c, losses: c.losses + 1 };
            return { ...c, draws: c.draws + 1 };
          })
        : prev.combos,
    }));

    setBattleCustomCombo('');
    setBattlePower('');
    setBattleRpm('');
    setBattleVelocity('');
    setBattleConsistency('');
    setBattleOpponent('');
    setBattleNotes('');
  };

  const handleDeleteBattle = (battleId: string) => {
    setStore((prev) => ({
      ...prev,
      battles: prev.battles.filter((b) => b.id !== battleId),
    }));
  };

  const handleUpdatePartsWithAi = async () => {
    setUpdatingParts(true);
    setPartsNotice(null);
    try {
      const response = await fetch('/api/beyblade/update-parts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingNames: store.parts.map((p) => p.name).slice(0, 60),
          focusQuery: aiFocusQuery.trim(),
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        summary?: string;
        parts?: BeyPart[];
      };
      if (!response.ok || !Array.isArray(data.parts)) {
        throw new Error(data.error || 'No se pudo actualizar el catálogo de piezas.');
      }

      const incoming = data.parts;
      setStore((prev) => {
        const merged = [...prev.parts];
        let added = 0;
        let updated = 0;
        for (const item of incoming) {
          const idx = merged.findIndex(
            (existing) =>
              existing.kind === item.kind &&
              existing.name.toLowerCase() === item.name.toLowerCase()
          );
          if (idx >= 0) {
            // Preserve custom user edits if they created it manually
            if (merged[idx].isCustom) continue;
            merged[idx] = {
              ...merged[idx],
              ...item,
              id: merged[idx].id,
              updatedAt: Date.now(),
            };
            updated += 1;
          } else {
            merged.unshift({
              ...item,
              id: item.id || makeId('part'),
              updatedAt: Date.now(),
            });
            added += 1;
          }
        }
        setPartsNotice({
          type: 'ok',
          text: `${data.summary || 'Catálogo actualizado.'} (${added} nuevas, ${updated} actualizadas).`,
        });
        return {
          ...prev,
          parts: merged,
          lastAiPartsUpdateAt: Date.now(),
        };
      });
      setAiFocusQuery('');
    } catch (err) {
      setPartsNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al consultar actualización con IA.',
      });
    } finally {
      setUpdatingParts(false);
    }
  };

  const handleAddManualPart = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPartName.trim();
    if (!name) return;
    const atk = Number(newPartAtk);
    const def = Number(newPartDef);
    const sta = Number(newPartSta);
    const wt = Number(newPartWeight);
    const fAtk = Number(newPartFanAtk);
    const fDef = Number(newPartFanDef);
    const fSta = Number(newPartFanSta);
    const hasFanNums =
      (Number.isFinite(fAtk) && fAtk > 0) ||
      (Number.isFinite(fDef) && fDef > 0) ||
      (Number.isFinite(fSta) && fSta > 0);

    const hasOfficial = newPartOfficialStatus === 'confirmada';
    const part: BeyPart = {
      id: makeId('part'),
      name,
      kind: newPartKind,
      archetype: newPartArch,
      officialStatus: newPartOfficialStatus,
      officialStats: hasOfficial
        ? {
            attack: Number.isFinite(atk) && atk > 0 ? atk : undefined,
            defense: Number.isFinite(def) && def > 0 ? def : undefined,
            stamina: Number.isFinite(sta) && sta > 0 ? sta : undefined,
            weightGrams: Number.isFinite(wt) && wt > 0 ? wt : undefined,
          }
        : undefined,
      fanStats: hasFanNums
        ? {
            attack: Number.isFinite(fAtk) && fAtk > 0 ? fAtk : undefined,
            defense: Number.isFinite(fDef) && fDef > 0 ? fDef : undefined,
            stamina: Number.isFinite(fSta) && fSta > 0 ? fSta : undefined,
            notes: 'Estimación registrada manualmente por la comunidad.',
          }
        : undefined,
      fanBehavior:
        newPartBehavior.trim() ||
        'Pendiente de pruebas de campo: agrega aquí observaciones reales de fricción, X-Dash, retroceso o resistencia al Burst.',
      fanTags: newPartTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 5),
      status: hasOfficial ? 'verificada' : 'en_proceso',
      updatedAt: Date.now(),
      sourceNote: 'Añadida manualmente por el usuario.',
      isCustom: true,
    };

    setStore((prev) => ({ ...prev, parts: [part, ...prev.parts] }));
    setNewPartName('');
    setNewPartAtk('');
    setNewPartDef('');
    setNewPartSta('');
    setNewPartWeight('');
    setNewPartFanAtk('');
    setNewPartFanDef('');
    setNewPartFanSta('');
    setNewPartBehavior('');
    setNewPartTags('');
    setShowPartForm(false);
    setPartsNotice({ type: 'ok', text: `Pieza "${part.name}" añadida al catálogo.` });
  };

  const handleDeletePart = (partId: string) => {
    setStore((prev) => ({
      ...prev,
      parts: prev.parts.filter((p) => p.id !== partId),
    }));
  };

  const updateProfileField = <K extends keyof BeyPhysicalProfile>(
    key: K,
    value: BeyPhysicalProfile[K]
  ) => {
    setStore((prev) => ({
      ...prev,
      physicalProfile: {
        ...prev.physicalProfile,
        [key]: value,
      },
    }));
  };

  const runBeyChat = async (
    channel: 'physical' | 'theory',
    text: string,
    image?: AttachmentImage,
    attachments?: AttachmentFile[]
  ) => {
    const isPhysical = channel === 'physical';
    const currentMsgs = isPhysical ? store.physicalChat : store.theoryChat;
    const userMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'user',
      content: text,
      image: attachments && attachments.length > 0 ? undefined : image,
      attachments,
      createdAt: Date.now(),
    };
    const assistantMsgId = makeId('msg');
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      agentId: isPhysical ? 'beyblade-fisico' : 'beyblade-teoria',
      createdAt: Date.now(),
      isStreaming: true,
    };

    const setChannelMessages = (updater: (msgs: ChatMessage[]) => ChatMessage[]) => {
      setStore((prev) =>
        isPhysical
          ? { ...prev, physicalChat: updater(prev.physicalChat) }
          : { ...prev, theoryChat: updater(prev.theoryChat) }
      );
    };

    setChannelMessages(() => [...currentMsgs, userMsg, placeholder]);

    const controller = new AbortController();
    if (isPhysical) {
      physicalAbortRef.current = controller;
      setPhysicalStreaming(true);
    } else {
      theoryAbortRef.current = controller;
      setTheoryStreaming(true);
    }

    const historyForApi = [...currentMsgs.filter((m) => !m.error), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
      image: m.image,
      attachments: m.attachments,
    }));

    const systemInstruction = isPhysical
      ? buildPhysicalTrainerInstruction(store)
      : buildTheoryCoachInstruction(store);

    const activeSupportMode: 'solo' | 'apoyo' = isPhysical
      ? (store.supportModePhysical === 'apoyo' ? 'apoyo' : 'solo')
      : (store.supportModeTheory === 'apoyo' ? 'apoyo' : 'solo');

    await streamAgentChat(
      isPhysical ? 'beyblade-fisico' : 'beyblade-teoria',
      historyForApi,
      {
        onStatus: (statusMsg) => {
          setChannelMessages((msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId ? { ...m, fallbackNote: statusMsg } : m
            )
          );
        },
        onMeta: (meta) => {
          setChannelMessages((msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? { ...m, servedBy: meta.servedBy, fallbackNote: meta.fallbackNote }
                : m
            )
          );
        },
        onSources: (sources) => {
          setChannelMessages((msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId ? { ...m, sources } : m
            )
          );
        },
        onDelta: (chunk) => {
          setChannelMessages((msgs) =>
            msgs.map((m) => (m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m))
          );
        },
        onError: (message) => {
          setChannelMessages((msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? { ...m, error: message, fallbackNote: undefined, isStreaming: false }
                : m
            )
          );
        },
        onDone: () => {
          setChannelMessages((msgs) =>
            msgs.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    isStreaming: false,
                    fallbackNote:
                      m.fallbackNote && /^(Analizando|Procesando|Consultando|Extrayendo|Integrando|Modo apoyo)/i.test(m.fallbackNote)
                        ? undefined
                        : m.fallbackNote,
                  }
                : m
            )
          );
        },
      },
      controller.signal,
      {
        name: isPhysical ? 'Entrenador Físico Beyblade X' : 'Estratega Beyblade X',
        model: 'gemini-3.5-flash-lite',
        providerId: 'google',
        thinkingLevel: activeSupportMode === 'solo' ? 'minimal' : 'low',
        systemInstruction,
        supportsUrlContext: !isPhysical,
      },
      {
        supportMode: activeSupportMode,
        enableWebSearch: true,
      }
    );

    if (isPhysical) {
      if (physicalAbortRef.current === controller) {
        physicalAbortRef.current = null;
        setPhysicalStreaming(false);
      }
    } else {
      if (theoryAbortRef.current === controller) {
        theoryAbortRef.current = null;
        setTheoryStreaming(false);
      }
    }
  };

  const stopBeyChat = (channel: 'physical' | 'theory') => {
    const isPhysical = channel === 'physical';
    const ref = isPhysical ? physicalAbortRef : theoryAbortRef;
    ref.current?.abort();
    ref.current = null;
    if (isPhysical) {
      setPhysicalStreaming(false);
      setStore((prev) => ({
        ...prev,
        physicalChat: prev.physicalChat.map((m) =>
          m.isStreaming ? { ...m, isStreaming: false } : m
        ),
      }));
    } else {
      setTheoryStreaming(false);
      setStore((prev) => ({
        ...prev,
        theoryChat: prev.theoryChat.map((m) =>
          m.isStreaming ? { ...m, isStreaming: false } : m
        ),
      }));
    }
  };

  const resetBeyChat = (channel: 'physical' | 'theory') => {
    stopBeyChat(channel);
    setStore((prev) =>
      channel === 'physical' ? { ...prev, physicalChat: [] } : { ...prev, theoryChat: [] }
    );
  };

  const tabs: Array<{ id: BeyTab; label: string; icon: typeof Trophy }> = [
    { id: 'combos', label: 'Battle Pass y combos', icon: Trophy },
    { id: 'parts', label: `Piezas (${store.parts.length})`, icon: Swords },
    { id: 'physical', label: 'Chat físico', icon: Dumbbell },
    { id: 'theory', label: 'Chat teórico', icon: BookOpen },
  ];

  const renderChatThread = (
    channel: 'physical' | 'theory',
    messages: ChatMessage[],
    isStreaming: boolean,
    starters: string[],
    emptyTitle: string,
    emptySub: string,
    placeholder: string,
    endRef: React.RefObject<HTMLDivElement | null>
  ) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div className="mx-auto w-full max-w-3xl space-y-5">
          {messages.length === 0 ? (
            <div className="rounded-xl border border-[#E5E5E0] bg-white p-5 dark:border-[#262930] dark:bg-[#16181D]">
              <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                {emptyTitle}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                {emptySub}
              </p>
              <div className="mt-4 grid gap-2">
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => void runBeyChat(channel, prompt)}
                    className="rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3.5 py-2.5 text-left text-xs text-[#141413] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#DCE0E8] dark:hover:bg-[#1E2128]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={
                  msg.role === 'user'
                    ? 'ml-auto flex max-w-[85%] flex-col items-end gap-1'
                    : 'w-full rounded-xl border border-[#E5E5E0] bg-white px-4 py-3 text-sm dark:border-[#262930] dark:bg-[#16181D]'
                }
              >
                {msg.role === 'user' ? (
                  <>
                    <div className="w-full rounded-xl border border-[#E5E5E0] bg-[#EFEFEB] px-4 py-2.5 text-sm text-[#141413] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#F2F3F5]">
                      <AttachmentList image={msg.image} attachments={msg.attachments} />
                      {msg.content && (
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      )}
                    </div>
                    {msg.content && (
                      <SpeakButton id={`bey-u-${msg.id}`} text={msg.content} compact />
                    )}
                  </>
                ) : msg.error ? (
                  <p className="text-xs text-[#B91C1C] dark:text-[#F87171]">{msg.error}</p>
                ) : (
                  <div className="space-y-2">
                    {msg.content ? (
                      <MarkdownRenderer content={msg.content} />
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{msg.fallbackNote || 'Pensando…'}</span>
                      </span>
                    )}
                    {!msg.isStreaming && msg.sources && msg.sources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E5E5E0] pt-2 dark:border-[#262930]">
                        <span className="text-[11px] font-medium text-[#6B6B65] dark:text-[#888E9B]">
                          Fuentes:
                        </span>
                        {msg.sources.slice(0, 6).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[230px] items-center gap-1 rounded-md border border-[#E5E5E0] bg-[#F7F7F5] px-2 py-0.5 text-[11px] text-[#1E40AF] hover:bg-[#EFEFEB] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]"
                          >
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{src.title || src.url.replace(/^https?:\/\//, '')}</span>
                          </a>
                        ))}
                      </div>
                    )}
                    {!msg.isStreaming && msg.content.trim() && (
                      <div className="flex items-center justify-between gap-2 border-t border-[#E5E5E0] pt-2 dark:border-[#262930]">
                        <span className="truncate text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                          {msg.servedBy ? `${msg.servedBy} · ` : ''}
                          {formatDate(msg.createdAt)}
                        </span>
                        <SpeakButton id={`bey-${msg.id}`} text={msg.content} variant="inline" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-[#E5E5E0] bg-[#F7F7F5] dark:border-[#262930] dark:bg-[#0E0F12]">
        <Composer
          placeholder={placeholder}
          isStreaming={isStreaming}
          onSend={(text, image, attachments) =>
            void runBeyChat(channel, text, image, attachments)
          }
          onStop={() => stopBeyChat(channel)}
          footerHint={
            (channel === 'physical' ? store.supportModePhysical : store.supportModeTheory) === 'apoyo'
              ? 'Modo apoyo activo: las 10 IAs colaboran y contrastan fuentes oficiales y de comunidad.'
              : channel === 'physical'
                ? 'Modo solo rápido · Adjunta videos o fotos para análisis colectivo'
                : 'Modo solo rápido · Con búsqueda web oficial y datos de fans'
          }
        />
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#F7F7F5] dark:bg-[#0E0F12]">
      {/* Sub-navigation tabs */}
      <div className="shrink-0 border-b border-[#E5E5E0] bg-white px-4 py-2 sm:px-6 dark:border-[#262930] dark:bg-[#16181D]">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 overflow-x-auto scrollbar-thin">
          <div role="tablist" aria-label="Secciones de Beyblade X" className="flex items-center gap-1">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
                    active
                      ? 'border-[#1E40AF]/45 bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA]/50 dark:bg-[#60A5FA]/15 dark:text-[#60A5FA]'
                      : 'border-transparent text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          {(tab === 'physical' || tab === 'theory') && (
            <div className="flex shrink-0 items-center gap-2">
              <div
                role="group"
                aria-label="Modo de respuesta"
                className="flex items-center rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-0.5 dark:border-[#262930] dark:bg-[#0E0F12]"
              >
                <button
                  type="button"
                  onClick={() =>
                    setStore((prev) =>
                      tab === 'physical'
                        ? { ...prev, supportModePhysical: 'solo' }
                        : { ...prev, supportModeTheory: 'solo' }
                    )
                  }
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    (tab === 'physical' ? store.supportModePhysical : store.supportModeTheory) !== 'apoyo'
                      ? 'bg-white text-[#1E40AF] shadow-xs dark:bg-[#1E2128] dark:text-[#60A5FA]'
                      : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                  }`}
                >
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>Modo solo</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStore((prev) =>
                      tab === 'physical'
                        ? { ...prev, supportModePhysical: 'apoyo' }
                        : { ...prev, supportModeTheory: 'apoyo' }
                    )
                  }
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    (tab === 'physical' ? store.supportModePhysical : store.supportModeTheory) === 'apoyo'
                      ? 'bg-white text-[#1E40AF] shadow-xs dark:bg-[#1E2128] dark:text-[#60A5FA]'
                      : 'text-[#5A5A55] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:text-[#F2F3F5]'
                  }`}
                >
                  <Users className="h-3 w-3 shrink-0" />
                  <span>Modo apoyo</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => resetBeyChat(tab)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] whitespace-nowrap dark:border-[#262930] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Nueva charla</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: Battle Pass & Combos */}
      {tab === 'combos' && (
        <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto w-full max-w-5xl space-y-5">
            {/* Summary KPIs */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Batallas', value: String(metrics.totalBattles) },
                { label: '% Victorias', value: `${metrics.winRatePct}%` },
                {
                  label: 'Shoot Power prom',
                  value: metrics.avgPower ? metrics.avgPower.toLocaleString('es-ES') : '—',
                },
                {
                  label: 'Shoot Power máx',
                  value: metrics.maxPower ? metrics.maxPower.toLocaleString('es-ES') : '—',
                },
                {
                  label: 'RPM máx',
                  value: metrics.maxRpm ? metrics.maxRpm.toLocaleString('es-ES') : '—',
                },
                {
                  label: 'Consistencia',
                  value: metrics.avgConsistency !== null ? `${metrics.avgConsistency}%` : '—',
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-[#E5E5E0] bg-white px-3.5 py-3 dark:border-[#262930] dark:bg-[#16181D]"
                >
                  <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">{kpi.label}</p>
                  <p className="mt-1 text-lg font-semibold tracking-tight text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            {metrics.mostUsedCount > 0 && (
              <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Combo más usado:{' '}
                <strong className="text-[#141413] dark:text-[#F2F3F5]">
                  {metrics.mostUsedCombo}
                </strong>{' '}
                (<span className="tabular-nums">{metrics.mostUsedCount}</span> batallas registradas)
              </p>
            )}

            {/* Battle Pass / Beyblade X App Connector */}
            <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#1E40AF] dark:text-[#60A5FA]" />
                    <h2 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                      Conector Beyblade X y Battle Pass
                    </h2>
                  </div>
                  <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                    El protocolo Bluetooth de la app oficial de Beyblade X y del Beybattle Pass es cerrado y propietario, por lo que no permite lectura automática desde apps independientes. Aquí puedes probar el escáner experimental, importar tus datos (CSV, JSON o texto) o registrar tus lanzamientos al instante.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={btScanning}
                    onClick={() => void handleBluetoothScan()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] disabled:opacity-50 whitespace-nowrap dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                  >
                    {btScanning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Bluetooth className="h-3.5 w-3.5" />
                    )}
                    <span>Bluetooth (experimental)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowImport((v) => !v);
                      setImportNotice(null);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EFEFEB] whitespace-nowrap dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Importar CSV / JSON</span>
                  </button>
                </div>
              </div>

              {btStatus && (
                <div
                  role="status"
                  className="rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 py-2 text-xs text-[#3A3A36] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#C7CBD4]"
                >
                  {btStatus}
                </div>
              )}

              {showImport && (
                <div className="space-y-2.5 border-t border-[#E5E5E0] pt-3 dark:border-[#262930]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-[#141413] dark:text-[#F2F3F5]">
                      Pega líneas CSV, JSON o texto copiado de tus pruebas:
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#E5E5E0] px-2.5 py-1 text-[11.5px] font-medium text-[#1E40AF] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#60A5FA] dark:hover:bg-[#1E2128]">
                      <span>Cargar archivo (.csv / .json / .txt)</span>
                      <input
                        type="file"
                        accept=".csv,.json,.txt,text/plain,application/json"
                        onChange={handleImportFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={4}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={`Ejemplo CSV:\nWizard Rod 9-60B, victoria, 10850, 14200, 91\nPhoenix Wing 3-60R, derrota, 12100, 15400, 84`}
                    className="w-full rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 font-mono text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleImportData}
                      className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-3.5 text-xs font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                    >
                      Importar registros
                    </button>
                    {importNotice && (
                      <span className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                        {importNotice}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Quick battle / launch registration */}
            <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
              <h2 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                Registrar batalla o lanzamiento
              </h2>
              <form onSubmit={handleAddBattle} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {store.combos.length > 0 ? (
                  <select
                    value={battleComboId}
                    onChange={(e) => setBattleComboId(e.target.value)}
                    className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="">Combo manual…</option>
                    {store.combos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={battleCustomCombo}
                    onChange={(e) => setBattleCustomCombo(e.target.value)}
                    placeholder="Combo (ej. Phoenix Wing 3-60R)"
                    className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                )}

                {store.combos.length > 0 && !battleComboId && (
                  <input
                    type="text"
                    value={battleCustomCombo}
                    onChange={(e) => setBattleCustomCombo(e.target.value)}
                    placeholder="Nombre del combo"
                    className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                )}

                <select
                  value={battleResult}
                  onChange={(e) => setBattleResult(e.target.value as BeyBattleRecord['result'])}
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                >
                  <option value="victoria">Victoria</option>
                  <option value="derrota">Derrota</option>
                  <option value="empate">Empate</option>
                </select>

                <select
                  value={battleFinish}
                  onChange={(e) =>
                    setBattleFinish(e.target.value as NonNullable<BeyBattleRecord['finishType']>)
                  }
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                >
                  {FINISH_TYPES.map((f) => (
                    <option key={f} value={f}>
                      Final: {f}
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min={0}
                  value={battlePower}
                  onChange={(e) => setBattlePower(e.target.value)}
                  placeholder="Shoot Power (ej. 11200)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <input
                  type="number"
                  min={0}
                  value={battleRpm}
                  onChange={(e) => setBattleRpm(e.target.value)}
                  placeholder="RPM (ej. 14800)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={battleVelocity}
                  onChange={(e) => setBattleVelocity(e.target.value)}
                  placeholder="Velocidad m/s (opcional)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <input
                  type="number"
                  min={0}
                  max={100}
                  value={battleConsistency}
                  onChange={(e) => setBattleConsistency(e.target.value)}
                  placeholder="Consistencia % (0-100)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <input
                  type="text"
                  value={battleOpponent}
                  onChange={(e) => setBattleOpponent(e.target.value)}
                  placeholder="Rival / combo rival (opcional)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <input
                  type="text"
                  value={battleNotes}
                  onChange={(e) => setBattleNotes(e.target.value)}
                  placeholder="Notas (ángulo, inclinación, estadio)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] sm:col-span-2 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />

                <button
                  type="submit"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] whitespace-nowrap dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Guardar registro</span>
                </button>
              </form>
            </section>

            {/* Saved Combos */}
            <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                  Combos guardados ({store.combos.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setShowComboForm((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] whitespace-nowrap dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{showComboForm ? 'Cerrar' : 'Nuevo combo'}</span>
                </button>
              </div>

              {showComboForm && (
                <form
                  onSubmit={handleAddCombo}
                  className="space-y-3 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3.5 dark:border-[#262930] dark:bg-[#0E0F12]"
                >
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1">
                      <label className="flex items-center justify-between text-[11px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                        <span>Blade *</span>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomBladeInput((v) => !v);
                            setComboBlade('');
                          }}
                          className="text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                        >
                          {customBladeInput ? 'Elegir lista' : 'Escribir otra'}
                        </button>
                      </label>
                      {customBladeInput ? (
                        <input
                          type="text"
                          required
                          value={comboBlade}
                          onChange={(e) => setComboBlade(e.target.value)}
                          placeholder="Escribe cualquier Blade…"
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        />
                      ) : (
                        <select
                          required
                          value={comboBlade}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setCustomBladeInput(true);
                              setComboBlade('');
                            } else {
                              setComboBlade(e.target.value);
                            }
                          }}
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        >
                          <option value="">Selecciona un Blade…</option>
                          {bladeNames.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                          <option value="__custom__">+ Escribir otra pieza…</option>
                        </select>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="flex items-center justify-between text-[11px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                        <span>Ratchet *</span>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomRatchetInput((v) => !v);
                            setComboRatchet('');
                          }}
                          className="text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                        >
                          {customRatchetInput ? 'Elegir lista' : 'Escribir otro'}
                        </button>
                      </label>
                      {customRatchetInput ? (
                        <input
                          type="text"
                          required
                          value={comboRatchet}
                          onChange={(e) => setComboRatchet(e.target.value)}
                          placeholder="Ej. 3-60, 4-55…"
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        />
                      ) : (
                        <select
                          required
                          value={comboRatchet}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setCustomRatchetInput(true);
                              setComboRatchet('');
                            } else {
                              setComboRatchet(e.target.value);
                            }
                          }}
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        >
                          <option value="">Selecciona un Ratchet…</option>
                          {ratchetNames.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                          <option value="__custom__">+ Escribir otra pieza…</option>
                        </select>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="flex items-center justify-between text-[11px] font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
                        <span>Bit (punta) *</span>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomBitInput((v) => !v);
                            setComboBit('');
                          }}
                          className="text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                        >
                          {customBitInput ? 'Elegir lista' : 'Escribir otra'}
                        </button>
                      </label>
                      {customBitInput ? (
                        <input
                          type="text"
                          required
                          value={comboBit}
                          onChange={(e) => setComboBit(e.target.value)}
                          placeholder="Ej. LR (Low Rush)…"
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        />
                      ) : (
                        <select
                          required
                          value={comboBit}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setCustomBitInput(true);
                              setComboBit('');
                            } else {
                              setComboBit(e.target.value);
                            }
                          }}
                          className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                        >
                          <option value="">Selecciona un Bit…</option>
                          {bitNames.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                          <option value="__custom__">+ Escribir otra pieza…</option>
                        </select>
                      )}
                    </div>

                    <input
                      type="text"
                      value={comboLabel}
                      onChange={(e) => setComboLabel(e.target.value)}
                      placeholder="Nombre corto (opcional)"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                    />
                    <select
                      value={comboArchetype}
                      onChange={(e) => setComboArchetype(e.target.value as BeyArchetype)}
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                    >
                      {ARCHETYPES.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={comboNotes}
                      onChange={(e) => setComboNotes(e.target.value)}
                      placeholder="Rol / lanzamiento ideal"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                    />
                  </div>

                  {/* Live Combined Stats Preview (Official + Community/Fans) */}
                  {(comboBlade.trim() || comboRatchet.trim() || comboBit.trim()) && (
                    <div className="space-y-2.5 rounded-lg border border-[#E5E5E0] bg-white p-3 text-xs dark:border-[#262930] dark:bg-[#16181D]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                          Vista previa de estadísticas (oficial + comunidad/fans)
                        </span>
                        {liveComboStats.combined.weightGrams > 0 && (
                          <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                            Peso oficial aprox: {liveComboStats.combined.weightGrams} g
                          </span>
                        )}
                      </div>

                      {liveComboStats.combined.hasAnyData ? (
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="rounded-md border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-2 dark:border-[#262930] dark:bg-[#0E0F12]">
                            <p className="text-[10.5px] font-medium text-[#6B6B65] dark:text-[#888E9B]">
                              Resultado combinado
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-semibold text-[#1E40AF] tabular-nums dark:text-[#60A5FA]">
                              ATK {liveComboStats.combined.attack} · DEF {liveComboStats.combined.defense} · STA {liveComboStats.combined.stamina}
                            </p>
                          </div>
                          <div className="rounded-md border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-2 dark:border-[#262930] dark:bg-[#0E0F12]">
                            <p className="text-[10.5px] font-medium text-[#6B6B65] dark:text-[#888E9B]">
                              Solo oficial ({liveComboStats.official.confirmedCount} conf.)
                            </p>
                            <p className="mt-0.5 font-mono text-xs text-[#141413] tabular-nums dark:text-[#DCE0E8]">
                              ATK {liveComboStats.official.attack} · DEF {liveComboStats.official.defense} · STA {liveComboStats.official.stamina}
                            </p>
                          </div>
                          <div className="rounded-md border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-2 dark:border-[#262930] dark:bg-[#0E0F12]">
                            <p className="text-[10.5px] font-medium text-[#6B6B65] dark:text-[#888E9B]">
                              Solo comunidad/fans ({liveComboStats.fan.count} pzs)
                            </p>
                            <p className="mt-0.5 font-mono text-xs text-[#141413] tabular-nums dark:text-[#DCE0E8]">
                              ATK {liveComboStats.fan.attack} · DEF {liveComboStats.fan.defense} · STA {liveComboStats.fan.stamina}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11.5px] text-[#6B6B65] dark:text-[#888E9B]">
                          Aún no hay estadísticas registradas para estas piezas. Puedes guardar el combo igualmente y pedirle a la IA que las actualice.
                        </p>
                      )}

                      {(liveComboStats.fan.avgBurstControl !== null ||
                        liveComboStats.fan.avgDashControl !== null) && (
                        <p className="font-mono text-[11px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                          Control comunidad:{' '}
                          {liveComboStats.fan.avgBurstControl !== null
                            ? `Anti-Burst ${liveComboStats.fan.avgBurstControl}/100`
                            : ''}
                          {liveComboStats.fan.avgBurstControl !== null &&
                          liveComboStats.fan.avgDashControl !== null
                            ? ' · '
                            : ''}
                          {liveComboStats.fan.avgDashControl !== null
                            ? `Control X-Dash ${liveComboStats.fan.avgDashControl}/100`
                            : ''}
                        </p>
                      )}

                      {liveComboStats.pendingParts.length > 0 && (
                        <p className="text-[11px] text-[#92400E] dark:text-[#FCD34D]">
                          Oficial <strong>En proceso</strong>: {liveComboStats.pendingParts.join(', ')} (mostrando estimaciones de fans).
                        </p>
                      )}
                      {liveComboStats.unknownParts.length > 0 && (
                        <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                          Sin ficha aún en catálogo: {liveComboStats.unknownParts.join(', ')}.
                        </p>
                      )}

                      <div className="space-y-1 border-t border-[#E5E5E0] pt-2 text-[11px] leading-relaxed text-[#3A3A36] dark:border-[#262930] dark:text-[#C7CBD4]">
                        {[
                          { label: 'Blade', part: liveComboStats.blade },
                          { label: 'Ratchet', part: liveComboStats.ratchet },
                          { label: 'Bit', part: liveComboStats.bit },
                        ]
                          .filter((x): x is { label: string; part: BeyPart } => Boolean(x.part))
                          .map(({ label, part }) => (
                            <p key={part.id}>
                              <strong className="text-[#141413] dark:text-[#F2F3F5]">
                                {label} ({part.name}):
                              </strong>{' '}
                              {part.fanBehavior}
                            </p>
                          ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <button
                      type="submit"
                      className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                    >
                      Guardar combo
                    </button>
                  </div>
                </form>
              )}

              {store.combos.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#6B6B65] dark:text-[#888E9B]">
                  Aún no has guardado combos. Añade tu primer combo para llevar victorias, derrotas y usarlo en el chat teórico.
                </p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {store.combos.map((combo) => {
                    const total = combo.wins + combo.losses + combo.draws;
                    const rate = total > 0 ? Math.round((combo.wins / total) * 100) : 0;
                    const cStats = computeComboStats(
                      combo.bladeName,
                      combo.ratchetName,
                      combo.bitName,
                      store.parts
                    );
                    return (
                      <div
                        key={combo.id}
                        className="flex flex-col justify-between gap-2.5 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-3 dark:border-[#262930] dark:bg-[#0E0F12]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                              {combo.label}
                            </p>
                            <p className="text-[11.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
                              {combo.bladeName} · {combo.ratchetName} · {combo.bitName} ({combo.archetype})
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCombo(combo.id)}
                            aria-label={`Eliminar ${combo.label}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B65] hover:bg-[#E5E5E0] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#262930] dark:hover:text-[#F87171]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {cStats.combined.hasAnyData && (
                          <p className="font-mono text-[11px] text-[#1E40AF] tabular-nums dark:text-[#60A5FA]">
                            Combinado: ATK {cStats.combined.attack} · DEF {cStats.combined.defense} · STA {cStats.combined.stamina}
                            {cStats.combined.weightGrams > 0 ? ` · ${cStats.combined.weightGrams}g` : ''}
                          </p>
                        )}
                        {combo.notes && (
                          <p className="text-xs text-[#3A3A36] dark:text-[#C7CBD4]">{combo.notes}</p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E0] pt-2 dark:border-[#262930]">
                          <span className="font-mono text-[11.5px] text-[#141413] tabular-nums dark:text-[#F2F3F5]">
                            {combo.wins}V · {combo.losses}D · {combo.draws}E ({rate}%)
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleQuickComboStat(combo.id, 'wins')}
                              className="h-7 rounded-md border border-[#15803D]/35 bg-[#F0FDF4] px-2 text-[11px] font-medium text-[#166534] hover:bg-[#DCFCE7] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]"
                            >
                              +1 V
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickComboStat(combo.id, 'losses')}
                              className="h-7 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] px-2 text-[11px] font-medium text-[#991B1B] hover:bg-[#FEE2E2] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
                            >
                              +1 D
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recent Battle History */}
            <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
              <h2 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                Historial de batallas y lanzamientos ({store.battles.length})
              </h2>
              {store.battles.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#6B6B65] dark:text-[#888E9B]">
                  Sin registros todavía. Añade una batalla o importa tus datos del Battle Pass.
                </p>
              ) : (
                <div className="divide-y divide-[#E5E5E0] dark:divide-[#262930]">
                  {store.battles.slice(0, 30).map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#141413] dark:text-[#F2F3F5]">
                            {b.comboLabel}
                          </span>
                          <span
                            className={`font-medium ${
                              b.result === 'victoria'
                                ? 'text-[#15803D] dark:text-[#4ADE80]'
                                : b.result === 'derrota'
                                  ? 'text-[#B91C1C] dark:text-[#F87171]'
                                  : 'text-[#6B6B65] dark:text-[#9CA1AD]'
                            }`}
                          >
                            {b.result.toUpperCase()}
                            {b.finishType ? ` · ${b.finishType}` : ''}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[#5A5A55] tabular-nums dark:text-[#9CA1AD]">
                          {[
                            b.launchPower ? `Power ${b.launchPower.toLocaleString('es-ES')}` : null,
                            b.rpm ? `${b.rpm.toLocaleString('es-ES')} RPM` : null,
                            b.velocityMs ? `${b.velocityMs} m/s` : null,
                            b.consistencyPct !== undefined ? `Cons. ${b.consistencyPct}%` : null,
                            b.opponent ? `vs ${b.opponent}` : null,
                            formatDate(b.createdAt),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {b.notes && (
                          <p className="mt-0.5 text-[11.5px] text-[#6B6B65] dark:text-[#888E9B]">
                            {b.notes}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBattle(b.id)}
                        aria-label="Eliminar registro de batalla"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B65] hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Parts Database (Official + Fan Behavior + En proceso) */}
      {tab === 'parts' && (
        <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto w-full max-w-5xl space-y-4">
            {/* AI Updater Bar */}
            <section className="space-y-3 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#1E40AF] dark:text-[#60A5FA]" />
                  <h2 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                    Actualizar piezas y comportamiento real con IA
                  </h2>
                </div>
                {store.lastAiPartsUpdateAt && (
                  <span className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                    Última actualización: {formatDate(store.lastAiPartsUpdateAt)}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
                Separa estadísticas oficiales confirmadas de piezas aún marcadas como <strong>En proceso</strong>, e incorpora el comportamiento real observado en batallas por la comunidad (especialmente puntas/bits).
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={aiFocusQuery}
                  onChange={(e) => setAiFocusQuery(e.target.value)}
                  placeholder="Opcional: pieza o línea reciente (ej. CX, Elevate, Impact Drake…)"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <button
                  type="button"
                  disabled={updatingParts}
                  onClick={() => void handleUpdatePartsWithAi()}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] disabled:opacity-50 whitespace-nowrap dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                >
                  {updatingParts ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{updatingParts ? 'Actualizando…' : 'Actualizar piezas con IA'}</span>
                </button>
              </div>
              {partsNotice && (
                <p
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    partsNotice.type === 'ok'
                      ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]'
                      : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]'
                  }`}
                >
                  {partsNotice.text}
                </p>
              )}
            </section>

            {/* Filter & Manual Add Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B65]" />
                <input
                  type="text"
                  value={partQuery}
                  onChange={(e) => setPartQuery(e.target.value)}
                  placeholder="Buscar blade, ratchet, bit o comportamiento…"
                  className="h-9 w-full rounded-lg border border-[#E5E5E0] bg-white pl-8 pr-3 text-xs text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
                />
              </div>

              <select
                value={partKindFilter}
                onChange={(e) => setPartKindFilter(e.target.value as 'todos' | BeyPartKind)}
                className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
              >
                <option value="todos">Tipo: Todos</option>
                <option value="blade">Blades</option>
                <option value="ratchet">Ratchets</option>
                <option value="bit">Bits (puntas)</option>
              </select>

              <select
                value={partStatusFilter}
                onChange={(e) => setPartStatusFilter(e.target.value as 'todos' | BeyPartStatus)}
                className="h-9 rounded-lg border border-[#E5E5E0] bg-white px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5]"
              >
                <option value="todos">Estado: Todas</option>
                <option value="verificada">Verificada</option>
                <option value="comunidad">Comunidad</option>
                <option value="en_proceso">En proceso</option>
              </select>

              <button
                type="button"
                onClick={() => setShowPartForm((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] whitespace-nowrap dark:border-[#262930] dark:bg-[#16181D] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showPartForm ? 'Cerrar' : 'Añadir pieza'}</span>
              </button>
            </div>

            {showPartForm && (
              <form
                onSubmit={handleAddManualPart}
                className="grid gap-2.5 rounded-xl border border-[#E5E5E0] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#262930] dark:bg-[#16181D]"
              >
                <input
                  type="text"
                  required
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  placeholder="Nombre de la pieza *"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <select
                  value={newPartKind}
                  onChange={(e) => setNewPartKind(e.target.value as BeyPartKind)}
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                >
                  <option value="blade">Blade</option>
                  <option value="ratchet">Ratchet</option>
                  <option value="bit">Bit (punta)</option>
                </select>
                <select
                  value={newPartArch}
                  onChange={(e) => setNewPartArch(e.target.value as BeyArchetype)}
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                >
                  {ARCHETYPES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <select
                  value={newPartOfficialStatus}
                  onChange={(e) =>
                    setNewPartOfficialStatus(e.target.value as 'confirmada' | 'en_proceso')
                  }
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                >
                  <option value="en_proceso">Oficial: En proceso</option>
                  <option value="confirmada">Oficial: Confirmada</option>
                </select>

                {newPartOfficialStatus === 'confirmada' && (
                  <>
                    <input
                      type="number"
                      min={0}
                      value={newPartAtk}
                      onChange={(e) => setNewPartAtk(e.target.value)}
                      placeholder="ATK oficial"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newPartDef}
                      onChange={(e) => setNewPartDef(e.target.value)}
                      placeholder="DEF oficial"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newPartSta}
                      onChange={(e) => setNewPartSta(e.target.value)}
                      placeholder="STA oficial"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={newPartWeight}
                      onChange={(e) => setNewPartWeight(e.target.value)}
                      placeholder="Peso (g)"
                      className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                    />
                  </>
                )}

                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newPartFanAtk}
                  onChange={(e) => setNewPartFanAtk(e.target.value)}
                  placeholder="ATK fans (0-100)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newPartFanDef}
                  onChange={(e) => setNewPartFanDef(e.target.value)}
                  placeholder="DEF fans (0-100)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newPartFanSta}
                  onChange={(e) => setNewPartFanSta(e.target.value)}
                  placeholder="STA fans (0-100)"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs tabular-nums dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <input
                  type="text"
                  value={newPartTags}
                  onChange={(e) => setNewPartTags(e.target.value)}
                  placeholder="Etiquetas separadas por coma"
                  className="h-9 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <textarea
                  rows={2}
                  value={newPartBehavior}
                  onChange={(e) => setNewPartBehavior(e.target.value)}
                  placeholder="Comportamiento real en batallas (fricción, X-Dash, Burst, LAD, inclinación…)"
                  className="rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] p-2.5 text-xs text-[#141413] sm:col-span-2 lg:col-span-4 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                />
                <div className="sm:col-span-2 lg:col-span-4">
                  <button
                    type="submit"
                    className="inline-flex h-8 items-center rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                  >
                    Guardar pieza
                  </button>
                </div>
              </form>
            )}

            {/* Parts grid */}
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredParts.map((part) => (
                <article
                  key={part.id}
                  className="flex flex-col gap-2.5 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
                        {part.name}
                      </p>
                      <p className="text-[11.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
                        {part.kind === 'blade' ? 'Blade' : part.kind === 'ratchet' ? 'Ratchet' : 'Bit (punta)'} · {part.archetype}
                        {part.releaseInfo ? ` · ${part.releaseInfo}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {part.officialStatus === 'en_proceso' ? (
                        <span className="rounded-md border border-[#D97706]/40 bg-[#FFFBEB] px-2 py-0.5 text-[10.5px] font-semibold text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#451A03]/45 dark:text-[#FCD34D]">
                          En proceso
                        </span>
                      ) : (
                        <span className="rounded-md border border-[#15803D]/35 bg-[#F0FDF4] px-2 py-0.5 text-[10.5px] font-medium text-[#166534] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]">
                          Oficial
                        </span>
                      )}
                      {part.isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeletePart(part.id)}
                          aria-label={`Eliminar ${part.name}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B6B65] hover:bg-[#EFEFEB] hover:text-[#B91C1C] dark:text-[#888E9B] dark:hover:bg-[#1E2128] dark:hover:text-[#F87171]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Official + Community/Fan Stats Block */}
                  <div className="space-y-1.5 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 py-2 text-[11.5px] dark:border-[#262930] dark:bg-[#0E0F12]">
                    {part.officialStatus === 'en_proceso' ? (
                      <p className="text-[#92400E] dark:text-[#FCD34D]">
                        Oficial: <strong>En proceso</strong> (pendiente de confirmación).
                      </p>
                    ) : (
                      <p className="font-mono text-[#141413] tabular-nums dark:text-[#DCE0E8]">
                        <span className="font-sans font-semibold text-[#5A5A55] dark:text-[#9CA1AD]">Oficial: </span>
                        {[
                          part.officialStats?.attack !== undefined ? `ATK ${part.officialStats.attack}` : null,
                          part.officialStats?.defense !== undefined ? `DEF ${part.officialStats.defense}` : null,
                          part.officialStats?.stamina !== undefined ? `STA ${part.officialStats.stamina}` : null,
                          part.officialStats?.weightGrams !== undefined ? `${part.officialStats.weightGrams} g` : null,
                          part.officialStats?.burstResistance ? `Burst: ${part.officialStats.burstResistance}` : null,
                          part.officialStats?.dash ? `Dash: ${part.officialStats.dash}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Confirmada sin desglose numérico'}
                      </p>
                    )}
                    {part.fanStats &&
                      (part.fanStats.attack !== undefined ||
                        part.fanStats.defense !== undefined ||
                        part.fanStats.stamina !== undefined) && (
                        <p className="font-mono text-[#1E40AF] tabular-nums dark:text-[#60A5FA]">
                          <span className="font-sans font-semibold">Fans: </span>
                          {[
                            part.fanStats.attack !== undefined ? `ATK ${part.fanStats.attack}` : null,
                            part.fanStats.defense !== undefined ? `DEF ${part.fanStats.defense}` : null,
                            part.fanStats.stamina !== undefined ? `STA ${part.fanStats.stamina}` : null,
                            part.fanStats.burstControl !== undefined ? `Burst ${part.fanStats.burstControl}/100` : null,
                            part.fanStats.dashControl !== undefined ? `Dash ${part.fanStats.dashControl}/100` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                  </div>

                  {/* Real Fan / Battle Behavior */}
                  <div className="space-y-1 text-xs leading-relaxed text-[#3A3A36] dark:text-[#C7CBD4]">
                    <p className="text-[11px] font-semibold text-[#5A5A55] dark:text-[#9CA1AD]">
                      Comportamiento real (pruebas / comunidad)
                    </p>
                    <p>{part.fanBehavior}</p>
                  </div>

                  {part.fanTags.length > 0 && (
                    <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
                      {part.fanTags.join(' · ')}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Dedicated Physical Trainer Chat */}
      {tab === 'physical' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Compact collapsible profile & safety header */}
          <div className="shrink-0 border-b border-[#E5E5E0] bg-white px-4 py-2.5 sm:px-6 dark:border-[#262930] dark:bg-[#16181D]">
            <div className="mx-auto w-full max-w-3xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowProfileEditor((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141413] hover:text-[#1E40AF] dark:text-[#F2F3F5] dark:hover:text-[#60A5FA]"
                >
                  <Dumbbell className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />
                  <span>
                    Perfil físico ({store.physicalProfile.playstyle} · {store.physicalProfile.launcherType})
                  </span>
                  {showProfileEditor ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                <span className="inline-flex items-center gap-1 text-[11px] text-[#92400E] dark:text-[#FCD34D]">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>Orientación informativa: ante dolor, detente y consulta a un profesional.</span>
                </span>
              </div>

              {showProfileEditor && (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <select
                    value={store.physicalProfile.playstyle}
                    onChange={(e) => updateProfileField('playstyle', e.target.value as BeyArchetype)}
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    {ARCHETYPES.map((a) => (
                      <option key={a} value={a}>
                        Estilo: {a}
                      </option>
                    ))}
                  </select>
                  <select
                    value={store.physicalProfile.launcherType}
                    onChange={(e) =>
                      updateProfileField(
                        'launcherType',
                        e.target.value as BeyPhysicalProfile['launcherType']
                      )
                    }
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="Cuerda (String)">Cuerda (String)</option>
                    <option value="Cordón dentado (Ripcord)">Cordón dentado (Ripcord)</option>
                    <option value="Ambos">Ambos lanzadores</option>
                  </select>
                  <select
                    value={store.physicalProfile.dominantArm}
                    onChange={(e) =>
                      updateProfileField(
                        'dominantArm',
                        e.target.value as BeyPhysicalProfile['dominantArm']
                      )
                    }
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  >
                    <option value="Derecha">Brazo: Derecha</option>
                    <option value="Izquierda">Brazo: Izquierda</option>
                    <option value="Ambidiestro">Ambidiestro</option>
                  </select>
                  <input
                    type="text"
                    value={store.physicalProfile.weeklyDays}
                    onChange={(e) => updateProfileField('weeklyDays', e.target.value)}
                    placeholder="Días/semana"
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                  <input
                    type="text"
                    value={store.physicalProfile.equipment}
                    onChange={(e) => updateProfileField('equipment', e.target.value)}
                    placeholder="Equipo disponible"
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] sm:col-span-2 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                  <input
                    type="text"
                    value={store.physicalProfile.goals}
                    onChange={(e) => updateProfileField('goals', e.target.value)}
                    placeholder="Objetivo físico principal"
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] sm:col-span-2 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                  <input
                    type="text"
                    value={store.physicalProfile.limitations}
                    onChange={(e) => updateProfileField('limitations', e.target.value)}
                    placeholder="Molestias o lesiones a cuidar (opcional)"
                    className="h-8 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 text-xs text-[#141413] sm:col-span-2 lg:col-span-4 dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5]"
                  />
                </div>
              )}
            </div>
          </div>

          {renderChatThread(
            'physical',
            store.physicalChat,
            physicalStreaming,
            PHYSICAL_STARTERS,
            'Entrenador físico adaptado a tu Beyblade X',
            'Tu historial de Shoot Power, RPM, estilo de juego y tipo de lanzador se envían automáticamente para diseñar rutinas enfocadas en muñeca, antebrazo, hombro, escápula y core rotacional.',
            'Describe cómo quieres entrenar o adjunta una foto de tu postura…',
            physicalEndRef
          )}
        </div>
      )}

      {/* TAB 4: Dedicated Theory & Combos Chat */}
      {tab === 'theory' &&
        renderChatThread(
          'theory',
          store.theoryChat,
          theoryStreaming,
          THEORY_STARTERS,
          'Entrenamiento teórico de batallas y combos',
          'Esta charla conoce tus combos guardados, tus métricas del Battle Pass y el catálogo actualizado (diferenciando estadísticas oficiales confirmadas, piezas en proceso y comportamiento real de las puntas).',
          'Pregunta sobre sinergias, counters, ángulos de lanzamiento o piezas nuevas…',
          theoryEndRef
        )}
    </div>
  );
}
