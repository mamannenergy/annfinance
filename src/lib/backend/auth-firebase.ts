import type { FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { AppError } from '@/lib/core/errors';
import type { AuthAdapter, AuthUser } from './auth';

/** Friendly messages for Firebase Authentication error codes. */
export function authError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const code = (e as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/email-already-in-use':
      return new AppError(409, 'An account with this email already exists. Try logging in.');
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return new AppError(401, 'Incorrect email or password');
    case 'auth/too-many-requests':
      return new AppError(429, 'Too many attempts. Please wait a few minutes and try again.');
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return new AppError(400, 'Please choose a stronger password.');
    case 'auth/invalid-email':
      return new AppError(400, 'Enter a valid email address');
    case 'auth/user-disabled':
      return new AppError(403, 'This account has been disabled.');
    case 'auth/network-request-failed':
      return new AppError(503, 'Network error. Check your connection and try again.');
    case 'auth/operation-not-allowed':
      return new AppError(503, 'Email sign-in is not switched on for this site yet.');
    case 'auth/unauthorized-domain':
    case 'auth/unauthorized-continue-uri':
      return new AppError(503, 'This web address is not authorised for sign-in yet.');
    default:
      return new AppError(500, 'Sign-in failed. Please try again.');
  }
}

export class FirebaseAuthAdapter implements AuthAdapter {
  readonly kind = 'firebase' as const;
  private readonly auth: Auth;
  private readonly readyP: Promise<void>;

  constructor(app: FirebaseApp) {
    this.auth = getAuth(app);
    this.readyP = this.auth.authStateReady();
  }

  private map(u: User | null): AuthUser | null {
    return u ? { uid: u.uid, email: (u.email ?? '').toLowerCase(), emailVerified: u.emailVerified, name: u.displayName ?? undefined } : null;
  }

  ready(): Promise<void> {
    return this.readyP;
  }

  current(): AuthUser | null {
    return this.map(this.auth.currentUser);
  }

  onChange(cb: (u: AuthUser | null) => void): () => void {
    return onAuthStateChanged(this.auth, (u) => cb(this.map(u)));
  }

  async signUp(email: string, password: string, name: string): Promise<AuthUser> {
    try {
      const cred = await createUserWithEmailAndPassword(this.auth, email, password);
      await updateProfile(cred.user, { displayName: name }).catch(() => undefined);
      await sendEmailVerification(cred.user, { url: `${location.origin}/` }).catch(() => undefined);
      return this.map(cred.user)!;
    } catch (e) {
      throw authError(e);
    }
  }

  async signIn(email: string, password: string): Promise<AuthUser> {
    try {
      const cred = await signInWithEmailAndPassword(this.auth, email, password);
      return this.map(cred.user)!;
    } catch (e) {
      throw authError(e);
    }
  }

  async signOut(): Promise<void> {
    await signOut(this.auth);
  }

  async resetPassword(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(this.auth, email, { url: `${location.origin}/login/` });
    } catch (e) {
      // Don't reveal whether an account exists for this address.
      const code = (e as { code?: string })?.code;
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') return;
      throw authError(e);
    }
  }

  async sendVerification(): Promise<void> {
    const u = this.auth.currentUser;
    if (!u) throw new AppError(401, 'Please log in to continue');
    try {
      await sendEmailVerification(u, { url: `${location.origin}/admin/` });
    } catch (e) {
      throw authError(e);
    }
  }

  async refresh(): Promise<AuthUser | null> {
    const u = this.auth.currentUser;
    if (!u) return null;
    await u.reload();
    // A fresh ID token carries email_verified=true to the security rules.
    await u.getIdToken(true);
    return this.map(this.auth.currentUser);
  }
}
