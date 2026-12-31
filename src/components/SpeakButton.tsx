import { useEffect, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { getSpeechSnapshot, subscribeSpeech, toggleSpeech } from '../lib/tts';

interface SpeakButtonProps {
  id: string;
  text: string;
  variant?: 'inline' | 'bordered';
  labelIdle?: string;
  compact?: boolean;
  className?: string;
}

export function SpeakButton({
  id,
  text,
  variant = 'inline',
  labelIdle = 'Escuchar',
  compact = false,
  className = '',
}: SpeakButtonProps) {
  const [snap, setSnap] = useState(() => getSpeechSnapshot());

  useEffect(() => subscribeSpeech(setSnap), []);

  const isActive = snap.activeId === id;
  const isLoading = isActive && snap.status === 'loading';
  const isPlaying = isActive && snap.status === 'playing';
  const errorMsg = isActive && snap.status === 'idle' ? snap.error : null;

  const baseStyles =
    variant === 'bordered'
      ? `inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
          isActive && snap.status !== 'idle'
            ? 'border-[#1E40AF]/45 bg-[#1E40AF]/8 text-[#1E40AF] dark:border-[#60A5FA]/50 dark:bg-[#60A5FA]/12 dark:text-[#60A5FA]'
            : 'border-[#E5E5E0] text-[#3A3A36] hover:bg-[#EFEFEB] dark:border-[#262930] dark:text-[#C7CBD4] dark:hover:bg-[#1E2128]'
        }`
      : `inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] ${
          isActive && snap.status !== 'idle'
            ? 'bg-[#1E40AF]/8 font-medium text-[#1E40AF] dark:bg-[#60A5FA]/12 dark:text-[#60A5FA]'
            : 'text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]'
        }`;

  const ariaLabel = isLoading
    ? 'Preparando lectura…'
    : isPlaying
      ? 'Detener lectura'
      : 'Escuchar texto completo';

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void toggleSpeech(id, text)}
        aria-label={ariaLabel}
        aria-pressed={isPlaying}
        title={errorMsg || ariaLabel}
        className={`${baseStyles} ${className}`}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {!compact && <span>Cargando…</span>}
          </>
        ) : isPlaying ? (
          <>
            <Square className="h-3 w-3 fill-current" />
            {!compact && <span>Detener</span>}
          </>
        ) : (
          <>
            <Volume2 className="h-3.5 w-3.5" />
            {!compact && <span>{labelIdle}</span>}
          </>
        )}
      </button>
      {errorMsg && (
        <span className="text-[11px] text-[#B91C1C] dark:text-[#F87171]" role="alert">
          {errorMsg}
        </span>
      )}
    </span>
  );
}
