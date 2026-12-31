export type SpeechStatus = 'idle' | 'loading' | 'playing';

export interface SpeechSnapshot {
  activeId: string | null;
  status: SpeechStatus;
  error: string | null;
}

const listeners = new Set<(snap: SpeechSnapshot) => void>();

let currentSnapshot: SpeechSnapshot = {
  activeId: null,
  status: 'idle',
  error: null,
};

let currentAudio: HTMLAudioElement | null = null;
let currentAbort: AbortController | null = null;
const audioUrlCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 24;

function emit(next: Partial<SpeechSnapshot>) {
  currentSnapshot = { ...currentSnapshot, ...next };
  for (const fn of listeners) {
    fn(currentSnapshot);
  }
}

export function getSpeechSnapshot(): SpeechSnapshot {
  return currentSnapshot;
}

export function subscribeSpeech(listener: (snap: SpeechSnapshot) => void): () => void {
  listeners.add(listener);
  listener(currentSnapshot);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Strips Markdown formatting so the single unified voice reads the full text
 * naturally in Spanish without reading raw symbols or noisy URLs.
 */
export function stripMarkdownForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/```[\s\S]*?```/g, ' (bloque de código) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s)]+/g, 'enlace')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/^(\s*[-*_]){3,}\s*$/gm, '. ')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+\./g, '.')
    .trim()
    .slice(0, 12000);
}

export function stopSpeech(): void {
  currentAbort?.abort();
  currentAbort = null;

  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio = null;
  }

  emit({ activeId: null, status: 'idle', error: null });
}

function cacheAudioUrl(key: string, url: string) {
  if (audioUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = audioUrlCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = audioUrlCache.get(oldestKey);
      if (oldestUrl) URL.revokeObjectURL(oldestUrl);
      audioUrlCache.delete(oldestKey);
    }
  }
  audioUrlCache.set(key, url);
}

async function playAudioUrl(id: string, url: string): Promise<void> {
  const audio = new Audio(url);
  currentAudio = audio;

  audio.onended = () => {
    if (currentAudio === audio) currentAudio = null;
    if (currentSnapshot.activeId === id) {
      emit({ activeId: null, status: 'idle', error: null });
    }
  };
  audio.onerror = () => {
    if (currentAudio === audio) currentAudio = null;
    if (currentSnapshot.activeId === id) {
      emit({ activeId: null, status: 'idle', error: 'No se pudo reproducir el audio.' });
    }
  };

  await audio.play();
  if (currentSnapshot.activeId === id && currentAudio === audio) {
    emit({ activeId: id, status: 'playing', error: null });
  }
}

export async function toggleSpeech(id: string, rawText: string): Promise<void> {
  if (currentSnapshot.activeId === id && currentSnapshot.status !== 'idle') {
    stopSpeech();
    return;
  }

  stopSpeech();

  const cleanText = stripMarkdownForSpeech(rawText);
  if (!cleanText) return;

  const cachedUrl = audioUrlCache.get(cleanText);
  if (cachedUrl) {
    emit({ activeId: id, status: 'loading', error: null });
    try {
      await playAudioUrl(id, cachedUrl);
      return;
    } catch {
      audioUrlCache.delete(cleanText);
    }
  }

  const controller = new AbortController();
  currentAbort = controller;
  emit({ activeId: id, status: 'loading', error: null });

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText }),
      signal: controller.signal,
    });

    if (controller.signal.aborted) return;

    if (!res.ok) {
      let msg = 'La voz no está disponible en este momento.';
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) msg = data.error;
      } catch {
        // Ignore JSON parse error
      }
      emit({ activeId: id, status: 'idle', error: msg });
      return;
    }

    const blob = await res.blob();
    if (controller.signal.aborted) return;

    if (!blob || blob.size < 100) {
      emit({ activeId: id, status: 'idle', error: 'El audio recibido está vacío.' });
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    cacheAudioUrl(cleanText, objectUrl);
    await playAudioUrl(id, objectUrl);
  } catch {
    if (controller.signal.aborted) return;
    emit({ activeId: id, status: 'idle', error: 'Error de conexión con la voz.' });
  } finally {
    if (currentAbort === controller) {
      currentAbort = null;
    }
  }
}
