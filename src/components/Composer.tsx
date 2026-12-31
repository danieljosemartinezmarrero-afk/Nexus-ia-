import {
  useRef,
  useState,
  useEffect,
  type KeyboardEvent,
  type ChangeEvent,
  type DragEvent,
  type ClipboardEvent,
} from 'react';
import { ArrowUp, FileCode2, FileText, Film, Music, Paperclip, Square, X } from 'lucide-react';
import type { AttachmentFile, AttachmentImage } from '../shared/types';
import {
  MAX_ATTACHMENTS_PER_MSG,
  formatFileSize,
  readFileAsAttachment,
} from '../lib/attachments';

interface ComposerProps {
  placeholder: string;
  onSend: (text: string, image?: AttachmentImage, attachments?: AttachmentFile[]) => void;
  onStop?: () => void;
  isStreaming: boolean;
  allowImages?: boolean;
  disabled?: boolean;
  footerHint?: string;
  attachmentHint?: string;
}

export function Composer({
  placeholder,
  onSend,
  onStop,
  isStreaming,
  allowImages = true,
  disabled = false,
  footerHint,
  attachmentHint,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [readingFiles, setReadingFiles] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const canSend =
    !disabled &&
    !isStreaming &&
    !readingFiles &&
    (value.trim().length > 0 || attachments.length > 0);

  const addFiles = async (fileList: File[]) => {
    if (!allowImages || fileList.length === 0) return;
    setAttachError(null);

    const remaining = MAX_ATTACHMENTS_PER_MSG - attachments.length;
    if (remaining <= 0) {
      setAttachError(`Puedes adjuntar hasta ${MAX_ATTACHMENTS_PER_MSG} archivos por mensaje.`);
      return;
    }

    const slice = fileList.slice(0, remaining);
    const errors: string[] = [];
    if (fileList.length > remaining) {
      errors.push(`Se tomaron los primeros ${remaining} archivo(s) (límite de ${MAX_ATTACHMENTS_PER_MSG}).`);
    }

    setReadingFiles(true);
    try {
      const results = await Promise.allSettled(slice.map((f) => readFileAsAttachment(f)));
      const loaded: AttachmentFile[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled') {
          loaded.push(r.value);
        } else {
          errors.push(
            r.reason instanceof Error ? r.reason.message : 'No se pudo leer uno de los archivos.'
          );
        }
      }
      if (loaded.length > 0) {
        setAttachments((prev) => [...prev, ...loaded].slice(0, MAX_ATTACHMENTS_PER_MSG));
      }
      if (errors.length > 0) {
        setAttachError(errors[0]);
      }
    } finally {
      setReadingFiles(false);
    }
  };

  const removeAttachment = (idx: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== idx));
    setAttachError(null);
  };

  const submit = () => {
    if (!canSend) return;
    const trimmed = value.trim();
    const firstImage = attachments.find((a) => a.kind === 'image' && a.dataUrl);
    const legacyImage: AttachmentImage | undefined =
      attachments.length === 1 && firstImage?.dataUrl
        ? {
            name: firstImage.name,
            mimeType: firstImage.mimeType,
            dataUrl: firstImage.dataUrl,
          }
        : undefined;

    onSend(trimmed, legacyImage, attachments.length > 0 ? attachments : undefined);
    setValue('');
    setAttachments([]);
    setAttachError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    void addFiles(files);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!allowImages || disabled || isStreaming) return;
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!allowImages || disabled || isStreaming) return;
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    void addFiles(files);
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!allowImages || disabled || isStreaming) return;
    const files = Array.from(e.clipboardData.files || []);
    if (files.length > 0) {
      void addFiles(files);
    }
  };

  return (
    <div className="w-full px-4 pb-4 pt-2 sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-xl border bg-white transition-colors dark:bg-[#16181D] ${
            isDragging
              ? 'border-[#1E40AF] ring-2 ring-[#1E40AF]/20 dark:border-[#60A5FA] dark:ring-[#60A5FA]/20'
              : 'border-[#E5E5E0] focus-within:border-[#1E40AF]/60 dark:border-[#262930] dark:focus-within:border-[#60A5FA]/60'
          }`}
        >
          {attachments.length > 0 && (
            <div className="space-y-2 border-b border-[#E5E5E0] px-3.5 py-2.5 dark:border-[#262930]">
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => {
                  const Icon =
                    att.kind === 'video'
                      ? Film
                      : att.kind === 'audio'
                        ? Music
                        : att.kind === 'text'
                          ? FileCode2
                          : FileText;
                  const typeLabel =
                    att.kind === 'image'
                      ? 'Imagen'
                      : att.kind === 'video'
                        ? 'Video'
                        : att.kind === 'audio'
                          ? 'Audio'
                          : att.kind === 'text'
                            ? 'Texto / código'
                            : 'Archivo';
                  const sizeLabel = formatFileSize(att.sizeBytes);

                  return (
                    <div
                      key={`${att.name}-${idx}`}
                      className="flex max-w-full items-center gap-2 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] py-1.5 pl-1.5 pr-1 dark:border-[#262930] dark:bg-[#0E0F12]"
                    >
                      {att.kind === 'image' && att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="h-9 w-9 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-white text-[#1E40AF] dark:bg-[#1E2128] dark:text-[#60A5FA]">
                          <Icon className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 max-w-[160px]">
                        <p className="truncate text-xs font-medium text-[#141413] dark:text-[#F2F3F5]">
                          {att.name}
                        </p>
                        <p className="truncate text-[10.5px] text-[#5A5A55] dark:text-[#9CA1AD]">
                          {typeLabel}
                          {sizeLabel ? ` · ${sizeLabel}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeAttachment(idx)}
                        aria-label={`Quitar ${att.name}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#1E40AF] dark:text-[#60A5FA]">
                {attachmentHint ||
                  'Se analizará con las 10 inteligencias artificiales para darte la respuesta más integrada.'}
              </p>
            </div>
          )}

          {readingFiles && (
            <div className="border-b border-[#E5E5E0] px-3.5 py-2 text-xs text-[#5A5A55] dark:border-[#262930] dark:text-[#9CA1AD]">
              Cargando archivo…
            </div>
          )}

          {attachError && (
            <div className="border-b border-[#E5E5E0] px-3.5 py-2 text-xs text-[#B91C1C] dark:border-[#262930] dark:text-[#F87171]">
              {attachError}
            </div>
          )}

          <div className="flex items-end gap-2 p-2.5 sm:p-3">
            {allowImages && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="*/*"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled || isStreaming || readingFiles}
                  title="Adjuntar foto, video, audio, PDF o archivo"
                  aria-label="Adjuntar foto, video, audio, PDF o archivo"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#5A5A55] transition-colors hover:bg-[#EFEFEB] hover:text-[#141413] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
                >
                  <Paperclip className="h-[18px] w-[18px]" />
                </button>
              </>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                isDragging ? 'Suelta aquí tu foto, video o archivo…' : placeholder
              }
              disabled={disabled}
              className="scrollbar-thin max-h-[180px] min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-relaxed text-[#141413] placeholder:text-[#787872] focus:outline-none disabled:opacity-50 dark:text-[#F2F3F5] dark:placeholder:text-[#737884]"
            />

            {isStreaming && onStop ? (
              <button
                type="button"
                onClick={onStop}
                title="Detener respuesta"
                aria-label="Detener respuesta"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#141413] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#2C2C2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] dark:bg-[#F2F3F5] dark:text-[#0E0F12] dark:hover:bg-white whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Detener</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                title="Enviar mensaje"
                aria-label="Enviar mensaje"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1E40AF] text-white transition-colors hover:bg-[#1D4ED8] disabled:bg-[#E5E5E0] disabled:text-[#8E8E87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] focus-visible:ring-offset-2 dark:bg-[#2563EB] dark:hover:bg-[#3B82F6] dark:disabled:bg-[#262930] dark:disabled:text-[#666B78]"
              >
                <ArrowUp className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        </div>

        <p className="mt-2 text-center text-[12px] text-[#6B6B65] dark:text-[#888E9B]">
          {footerHint || 'Adjunta fotos, videos, audios o archivos · Enter para enviar'}
        </p>
      </div>
    </div>
  );
}

