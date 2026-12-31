import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_CONSOLE_AUTH_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatAuthErrorEs(err: unknown): {
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const codeMatch = raw.match(/\((auth\/[^)]+)\)/);
  const code = codeMatch?.[1] || (typeof (err as { code?: string })?.code === 'string' ? (err as { code: string }).code : '');

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        message:
          'Cerraste la ventana de Google antes de terminar. Puedes reintentar o usar "Entrar ahora desde aquí".',
      };
    case 'auth/cancelled-popup-request':
      return { message: 'Se canceló el intento anterior. Vuelve a pulsar el botón.' };
    case 'auth/popup-blocked':
      return {
        message:
          'El navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes o entra con un clic usando "Entrar ahora desde aquí".',
      };
    case 'auth/unauthorized-domain':
      return {
        message:
          'Este enlace de vista previa no permite Google ahora mismo. Usa "Entrar ahora desde aquí" para acceder al instante.',
      };
    case 'auth/operation-not-allowed':
      return {
        message:
          'Este método no está disponible ahora. Usa "Entrar con Google" o "Entrar ahora desde aquí".',
      };
    case 'auth/too-many-requests':
      return { message: 'Demasiados intentos seguidos. Espera un momento y vuelve a probar.' };
    case 'auth/network-request-failed':
      return {
        message:
          'Sin conexión estable para conectar con Google. Revisa tu internet o usa "Entrar ahora desde aquí".',
      };
    default:
      return { message: raw || 'No se pudo completar el inicio de sesión.' };
  }
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
