import { asc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { segments, subjects } from "../db/schema";
import { newId } from "../ids";
import { renumberRefs } from "../prompt-tags";
import type { Subject } from "../types";

export const listSubjects = (): Subject[] => getDb().select().from(subjects).orderBy(asc(subjects.videoId), asc(subjects.position)).all();
export const listSubjectsForVideo = (videoId: string): Subject[] =>
  getDb().select().from(subjects).where(eq(subjects.videoId, videoId)).orderBy(asc(subjects.position)).all();
export const getSubject = (id: string): Subject | undefined => getDb().select().from(subjects).where(eq(subjects.id, id)).get();

/** `description` is this video's copy of the image description (design v16): editing it never touches the resource. */
export function createSubject(input: { videoId: string; resId: string; name: string; description?: string }): Subject {
  const position = listSubjectsForVideo(input.videoId).reduce((m, s) => Math.max(m, s.position), 0) + 1;
  const row: Subject = { id: newId("sj"), ...input, position, description: input.description ?? "", createdAt: Date.now() };
  getDb().insert(subjects).values(row).run();
  return row;
}
export function updateSubject(id: string, patch: Partial<Pick<Subject, "name" | "description">>): Subject | undefined {
  if (Object.keys(patch).length) getDb().update(subjects).set(patch).where(eq(subjects.id, id)).run();
  return getSubject(id);
}
/** The segment's ticked subjects that still exist, in tick order (only 引用 mode uses them). */
export function segmentSubjects(seg: { videoId: string; mode: string; subj: string[] }): Subject[] {
  if (seg.mode !== "ref" || !seg.subj.length) return [];
  const all = listSubjectsForVideo(seg.videoId);
  return seg.subj.map((id) => all.find((s) => s.id === id)).filter((s): s is Subject => !!s);
}

/** Removes the subject and unticks it in every segment of its video (renumbering 引用 prompts' @N, design v19). */
export function deleteSubject(id: string): void {
  const s = getSubject(id);
  if (!s) return;
  getDb().transaction((tx) => {
    const own = new Set(tx.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).all().map((j) => j.id));
    const keys = (sj: string[], rf: string[]) => [...sj.filter((x) => own.has(x)).map((x) => `s:${x}`), ...rf.map((x) => `r:${x}`)];
    for (const seg of tx.select().from(segments).where(eq(segments.videoId, s.videoId)).all()) {
      if (!seg.subj.includes(id)) continue;
      const subj = seg.subj.filter((x) => x !== id);
      const prompt = seg.mode === "ref" ? renumberRefs(seg.prompt, keys(seg.subj, seg.refs), keys(subj, seg.refs)) : seg.prompt;
      tx.update(segments).set({ subj, prompt }).where(eq(segments.id, seg.id)).run();
    }
    tx.delete(subjects).where(eq(subjects.id, id)).run();
  });
}
