import site from '@/config/site.json';

/** The public Firebase web-app settings (safe to publish; access is enforced by firestore.rules). */
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

function firebaseConfig(): FirebaseWebConfig | null {
  const fromEnv = process.env.NEXT_PUBLIC_FIREBASE_CONFIG?.trim();
  if (fromEnv) {
    try {
      return JSON.parse(fromEnv) as FirebaseWebConfig;
    } catch {
      console.error('NEXT_PUBLIC_FIREBASE_CONFIG is not valid JSON');
    }
  }
  const c = (site as { firebase: FirebaseWebConfig | null }).firebase;
  return c && c.apiKey && c.projectId ? c : null;
}

const fb = firebaseConfig();
const forcedLocal = process.env.NEXT_PUBLIC_DATA_MODE === 'local';

export const backendConfig = {
  /** firebase: shared accounts and data. local: everything stays in this browser (development and tests). */
  mode: (fb && !forcedLocal ? 'firebase' : 'local') as 'firebase' | 'local',
  firebase: fb,
  adminEmails: (process.env.NEXT_PUBLIC_ADMIN_EMAILS ? process.env.NEXT_PUBLIC_ADMIN_EMAILS.split(',') : site.adminEmails)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
};

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && backendConfig.adminEmails.includes(email.trim().toLowerCase());
}
