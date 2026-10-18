import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import * as repo from "../repo";
import { rewriteInputs } from "../rewrite-inputs";
import { runDataMigrations } from "./data-migrations";
import { getDb } from "./index";
import { segments, segmentTakes, settings, videos } from "./schema";

useTempDataDir();

describe("data migration — rewrites record what they were written for", () => {
  it("takes each existing rewrite as written for the segment's current materials", () => {
    const db = getDb();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    const bare = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: ["rs_a"], rewrite: { text: "t", model: "m", meta: "m", warnings: [], use: "rw" } });
    db.delete(settings).where(eq(settings.key, "migration:rewrite-inputs")).run();
    runDataMigrations(db);
    expect(repo.getSegment(s.id)!.rewrite!.inputs).toBe(rewriteInputs(repo.getSegment(s.id)!, []));
    expect(repo.getSegment(bare.id)!.rewrite).toBeNull();
  });
});

describe("data migration — Fast moves to ErosMax beta6", () => {
  it("switches a saved Fast choice once; a choice made afterwards stays", () => {
    const db = getDb();
    const s0 = repo.getSettings();
    repo.saveSettings({ ...s0, workflows: { ...s0.workflows, vid_fast: { dev: "fast-fused", prod: "fast-erosmax" } } });
    db.delete(settings).where(eq(settings.key, "migration:fast-erosmax6")).run();
    runDataMigrations(db);
    expect(repo.getSettings().workflows.vid_fast).toEqual({ dev: "fast-erosmax6", prod: "fast-erosmax6" });
    const s1 = repo.getSettings();
    repo.saveSettings({ ...s1, workflows: { ...s1.workflows, vid_fast: { dev: "fast-fused", prod: "fast-fused" } } });
    runDataMigrations(db);
    expect(repo.getSettings().workflows.vid_fast).toEqual({ dev: "fast-fused", prod: "fast-fused" });
  });
});

describe("data migration — SeedVR2 leaves Refine for 后处理 (design v24)", () => {
  const SV_SIG = "m0|sv2/959948902156062/euler/simple/1/lab/1/0/seedvr2/seedvr2_3b_int8_convrot.safetensors/seedvr2/seedvr2_ema_vae_fp16.safetensors";
  it("turns a v23 SeedVR2 Refine off and its takes into 后处理 takes of the size they were generated at", () => {
    const db = getDb();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const latent = repo.createVideo({ name: "latent", ratio: "16:9", res: "720P" });
    db.update(videos).set({ refine: { on: true, method: "seedvr2", scale: 1.5, steps: 4, denoise: 0.3, sv: { scale: 2 } } as never }).where(eq(videos.id, v.id)).run();
    repo.updateVideo(latent.id, { refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const base = { segmentId: s.id, jobId: null, thumb: null, prompt: "x", mode: "text" as const, model: "fast" as const, durationSec: 5, genRatio: "16:9" as const, genRes: "720P" as const, seed: 1 };
    const plain = repo.createTake({ ...base, file: "a.mp4", genDims: "1280×720", genSig: "m0|r0", createdAt: 1 });
    const sv = repo.createTake({ ...base, file: "b.mp4", genDims: "2560×1440", genSig: SV_SIG, createdAt: 2 });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, sv.id);
    db.delete(settings).where(eq(settings.key, "migration:seedvr2-post")).run();
    runDataMigrations(db);
    expect(db.select().from(videos).where(eq(videos.id, v.id)).get()!.refine).toEqual({ on: false, scale: 1.5, steps: 4, denoise: 0.3 });
    expect(repo.getVideo(latent.id)!.refine).toEqual({ on: true, scale: 1.5, steps: 4, denoise: 0.3 });
    expect(repo.getTake(sv.id)).toMatchObject({ genSig: "m0|r0", genDims: "2560×1440", post: "SeedVR2 ×2", baseDims: "1280×720", sourceTakeId: null });
    expect(repo.getTake(plain.id)).toMatchObject({ genSig: "m0|r0", post: null, baseDims: null });
    expect(db.select().from(segments).where(eq(segments.id, s.id)).get()).toMatchObject({ genSig: "m0|r0", genPost: "SeedVR2 ×2", genBaseDims: "1280×720" });
    expect(db.select().from(segmentTakes).all()).toHaveLength(2);
  });
});


describe("data migration — a run-mode row per mode and tier", () => {
  const raw = (wf: Record<string, unknown>) => {
    const db = getDb();
    const value = db.select().from(settings).where(eq(settings.key, "app")).get()?.value as object;
    db.update(settings).set({ value: { ...value, workflows: wf } }).where(eq(settings.key, "app")).run();
  };
  it("new rows start from what the shared row held: Turbo from 标准 of its mode, Fast 首尾帧 / 引用 from Fast", () => {
    const db = getDb();
    repo.saveSettings(repo.getSettings());
    raw({
      vid_text: { dev: "h3-int8", prod: "h3-int8" }, vid_frames: { dev: "h3-w6a8", prod: "h3-int8" }, vid_ref: { dev: "h3-int8", prod: "h3-w6a8" },
      vid_fast: { dev: "fast-fused", prod: "fast-erosmax" },
    });
    db.delete(settings).where(eq(settings.key, "migration:video-rows")).run();
    runDataMigrations(db);
    const wf = repo.getSettings().workflows;
    expect(wf.vid_turbo_text).toEqual({ dev: "h3-int8", prod: "h3-int8" });
    expect(wf.vid_turbo_frames).toEqual({ dev: "h3-w6a8", prod: "h3-int8" });
    expect(wf.vid_turbo_ref).toEqual({ dev: "h3-int8", prod: "h3-w6a8" });
    expect(wf.vid_fast_frames).toEqual({ dev: "fast-fused", prod: "fast-erosmax" });
    expect(wf.vid_fast_ref).toEqual({ dev: "fast-fused", prod: "fast-erosmax" });
  });
  it("a row that is already stored keeps its choice", () => {
    const db = getDb();
    repo.saveSettings(repo.getSettings());
    raw({ vid_text: { dev: "h3-int8", prod: "h3-int8" }, vid_turbo_text: { dev: "h3-w6a8", prod: "h3-w6a8" }, vid_fast: { dev: "fast-fused", prod: "fast-fused" }, vid_fast_ref: { dev: "fast-erosmax6-r2vsa", prod: "fast-erosmax6-r2vsa" } });
    db.delete(settings).where(eq(settings.key, "migration:video-rows")).run();
    runDataMigrations(db);
    const wf = repo.getSettings().workflows;
    expect(wf.vid_turbo_text).toEqual({ dev: "h3-w6a8", prod: "h3-w6a8" });
    expect(wf.vid_fast_ref).toEqual({ dev: "fast-erosmax6-r2vsa", prod: "fast-erosmax6-r2vsa" });
    expect(wf.vid_fast_frames).toEqual({ dev: "fast-fused", prod: "fast-fused" });
  });
});
