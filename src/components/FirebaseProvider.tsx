import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  formatAuthErrorEs,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';

export interface NexusUserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  syncCode: string;
  authProvider: 'google.com' | 'local' | 'otro';
  isLocalOnly?: boolean;
}

interface AuthActionResult {
  ok: boolean;
  message?: string;
}

interface FirebaseContextValue {
  authReady: boolean;
  user: User | null;
  profile: NexusUserProfile | null;
  isSignedIn: boolean;
  isCloudAccount: boolean;
  isVerified: boolean;
  busy: boolean;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInQuickLocal: (nameOrEmail?: string) => AuthActionResult;
  signOutUser: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const QUICK_SESSION_KEY = 'nexus.quick_session.v1';
const QUICK_SYNC_CODE_KEY = 'nexus.quick_sync_code.v1';

function makeSyncCode(seed: string): string {
  const clean = seed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().padEnd(8, 'X');
  return `NX-${clean.slice(0, 4)}-${clean.slice(-4)}`;
}

function getOrCreateQuickSyncCode(): string {
  try {
    const saved = window.localStorage.getItem(QUICK_SYNC_CODE_KEY);
    if (saved && /^NX-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(saved)) {
      return saved;
    }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rand = (n: number) =>
      Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const created = `NX-${rand(4)}-${rand(4)}`;
    window.localStorage.setItem(QUICK_SYNC_CODE_KEY, created);
    return created;
  } catch {
    return 'NX-USER-SYNC';
  }
}

function loadQuickProfile(): NexusUserProfile | null {
  try {
    const raw = window.localStorage.getItem(QUICK_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NexusUserProfile>;
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.displayName !== 'string' ||
      !parsed.displayName.trim() ||
      typeof parsed.syncCode !== 'string'
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      displayName: parsed.displayName.trim().slice(0, 80),
      ...(typeof parsed.email === 'string' && parsed.email.trim()
        ? { email: parsed.email.trim().slice(0, 160) }
        : {}),
      syncCode: parsed.syncCode,
      authProvider: 'local',
      isLocalOnly: true,
    };
  } catch {
    return null;
  }
}

function saveQuickProfile(next: NexusUserProfile | null): void {
  try {
    if (!next) {
      window.localStorage.removeItem(QUICK_SESSION_KEY);
    } else {
      window.localStorage.setItem(QUICK_SESSION_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
}

function sanitizeProfileFields(user: User): NexusUserProfile {
  const rawName = user.displayName?.trim() || user.email?.split('@')[0]?.trim() || 'Usuario Nexus';
  const safeName = rawName.slice(0, 80) || 'Usuario Nexus';
  const safeEmail = user.email ? user.email.trim().slice(0, 160) : undefined;
  const safePhoto =
    user.photoURL && /^https?:\/\//i.test(user.photoURL)
      ? user.photoURL.slice(0, 400)
      : undefined;
  return {
    uid: user.uid,
    displayName: safeName,
    ...(safeEmail ? { email: safeEmail } : {}),
    ...(safePhoto ? { photoURL: safePhoto } : {}),
    syncCode: makeSyncCode(user.uid),
    authProvider: user.providerData[0]?.providerId === 'google.com' ? 'google.com' : 'otro',
    isLocalOnly: false,
  };
}

const inFlightProfileLoads = new Map<string, Promise<NexusUserProfile>>();

async function readOrCreateUserProfileDoc(user: User): Promise<NexusUserProfile> {
  const base = sanitizeProfileFields(user);
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  await user.getIdToken(false).catch(() => undefined);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data() as Partial<NexusUserProfile>;
    return {
      uid: user.uid,
      displayName:
        typeof data.displayName === 'string' && data.displayName.trim()
          ? data.displayName.trim().slice(0, 80)
          : base.displayName,
      ...(base.email ? { email: base.email } : {}),
      ...(base.photoURL ? { photoURL: base.photoURL } : {}),
      syncCode:
        typeof data.syncCode === 'string' && /^[A-Z0-9-]{8,32}$/.test(data.syncCode)
          ? data.syncCode
          : base.syncCode,
      authProvider: base.authProvider,
      isLocalOnly: false,
    };
  }

  if (!user.emailVerified) {
    return base;
  }

  const createPayload: Record<string, unknown> = {
    uid: user.uid,
    displayName: base.displayName,
    syncCode: base.syncCode,
    authProvider: base.authProvider === 'google.com' ? 'google.com' : 'otro',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (base.email) createPayload.email = base.email;
  if (base.photoURL) createPayload.photoURL = base.photoURL;

  try {
    await setDoc(ref, createPayload);
    return base;
  } catch (err) {
    // If a concurrent call/tab just created the profile doc, setDoc evaluates as update
    // and fails the immutable createdAt rule. Re-read cleanly before throwing.
    try {
      const retrySnap = await getDoc(ref);
      if (retrySnap.exists()) {
        const data = retrySnap.data() as Partial<NexusUserProfile>;
        return {
          uid: user.uid,
          displayName:
            typeof data.displayName === 'string' && data.displayName.trim()
              ? data.displayName.trim().slice(0, 80)
              : base.displayName,
          ...(base.email ? { email: base.email } : {}),
          ...(base.photoURL ? { photoURL: base.photoURL } : {}),
          syncCode:
            typeof data.syncCode === 'string' && /^[A-Z0-9-]{8,32}$/.test(data.syncCode)
              ? data.syncCode
              : base.syncCode,
          authProvider: base.authProvider,
          isLocalOnly: false,
        };
      }
    } catch {
      // Fall through to report the original create error with full context
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function ensureUserProfileDoc(user: User): Promise<NexusUserProfile> {
  const existing = inFlightProfileLoads.get(user.uid);
  if (existing) return existing;
  const pending = readOrCreateUserProfileDoc(user).finally(() => {
    inFlightProfileLoads.delete(user.uid);
  });
  inFlightProfileLoads.set(user.uid, pending);
  return pending;
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [verifiedState, setVerifiedState] = useState(false);
  const [cloudProfile, setCloudProfile] = useState<NexusUserProfile | null>(null);
  const [quickProfile, setQuickProfile] = useState<NexusUserProfile | null>(() =>
    typeof window !== 'undefined' ? loadQuickProfile() : null
  );
  const [busy, setBusy] = useState(false);

  const hydrateCloudProfile = useCallback(async (nextUser: User | null) => {
    if (!nextUser) {
      setCloudProfile(null);
      return;
    }
    try {
      const loaded = await ensureUserProfileDoc(nextUser);
      setCloudProfile(loaded);
    } catch {
      setCloudProfile(sanitizeProfileFields(nextUser));
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setVerifiedState(Boolean(nextUser?.emailVerified));
      setAuthReady(true);
      if (nextUser) {
        saveQuickProfile(null);
        setQuickProfile(null);
      }
      void hydrateCloudProfile(nextUser);
    });
    return unsub;
  }, [hydrateCloudProfile]);

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      saveQuickProfile(null);
      setQuickProfile(null);
      await hydrateCloudProfile(cred.user);
      return {
        ok: true,
        message: `Sesión iniciada con Google como ${cred.user.displayName || cred.user.email}.`,
      };
    } catch (err) {
      const formatted = formatAuthErrorEs(err);
      return { ok: false, message: formatted.message };
    } finally {
      setBusy(false);
    }
  }, [hydrateCloudProfile]);

  const signInQuickLocal = useCallback((nameOrEmail?: string): AuthActionResult => {
    const raw = (nameOrEmail || '').trim();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
    const displayName = isEmail
      ? raw.split('@')[0].slice(0, 80) || 'Usuario Nexus'
      : raw.slice(0, 80) || 'Usuario Nexus';
    const syncCode = getOrCreateQuickSyncCode();
    const next: NexusUserProfile = {
      uid: `local_${syncCode.toLowerCase()}`,
      displayName,
      ...(isEmail ? { email: raw.slice(0, 160) } : {}),
      syncCode,
      authProvider: 'local',
      isLocalOnly: true,
    };
    saveQuickProfile(next);
    setQuickProfile(next);
    return {
      ok: true,
      message: `Listo, ${displayName}. Entraste al instante desde aquí.`,
    };
  }, []);

  const signOutUser = useCallback(async () => {
    setBusy(true);
    try {
      saveQuickProfile(null);
      setQuickProfile(null);
      if (auth.currentUser) {
        await signOut(auth);
      }
      setCloudProfile(null);
      setVerifiedState(false);
    } finally {
      setBusy(false);
    }
  }, []);

  const activeProfile = user ? cloudProfile : quickProfile;
  const isSignedIn = Boolean(user || quickProfile);
  const isCloudAccount = Boolean(user && verifiedState);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      authReady,
      user,
      profile: activeProfile,
      isSignedIn,
      isCloudAccount,
      isVerified: verifiedState,
      busy,
      signInWithGoogle,
      signInQuickLocal,
      signOutUser,
    }),
    [
      authReady,
      user,
      activeProfile,
      isSignedIn,
      isCloudAccount,
      verifiedState,
      busy,
      signInWithGoogle,
      signInQuickLocal,
      signOutUser,
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebaseAuth(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth debe usarse dentro de FirebaseProvider.');
  }
  return ctx;
}
