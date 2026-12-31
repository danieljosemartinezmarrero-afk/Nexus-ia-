import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { AgentCategory, AgentProfile, ThinkingLevel } from '../shared/types';
import { AgentMark } from './AgentMark';

interface AddAgentModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (agent: AgentProfile) => void;
}

const ACCENT_COLORS = [
  '#1E40AF',
  '#0F766E',
  '#0369A1',
  '#3730A3',
  '#9D174D',
  '#B45309',
  '#047857',
  '#6D28D9',
];

const CATEGORY_OPTIONS: Array<{ id: AgentCategory; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'codigo', label: 'Código' },
  { id: 'investigacion', label: 'Investigación' },
  { id: 'creatividad', label: 'Creatividad' },
  { id: 'estrategia', label: 'Estrategia' },
  { id: 'aprendizaje', label: 'Aprendizaje' },
];

const QUICK_TEMPLATES: Array<{
  name: string;
  role: string;
  category: AgentCategory;
  model: 'gemini-helium' | 'gemini-3.5-flash-lite';
  thinkingLevel: ThinkingLevel;
  accentHex: string;
  supportsUrlContext: boolean;
  instruction: string;
}> = [
  {
    name: 'Nova Legal',
    role: 'Orientación en contratos y normas',
    category: 'estrategia',
    model: 'gemini-helium',
    thinkingLevel: 'medium',
    accentHex: '#3730A3',
    supportsUrlContext: false,
    instruction:
      'Eres Nova Legal, asistente informativa sobre contratos, términos y redacción formal. Explica cláusulas en español claro, detecta riesgos y recuerda que tus respuestas son orientativas y no sustituyen asesoría legal profesional.',
  },
  {
    name: 'Prisma Datos',
    role: 'Excel, SQL y análisis numérico',
    category: 'codigo',
    model: 'gemini-3.5-flash-lite',
    thinkingLevel: 'high',
    accentHex: '#0F766E',
    supportsUrlContext: false,
    instruction:
      'Eres Prisma Datos, especialista en hojas de cálculo, fórmulas de Excel/Sheets, SQL y visualización de datos. Entrega fórmulas exactas y explicaciones concisas en español.',
  },
  {
    name: 'Aura Salud',
    role: 'Hábitos, nutrición y bienestar',
    category: 'aprendizaje',
    model: 'gemini-3.5-flash-lite',
    thinkingLevel: 'low',
    accentHex: '#047857',
    supportsUrlContext: false,
    instruction:
      'Eres Aura Salud, guía práctica de hábitos saludables, organización de comidas, sueño y ejercicio básico. Responde en español con claridad y recuerda consultar a un profesional médico para diagnósticos.',
  },
];

function buildMonogram(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'IA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AddAgentModal({ open, onClose, onAdd }: AddAgentModalProps) {
  const MODEL_OPTIONS: Array<{
    model: string;
    label: string;
    providerId: 'google' | 'ovh' | 'kilo' | 'pollinations';
    providerLabel: string;
    modelLabel: string;
  }> = [
    { model: 'DeepSeek-V4.1-Flash-1017', label: 'DeepSeek V4.1 Flash (Código / OVH)', providerId: 'ovh', providerLabel: 'DeepSeek', modelLabel: 'DeepSeek V4.1 Flash' },
    { model: 'Mistral-Small-3.2-24B-Instruct-2506', label: 'Mistral Small 3.2 24B (Redacción / OVH)', providerId: 'ovh', providerLabel: 'Mistral AI', modelLabel: 'Mistral Small 3.2 24B' },
    { model: 'Qwen3.6-27B', label: 'Qwen 3.6 27B (Lógica y Mate / OVH)', providerId: 'ovh', providerLabel: 'Alibaba Qwen', modelLabel: 'Qwen 3.6 27B' },
    { model: 'gpt-oss-120b', label: 'GPT-OSS 120B (Estrategia / OVH)', providerId: 'ovh', providerLabel: 'OpenAI OSS', modelLabel: 'GPT-OSS 120B' },
    { model: 'nemotron3-nano-30b', label: 'Nemotron 3 Nano 30B (NVIDIA / OVH)', providerId: 'ovh', providerLabel: 'NVIDIA', modelLabel: 'Nemotron 3 Nano 30B' },
    { model: 'Olala-v1.0-summarise', label: 'Olala v1.0 Summarise (Síntesis / OVH)', providerId: 'ovh', providerLabel: 'Olala AI', modelLabel: 'Olala v1.0 Summarise' },
    { model: 'kilo-auto/free', label: 'Kilo Auto Free (Kilo Gateway)', providerId: 'kilo', providerLabel: 'Kilo Free', modelLabel: 'Kilo Auto Free' },
    { model: 'openai-fast', label: 'OpenAI Fast (Pollinations Gratis)', providerId: 'pollinations', providerLabel: 'Pollinations', modelLabel: 'OpenAI Fast (Gratis)' },
    { model: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Google · URLs e imágenes)', providerId: 'google', providerLabel: 'Google', modelLabel: 'Gemini 3.5 Flash Lite' },
    { model: 'gemini-helium', label: 'Gemini Helium (Google · Profundo)', providerId: 'google', providerLabel: 'Google', modelLabel: 'Gemini Helium' },
  ];

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [category, setCategory] = useState<AgentCategory>('general');
  const [model, setModel] = useState<string>('DeepSeek-V4.1-Flash-1017');
  const [instruction, setInstruction] = useState('');
  const [supportsUrlContext, setSupportsUrlContext] = useState(false);
  const [accentHex, setAccentHex] = useState(ACCENT_COLORS[0]);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const monogram = buildMonogram(name || 'IA');

  const applyTemplate = (tpl: (typeof QUICK_TEMPLATES)[number]) => {
    setName(tpl.name);
    setRole(tpl.role);
    setCategory(tpl.category);
    setModel(tpl.model);
    setAccentHex(tpl.accentHex);
    setSupportsUrlContext(tpl.supportsUrlContext);
    setInstruction(tpl.instruction);
    setError(null);
  };

  const reset = () => {
    setName('');
    setRole('');
    setCategory('general');
    setModel('DeepSeek-V4.1-Flash-1017');
    setInstruction('');
    setSupportsUrlContext(false);
    setAccentHex(ACCENT_COLORS[0]);
    setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedRole = role.trim();
    const trimmedInstruction = instruction.trim();

    if (!trimmedName) {
      setError('Escribe un nombre para la inteligencia artificial.');
      return;
    }

    const categoryMeta =
      CATEGORY_OPTIONS.find((c) => c.id === category) ?? CATEGORY_OPTIONS[0];
    const selectedModelMeta =
      MODEL_OPTIONS.find((m) => m.model === model) ?? MODEL_OPTIONS[0];
    const slug = trimmedName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const newAgent: AgentProfile = {
      id: `custom-${slug || 'ia'}-${Date.now().toString(36)}`,
      name: trimmedName,
      role: trimmedRole || 'Especialista personalizada',
      shortRole: (trimmedRole || 'Personalizada').slice(0, 28),
      category,
      categoryLabel: categoryMeta.label,
      description:
        trimmedInstruction ||
        `Inteligencia artificial especializada en ${trimmedRole || 'tareas específicas'} impulsada por ${selectedModelMeta.providerLabel}.`,
      providerId: selectedModelMeta.providerId,
      providerLabel: selectedModelMeta.providerLabel,
      model: selectedModelMeta.model,
      modelLabel: selectedModelMeta.modelLabel,
      thinkingLevel: selectedModelMeta.model === 'gemini-helium' ? 'medium' : 'low',
      capabilities: [
        'Personalizada',
        selectedModelMeta.providerLabel,
        ...(supportsUrlContext && selectedModelMeta.providerId === 'google' ? ['Lectura de enlaces'] : []),
      ],
      accentHex,
      monogram,
      supportsUrlContext: supportsUrlContext && selectedModelMeta.providerId === 'google',
      supportsImages: selectedModelMeta.providerId === 'google',
      isCustom: true,
      systemInstruction:
        trimmedInstruction ||
        `Eres ${trimmedName}, impulsada por ${selectedModelMeta.providerLabel}. Tu única especialidad es ${trimmedRole || 'ayudar con claridad'} dentro de Nexus. Responde siempre en español natural, directo y útil.`,
      starters: [
        `Preséntate brevemente y dime en qué te especializas como ${trimmedName}.`,
        `Dame 3 recomendaciones prácticas sobre ${trimmedRole || 'tu especialidad'}.`,
        `Hazme una lista paso a paso para empezar a trabajar contigo hoy mismo.`,
      ],
    };

    onAdd(newAgent);
    reset();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-agent-title"
    >
      <div className="scrollbar-thin max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E5E0] bg-white p-6 shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <AgentMark agent={{ monogram, accentHex, name: name || 'IA' }} size="md" />
            <div>
              <h2
                id="add-agent-title"
                className="text-lg font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]"
              >
                Añadir inteligencia artificial
              </h2>
              <p className="text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Elige un proveedor gratuito distinto sin configurar claves.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            aria-label="Cerrar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#5A5A55] hover:bg-[#EFEFEB] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick presets */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-[#5A5A55] dark:text-[#9CA1AD]">
            Plantillas rápidas
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-1.5 text-xs font-medium text-[#141413] transition-colors hover:border-[#1E40AF]/45 hover:bg-[#EFEFEB] dark:border-[#262930] dark:bg-[#1E2128] dark:text-[#E5E7EB] dark:hover:border-[#60A5FA]/45"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="agent-name"
                className="mb-1.5 block text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
              >
                Nombre
              </label>
              <input
                id="agent-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Ej. Arquitecto UX"
                maxLength={40}
                className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-sm text-[#141413] placeholder:text-[#8E8E87] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
              />
            </div>

            <div>
              <label
                htmlFor="agent-role"
                className="mb-1.5 block text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
              >
                Especialidad única
              </label>
              <input
                id="agent-role"
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Ej. Diseño y usabilidad"
                maxLength={60}
                className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-sm text-[#141413] placeholder:text-[#8E8E87] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="agent-category"
                className="mb-1.5 block text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
              >
                Categoría
              </label>
              <select
                id="agent-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as AgentCategory)}
                className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-sm text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="agent-model"
                className="mb-1.5 block text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
              >
                Proveedor y modelo gratuito
              </label>
              <select
                id="agent-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-sm text-[#141413] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
              >
                {MODEL_OPTIONS.map((opt) => (
                  <option key={opt.model} value={opt.model}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="agent-instruction"
              className="mb-1.5 block text-xs font-medium text-[#3A3A36] dark:text-[#C7CBD4]"
            >
              Instrucciones de comportamiento
            </label>
            <textarea
              id="agent-instruction"
              rows={3}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Indica cómo debe responder, su tono y en qué es experta..."
              className="w-full rounded-lg border border-[#E5E5E0] bg-white px-3 py-2 text-sm text-[#141413] placeholder:text-[#8E8E87] focus:border-[#1E40AF] focus:outline-none dark:border-[#262930] dark:bg-[#0E0F12] dark:text-[#F2F3F5] dark:focus:border-[#60A5FA]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {ACCENT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Color ${hex}`}
                  onClick={() => setAccentHex(hex)}
                  className={`h-6 w-6 rounded-md transition-transform ${
                    accentHex === hex ? 'ring-2 ring-[#141413] ring-offset-2 dark:ring-white dark:ring-offset-[#16181D]' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#3A3A36] dark:text-[#C7CBD4]">
              <input
                type="checkbox"
                checked={supportsUrlContext}
                onChange={(e) => setSupportsUrlContext(e.target.checked)}
                className="h-4 w-4 rounded border-[#D4D4CE] accent-[#1E40AF]"
              />
              <span>Lectura de enlaces web</span>
            </label>
          </div>

          {error && (
            <p className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#E5E5E0] pt-4 dark:border-[#262930]">
            <button
              type="button"
              onClick={() => {
                reset();
                onClose();
              }}
              className="h-9 rounded-lg border border-[#E5E5E0] px-4 text-xs font-medium text-[#3A3A36] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="h-9 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1D4ED8] dark:bg-[#2563EB] dark:hover:bg-[#3B82F6]"
            >
              Añadir y chatear
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
