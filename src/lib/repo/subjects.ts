import { asc, eq } from "drizzle-orm";
import { getDb } from "../db";
import { segments, subjects } from "../db/schema";
import { newId } from "../ids";
import { refKeys, renumberRefs } from "../prompt-tags";
import { refVoices, voiceSig, type RefVoices } from "../ref-voices";
import { pictureDescs, rewriteChanges, rewriteInputs } from "../rewrite-inputs";
import { connects } from "../video-settings";
import { getResource } from "./resources";
import { listSegmentsForVideo } from "./segments";
import type { Segment, Subject } from "../types";
import { visible } from "./access";
import { getVideoOwner } from "./ownership";

export const listSubjects = (): Subject[] => getDb().select().from(subjects).orderBy(asc(subjects.videoId), asc(subjects.position)).all();
export const listSubjectsForVideo = (videoId: string): Subject[] =>
  getDb().select().from(subjects).where(eq(subjects.videoId, videoId)).orderBy(asc(subjects.position)).all();
/** The subject, if the signed-in user may open its video. */
export function getSubject(id: string): Subject | undefined {
  const s = getDb().select().from(subjects).where(eq(subjects.id, id)).get();
  return s && visible(getVideoOwner(s.videoId)) ? s : undefined;
}

/** `description` is this video's copy of the image description (design v16): editing it never touches the resource. */
export function createSubject(input: { videoId: string; resId: string; name: string; description?: string }): Subject {
  return getDb().transaction((tx) => {
    const before = tx.select().from(subjects).where(eq(subjects.videoId, input.videoId)).orderBy(asc(subjects.position)).all();
    const position = before.reduce((m, s) => Math.max(m, s.position), 0) + 1;
    const row: Subject = { id: newId("sj"), ...input, position, description: input.description ?? "", createdAt: Date.now() };
    tx.insert(subjects).values(row).run();
    // Every 引用 segment now uses it as @N+1 (design v27): its references move up one, and if the image was one of
    // them it leaves the references, its @N following it to the subject.
    const ids = before.map((s) => s.id);
    for (const seg of tx.select().from(segments).where(eq(segments.videoId, input.videoId)).all()) {
      if (seg.mode !== "ref") continue;
      const refs = seg.refs.filter((r) => r !== input.resId);
      const was = [...ids.map((x) => `s:${x}`), ...seg.refs.map((r) => (r === input.resId ? `s:${row.id}` : `r:${r}`))];
      const prompt = renumberRefs(seg.prompt, was, refKeys([...ids, row.id], refs));
      if (prompt !== seg.prompt || refs.length !== seg.refs.length) tx.update(segments).set({ refs, prompt }).where(eq(segments.id, seg.id)).run();
    }
    return row;
  });
}
export function updateSubject(id: string, patch: Partial<Pick<Subject, "name" | "description">>): Subject | undefined {
  if (!getSubject(id)) return undefined;
  if (Object.keys(patch).length) getDb().update(subjects).set(patch).where(eq(subjects.id, id)).run();
  return getSubject(id);
}
/** Every 引用 segment uses all of its video's subjects, in list order (design v27); other modes use none. */
export function segmentSubjects(seg: { videoId: string; mode: string }): Subject[] {
  return seg.mode === "ref" ? listSubjectsForVideo(seg.videoId) : [];
}
/** The materials an AI 改写 of the segment would describe now (see rewriteInputs). */
/** The segment just before `seg` when `seg` pins it (Motion on, not the first), whether or not it has a take yet. */
export function continuedSegment(seg: Segment): Segment | undefined {
  const siblings = listSegmentsForVideo(seg.videoId);
  const index = siblings.findIndex((s) => s.id === seg.id);
  return connects(seg, index) ? siblings[index - 1] : undefined;
}
/** 图片音色 (design 2026-10-25): the segment's audio references, pictures' 音色 among them. */
export const segmentRefVoices = (seg: Segment): RefVoices => refVoices(seg.mode === "ref" ? seg.refs : [], seg.refVoice, getResource);
export const segmentRewriteInputs = (seg: Segment): string => rewriteInputs(seg, segmentSubjects(seg).map((s) => s.resId), !!continuedSegment(seg), voiceSig(segmentRefVoices(seg)), pictureDescs(seg, getResource));
/** 改写稿已过期: what changed since the segment's rewrite was written (see rewriteChanges). */
export const segmentRewriteChanges = (seg: Segment): string[] => rewriteChanges(seg, segmentSubjects(seg).map((s) => s.resId), !!continuedSegment(seg), voiceSig(segmentRefVoices(seg)), pictureDescs(seg, getResource));

/** Removes the subject, renumbering the @N of every 引用 prompt in its video (design v27). */
export function deleteSubject(id: string): void {
  const s = getSubject(id);
  if (!s) return;
  getDb().transaction((tx) => {
    const ids = tx.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).orderBy(asc(subjects.position)).all().map((j) => j.id);
    for (const seg of tx.select().from(segments).where(eq(segments.videoId, s.videoId)).all()) {
      if (seg.mode !== "ref") continue;
      const prompt = renumberRefs(seg.prompt, refKeys(ids, seg.refs), refKeys(ids.filter((x) => x !== id), seg.refs));
      if (prompt !== seg.prompt) tx.update(segments).set({ prompt }).where(eq(segments.id, seg.id)).run();
    }
    tx.delete(subjects).where(eq(subjects.id, id)).run();
  });
}
