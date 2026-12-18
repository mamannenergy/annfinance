import { MemoryRepo, type LocalData } from '@/lib/core/memory-repo';

const KEY = 'aix:local-db';

/** Everything in this browser's localStorage: for development, tests and previews without Firebase. */
export function createBrowserLocalRepo(): MemoryRepo {
  return new MemoryRepo({
    async load() {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Partial<LocalData>) : null;
    },
    async save(data) {
      localStorage.setItem(KEY, JSON.stringify(data));
    },
  });
}
