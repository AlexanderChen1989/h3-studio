import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { resources, segments, subjects, videos } from "../db/schema";
import { newId } from "../ids";
import { refKeys, renumberRefs } from "../prompt-tags";
import type { Resource } from "../types";
import { visible } from "./access";
import { getPackOwner } from "./ownership";

export type NewResource = Pick<Resource, "packId" | "type" | "source" | "name" | "status"> &
  Partial<Omit<Resource, "packId" | "type" | "source" | "name" | "status">>;

/**
 * Newest first, except that an upscale (design v25: 「放在原图旁」) follows the image it was made from — newest
 * upscale first, each followed by its own upscales. One whose source is gone keeps its own place.
 */
export function besideSources(rows: Resource[]): Resource[] {
  const ids = new Set(rows.map((r) => r.id));
  const kids = new Map<string, Resource[]>();
  for (const r of rows) {
    const src = r.meta.upscaleOf;
    if (src && src !== r.id && ids.has(src)) kids.set(src, [...(kids.get(src) ?? []), r]);
  }
  const out: Resource[] = [];
  const seen = new Set<string>();
  const put = (r: Resource) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    out.push(r);
    for (const k of kids.get(r.id) ?? []) put(k);
  };
  for (const r of rows) if (!(r.meta.upscaleOf && ids.has(r.meta.upscaleOf) && r.meta.upscaleOf !== r.id)) put(r);
  for (const r of rows) put(r); // a cycle cannot happen through the app; never drop a row if it did
  return out;
}

export const listResources = (): Resource[] => besideSources(getDb().select().from(resources).orderBy(desc(resources.createdAt)).all());
export const listPackResources = (packId: string): Resource[] =>
  besideSources(getDb().select().from(resources).where(eq(resources.packId, packId)).orderBy(desc(resources.createdAt)).all());
/** The resource, if the signed-in user may open its pack. */
export function getResource(id: string): Resource | undefined {
  const r = getDb().select().from(resources).where(eq(resources.id, id)).get();
  return r && visible(getPackOwner(r.packId)) ? r : undefined;
}
export function createResource(input: NewResource): Resource {
  const row = {
    file: null, thumb: null, width: null, height: null, durationSec: null,
    meta: {}, jobId: null, description: "", createdAt: Date.now(), ...input, id: input.id ?? newId("rs"),
  } as Resource;
  getDb().insert(resources).values(row).run();
  return row;
}
export function updateResource(id: string, patch: Partial<Omit<Resource, "id">>): Resource | undefined {
  if (!getResource(id)) return undefined;
  if (Object.keys(patch).length) getDb().update(resources).set(patch).where(eq(resources.id, id)).run();
  return getResource(id);
}
/** Deletes the row and removes it from every segment's first/last/refs. */
export function deleteResource(id: string): void {
  if (!getResource(id)) return;
  getDb().transaction((tx) => {
    // 全局主体 made from this image go with it (FK cascade), and every 引用 segment of their video stops using them.
    const gone = tx.select({ id: subjects.id, videoId: subjects.videoId }).from(subjects).where(eq(subjects.resId, id)).all();
    const goneIds = new Set(gone.map((x) => x.id));
    for (const s of tx.select().from(segments).all()) {
      const loses = s.mode === "ref" && gone.some((x) => x.videoId === s.videoId);
      if (s.firstRes !== id && s.lastRes !== id && !s.refs.includes(id) && s.dlgRes !== id && !loses) continue;
      const refs = s.refs.filter((r) => r !== id);
      // 引用 prompts number subjects then references as @N (design v19): drop the deleted item's tag, shift the rest.
      let prompt = s.prompt;
      if (s.mode === "ref") {
        const own = tx.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).orderBy(asc(subjects.position)).all().map((j) => j.id);
        prompt = renumberRefs(s.prompt, refKeys(own, s.refs), refKeys(own.filter((x) => !goneIds.has(x)), refs));
      }
      tx.update(segments).set({
        firstRes: s.firstRes === id ? null : s.firstRes,
        lastRes: s.lastRes === id ? null : s.lastRes,
        dlgRes: s.dlgRes === id ? null : s.dlgRes,
        refs, prompt,
      }).where(eq(segments.id, s.id)).run();
    }
    // 角色音色: a deleted 音色 leaves every role bound to it unbound.
    for (const v of tx.select({ id: videos.id, voiceBind: videos.voiceBind }).from(videos).all()) {
      if (!Object.values(v.voiceBind).includes(id)) continue;
      tx.update(videos).set({ voiceBind: Object.fromEntries(Object.entries(v.voiceBind).filter(([, x]) => x !== id)) }).where(eq(videos.id, v.id)).run();
    }
    tx.delete(resources).where(eq(resources.id, id)).run();
  });
}
export function nextResourceSeq(packId: string): number {
  return getDb().select({ id: resources.id }).from(resources).where(eq(resources.packId, packId)).all().length + 1;
}
