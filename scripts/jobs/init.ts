import { MemoryRepo } from '@/lib/core/memory-repo';
import { setRepo } from '@/lib/core/repo';
import { FirestoreRepo } from '@/lib/server/db/firestore';
import { env } from '@/lib/server/env';

/**
 * Jobs talk to Firestore with the service account (GCP_SERVICE_ACCOUNT_JSON),
 * which is trusted and bypasses the security rules. Without it they can still
 * run against an empty in-memory store (useful for the news build and tests).
 */
export function initJobRepo(opts: { required: boolean }): FirestoreRepo | null {
  if (env.gcp) {
    const repo = new FirestoreRepo();
    setRepo(repo);
    return repo;
  }
  if (opts.required) {
    throw new Error('GCP_SERVICE_ACCOUNT_JSON is not set. Add it under GitHub → Settings → Secrets and variables → Actions.');
  }
  setRepo(new MemoryRepo());
  return null;
}
