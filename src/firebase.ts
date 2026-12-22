import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const BOOTSTRAPPED_ADMIN_EMAIL = 'chandramuhammadk@gmail.com';
export const STAFF_EMAIL_DOMAIN = 'simsetdir.rsud.local';
export const STAFF_CLEAN_EMAIL_DOMAIN = 'pegawai.simsetdir.rsud.local';
export const STAFF_CLEAN_FALLBACK_DOMAINS = [
  'pegawai.simsetdir.rsud.local',
  'staf.simsetdir.rsud.local',
  'akun.simsetdir.rsud.local',
] as const;
export const STAFF_LOGIN_DOMAINS = [
  'pegawai.simsetdir.rsud.local',
  'simsetdir.rsud.local',
  'staf.simsetdir.rsud.local',
  'akun.simsetdir.rsud.local',
] as const;

export const app: FirebaseApp = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function buildFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): Error {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return new Error(JSON.stringify(errInfo));
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  throw buildFirestoreError(error, operationType, path);
}

/**
 * Converts a short RSUD staff username (e.g. "unit.igd") into a valid
 * Firebase Authentication email address without requiring personal emails.
 */
export function toStaffEmail(usernameOrEmail: string): string {
  const clean = usernameOrEmail.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  const sanitized = clean.replace(/[^a-z0-9._-]/g, '');
  return `${sanitized}@${STAFF_EMAIL_DOMAIN}`;
}

export function toStaffEmailWithDomain(
  usernameOrEmail: string,
  domain: string
): string {
  const clean = usernameOrEmail.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  const sanitized = clean.replace(/[^a-z0-9._-]/g, '');
  return `${sanitized}@${domain}`;
}

export function isInternalStaffEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  return STAFF_LOGIN_DOMAINS.some((domain) => lower.endsWith(`@${domain}`));
}

export function getStaffLoginCandidateEmails(usernameOrEmail: string): string[] {
  const clean = usernameOrEmail.trim().toLowerCase();
  if (!clean) return [];
  if (clean.includes('@')) return [clean];
  const sanitized = clean.replace(/[^a-z0-9._-]/g, '');
  if (!sanitized) return [];
  return STAFF_LOGIN_DOMAINS.map((domain) => `${sanitized}@${domain}`);
}

/**
 * Transparently signs in an RSUD staff member using a short username (without @),
 * checking clean internal domains first (@pegawai.simsetdir.rsud.local) and falling
 * back to legacy (@simsetdir.rsud.local) and overflow internal domains.
 */
export async function signInStaffWithPassword(
  usernameOrEmail: string,
  password: string
): Promise<void> {
  const candidates = getStaffLoginCandidateEmails(usernameOrEmail);
  if (candidates.length === 0) {
    throw new Error('Masukkan username atau email yang valid.');
  }

  let lastCredentialErr: unknown = null;
  for (const candidateEmail of candidates) {
    try {
      await signInWithEmailAndPassword(auth, candidateEmail, password);
      return;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        lastCredentialErr = err;
        continue;
      }
      throw err;
    }
  }

  throw lastCredentialErr || new Error('Username atau kata sandi tidak cocok.');
}

export function extractUsernameFromEmail(email: string | null | undefined): string {
  if (!email) return 'pegawai';
  const local = email.split('@')[0] || 'pegawai';
  return local.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'pegawai';
}

function getSecondaryStaffAuth(): Auth {
  const secondaryName = 'simsetdir-staff-provisioner';
  const existingApp = getApps().find((a) => a.name === secondaryName);
  const secondaryApp = existingApp || initializeApp(firebaseConfig, secondaryName);
  return getAuth(secondaryApp);
}

/**
 * Provisions a new Firebase Auth Email/Password user using an isolated
 * secondary Firebase App instance so the currently signed-in Super Admin
 * or Sekretaris is never logged out.
 */
export async function createStaffAuthAccount(
  usernameOrEmail: string,
  password: string
): Promise<{ uid: string; email: string }> {
  const email = toStaffEmail(usernameOrEmail);
  const secondaryAuth = getSecondaryStaffAuth();

  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email,
      password
    );
    const uid = credential.user.uid;
    await signOut(secondaryAuth);
    return { uid, email };
  } catch (err) {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore sign-out cleanup error
    }
    throw err;
  }
}

/**
 * Creates a clean, number-free staff Firebase Auth user by cycling through
 * clean internal domains (@pegawai.simsetdir.rsud.local, @staf.simsetdir.rsud.local,
 * @akun.simsetdir.rsud.local) whenever an earlier domain email is already occupied.
 * Never logs out the primary Super Admin / Sekretaris session.
 */
export async function createCleanStaffAuthAccount(
  username: string,
  password: string,
  excludeEmail?: string
): Promise<{ uid: string; email: string }> {
  const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!cleanUser) {
    throw new Error('Username tidak valid.');
  }

  const secondaryAuth = getSecondaryStaffAuth();
  const normalizedExclude = (excludeEmail || '').trim().toLowerCase();
  const domainQueue = STAFF_CLEAN_FALLBACK_DOMAINS.filter(
    (d) => `${cleanUser}@${d}` !== normalizedExclude
  );

  let lastErr: unknown = null;
  for (const domain of domainQueue) {
    const email = `${cleanUser}@${domain}`;
    try {
      const credential = await createUserWithEmailAndPassword(
        secondaryAuth,
        email,
        password
      );
      const uid = credential.user.uid;
      await signOut(secondaryAuth);
      return { uid, email };
    } catch (err) {
      try {
        await signOut(secondaryAuth);
      } catch {
        // ignore cleanup error
      }
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }

  throw (
    lastErr ||
    new Error(
      `Seluruh domain internal untuk @${cleanUser} sudah terpakai di Firebase Auth.`
    )
  );
}

/**
 * Signs into a staff account on the isolated secondary Firebase Auth instance
 * using its known current password and permanently deletes that Auth account.
 * Used to automatically clean up old numbered accounts (e.g. zea2@simsetdir.rsud.local)
 * right after migrating to a clean number-free email.
 */
export async function deleteStaffAuthAccountWithPassword(
  emailOrUsername: string,
  currentPassword: string
): Promise<void> {
  const email = toStaffEmail(emailOrUsername);
  const secondaryAuth = getSecondaryStaffAuth();

  try {
    const credential = await signInWithEmailAndPassword(
      secondaryAuth,
      email,
      currentPassword
    );
    await deleteUser(credential.user);
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Updates another staff user's password when their old password is known,
 * running inside the isolated secondary Firebase App instance so the
 * currently signed-in Super Admin or Sekretaris remains logged in.
 */
export async function updateStaffPasswordWithOldPassword(
  usernameOrEmail: string,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  const email = toStaffEmail(usernameOrEmail);
  const secondaryAuth = getSecondaryStaffAuth();

  try {
    const credential = await signInWithEmailAndPassword(
      secondaryAuth,
      email,
      oldPassword
    );
    await updatePassword(credential.user, newPassword);
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore sign-out cleanup error
    }
  }
}

/**
 * Checks whether the currently signed-in Firebase user has an Email/Password
 * provider attached (as opposed to Google SSO only).
 */
export function isCurrentUserPasswordProvider(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

/**
 * Self-service password change for the currently signed-in Email/Password user.
 * Re-authenticates with currentPassword before calling updatePassword.
 */
export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isCurrentUserPasswordProvider()) {
    throw new Error(
      'Akun Anda masuk menggunakan Google SSO. Ubah kata sandi langsung melalui pengaturan Akun Google Anda.'
    );
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export interface QrKioskAuthResult {
  uid: string;
  isAnonymous: boolean;
  email: string | null;
}

/**
 * Ensures an authenticated Firebase session for zero-login QR Kiosk forms.
 * Uses the existing signed-in staff session if present, otherwise silently
 * establishes a Firebase Anonymous Auth session in the background.
 */
export async function ensureQrKioskAuth(): Promise<QrKioskAuthResult> {
  if (auth.currentUser) {
    return {
      uid: auth.currentUser.uid,
      isAnonymous: auth.currentUser.isAnonymous,
      email: auth.currentUser.email,
    };
  }
  const cred = await signInAnonymously(auth);
  return {
    uid: cred.user.uid,
    isAnonymous: cred.user.isAnonymous,
    email: cred.user.email,
  };
}

export function formatFirebaseAuthError(err: unknown): {
  message: string;
  needsEmailPasswordEnable?: boolean;
  needsAnonymousAuthEnable?: boolean;
  needsAuthorizedDomain?: boolean;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  if (code === 'auth/admin-restricted-operation') {
    return {
      message:
        'Akses QR tanpa login (Anonymous Authentication) belum diaktifkan di Firebase Console proyek ini.',
      needsAnonymousAuthEnable: true,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        'Metode autentikasi ini (Email/Password atau Anonymous) belum diaktifkan di Firebase Console proyek ini.',
      needsEmailPasswordEnable: true,
      needsAnonymousAuthEnable: true,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      message:
        'Domain ini belum terdaftar pada Authorized Domains di Firebase Authentication.',
      needsAuthorizedDomain: true,
    };
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      message:
        'Username atau kata sandi tidak cocok. Pastikan akun sudah dibuat di menu Kelola Akun atau hubungi Super Admin / Sekretaris.',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      message:
        'Username / email tersebut sudah terdaftar di Firebase Authentication. Gunakan username lain.',
    };
  }
  if (code === 'auth/weak-password') {
    return {
      message:
        'Kata sandi terlalu pendek untuk Firebase Auth. Gunakan minimal 6 karakter.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      message: 'Jendela masuk Google ditutup sebelum proses selesai. Silakan coba lagi.',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      message:
        'Terlalu banyak percobaan login gagal. Tunggu beberapa saat lalu coba kembali.',
    };
  }
  if (code === 'auth/requires-recent-login') {
    return {
      message:
        'Demi keamanan, silakan keluar lalu masuk kembali terlebih dahulu sebelum mengganti kata sandi.',
    };
  }
  return {
    message:
      err instanceof Error
        ? err.message
        : 'Terjadi kendala saat menghubungkan ke Firebase Authentication.',
  };
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
    }
  }
}

void testConnection();
