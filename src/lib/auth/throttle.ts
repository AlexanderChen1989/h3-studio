/** Login throttling per email (in memory): 5 failures in a row lock it for 15 minutes. */
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;
type Entry = { fails: number; lockedUntil: number };
const g = globalThis as unknown as { __h3vLoginThrottle?: Map<string, Entry> };
const map = (): Map<string, Entry> => (g.__h3vLoginThrottle ??= new Map());
const key = (email: string) => email.trim().toLowerCase();

export const loginLocked = (email: string, now = Date.now()): boolean => (map().get(key(email))?.lockedUntil ?? 0) > now;
export function loginFailed(email: string, now = Date.now()): void {
  const e = map().get(key(email)) ?? { fails: 0, lockedUntil: 0 };
  e.fails += 1;
  if (e.fails >= MAX_FAILS) { e.fails = 0; e.lockedUntil = now + LOCK_MS; }
  map().set(key(email), e);
}
export const loginSucceeded = (email: string): void => void map().delete(key(email));
export const resetLoginThrottle = (): void => map().clear();
