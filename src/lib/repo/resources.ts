import { desc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { resources, segments, subjects } from "../db/schema";
import { newId } from "../ids";
import { renumberRefs } from "../prompt-tags";
import type { Resource } from "../types";

export type NewResource = Pick<Resource, "packId" | "type" | "source" | "name" | "status"> &
  Partial<Omit<Resource, "packId" | "type" | "source" | "name" | "status">>;

export const listResources = (): Resource[] => getDb().select().from(resources).orderBy(desc(resources.createdAt)).all();
export const listPackResources = (packId: string): Resource[] =>
  getDb().select().from(resources).where(eq(resources.packId, packId)).orderBy(desc(resources.createdAt)).all();
export const getResource = (id: string): Resource | undefined => getDb().select().from(resources).where(eq(resources.id, id)).get();
export function createResource(input: NewResource): Resource {
  const row = {
    file: null, thumb: null, width: null, height: null, durationSec: null,
    meta: {}, jobId: null, description: "", createdAt: Date.now(), ...input, id: input.id ?? newId("rs"),
  } as Resource;
  getDb().insert(resources).values(row).run();
  return row;
}
export function updateResource(id: string, patch: Partial<Omit<Resource, "id">>): Resource | undefined {
  if (Object.keys(patch).length) getDb().update(resources).set(patch).where(eq(resources.id, id)).run();
  return getResource(id);
}
/** Deletes the row and removes it from every segment's first/last/refs. */
export function deleteResource(id: string): void {
  getDb().transaction((tx) => {
    // 全局主体 made from this image go with it (FK cascade); untick them here too.
    const gone = new Set(tx.select({ id: subjects.id }).from(subjects).where(eq(subjects.resId, id)).all().map((x) => x.id));
    for (const s of tx.select().from(segments).all()) {
      if (s.firstRes !== id && s.lastRes !== id && !s.refs.includes(id) && !s.subj.some((x) => gone.has(x))) continue;
      const refs = s.refs.filter((r) => r !== id);
      const subj = s.subj.filter((x) => !gone.has(x));
      // 引用 prompts number subjects then references as @N (design v19): drop the deleted item's tag, shift the rest.
      let prompt = s.prompt;
      if (s.mode === "ref") {
        const own = new Set(tx.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).all().map((j) => j.id));
        const keys = (sj: string[], rf: string[]) => [...sj.filter((x) => own.has(x)).map((x) => `s:${x}`), ...rf.map((x) => `r:${x}`)];
        prompt = renumberRefs(s.prompt, keys(s.subj, s.refs), keys(subj, refs));
      }
      tx.update(segments).set({
        firstRes: s.firstRes === id ? null : s.firstRes,
        lastRes: s.lastRes === id ? null : s.lastRes,
        refs, subj, prompt,
      }).where(eq(segments.id, s.id)).run();
    }
    tx.delete(resources).where(eq(resources.id, id)).run();
  });
}
export function nextResourceSeq(packId: string): number {
  return getDb().select({ id: resources.id }).from(resources).where(eq(resources.packId, packId)).all().length + 1;
}
