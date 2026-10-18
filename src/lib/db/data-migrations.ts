import { asc, eq } from "drizzle-orm";
import { dimsLabel, parseDims, videoDims, type Ratio, type Res } from "../dims";
import { refKeys, renumberRefs, toUnifiedRefs } from "../prompt-tags";
import { rewriteInputs } from "../rewrite-inputs";
import { scaleDims, vRefine } from "../video-settings";
import type { Db } from "./index";
import { segments, segmentTakes, settings, subjects, videos } from "./schema";

/**
 * Design v19 numbers 全局主体 and segment references as one @N sequence. Prompts written before it used `#n` for the
 * n-th ticked subject and `@n` for the n-th reference; rewrite those 引用 prompts once. Returns how many changed.
 */
export function unifyRefPrompts(db: Db): number {
  let changed = 0;
  for (const s of db.select().from(segments).all()) {
    if (s.mode !== "ref" || !s.subj.length) continue;
    const own = new Set(db.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).all().map((j) => j.id));
    const prompt = toUnifiedRefs(s.prompt, s.subj.filter((id) => own.has(id)).length, s.refs.length);
    if (prompt === s.prompt) continue;
    db.update(segments).set({ prompt }).where(eq(segments.id, s.id)).run();
    changed++;
  }
  return changed;
}

/**
 * Design v27 drops the per-segment ticks: every 引用 segment uses all of its video's subjects in list order. Renumber the
 * 引用 prompts written against the ticked ones, move a subject's image out of the references (its @N following it to
 * the subject), and clear the ticks, which nothing reads any more.
 */
export function allSubjectsInRefSegments(db: Db): void {
  for (const s of db.select().from(segments).all()) {
    let patch: { subj: string[]; refs?: string[]; prompt?: string } = { subj: [] };
    if (s.mode === "ref") {
      const own = db.select().from(subjects).where(eq(subjects.videoId, s.videoId)).orderBy(asc(subjects.position)).all();
      const byRes = new Map(own.map((j) => [j.resId, j.id]));
      const ticked = s.subj.filter((id) => own.some((j) => j.id === id));
      const was = [...ticked.map((x) => `s:${x}`), ...s.refs.map((r) => (byRes.has(r) ? `s:${byRes.get(r)}` : `r:${r}`))];
      const refs = s.refs.filter((r) => !byRes.has(r));
      patch = { ...patch, refs, prompt: renumberRefs(s.prompt, was, refKeys(own.map((j) => j.id), refs)) };
    }
    if (s.subj.length || patch.prompt !== undefined) db.update(segments).set(patch).where(eq(segments.id, s.id)).run();
  }
}

/** Fast moved to ErosMax beta6 (h3director.json): switch a Fast choice saved before that, in both run modes. */
export function switchFastToErosMax6(db: Db): void {
  const row = db.select().from(settings).where(eq(settings.key, "app")).get();
  const app = row?.value as { workflows?: Record<string, unknown> } | undefined;
  if (!app?.workflows) return;
  const workflows = { ...app.workflows, vid_fast: { dev: "fast-erosmax6", prod: "fast-erosmax6" } };
  db.update(settings).set({ value: { ...app, workflows } }).where(eq(settings.key, "app")).run();
}

/**
 * Video got a run-mode row per mode and tier: a new row starts from the row it was split from (Turbo from 标准 of its
 * mode, Fast 首尾帧 / 引用 from Fast), unless it is stored already.
 */
export function splitVideoRows(db: Db): void {
  const row = db.select().from(settings).where(eq(settings.key, "app")).get();
  const app = row?.value as { workflows?: Record<string, unknown> } | undefined;
  if (!app?.workflows) return;
  const workflows = { ...app.workflows };
  const from: Record<string, string> = {
    vid_turbo_text: "vid_text", vid_turbo_frames: "vid_frames", vid_turbo_ref: "vid_ref", vid_fast_frames: "vid_fast", vid_fast_ref: "vid_fast",
  };
  for (const [to, src] of Object.entries(from)) if (!workflows[to] && workflows[src]) workflows[to] = workflows[src];
  db.update(settings).set({ value: { ...app, workflows } }).where(eq(settings.key, "app")).run();
}

/**
 * Design v24 moved SeedVR2 from Refine to 后处理: a v23 SeedVR2 Refine is switched off (not silently turned into the latent
 * one), and the takes it made become 后处理 takes of the size they were generated at, so they stay exportable.
 */
export function seedvr2ToPost(db: Db): void {
  for (const v of db.select().from(videos).all()) {
    const r = v.refine as ({ method?: string } & Record<string, unknown>) | null;
    if (r?.method === "seedvr2") db.update(videos).set({ refine: { ...vRefine({ refine: r as never }), on: false } }).where(eq(videos.id, v.id)).run();
  }
  for (const t of db.select().from(segmentTakes).all()) {
    const m = /^(.*)\|sv([\d.]+)\//.exec(t.genSig ?? "");
    if (!m) continue;
    const k = Number(m[2]);
    let baseDims: string | null = null;
    try {
      if (t.genRatio && t.genRes) baseDims = dimsLabel(videoDims(t.genRatio as Ratio, t.genRes as Res));
    } catch { /* unknown size scheme: fall back below */ }
    const d = parseDims(t.genDims);
    baseDims ??= d ? dimsLabel(scaleDims(d, 1 / k)) : null;
    const patch = { genSig: `${m[1]}|r0`, post: `SeedVR2 ×${k}`, baseDims };
    db.update(segmentTakes).set(patch).where(eq(segmentTakes.id, t.id)).run();
    db.update(segments).set({ genSig: patch.genSig, genPost: patch.post, genBaseDims: baseDims }).where(eq(segments.takeId, t.id)).run();
  }
}

/**
 * AI 改写 now records the materials it was written for, so a change makes it stale (改写稿已过期). Rewrites from before
 * are taken as written for the segment's current materials.
 */
export function recordRewriteInputs(db: Db): void {
  for (const s of db.select().from(segments).all()) {
    if (!s.rewrite || s.rewrite.inputs) continue;
    const subj = s.mode === "ref" ? db.select().from(subjects).where(eq(subjects.videoId, s.videoId)).orderBy(asc(subjects.position)).all().map((j) => j.resId) : [];
    db.update(segments).set({ rewrite: { ...s.rewrite, inputs: rewriteInputs(s, subj) } }).where(eq(segments.id, s.id)).run();
  }
}

const MIGRATIONS: { key: string; run: (db: Db) => unknown }[] = [
  { key: "migration:unified-refs", run: unifyRefPrompts },
  { key: "migration:fast-erosmax6", run: switchFastToErosMax6 },
  { key: "migration:seedvr2-post", run: seedvr2ToPost },
  { key: "migration:all-subjects", run: allSubjectsInRefSegments },
  { key: "migration:rewrite-inputs", run: recordRewriteInputs },
  { key: "migration:video-rows", run: splitVideoRows },
];
/** Data changes that SQL migrations cannot express, each run once per database. */
export function runDataMigrations(db: Db): void {
  for (const m of MIGRATIONS) {
    if (db.select().from(settings).where(eq(settings.key, m.key)).get()) continue;
    db.transaction((tx) => {
      m.run(tx as unknown as Db);
      tx.insert(settings).values({ key: m.key, value: true }).run();
    });
  }
}
