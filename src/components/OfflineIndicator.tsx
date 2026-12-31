import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-[#D97706]/40 bg-[#FFFBEB] px-3 py-2 text-xs font-medium text-[#92400E] shadow-sm dark:border-[#F59E0B]/40 dark:bg-[#451A03] dark:text-[#FCD34D]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Sin conexión — usando datos guardados en el dispositivo.</span>
    </div>
  );
}
