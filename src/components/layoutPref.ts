import { DEFAULT_LAYOUT, LAYOUT_KEYS, type LayoutKey } from "./vm";
import { readPref, writePref } from "./prefs";

/**
 * 编辑器布局 (A / B / C), an appearance setting chosen in the avatar menu since 2026-10-31: remembered per browser
 * (h3studio-layout) and shared, so the open video editor follows a change made in the menu at once.
 */
const listeners = new Set<() => void>();
export const getLayout = (): LayoutKey => {
  const k = readPref<string>("layout", DEFAULT_LAYOUT);
  return (LAYOUT_KEYS as string[]).includes(k) ? (k as LayoutKey) : DEFAULT_LAYOUT;
};
export function setLayout(k: LayoutKey): void {
  writePref("layout", k);
  listeners.forEach((fn) => fn());
}
export function subscribeLayout(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
