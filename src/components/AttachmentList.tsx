import { FileCode2, FileText, Film, Music } from 'lucide-react';
import type { AttachmentFile, AttachmentImage } from '../shared/types';
import { formatFileSize } from '../lib/attachments';

interface AttachmentListProps {
  image?: AttachmentImage;
  attachments?: AttachmentFile[];
  compact?: boolean;
}

export function AttachmentList({ image, attachments, compact = false }: AttachmentListProps) {
  const items: AttachmentFile[] = [
    ...(Array.isArray(attachments) ? attachments : []),
    ...(image?.dataUrl && !(attachments && attachments.length > 0)
      ? [{ name: image.name, mimeType: image.mimeType, kind: 'image' as const, dataUrl: image.dataUrl }]
      : []),
  ];

  if (items.length === 0) return null;

  return (
    <div className={`mb-2.5 flex flex-wrap gap-2 ${compact ? 'mb-2' : ''}`}>
      {items.map((att, idx) => {
        const key = `${att.name}-${idx}`;
        if (att.kind === 'image' && att.dataUrl) {
          return (
            <img
              key={key}
              src={att.dataUrl}
              alt={att.name}
              className={`${compact ? 'max-h-36' : 'max-h-60'} rounded-lg border border-[#E5E5E0] object-contain dark:border-[#262930]`}
            />
          );
        }
        if (att.kind === 'video' && att.dataUrl) {
          return (
            <video
              key={key}
              src={att.dataUrl}
              controls
              preload="metadata"
              className={`${compact ? 'max-h-40' : 'max-h-64'} max-w-full rounded-lg border border-[#E5E5E0] bg-black dark:border-[#262930]`}
            />
          );
        }
        if (att.kind === 'audio' && att.dataUrl) {
          return (
            <div
              key={key}
              className="flex min-w-[220px] flex-col gap-1 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-3 py-2 dark:border-[#262930] dark:bg-[#0E0F12]"
            >
              <span className="flex items-center gap-1.5 truncate text-[11.5px] font-medium text-[#141413] dark:text-[#F2F3F5]">
                <Music className="h-3.5 w-3.5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                <span className="truncate">{att.name}</span>
              </span>
              <audio src={att.dataUrl} controls preload="metadata" className="h-8 w-full" />
            </div>
          );
        }

        const Icon = att.kind === 'video' ? Film : att.kind === 'audio' ? Music : att.kind === 'text' ? FileCode2 : FileText;
        const sizeLabel = formatFileSize(att.sizeBytes);
        const typeLabel =
          att.kind === 'video'
            ? 'Video'
            : att.kind === 'audio'
              ? 'Audio'
              : att.kind === 'text'
                ? 'Texto / código'
                : att.kind === 'image'
                  ? 'Imagen'
                  : 'Archivo';

        return (
          <div
            key={key}
            className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#E5E5E0] bg-[#F7F7F5] px-2.5 py-1.5 text-xs dark:border-[#262930] dark:bg-[#0E0F12]"
          >
            <Icon className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div className="min-w-0">
              <p className="truncate font-medium text-[#141413] dark:text-[#F2F3F5]">{att.name}</p>
              <p className="text-[10.5px] text-[#6B6B65] dark:text-[#888E9B]">
                {typeLabel}
                {sizeLabel ? ` · ${sizeLabel}` : ''}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
