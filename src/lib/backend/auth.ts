import { AppError } from '@/lib/core/errors';
import { newId } from '@/lib/core/ids';

export interface AuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

/** Sign-in provider: Firebase Authentication, or a local stand-in for development and tests. */
export interface AuthAdapter {
  readonly kind: 'firebase' | 'local';
  ready(): Promise<void>;
  current(): AuthUser | null;
  onChange(cb: (u: AuthUser | null) => void): () => void;
  signUp(email: string, password: string, name: string): Promise<AuthUser>;
  signIn(email: string, password: string): Promise<AuthUser>;
  signOut(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  sendVerification(): Promise<void>;
  /** Reload the signed-in user, e.g. after they clicked the verification link. */
  refresh(): Promise<AuthUser | null>;
}

// ---------------------------------------------------------------------------
// Local accounts (this browser only). Passwords are PBKDF2-hashed with Web Crypto.

const KEY = 'aix:local-auth';

interface LocalAccount {
  uid: string;
  name: string;
  salt: string;
  hash: string;
}
interface LocalAuthState {
  accounts: Record<string, LocalAccount>;
  session: { uid: string; email: string } | null;
}

const toHex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

async function pbkdf2(password: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 120_000 }, key, 256);
  return toHex(bits);
}

export class LocalAuthAdapter implements AuthAdapter {
  readonly kind = 'local' as const;
  private listeners = new Set<(u: AuthUser | null) => void>();

  private read(): LocalAuthState {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as LocalAuthState;
    } catch {
      // ignore unreadable storage
    }
    return { accounts: {}, session: null };
  }

  private write(s: LocalAuthState): void {
    localStorage.setItem(KEY, JSON.stringify(s));
    const u = this.current();
    for (const l of this.listeners) l(u);
  }

  async ready(): Promise<void> {}

  current(): AuthUser | null {
    const s = this.read();
    if (!s.session) return null;
    const acc = s.accounts[s.session.email];
    return acc ? { uid: acc.uid, email: s.session.email, emailVerified: true, name: acc.name } : null;
  }

  onChange(cb: (u: AuthUser | null) => void): () => void {
    this.listeners.add(cb);
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) cb(this.current());
    };
    window.addEventListener('storage', onStorage);
    return () => {
      this.listeners.delete(cb);
      window.removeEventListener('storage', onStorage);
    };
  }

  async signUp(email: string, password: string, name: string): Promise<AuthUser> {
    const s = this.read();
    if (s.accounts[email]) throw new AppError(409, 'An account with this email already exists. Try logging in.');
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
    const acc: LocalAccount = { uid: newId('u_'), name, salt, hash: await pbkdf2(password, salt) };
    s.accounts[email] = acc;
    s.session = { uid: acc.uid, email };
    this.write(s);
    return { uid: acc.uid, email, emailVerified: true, name };
  }

  async signIn(email: string, password: string): Promise<AuthUser> {
    const s = this.read();
    const acc = s.accounts[email];
    if (!acc || (await pbkdf2(password, acc.salt)) !== acc.hash) throw new AppError(401, 'Incorrect email or password');
    s.session = { uid: acc.uid, email };
    this.write(s);
    return { uid: acc.uid, email, emailVerified: true, name: acc.name };
  }

  async signOut(): Promise<void> {
    const s = this.read();
    s.session = null;
    this.write(s);
  }

  async resetPassword(): Promise<void> {
    throw new AppError(400, 'Password reset by email is available once the site is connected to Firebase.');
  }

  async sendVerification(): Promise<void> {}

  async refresh(): Promise<AuthUser | null> {
    return this.current();
  }
}
