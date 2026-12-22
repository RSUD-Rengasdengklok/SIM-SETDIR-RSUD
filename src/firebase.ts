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

export function isInternalStaffEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${STAFF_EMAIL_DOMAIN}`);
}

export async function signInStaffWithPassword(
  usernameOrEmail: string,
  password: string
): Promise<void> {
  const email = toStaffEmail(usernameOrEmail);
  await signInWithEmailAndPassword(auth, email, password);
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
 * Signs into a staff account on the isolated secondary Firebase Auth instance
 * using its known current password and permanently deletes that Auth account.
 * Used to automatically clean up old numbered accounts (e.g. dr.irwan2@simsetdir.rsud.local)
 * right after migrating to the clean number-free @simsetdir.rsud.local account.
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
 * Verifies a staff account's password on the isolated secondary Firebase Auth
 * instance without disrupting the currently signed-in Super Admin session.
 * Returns true if credentials are valid, false on invalid-credential/wrong-password,
 * and rethrows rate-limit or network errors.
 */
export async function verifyStaffPassword(
  usernameOrEmail: string,
  password: string
): Promise<boolean> {
  const email = toStaffEmail(usernameOrEmail);
  const secondaryAuth = getSecondaryStaffAuth();

  try {
    await signInWithEmailAndPassword(secondaryAuth, email, password);
    return true;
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
      return false;
    }
    throw err;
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

export function isFirebaseRateLimitError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === 'auth/too-many-requests';
}

export function formatFirebaseAuthError(err: unknown): {
  message: string;
  needsEmailPasswordEnable?: boolean;
  needsAnonymousAuthEnable?: boolean;
  needsAuthorizedDomain?: boolean;
  isRateLimited?: boolean;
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
        'Batas sementara Firebase Authentication tercapai (terlalu banyak permintaan dalam waktu singkat). Akun tetap aman — tunggu 15–60 menit atau ganti jaringan internet/hotspot, lalu lanjutkan per 10 akun.',
      isRateLimited: true,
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
