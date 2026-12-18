/** Random id such as "o_3f2a…" (Web Crypto: works in browsers and Node 19+). */
export function newId(prefix = ''): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return `${prefix}${c.randomUUID().replace(/-/g, '')}`;
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return `${prefix}${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
