import type { AttachmentFile, AttachmentImage, WebSource } from '../shared/types';

export interface StreamChatMessage {
  role: 'user' | 'assistant';
  content: string;
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
}

export interface StreamChatMeta {
  servedBy: string;
  model: string;
  fallbackNote?: string;
}

export interface StreamChatCallbacks {
  onDelta: (text: string) => void;
  onStatus?: (message: string) => void;
  onSources?: (sources: WebSource[]) => void;
  onMeta?: (meta: StreamChatMeta) => void;
  onDone?: () => void;
  onError: (message: string) => void;
}

export interface CustomAgentPayload {
  name: string;
  model: string;
  providerId?: 'google' | 'ovh' | 'kilo' | 'pollinations';
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  systemInstruction: string;
  supportsUrlContext?: boolean;
}

export async function streamAgentChat(
  agentId: string,
  messages: StreamChatMessage[],
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
  customAgent?: CustomAgentPayload,
  options?: {
    analyzeWithAll?: boolean;
    supportMode?: 'solo' | 'apoyo';
    enableWebSearch?: boolean;
  }
): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentId,
        messages,
        customAgent,
        ...(options?.analyzeWithAll === false ? { analyzeWithAll: false } : {}),
        ...(options?.supportMode ? { supportMode: options.supportMode } : {}),
        ...(options?.enableWebSearch ? { enableWebSearch: true } : {}),
      }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) {
      callbacks.onDone?.();
      return;
    }
    const msg = err instanceof Error ? err.message : 'No se pudo conectar con el servidor.';
    callbacks.onError(msg);
    return;
  }

  if (!response.ok) {
    try {
      const data = (await response.json()) as { message?: string; error?: string };
      callbacks.onError(data.message || data.error || `Error del servidor (${response.status}).`);
    } catch {
      callbacks.onError(`Error del servidor (${response.status}).`);
    }
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    callbacks.onError('La respuesta del servidor no admite lectura en tiempo real.');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let receivedError = false;
  let receivedDone = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        const line = part
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonText = line.slice(5).trim();
        if (!jsonText) continue;

        let event: {
          type?: string;
          text?: string;
          message?: string;
          sources?: WebSource[];
          servedBy?: string;
          model?: string;
          fallbackNote?: string;
        };
        try {
          event = JSON.parse(jsonText);
        } catch {
          continue;
        }

        if (event.type === 'delta' && typeof event.text === 'string') {
          callbacks.onDelta(event.text);
        } else if (event.type === 'status' && typeof event.message === 'string') {
          callbacks.onStatus?.(event.message);
        } else if (event.type === 'meta' && typeof event.servedBy === 'string') {
          callbacks.onMeta?.({
            servedBy: event.servedBy,
            model: event.model || '',
            fallbackNote: event.fallbackNote,
          });
        } else if (event.type === 'sources' && Array.isArray(event.sources)) {
          callbacks.onSources?.(event.sources);
        } else if (event.type === 'error') {
          receivedError = true;
          callbacks.onError(event.message || 'Ocurrió un error al generar la respuesta.');
        } else if (event.type === 'done') {
          receivedDone = true;
        }
      }
    }

    if (!receivedError) {
      if (receivedDone || !signal?.aborted) {
        callbacks.onDone?.();
      }
    }
  } catch (err) {
    if (signal?.aborted) {
      callbacks.onDone?.();
      return;
    }
    callbacks.onError(
      err instanceof Error ? err.message : 'La conexión se interrumpió antes de completar la respuesta.'
    );
  } finally {
    reader.releaseLock();
  }
}
