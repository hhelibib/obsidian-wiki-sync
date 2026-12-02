const tails = new Map<string, Promise<unknown>>();

export function pageWriteLockKey(siteId: string, pageIdOrPath: string): string {
  return `${siteId}\0${pageIdOrPath}`;
}

/**
 * Serialize writes to the same Wiki.js site page (or the same path when creating).
 * This only coordinates work inside the current plugin process.
 */
export function withPageWriteLock<T>(siteId: string, pageIdOrPath: string, work: () => Promise<T>): Promise<T> {
  const key = pageWriteLockKey(siteId, pageIdOrPath);
  const previous = tails.get(key) ?? Promise.resolve();
  const current = previous.then(work, work);
  tails.set(key, current.then(() => undefined, () => undefined));
  return current;
}
