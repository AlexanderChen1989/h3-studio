export function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`h3studio-${key}`);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
export function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`h3studio-${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}
