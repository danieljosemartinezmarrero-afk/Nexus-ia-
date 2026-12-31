import { useCallback, useEffect, useRef, useState } from 'react';

interface VersionPayload {
  version?: string;
}

const CHECK_INTERVAL_MS = 3 * 60 * 1000;

export function useAppAutoUpdate() {
  const initialVersionRef = useRef<string | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  const checkForUpdate = useCallback(async () => {
    try {
      const res = await fetch('/api/app/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as VersionPayload;
      if (!data.version) return;

      if (!initialVersionRef.current) {
        initialVersionRef.current = data.version;
        return;
      }

      if (data.version !== initialVersionRef.current) {
        setUpdateAvailable(true);
      }
    } catch {
      // Ignore offline/transient check errors
    }

    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            setUpdateAvailable(true);
          }
        }
      } catch {
        // Ignore SW update check failures in restricted contexts
      }
    }
  }, []);

  useEffect(() => {
    void checkForUpdate();
    const timer = window.setInterval(() => {
      void checkForUpdate();
    }, CHECK_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate();
      }
    };
    const onOnline = () => {
      void checkForUpdate();
    };
    const onSwUpdateReady = () => {
      setUpdateAvailable(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onOnline);
    window.addEventListener('nexus-update-available', onSwUpdateReady);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onOnline);
      window.removeEventListener('nexus-update-available', onSwUpdateReady);
    };
  }, [checkForUpdate]);

  const applyUpdate = useCallback(async () => {
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      } catch {
        // Continue to reload
      }
    }
    window.location.reload();
  }, []);

  return { updateAvailable, applyUpdate, dismissUpdate: () => setUpdateAvailable(false) };
}
