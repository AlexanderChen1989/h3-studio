import type { AppState, Segment } from "./types";

/**
 * /api/state in parts (2026-10-27): a colleague on a ~80 KB/s relayed link waited seconds for each click, because
 * every 1 s poll re-sent ~0.5 MB (gzipped) of content that had not changed. Each content collection carries a tag;
 * the client sends back the tags it holds and the server leaves out the collections that are unchanged. The live
 * part (jobs, progress, usage, history…) is always sent. Shared by the server (state-body) and useAppState.
 */
export const CONTENT_KEYS = ["config", "packs", "resources", "videos", "segments", "takes", "subjects", "owners"] as const;
export type StateTags = Partial<Record<(typeof CONTENT_KEYS)[number], string>>;
export type StateReply = Partial<AppState> & { tags?: StateTags };

export const haveParam = (tags: StateTags): string => `have=${encodeURIComponent(JSON.stringify(tags))}`;
export function parseHave(v: string | null): StateTags {
  try {
    const o: unknown = JSON.parse(v ?? "{}");
    return o && typeof o === "object" ? (o as StateTags) : {};
  } catch {
    return {};
  }
}

/** The new state: what the reply holds, over what was kept from before. */
export function mergeState(prev: AppState | null, reply: StateReply): AppState {
  const out = { ...prev, ...reply } as AppState & { tags?: StateTags };
  delete out.tags;
  return out;
}
/** The tags now held: a collection's tag changes only with a reply that brought that collection. */
export function nextTags(prev: StateTags, reply: StateReply): StateTags {
  const out = { ...prev };
  for (const k of CONTENT_KEYS) if (k in reply && reply.tags?.[k]) out[k] = reply.tags[k];
  return out;
}

/** A segment change shown at once in the desktop editor, until the save and the refresh after it are done. */
export type Overlay = { id: number; segId: string; patch: Partial<Segment> };
export function applyOverlay(s: AppState | null, overlays: Overlay[]): AppState | null {
  if (!s || !overlays.length) return s;
  return { ...s, segments: s.segments.map((seg) => overlays.reduce((x, o) => (o.segId === x.id ? { ...x, ...o.patch } : x), seg)) };
}
