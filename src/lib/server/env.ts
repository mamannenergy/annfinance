
export interface GcpCredentials {
  projectId?: string;
  clientEmail: string;
  privateKey: string;
}

export type GcpCredentialStatus = 'ok' | 'missing' | 'invalid';

/** Removes whitespace and one pair of wrapping quotes, which are easy to paste by accident. */
function unquote(v: string): string {
  const t = v.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) return t.slice(1, -1).trim();
  return t;
}

function readServiceAccount(): { creds: GcpCredentials | null; status: GcpCredentialStatus } {
  let status: GcpCredentialStatus = 'missing';
  const json = process.env.GCP_SERVICE_ACCOUNT_JSON ? unquote(process.env.GCP_SERVICE_ACCOUNT_JSON) : '';
  if (json) {
    try {
      // Accepts the key file's JSON exactly as downloaded, or the same JSON base64-encoded.
      const raw = json.startsWith('{') ? json : Buffer.from(json, 'base64').toString('utf8');
      const o = JSON.parse(raw) as { project_id?: string; client_email?: string; private_key?: string };
      if (o.client_email && o.private_key) {
        return { creds: { projectId: o.project_id, clientEmail: o.client_email, privateKey: o.private_key }, status: 'ok' };
      }
    } catch {
      // reported below
    }
    console.error('[env] GCP_SERVICE_ACCOUNT_JSON is set but is not a service-account key. Paste the whole JSON key file (or its base64).');
    status = 'invalid';
  }
  const clientEmail = process.env.GCP_CLIENT_EMAIL ? unquote(process.env.GCP_CLIENT_EMAIL) : '';
  const privateKey = process.env.GCP_PRIVATE_KEY ? unquote(process.env.GCP_PRIVATE_KEY) : '';
  if (clientEmail && privateKey) {
    return {
      creds: {
        projectId: process.env.GCP_PROJECT_ID?.trim(),
        clientEmail,
        // Some secret stores keep multi-line values with literal "\n" sequences.
        privateKey: privateKey.replace(/\\n/g, '\n'),
      },
      status: 'ok',
    };
  }
  if (clientEmail || privateKey) status = 'invalid';
  return { creds: null, status };
}

/** Blank, "default" and "(default)" all mean the project's default Firestore database. */
function databaseId(v: string | undefined): string {
  const t = (v ?? '').trim();
  return !t || t.toLowerCase() === 'default' ? '(default)' : t;
}

const gcpRead = readServiceAccount();

/** Settings for the scheduled jobs (GitHub Actions). The website itself needs none of these. */
export const env = {
  gcp: gcpRead.creds,
  gcpStatus: gcpRead.status,
  get gcpProjectId(): string | undefined {
    return process.env.GCP_PROJECT_ID?.trim() || gcpRead.creds?.projectId;
  },
  firestoreDatabaseId: databaseId(process.env.FIRESTORE_DATABASE_ID),
};
