import type { ChatMessage } from '../shared/types';

export type BeyPartKind = 'blade' | 'ratchet' | 'bit';
export type BeyArchetype = 'Ataque' | 'Defensa' | 'Resistencia' | 'Equilibrio';
export type BeyPartStatus = 'verificada' | 'comunidad' | 'en_proceso';

export interface BeyPartOfficialStats {
  attack?: number;
  defense?: number;
  stamina?: number;
  weightGrams?: number;
  burstResistance?: string;
  dash?: string;
  notes?: string;
}

export interface BeyPartFanStats {
  attack?: number;
  defense?: number;
  stamina?: number;
  burstControl?: number; // 0-100 community rating
  dashControl?: number; // 0-100 community rating
  notes?: string;
}

export interface BeyPart {
  id: string;
  name: string;
  kind: BeyPartKind;
  archetype: BeyArchetype;
  releaseInfo?: string;
  officialStatus: 'confirmada' | 'en_proceso';
  officialStats?: BeyPartOfficialStats;
  fanStats?: BeyPartFanStats;
  fanBehavior: string;
  fanTags: string[];
  status: BeyPartStatus;
  updatedAt: number;
  sourceNote?: string;
  isCustom?: boolean;
}

export interface BeyCombo {
  id: string;
  label: string;
  bladeName: string;
  ratchetName: string;
  bitName: string;
  archetype: BeyArchetype;
  notes: string;
  wins: number;
  losses: number;
  draws: number;
  createdAt: number;
}

export interface BeyBattleRecord {
  id: string;
  comboId?: string;
  comboLabel: string;
  result: 'victoria' | 'derrota' | 'empate';
  finishType?: 'Xtreme' | 'Over' | 'Burst' | 'Spin' | 'Otro';
  opponent?: string;
  launchPower?: number; // e.g., Battle Pass Shoot Power (0-18000+)
  rpm?: number;
  velocityMs?: number;
  consistencyPct?: number; // 0-100
  source: 'manual' | 'import' | 'bluetooth';
  notes?: string;
  createdAt: number;
}

export interface BeyPhysicalProfile {
  playstyle: BeyArchetype;
  launcherType: 'Cuerda (String)' | 'Cordón dentado (Ripcord)' | 'Ambos';
  dominantArm: 'Derecha' | 'Izquierda' | 'Ambidiestro';
  experienceLevel: 'Principiante' | 'Intermedio' | 'Competitivo';
  ageRange?: string;
  heightCm?: string;
  weightKg?: string;
  weeklyDays: string;
  equipment: string;
  goals: string;
  limitations: string;
}

export interface BeyStoreData {
  parts: BeyPart[];
  combos: BeyCombo[];
  battles: BeyBattleRecord[];
  physicalProfile: BeyPhysicalProfile;
  physicalChat: ChatMessage[];
  theoryChat: ChatMessage[];
  lastAiPartsUpdateAt: number | null;
  supportModePhysical?: 'solo' | 'apoyo';
  supportModeTheory?: 'solo' | 'apoyo';
}

const STORAGE_KEY = 'nexus.beyblade.v1';

export const DEFAULT_PHYSICAL_PROFILE: BeyPhysicalProfile = {
  playstyle: 'Ataque',
  launcherType: 'Cuerda (String)',
  dominantArm: 'Derecha',
  experienceLevel: 'Intermedio',
  ageRange: '',
  heightCm: '',
  weightKg: '',
  weeklyDays: '3-4 días',
  equipment: 'Peso corporal, mancuernas ligeras o banda elástica',
  goals: 'Aumentar fuerza explosiva de lanzamiento, velocidad de tirón y consistencia en torneos.',
  limitations: '',
};

const SEED_TIME = 1767000000000;

export const SEED_BEY_PARTS: BeyPart[] = [
  // BLADES
  {
    id: 'blade-wizard-rod',
    name: 'Wizard Rod',
    kind: 'blade',
    archetype: 'Resistencia',
    officialStatus: 'confirmada',
    officialStats: { attack: 15, defense: 30, stamina: 55, weightGrams: 35.4 },
    fanStats: { attack: 20, defense: 42, stamina: 68, burstControl: 80, dashControl: 55, notes: 'Consenso meta S-tier en resistencia.' },
    fanBehavior:
      'Referencia competitiva en resistencia por su distribución circular de peso hacia el borde exterior. Absorbe impactos y mantiene giro largo; vulnerable si recibe golpes fuertes descentrados de Blades de ataque pesado.',
    fanTags: ['Meta S-tier', 'Giro largo', 'Bajo retroceso'],
    status: 'verificada',
    updatedAt: SEED_TIME,
    sourceNote: 'Datos base de catálogo y consenso de torneos.',
  },
  {
    id: 'blade-phoenix-wing',
    name: 'Phoenix Wing (Soar Phoenix)',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 65, defense: 25, stamina: 10, weightGrams: 38.2 },
    fanStats: { attack: 68, defense: 32, stamina: 24, burstControl: 72, dashControl: 66, notes: 'Mayor masa efectiva de la línea estándar.' },
    fanBehavior:
      'Gran peso y recubrimiento metálico pintado que genera golpes secos y alto poder de KO/Over. Mantiene estabilidad decente incluso al desgastarse ligeramente el contacto; pierde eficiencia con puntas demasiado pasivas.',
    fanTags: ['Alto peso', 'KO potente', 'Versátil'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-dran-buster',
    name: 'Dran Buster',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 70, defense: 20, stamina: 10, weightGrams: 36.8 },
    fanStats: { attack: 76, defense: 18, stamina: 12, burstControl: 58, dashControl: 52, notes: 'Pico de impacto altísimo, baja stamina.' },
    fanBehavior:
      'Diseño asimétrico de una sola cuchilla principal pensado para remates tempranos. Explosividad extrema en los primeros 15 segundos, pero sufre desequilibrio y caída rápida de resistencia si falla los primeros impactos.',
    fanTags: ['Glass cannon', 'Un solo golpe', 'Alto riesgo'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-cobalt-dragoon',
    name: 'Cobalt Dragoon',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 60, defense: 15, stamina: 25, weightGrams: 37.9 },
    fanStats: { attack: 58, defense: 28, stamina: 44, burstControl: 68, dashControl: 64, notes: 'Rinde por encima en giro opuesto con Elevate.' },
    fanBehavior:
      'Blade de giro izquierdo capaz de robar giro en enfrentamientos opuestos cuando se combina con puntas estables de baja fricción (como Elevate). Con puntas agresivas se comporta como atacante de presión constante.',
    fanTags: ['Giro izquierdo', 'Spin steal', 'Meta'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-silver-wolf',
    name: 'Silver Wolf',
    kind: 'blade',
    archetype: 'Resistencia',
    officialStatus: 'confirmada',
    officialStats: { attack: 15, defense: 35, stamina: 50, weightGrams: 36.9 },
    fanStats: { attack: 18, defense: 46, stamina: 58, burstControl: 78, dashControl: 56, notes: 'El anillo libre reduce el retroceso real.' },
    fanBehavior:
      'Integra anillo libre que amortigua y dispersa parte de la energía de los ataques rivales. Sobresale en combates prolongados contra combos agresivos de impacto horizontal.',
    fanTags: ['Anillo libre', 'Amortiguación', 'Anti-ataque'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-aero-pegasus',
    name: 'Aero Pegasus',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 55, defense: 25, stamina: 20, weightGrams: 38.1 },
    fanStats: { attack: 64, defense: 30, stamina: 30, burstControl: 74, dashControl: 70, notes: 'Excelente relación peso/estabilidad en torneos.' },
    fanBehavior:
      'Forma aerodinámica de tres alas con peso sobresaliente. Muy consistente tanto en ataque explosivo como en equilibrio agresivo gracias a su buen aprovechamiento de inercia.',
    fanTags: ['Top tier', 'Alto peso', 'Equilibrio agresivo'],
    status: 'comunidad',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-tyranno-beat',
    name: 'Tyranno Beat',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 65, defense: 20, stamina: 15, weightGrams: 37.2 },
    fanStats: { attack: 66, defense: 26, stamina: 22, burstControl: 70, dashControl: 62, notes: 'Gran smash contra combos altos.' },
    fanBehavior:
      'Contactos irregulares que producen impactos tipo smash hacia abajo y desestabilizan rivales altos. Funciona mejor con lanzamientos inclinados o ángulo controlado.',
    fanTags: ['Smash attack', 'Desestabiliza', 'Anti-stamina'],
    status: 'comunidad',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-shark-edge',
    name: 'Shark Edge (Keel Shark)',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 60, defense: 25, stamina: 15, weightGrams: 34.6 },
    fanStats: { attack: 67, defense: 18, stamina: 14, burstControl: 56, dashControl: 58, notes: 'Upper attack letal en combos bajos.' },
    fanBehavior:
      'Especialista en upper attack por su perfil bajo y filo inclinado. Muy eficaz en combos ultrabajos (ratchet 60 + LF/LR/R) para atacar ratchets rivales y buscar Burst o Over rápidos.',
    fanTags: ['Upper attack', 'Perfil bajo', 'Caza-ratchet'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'blade-impact-drake',
    name: 'Impact Drake',
    kind: 'blade',
    archetype: 'Ataque',
    officialStatus: 'en_proceso',
    fanStats: { attack: 72, defense: 24, stamina: 18, burstControl: 60, dashControl: 54, notes: 'Estimación de pruebas de comunidad por zonas de goma.' },
    fanBehavior:
      'Incorpora zonas de goma que absorben y redirigen energía de impacto según la velocidad de giro. En pruebas comunitarias destaca en golpes fuertes a corta distancia, pero puede perder giro más rápido si roza en exceso.',
    fanTags: ['Goma', 'Impacto fuerte', 'Pruebas fans'],
    status: 'en_proceso',
    updatedAt: SEED_TIME,
    sourceNote: 'Estadísticas oficiales marcadas en proceso hasta confirmación directa.',
  },
  {
    id: 'blade-golem-rock',
    name: 'Golem Rock',
    kind: 'blade',
    archetype: 'Defensa',
    officialStatus: 'en_proceso',
    fanStats: { attack: 32, defense: 58, stamina: 30, burstControl: 76, dashControl: 60, notes: 'Estimación comunitaria por perfil compacto y contraataque.' },
    fanBehavior:
      'Perfil compacto y grueso orientado a defensa y contraataque. En pruebas de la comunidad aguanta bien impactos bajos y genera rechazos secos contra atacantes ligeros.',
    fanTags: ['Compacto', 'Defensa sólida', 'Contraataque'],
    status: 'en_proceso',
    updatedAt: SEED_TIME,
    sourceNote: 'Estadísticas oficiales marcadas en proceso hasta confirmación directa.',
  },

  // RATCHETS
  {
    id: 'ratchet-9-60',
    name: '9-60',
    kind: 'ratchet',
    archetype: 'Equilibrio',
    officialStatus: 'confirmada',
    officialStats: { attack: 5, defense: 15, stamina: 15, weightGrams: 6.2, burstResistance: 'Muy alta' },
    fanStats: { attack: 6, defense: 22, stamina: 20, burstControl: 94, dashControl: 72, notes: 'El ratchet más difícil de bursteo en meta actual.' },
    fanBehavior:
      'El ratchet más usado competitivamente por su perfil redondeado de 9 protuberancias pequeñas y altura 60. Reduce drásticamente los enganches que provocan Burst.',
    fanTags: ['Anti-burst', 'Perfil bajo', 'Estándar meta'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'ratchet-5-60',
    name: '5-60',
    kind: 'ratchet',
    archetype: 'Equilibrio',
    officialStatus: 'confirmada',
    officialStats: { attack: 10, defense: 15, stamina: 10, weightGrams: 6.6, burstResistance: 'Alta' },
    fanStats: { attack: 12, defense: 18, stamina: 16, burstControl: 84, dashControl: 74, notes: 'Buen balance entre masa y seguridad.' },
    fanBehavior:
      'Equilibrio excelente entre peso, estabilidad y resistencia al Burst. Muy popular en combos de ataque controlado y equilibrio.',
    fanTags: ['Buen peso', 'Estable', 'Versátil'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'ratchet-3-60',
    name: '3-60',
    kind: 'ratchet',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 15, defense: 10, stamina: 10, weightGrams: 6.4, burstResistance: 'Alta' },
    fanStats: { attack: 16, defense: 14, stamina: 14, burstControl: 80, dashControl: 76, notes: 'Alineación excelente con Blades de 3 alas.' },
    fanBehavior:
      'Tres puntas anchas que encajan bien con Blades de tres contactos. Buena agresividad y resistencia sólida cuando se alinea correctamente.',
    fanTags: ['Alineación 3', 'Ataque', 'Ligero'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'ratchet-1-60',
    name: '1-60',
    kind: 'ratchet',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 20, defense: 5, stamina: 10, weightGrams: 6.0, burstResistance: 'Media-Alta' },
    fanStats: { attack: 22, defense: 8, stamina: 11, burstControl: 70, dashControl: 68, notes: 'Gran potencia de impacto y opción de salir del bolsillo.' },
    fanBehavior:
      'Distribución excéntrica en un solo lado: en ataque suma potencia de impacto y permite rebotar/salir del bolsillo de Over en ciertos choques.',
    fanTags: ['Excéntrico', 'Pocket escape', 'Ataque'],
    status: 'comunidad',
    updatedAt: SEED_TIME,
  },
  {
    id: 'ratchet-7-60',
    name: '7-60',
    kind: 'ratchet',
    archetype: 'Defensa',
    officialStatus: 'confirmada',
    officialStats: { attack: 10, defense: 20, stamina: 10, weightGrams: 7.1, burstResistance: 'Alta' },
    fanStats: { attack: 12, defense: 24, stamina: 15, burstControl: 82, dashControl: 70, notes: 'Peso extra que ayuda contra KO.' },
    fanBehavior:
      'Ratchet denso y pesado que baja el centro de gravedad y dificulta que saquen al Beyblade del estadio.',
    fanTags: ['Pesado', 'Estabilidad', 'Anti-KO'],
    status: 'comunidad',
    updatedAt: SEED_TIME,
  },

  // BITS
  {
    id: 'bit-ball',
    name: 'B (Ball)',
    kind: 'bit',
    archetype: 'Resistencia',
    officialStatus: 'confirmada',
    officialStats: { attack: 15, defense: 25, stamina: 50, burstResistance: 'Estándar', dash: '10' },
    fanStats: { attack: 12, defense: 28, stamina: 62, burstControl: 58, dashControl: 42, notes: 'Punta de resistencia pura más estable en centro.' },
    fanBehavior:
      'Mínima fricción en el centro del estadio y giro sumamente prolongado. Se desplaza poco tras recibir impactos; requiere cuidado contra ataques X-Dash a plena velocidad.',
    fanTags: ['Máxima stamina', 'Estable', 'Fricción baja'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-rush',
    name: 'R (Rush)',
    kind: 'bit',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 40, defense: 10, stamina: 20, burstResistance: 'Alta (eje grueso)', dash: '40' },
    fanStats: { attack: 44, defense: 16, stamina: 30, burstControl: 86, dashControl: 90, notes: 'Mejor punta ofensiva en control y multi-X-Dash.' },
    fanBehavior:
      'Engranaje reducido de 10 dientes que consume menos giro en cada X-Dash, logrando múltiples aceleraciones controladas en lugar de quemar toda la energía en un solo golpe.',
    fanTags: ['Multi-X-Dash', 'Controlable', 'Meta ataque'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-flat',
    name: 'F (Flat)',
    kind: 'bit',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 40, defense: 10, stamina: 15, burstResistance: 'Alta', dash: '40' },
    fanStats: { attack: 42, defense: 12, stamina: 18, burstControl: 78, dashControl: 72, notes: 'Aceleración rápida, pero quema giro velozmente.' },
    fanBehavior:
      'Clásica punta plana rápida y agresiva. Gran velocidad inicial hacia el riel X, pero pierde resistencia rápido si no conecta pronto.',
    fanTags: ['Agresiva', 'Rápida', 'Riel X'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-low-flat',
    name: 'LF (Low Flat)',
    kind: 'bit',
    archetype: 'Ataque',
    officialStatus: 'confirmada',
    officialStats: { attack: 45, defense: 5, stamina: 10, burstResistance: 'Alta', dash: '45' },
    fanStats: { attack: 50, defense: 8, stamina: 10, burstControl: 78, dashControl: 66, notes: 'Máxima agresividad baja y caza-ratchet.' },
    fanBehavior:
      '1 mm más baja que Flat: maximiza ataques por debajo del ratchet rival. Extremadamente veloz y letal al inicio, con muy poca resistencia residual.',
    fanTags: ['Ultrabaja', 'Caza-ratchet', 'Muy explosiva'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-hexa',
    name: 'H (Hexa)',
    kind: 'bit',
    archetype: 'Equilibrio',
    officialStatus: 'confirmada',
    officialStats: { attack: 30, defense: 35, stamina: 20, burstResistance: 'Alta', dash: '35' },
    fanStats: { attack: 30, defense: 44, stamina: 28, burstControl: 90, dashControl: 76, notes: 'Referencia defensiva activa y anti-burst.' },
    fanBehavior:
      'Punta hexagonal de eje grueso con enorme resistencia al Burst y capacidad de mantenerse erguida tras impactos fuertes. Excelente para defensa activa y contraataque.',
    fanTags: ['Anti-burst', 'Auto-corrección', 'Defensa activa'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-elevate',
    name: 'E (Elevate)',
    kind: 'bit',
    archetype: 'Equilibrio',
    officialStatus: 'confirmada',
    officialStats: { attack: 30, defense: 20, stamina: 35, burstResistance: 'Media', dash: '35' },
    fanStats: { attack: 26, defense: 24, stamina: 56, burstControl: 48, dashControl: 70, notes: 'LAD de élite en giro izquierdo; cuida el burst.' },
    fanBehavior:
      'Aro exterior tipo guía que ofrece una vida después de la muerte (LAD) extraordinaria. En combos de giro izquierdo (como Cobalt Dragoon) domina finales de resistencia, aunque exige cuidado ante el riesgo de Burst.',
    fanTags: ['LAD élite', 'Giro opuesto', 'Alta precisión'],
    status: 'comunidad',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-orb',
    name: 'O (Orb)',
    kind: 'bit',
    archetype: 'Resistencia',
    officialStatus: 'confirmada',
    officialStats: { attack: 10, defense: 30, stamina: 50, burstResistance: 'Estándar', dash: '10' },
    fanStats: { attack: 10, defense: 34, stamina: 58, burstControl: 60, dashControl: 52, notes: 'Buena esquiva frente a impactos directos.' },
    fanBehavior:
      'Esfera más pequeña que Ball: se desliza con agilidad y esquiva impactos frontales ligeramente mejor, conservando resistencia casi equivalente.',
    fanTags: ['Esquiva', 'Resistencia', 'Fluida'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-point',
    name: 'P (Point)',
    kind: 'bit',
    archetype: 'Equilibrio',
    officialStatus: 'confirmada',
    officialStats: { attack: 30, defense: 25, stamina: 30, burstResistance: 'Alta', dash: '30' },
    fanStats: { attack: 34, defense: 26, stamina: 36, burstControl: 84, dashControl: 78, notes: 'Muy premiada si dominas el ángulo de lanzamiento.' },
    fanBehavior:
      'Cambia de modo según la inclinación del lanzamiento: plana para atacar al inicio y punto central para estabilizarse al final. Muy sensible a la técnica de tirón.',
    fanTags: ['Híbrida', 'Técnica', 'Adaptable'],
    status: 'verificada',
    updatedAt: SEED_TIME,
  },
  {
    id: 'bit-level',
    name: 'L (Level)',
    kind: 'bit',
    archetype: 'Ataque',
    officialStatus: 'en_proceso',
    fanStats: { attack: 44, defense: 18, stamina: 24, burstControl: 80, dashControl: 86, notes: 'Estimación de fans basada en lanzamientos inclinados y control de riel.' },
    fanBehavior:
      'Escalonada de tres niveles que modula la agresividad según el ángulo. Pruebas de fans reportan gran control en lanzamientos inclinados y buena estabilidad tras el X-Dash.',
    fanTags: ['Escalonada', 'Control de ángulo', 'Pruebas fans'],
    status: 'en_proceso',
    updatedAt: SEED_TIME,
    sourceNote: 'Estadísticas oficiales marcadas en proceso hasta confirmación directa.',
  },
];

export function findBeyPartByName(
  parts: BeyPart[],
  kind: BeyPartKind,
  rawName: string
): BeyPart | null {
  const clean = rawName.trim().toLowerCase();
  if (!clean) return null;
  const exact = parts.find((p) => p.kind === kind && p.name.toLowerCase() === clean);
  if (exact) return exact;
  return (
    parts.find(
      (p) =>
        p.kind === kind &&
        (p.name.toLowerCase().includes(clean) || clean.includes(p.name.toLowerCase()))
    ) || null
  );
}

export interface ComputedComboStats {
  blade: BeyPart | null;
  ratchet: BeyPart | null;
  bit: BeyPart | null;
  official: {
    attack: number;
    defense: number;
    stamina: number;
    weightGrams: number;
    confirmedCount: number;
  };
  fan: {
    attack: number;
    defense: number;
    stamina: number;
    avgBurstControl: number | null;
    avgDashControl: number | null;
    count: number;
  };
  combined: {
    attack: number;
    defense: number;
    stamina: number;
    weightGrams: number;
    hasAnyData: boolean;
  };
  pendingParts: string[];
  unknownParts: string[];
}

export function computeComboStats(
  bladeName: string,
  ratchetName: string,
  bitName: string,
  parts: BeyPart[]
): ComputedComboStats {
  const blade = findBeyPartByName(parts, 'blade', bladeName);
  const ratchet = findBeyPartByName(parts, 'ratchet', ratchetName);
  const bit = findBeyPartByName(parts, 'bit', bitName);

  const slots: Array<{ label: string; part: BeyPart | null }> = [
    { label: bladeName.trim(), part: blade },
    { label: ratchetName.trim(), part: ratchet },
    { label: bitName.trim(), part: bit },
  ];

  let offAtk = 0;
  let offDef = 0;
  let offSta = 0;
  let offWeight = 0;
  let confirmedCount = 0;

  let fanAtk = 0;
  let fanDef = 0;
  let fanSta = 0;
  let fanCount = 0;
  const burstVals: number[] = [];
  const dashVals: number[] = [];

  let combAtk = 0;
  let combDef = 0;
  let combSta = 0;
  let hasAnyData = false;

  const pendingParts: string[] = [];
  const unknownParts: string[] = [];

  for (const slot of slots) {
    if (!slot.label) continue;
    const p = slot.part;
    if (!p) {
      unknownParts.push(slot.label);
      continue;
    }

    const hasOff = p.officialStatus === 'confirmada' && Boolean(p.officialStats);
    const hasFan = Boolean(
      p.fanStats &&
        (p.fanStats.attack !== undefined ||
          p.fanStats.defense !== undefined ||
          p.fanStats.stamina !== undefined)
    );

    if (hasOff && p.officialStats) {
      confirmedCount += 1;
      offAtk += p.officialStats.attack ?? 0;
      offDef += p.officialStats.defense ?? 0;
      offSta += p.officialStats.stamina ?? 0;
      offWeight += p.officialStats.weightGrams ?? 0;
      hasAnyData = true;
    } else if (p.officialStatus === 'en_proceso') {
      pendingParts.push(p.name);
    }

    if (hasFan && p.fanStats) {
      fanCount += 1;
      fanAtk += p.fanStats.attack ?? 0;
      fanDef += p.fanStats.defense ?? 0;
      fanSta += p.fanStats.stamina ?? 0;
      if (typeof p.fanStats.burstControl === 'number') burstVals.push(p.fanStats.burstControl);
      if (typeof p.fanStats.dashControl === 'number') dashVals.push(p.fanStats.dashControl);
      hasAnyData = true;
    }

    // Combined stat blends official + community 50/50 when both exist, else falls back cleanly to whichever exists
    const pick = (offVal?: number, fanVal?: number) => {
      const o = offVal !== undefined ? offVal : null;
      const f = fanVal !== undefined ? fanVal : null;
      if (o !== null && f !== null) return Math.round((o + f) / 2);
      if (o !== null) return o;
      if (f !== null) return f;
      return 0;
    };

    combAtk += pick(hasOff ? p.officialStats?.attack : undefined, p.fanStats?.attack);
    combDef += pick(hasOff ? p.officialStats?.defense : undefined, p.fanStats?.defense);
    combSta += pick(hasOff ? p.officialStats?.stamina : undefined, p.fanStats?.stamina);
  }

  return {
    blade,
    ratchet,
    bit,
    official: {
      attack: offAtk,
      defense: offDef,
      stamina: offSta,
      weightGrams: Number(offWeight.toFixed(1)),
      confirmedCount,
    },
    fan: {
      attack: fanAtk,
      defense: fanDef,
      stamina: fanSta,
      avgBurstControl:
        burstVals.length > 0
          ? Math.round(burstVals.reduce((a, b) => a + b, 0) / burstVals.length)
          : null,
      avgDashControl:
        dashVals.length > 0
          ? Math.round(dashVals.reduce((a, b) => a + b, 0) / dashVals.length)
          : null,
      count: fanCount,
    },
    combined: {
      attack: combAtk,
      defense: combDef,
      stamina: combSta,
      weightGrams: Number(offWeight.toFixed(1)),
      hasAnyData,
    },
    pendingParts,
    unknownParts,
  };
}

export function loadBeyStore(): BeyStoreData {
  if (typeof window === 'undefined') {
    return {
      parts: SEED_BEY_PARTS,
      combos: [],
      battles: [],
      physicalProfile: DEFAULT_PHYSICAL_PROFILE,
      physicalChat: [],
      theoryChat: [],
      lastAiPartsUpdateAt: null,
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        parts: SEED_BEY_PARTS,
        combos: [],
        battles: [],
        physicalProfile: DEFAULT_PHYSICAL_PROFILE,
        physicalChat: [],
        theoryChat: [],
        lastAiPartsUpdateAt: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<BeyStoreData>;
    const rawParts = Array.isArray(parsed.parts) && parsed.parts.length > 0 ? parsed.parts : SEED_BEY_PARTS;
    // Backfill fanStats on existing saved seed parts so upgraded users immediately see community stats
    const seedById = new Map(SEED_BEY_PARTS.map((p) => [p.id, p]));
    const hydratedParts = rawParts.map((pt) => {
      if (pt.fanStats) return pt;
      const seed = seedById.get(pt.id);
      return seed?.fanStats ? { ...pt, fanStats: seed.fanStats } : pt;
    });
    return {
      parts: hydratedParts,
      combos: Array.isArray(parsed.combos) ? parsed.combos : [],
      battles: Array.isArray(parsed.battles) ? parsed.battles : [],
      physicalProfile: {
        ...DEFAULT_PHYSICAL_PROFILE,
        ...(parsed.physicalProfile || {}),
      },
      physicalChat: Array.isArray(parsed.physicalChat) ? parsed.physicalChat : [],
      theoryChat: Array.isArray(parsed.theoryChat) ? parsed.theoryChat : [],
      lastAiPartsUpdateAt: typeof parsed.lastAiPartsUpdateAt === 'number' ? parsed.lastAiPartsUpdateAt : null,
      supportModePhysical: parsed.supportModePhysical === 'apoyo' ? 'apoyo' : 'solo',
      supportModeTheory: parsed.supportModeTheory === 'apoyo' ? 'apoyo' : 'solo',
    };
  } catch {
    return {
      parts: SEED_BEY_PARTS,
      combos: [],
      battles: [],
      physicalProfile: DEFAULT_PHYSICAL_PROFILE,
      physicalChat: [],
      theoryChat: [],
      lastAiPartsUpdateAt: null,
      supportModePhysical: 'solo',
      supportModeTheory: 'solo',
    };
  }
}

export function saveBeyStore(data: BeyStoreData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota failures
  }
}

export function clearBeyStore(): BeyStoreData {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return {
    parts: SEED_BEY_PARTS,
    combos: [],
    battles: [],
    physicalProfile: DEFAULT_PHYSICAL_PROFILE,
    physicalChat: [],
    theoryChat: [],
    lastAiPartsUpdateAt: null,
  };
}

export function computeBeyMetrics(store: BeyStoreData) {
  const totalBattles = store.battles.length;
  const wins = store.battles.filter((b) => b.result === 'victoria').length;
  const losses = store.battles.filter((b) => b.result === 'derrota').length;
  const winRatePct = totalBattles > 0 ? Math.round((wins / totalBattles) * 100) : 0;

  const powerSamples = store.battles
    .map((b) => b.launchPower)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const rpmSamples = store.battles
    .map((b) => b.rpm)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const consistencySamples = store.battles
    .map((b) => b.consistencyPct)
    .filter((v): v is number => typeof v === 'number' && v >= 0);

  const avgPower = powerSamples.length > 0
    ? Math.round(powerSamples.reduce((a, b) => a + b, 0) / powerSamples.length)
    : null;
  const maxPower = powerSamples.length > 0 ? Math.max(...powerSamples) : null;
  const maxRpm = rpmSamples.length > 0 ? Math.max(...rpmSamples) : null;
  const avgConsistency = consistencySamples.length > 0
    ? Math.round(consistencySamples.reduce((a, b) => a + b, 0) / consistencySamples.length)
    : null;

  const usageMap = new Map<string, number>();
  for (const b of store.battles) {
    usageMap.set(b.comboLabel, (usageMap.get(b.comboLabel) || 0) + 1);
  }
  let mostUsedCombo = '—';
  let mostUsedCount = 0;
  for (const [label, count] of usageMap.entries()) {
    if (count > mostUsedCount) {
      mostUsedCombo = label;
      mostUsedCount = count;
    }
  }

  return {
    totalBattles,
    wins,
    losses,
    winRatePct,
    avgPower,
    maxPower,
    maxRpm,
    avgConsistency,
    mostUsedCombo,
    mostUsedCount,
  };
}

export function buildPhysicalTrainerInstruction(store: BeyStoreData): string {
  const p = store.physicalProfile;
  const m = computeBeyMetrics(store);
  return `Eres el entrenador físico especializado de Beyblade X dentro de Nexus. Responde siempre en español con claridad, rigor y enfoque práctico.

PERFIL DEL BLADER:
- Estilo de juego principal: ${p.playstyle}
- Tipo de lanzador: ${p.launcherType}
- Brazo dominante: ${p.dominantArm}
- Nivel: ${p.experienceLevel}
- Días disponibles: ${p.weeklyDays}
- Equipo disponible: ${p.equipment}
${p.ageRange ? `- Rango de edad: ${p.ageRange}\n` : ''}${p.heightCm ? `- Estatura: ${p.heightCm} cm\n` : ''}${p.weightKg ? `- Peso: ${p.weightKg} kg\n` : ''}- Objetivos: ${p.goals}
${p.limitations ? `- Limitaciones/molestias a cuidar: ${p.limitations}\n` : ''}
DATOS DE RENDIMIENTO REGISTRADOS:
- Batallas registradas: ${m.totalBattles} (${m.winRatePct}% victorias)
- Fuerza media/máxima de lanzamiento (Battle Pass): ${m.avgPower ?? 'sin registrar'} / ${m.maxPower ?? 'sin registrar'}
- RPM máximo registrado: ${m.maxRpm ?? 'sin registrar'}
- Consistencia media: ${m.avgConsistency !== null ? `${m.avgConsistency}%` : 'sin registrar'}

REGLAS CLAVE:
1. Adapta cada rutina, calentamiento, ejercicio de antebrazo, muñeca, hombro, escápula, core rotacional, cadera y explosividad al estilo ${p.playstyle} y al lanzador ${p.launcherType}.
2. Explica *por qué* cada ejercicio mejora la velocidad de tirón, el ángulo o la consistencia de lanzamiento sin lesionarse.
3. Incluye siempre series, repeticiones, descanso, técnica segura y progresión semanal.
4. Si el usuario describe dolor agudo, lesión o una condición médica, prioriza descanso y recomienda consultar a un profesional de la salud.`;
}

export function buildTheoryCoachInstruction(store: BeyStoreData): string {
  const m = computeBeyMetrics(store);
  const topCombos = store.combos
    .slice(0, 12)
    .map((c) => `- ${c.label}: ${c.bladeName} ${c.ratchetName} ${c.bitName} (${c.archetype}, ${c.wins}V-${c.losses}D-${c.draws}E)`)
    .join('\n');

  const partsSummary = store.parts
    .slice(0, 32)
    .map((pt) => {
      const statsText =
        pt.officialStatus === 'confirmada' && pt.officialStats
          ? `Oficial: ATK ${pt.officialStats.attack ?? '-'} DEF ${pt.officialStats.defense ?? '-'} STA ${pt.officialStats.stamina ?? '-'}${pt.officialStats.weightGrams ? ` ${pt.officialStats.weightGrams}g` : ''}`
          : 'Oficial: EN PROCESO';
      const fanText = pt.fanStats
        ? ` | Fans: ATK ${pt.fanStats.attack ?? '-'} DEF ${pt.fanStats.defense ?? '-'} STA ${pt.fanStats.stamina ?? '-'}`
        : '';
      return `- [${pt.kind}] ${pt.name} (${pt.archetype}) | ${statsText}${fanText} | Comportamiento real/fans: ${pt.fanBehavior.slice(0, 140)}`;
    })
    .join('\n');

  return `Eres el analista táctico y entrenador teórico de Beyblade X dentro de Nexus. Responde en español con máxima precisión técnica.

MÉTRICAS ACTUALES DEL JUGADOR:
- Batallas: ${m.totalBattles} (${m.winRatePct}% victorias) | Combo más usado: ${m.mostUsedCombo}
- Battle Pass Shoot Power (prom/máx): ${m.avgPower ?? 'N/D'} / ${m.maxPower ?? 'N/D'} | RPM máx: ${m.maxRpm ?? 'N/D'} | Consistencia: ${m.avgConsistency !== null ? `${m.avgConsistency}%` : 'N/D'}

COMBOS GUARDADOS:
${topCombos || '- Aún no hay combos guardados.'}

BASE DE PIEZAS ACTUALIZADA (OFICIAL + COMPORTAMIENTO REAL DE FANS):
${partsSummary}

REGLAS CLAVE:
1. Diferencia claramente entre estadísticas oficiales confirmadas y piezas marcadas como "EN PROCESO".
2. Al recomendar combos o analizar puntas/bits, explica el comportamiento real obtenido en batallas (fricción, X-Dash, resistencia al Burst, riesgo de KO, LAD, altura y ángulo de lanzamiento).
3. Propón ajustes concretos basados en las victorias, derrotas y fuerza de lanzamiento del usuario.
4. No inventes estadísticas oficiales que no estén confirmadas: dilo explícitamente.`;
}

export function parseImportedBattleData(raw: string): BeyBattleRecord[] {
  const clean = raw.trim();
  if (!clean) return [];

  // Try JSON array or object first
  if (clean.startsWith('[') || clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown[] }).records)
          ? (parsed as { records: unknown[] }).records
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { battles?: unknown[] }).battles)
            ? (parsed as { battles: unknown[] }).battles
            : [parsed];
      const out: BeyBattleRecord[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const comboLabel = String(obj.combo || obj.comboLabel || obj.name || 'Combo importado').slice(0, 60);
        const resRaw = String(obj.result || obj.resultado || 'empate').toLowerCase();
        const result: BeyBattleRecord['result'] =
          resRaw.includes('vic') || resRaw.includes('win') || resRaw === 'w'
            ? 'victoria'
            : resRaw.includes('der') || resRaw.includes('los') || resRaw === 'l'
              ? 'derrota'
              : 'empate';
        const power = Number(obj.launchPower ?? obj.shootPower ?? obj.power ?? obj.fuerza);
        const rpm = Number(obj.rpm ?? obj.RPM);
        const vel = Number(obj.velocityMs ?? obj.velocity ?? obj.velocidad);
        const cons = Number(obj.consistencyPct ?? obj.consistency ?? obj.consistencia);
        out.push({
          id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          comboLabel,
          result,
          launchPower: Number.isFinite(power) && power > 0 ? Math.round(power) : undefined,
          rpm: Number.isFinite(rpm) && rpm > 0 ? Math.round(rpm) : undefined,
          velocityMs: Number.isFinite(vel) && vel > 0 ? Number(vel.toFixed(1)) : undefined,
          consistencyPct: Number.isFinite(cons) && cons >= 0 ? Math.min(100, Math.round(cons)) : undefined,
          source: 'import',
          notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 180) : 'Importado desde archivo/texto',
          createdAt: Date.now(),
        });
      }
      return out;
    } catch {
      // Fall through to CSV/text parser
    }
  }

  // CSV / plain text lines: "Combo, resultado, power, rpm, consistencia"
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: BeyBattleRecord[] = [];
  for (const line of lines) {
    if (/^(combo|nombre|fecha)[,;\t]/i.test(line)) continue;
    const cols = line.split(/[,;\t]/).map((c) => c.trim());
    if (cols.length >= 2) {
      const comboLabel = (cols[0] || 'Combo importado').slice(0, 60);
      const resRaw = (cols[1] || '').toLowerCase();
      const result: BeyBattleRecord['result'] =
        resRaw.includes('vic') || resRaw.includes('win') || resRaw === 'w'
          ? 'victoria'
          : resRaw.includes('der') || resRaw.includes('los') || resRaw === 'l'
            ? 'derrota'
            : 'empate';
      const power = Number(cols[2]);
      const rpm = Number(cols[3]);
      const cons = Number(cols[4]);
      out.push({
        id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        comboLabel,
        result,
        launchPower: Number.isFinite(power) && power > 0 ? Math.round(power) : undefined,
        rpm: Number.isFinite(rpm) && rpm > 0 ? Math.round(rpm) : undefined,
        consistencyPct: Number.isFinite(cons) && cons >= 0 ? Math.min(100, Math.round(cons)) : undefined,
        source: 'import',
        notes: 'Importado desde CSV/texto',
        createdAt: Date.now(),
      });
    } else {
      // Free text fallback: extract power/RPM numbers if present
      const pMatch = line.match(/(?:power|shoot|fuerza|lanzamiento)\s*[:=]?\s*(\d{3,6})/i);
      const rMatch = line.match(/(\d{3,5})\s*rpm/i);
      if (pMatch || rMatch) {
        out.push({
          id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          comboLabel: line.slice(0, 40),
          result: /victoria|win|gan/i.test(line) ? 'victoria' : /derrota|los|perd/i.test(line) ? 'derrota' : 'empate',
          launchPower: pMatch ? Number(pMatch[1]) : undefined,
          rpm: rMatch ? Number(rMatch[1]) : undefined,
          source: 'import',
          notes: line.slice(0, 180),
          createdAt: Date.now(),
        });
      }
    }
  }
  return out;
}
