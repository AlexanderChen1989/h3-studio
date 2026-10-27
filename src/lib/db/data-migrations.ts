import { asc, eq, sql } from "drizzle-orm";
import { dimsLabel, parseDims, videoDims, type Ratio, type Res } from "../dims";
import { refKeys, renumberRefs, toUnifiedRefs } from "../prompt-tags";
import { CAPS, FEATS, normalizeFeatures, normalizeWorkflows, type CapKey, type FeatKey } from "../recipes";
import { rewriteInputs } from "../rewrite-inputs";
import { scaleDims, vRefine } from "../video-settings";
import type { Db } from "./index";
import { newId } from "../ids";
import { packs, resources, segments, segmentTakes, settings, subjects, userConfigs, users, videos, voices } from "./schema";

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

/** What the Dev column held for rows that were never saved (the Prod column's factory values are today's defaults). */
const LEGACY_DEV: { workflows: Partial<Record<CapKey | "vid_turbo_text" | "vid_turbo_frames" | "vid_turbo_ref", string>>; features: Partial<Record<FeatKey, boolean>> } = {
  workflows: {
    img_t2i_qwen: "qwen-12", img_edit: "qwen-edit-12",
    vid_text: "h3-w6a8", vid_frames: "h3-w6a8", vid_ref: "h3-w6a8", vid_turbo_text: "h3-w6a8", vid_turbo_frames: "h3-w6a8", vid_turbo_ref: "h3-w6a8",
  },
  features: { tools: true, krea: true, wfHint: true, comfyStatus: true },
};
type LegacyApp = { runMode?: unknown; comfyUrl?: string; workflows?: Record<string, { dev?: unknown; prod?: unknown }>; features?: Record<string, { dev?: unknown; prod?: unknown }> } & Record<string, unknown>;

/**
 * Design v29 drops the Dev / Prod run modes for one config per user: the template takes the Prod column and the first
 * admin the column that was in use (held as "first-admin" until /setup when there is no account yet), so nobody's
 * generation changes at the upgrade. Only the ComfyUI address stays in `app`; the old row is kept as `legacy:app`.
 */
export function splitUserConfigs(db: Db): void {
  const row = db.select().from(settings).where(eq(settings.key, "app")).get();
  if (!row) return;
  const { runMode, comfyUrl, workflows, features, ...rest } = row.value as LegacyApp;
  const column = (mode: "dev" | "prod") => ({
    ...rest,
    workflows: normalizeWorkflows(Object.fromEntries(CAPS.map((c) => [c.k, workflows?.[c.k]?.[mode] ?? (mode === "dev" ? LEGACY_DEV.workflows[c.k] : undefined)]))),
    features: normalizeFeatures(Object.fromEntries(FEATS.map((f) => [f.k, features?.[f.k]?.[mode] ?? (mode === "dev" ? LEGACY_DEV.features[f.k] : undefined)]))),
  });
  const put = (owner: string, value: unknown) => db.insert(userConfigs).values({ owner, value, updatedAt: Date.now() }).onConflictDoNothing().run();
  put("template", column("prod"));
  const admin = db.select({ id: users.id }).from(users).where(eq(users.role, "admin")).orderBy(asc(users.createdAt)).get();
  put(admin?.id ?? "first-admin", column(runMode === "prod" ? "prod" : "dev")); // unsaved means Dev, as it read before
  db.insert(settings).values({ key: "legacy:app", value: row.value }).onConflictDoNothing().run();
  db.update(settings).set({ value: comfyUrl ? { comfyUrl } : {} }).where(eq(settings.key, "app")).run();
}

/**
 * Then each config gets its own ComfyUI (design v29 配置 · ComfyUI): every config without one takes the address everyone
 * shared (`app`), so jobs keep going where they went.
 */
export function comfyPerUser(db: Db): void {
  const url = (db.select().from(settings).where(eq(settings.key, "app")).get()?.value as { comfyUrl?: unknown } | undefined)?.comfyUrl;
  if (typeof url !== "string" || !url) return;
  for (const r of db.select().from(userConfigs).all()) {
    const value = r.value as Record<string, unknown>;
    if (typeof value.comfyUrl !== "string") db.update(userConfigs).set({ value: { ...value, comfyUrl: url } }).where(eq(userConfigs.owner, r.owner)).run();
  }
}

/**
 * Turbo and Fast moved to the defaults benchmarked on video-pc in 2026-10. In every config (the template and one waiting
 * for the first admin too) a row still on the old default switches: Turbo INT8 → INT8 · kitchen, Fast ErosMax beta6 →
 * FastH3-Omni. Any other choice was made on purpose and stays.
 */
export function switchToKitchenAndOmni(db: Db): void {
  const turbo = ["h3-int8", "turbo-kitchen"], fast = ["fast-erosmax6", "fast-omni"];
  const moves: Record<string, string[]> = {
    vid_turbo_text: turbo, vid_turbo_frames: turbo, vid_turbo_ref: turbo, vid_fast: fast, vid_fast_frames: fast, vid_fast_ref: fast,
  };
  for (const r of db.select().from(userConfigs).all()) {
    const value = r.value as { workflows?: Record<string, unknown> } & Record<string, unknown>;
    if (!value.workflows) continue;
    const workflows = { ...value.workflows };
    for (const [k, [was, now]] of Object.entries(moves)) if (workflows[k] === was) workflows[k] = now;
    db.update(userConfigs).set({ value: { ...value, workflows } }).where(eq(userConfigs.owner, r.owner)).run();
  }
}

/**
 * 音色 are resources in packs since the 2026-10-24 design, no longer a global list (音色管理). Each owner's voices go into a
 * new pack 「音色库」 as 音色 resources keeping their id, reference clip, transcript, language and waveform; the old
 * table is left empty.
 */
export function voicesToResources(db: Db): void {
  const packOf = new Map<string | null, string>();
  for (const v of db.select().from(voices).all()) {
    let packId = packOf.get(v.ownerId);
    if (!packId) {
      packId = newId("pk");
      db.insert(packs).values({ id: packId, name: "音色库", description: "从「音色管理」迁移来的参考音色", ownerId: v.ownerId, createdAt: Date.now() }).run();
      packOf.set(v.ownerId, packId);
    }
    db.insert(resources).values({
      id: v.id, packId, type: "voice", source: "upload", name: v.name, file: v.refFile, durationSec: v.durationSec, status: "ready",
      meta: { text: v.refText, lang: v.lang, peaks: v.peaks }, createdAt: v.createdAt,
    }).run();
  }
  db.delete(voices).run();
}

/**
 * Design 2026-10-25 drops 全局主体: every 引用 segment of a video with subjects takes their pictures as its first
 * references (they were @1…@k already, so each @N keeps its meaning), and the subjects go. A rewrite written for
 * those materials stays current.
 */
export function subjectsIntoRefs(db: Db): void {
  const same = (a: unknown, b: string[]) => JSON.stringify(a ?? []) === JSON.stringify(b);
  for (const videoId of new Set(db.select().from(subjects).all().map((j) => j.videoId))) {
    const subj = db.select().from(subjects).where(eq(subjects.videoId, videoId)).orderBy(asc(subjects.position)).all().map((j) => j.resId);
    for (const s of db.select().from(segments).where(eq(segments.videoId, videoId)).all()) {
      if (s.mode !== "ref") continue;
      const refs = [...subj.filter((id) => !s.refs.includes(id)), ...s.refs];
      let rewrite = s.rewrite;
      if (rewrite?.inputs) {
        const k = JSON.parse(rewrite.inputs) as { mode?: string; subjects?: string[]; refs?: string[] };
        // The subjects' descriptions were their per-video ones: picture descriptions count as unrecorded (round 3).
        if (k.mode === "ref" && same(k.subjects, subj) && same(k.refs, s.refs)) rewrite = { ...rewrite, inputs: JSON.stringify({ ...k, subjects: [], refs, descs: undefined }) };
      }
      db.update(segments).set({ refs, rewrite }).where(eq(segments.id, s.id)).run();
    }
  }
  db.delete(subjects).run();
}

/** 音色描述 (design 2026-10-25) is a 音色's description, written into H3 prompts; designed ones start from their design. */
export function voiceDescriptions(db: Db): void {
  for (const r of db.select().from(resources).where(eq(resources.type, "voice")).all()) {
    if (!r.description.trim() && r.meta.voiceDesc?.trim()) db.update(resources).set({ description: r.meta.voiceDesc.trim() }).where(eq(resources.id, r.id)).run();
  }
}

/**
 * Turbo left on 2026-10-26: its LoRAs are Fast options now. Turbo segments become Fast segments (generating with their
 * config's Fast row), configs drop the Turbo rows, and a Turbo default model becomes Fast. Takes keep saying Turbo.
 */
export function turboIntoFast(db: Db): void {
  db.update(segments).set({ model: "fast" }).where(eq(segments.model, "turbo" as never)).run();
  for (const r of db.select().from(userConfigs).all()) {
    const { defVideoModel, workflows, ...rest } = r.value as { defVideoModel?: unknown; workflows?: Record<string, unknown> } & Record<string, unknown>;
    const value = {
      ...rest,
      ...(defVideoModel === undefined ? {} : { defVideoModel: defVideoModel === "turbo" ? "fast" : defVideoModel }),
      ...(workflows ? { workflows: Object.fromEntries(Object.entries(workflows).filter(([k]) => !k.startsWith("vid_turbo_"))) } : {}),
    };
    db.update(userConfigs).set({ value }).where(eq(userConfigs.owner, r.owner)).run();
  }
}

/**
 * Fast as the model authors run it (2026-10-27): 文生 / 首尾帧 move from the 引用-only models (FastH3-Omni, PRISM) to
 * FastH3 V2, and the workflows taken out (every 4-step one, ErosMax beta4, β6 Ref2VA-VSA, PRISM 10 步, Turbo 8 步 VSA)
 * move to the nearest one left. Every other choice stays.
 */
export function fastAsAuthorsRun(db: Db): void {
  const gone = ["fast-lora4", "fast-singularity", "fast-singularity-w6a8", "fast-erosmax", "fast-fused", "fast-erosmax6-r2vsa"];
  const near: Record<string, string> = { "fast-prism-10": "fast-prism", "turbo-v11-vsa": "turbo-v11-kitchen" };
  const move = (k: string, v: unknown): unknown => {
    if (typeof v !== "string") return v;
    const ref = k === "vid_fast_ref";
    const w = near[v] ?? (gone.includes(v) ? (ref ? "fast-omni" : "fast-v2") : v);
    return !ref && (w === "fast-omni" || w === "fast-prism") ? "fast-v2" : w;
  };
  for (const r of db.select().from(userConfigs).all()) {
    const value = r.value as { workflows?: Record<string, unknown> } & Record<string, unknown>;
    if (!value.workflows) continue;
    const workflows = Object.fromEntries(Object.entries(value.workflows).map(([k, v]) => [k, k.startsWith("vid_fast") ? move(k, v) : v]));
    db.update(userConfigs).set({ value: { ...value, workflows } }).where(eq(userConfigs.owner, r.owner)).run();
  }
}

/** 工作流 (2026-10-28): takes made before it name the workflow of the job that made them (their graph was not kept). */
export function takeWorkflowNames(db: Db): void {
  db.run(sql`UPDATE segment_takes SET workflow_name = (SELECT workflow_name FROM jobs WHERE jobs.id = segment_takes.job_id)
    WHERE workflow_name IS NULL AND job_id IS NOT NULL`);
}

const MIGRATIONS: { key: string; run: (db: Db) => unknown }[] = [
  { key: "migration:unified-refs", run: unifyRefPrompts },
  { key: "migration:fast-erosmax6", run: switchFastToErosMax6 },
  { key: "migration:seedvr2-post", run: seedvr2ToPost },
  { key: "migration:all-subjects", run: allSubjectsInRefSegments },
  { key: "migration:rewrite-inputs", run: recordRewriteInputs },
  { key: "migration:video-rows", run: splitVideoRows },
  { key: "migration:user-configs", run: splitUserConfigs },
  { key: "migration:comfy-per-user", run: comfyPerUser },
  { key: "migration:turbo-kitchen-fast-omni", run: switchToKitchenAndOmni },
  { key: "migration:voices-to-resources", run: voicesToResources },
  { key: "migration:subjects-into-refs", run: subjectsIntoRefs },
  { key: "migration:voice-descriptions", run: voiceDescriptions },
  { key: "migration:turbo-into-fast", run: turboIntoFast },
  { key: "migration:fast-as-authors-run", run: fastAsAuthorsRun },
  { key: "migration:take-workflow-names", run: takeWorkflowNames },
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
