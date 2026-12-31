import type { AttachmentFile, AttachmentKind } from '../shared/types';

export const MAX_BINARY_FILE_BYTES = 20 * 1024 * 1024; // 20 MB (video, audio, PDF, photos)
export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB (code, CSV, JSON, logs, TXT)
export const MAX_ATTACHMENTS_PER_MSG = 6;

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'xml',
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'py',
  'java',
  'kt',
  'c',
  'cpp',
  'h',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'sh',
  'bash',
  'yaml',
  'yml',
  'toml',
  'ini',
  'env',
  'log',
  'svg',
  'gradle',
  'swift',
  'dart',
]);

function getExtension(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function classifyAttachmentKind(mimeType: string, fileName: string): AttachmentKind {
  const mime = (mimeType || '').toLowerCase();
  const ext = getExtension(fileName);

  if (mime.startsWith('image/') && ext !== 'svg') return 'image';
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'avi', 'mkv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'opus'].includes(ext)) {
    return 'audio';
  }
  if (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript') ||
    mime.includes('typescript') ||
    mime.includes('csv') ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return 'text';
  }
  return 'document';
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function readFileAsAttachment(file: File): Promise<AttachmentFile> {
  const kind = classifyAttachmentKind(file.type, file.name);
  const maxBytes = kind === 'text' ? MAX_TEXT_FILE_BYTES : MAX_BINARY_FILE_BYTES;

  if (file.size > maxBytes) {
    const maxLabel = kind === 'text' ? '2 MB' : '20 MB';
    return Promise.reject(
      new Error(`"${file.name}" supera el límite permitido (${maxLabel}).`)
    );
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer "${file.name}".`));

    if (kind === 'text') {
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        resolve({
          name: file.name,
          mimeType: file.type || 'text/plain',
          kind: 'text',
          sizeBytes: file.size,
          textContent: text.slice(0, 60000),
        });
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const inferredMime =
          file.type ||
          (kind === 'video'
            ? 'video/mp4'
            : kind === 'audio'
              ? 'audio/mpeg'
              : kind === 'image'
                ? 'image/png'
                : 'application/pdf');
        resolve({
          name: file.name,
          mimeType: inferredMime,
          kind,
          sizeBytes: file.size,
          dataUrl,
        });
      };
      reader.readAsDataURL(file);
    }
  });
}

/**
 * Strips heavy binary payloads before writing to browser localStorage while
 * keeping filenames, kinds, sizes, and small image thumbnails intact.
 */
export function compactAttachmentForStorage(att: AttachmentFile): AttachmentFile {
  const isHeavy =
    att.kind === 'video' ||
    att.kind === 'audio' ||
    att.kind === 'document' ||
    (att.dataUrl ? att.dataUrl.length > 160_000 : false);
  if (!isHeavy) return att;
  return {
    name: att.name,
    mimeType: att.mimeType,
    kind: att.kind,
    sizeBytes: att.sizeBytes,
    textContent: att.textContent ? att.textContent.slice(0, 4000) : undefined,
  };
}
