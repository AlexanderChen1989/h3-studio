import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import * as repo from "../repo";
import { rewriteInputs } from "../rewrite-inputs";
import { comfyPerUser, runDataMigrations, splitUserConfigs, splitVideoRows, subjectsIntoRefs, switchFastToErosMax6, voiceDescriptions } from "./data-migrations";
import { getDb } from "./index";
import { segments, segmentTakes, settings, userConfigs, videos, voices } from "./schema";

useTempDataDir();
/** The settings row as it was stored before per-user configs (a Dev and a Prod column per row). */
const legacyApp = (value: Record<string, unknown>) => getDb().insert(settings).values({ key: "app", value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
const app = () => getDb().select().from(settings).where(eq(settings.key, "app")).get()?.value as { workflows: Record<string, unknown> } & Record<string, unknown>;

describe("data migration — 音色 move into resource packs", () => {
  const voice = (id: string, ownerId: string | null, name: string) =>
    getDb().insert(voices).values({ id, name, lang: "中文普通话", refFile: `files/voices/${id}.wav`, refText: `${name}的参考文本`, durationSec: 6.5, peaks: [0.1, 0.9], uses: 3, createdAt: 1, ownerId }).run();
  const rerun = () => {
    getDb().delete(settings).where(eq(settings.key, "migration:voices-to-resources")).run();
    runDataMigrations(getDb());
  };

  it("puts each owner's voices into a new 音色库 pack as 音色 resources (same id, file, transcript, language) and empties the table", () => {
    const lin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    voice("vo_a", lin.id, "旁白 · 沉稳男声");
    voice("vo_b", lin.id, "阿离 · 清冷女声");
    voice("vo_c", null, "老陈 · 沙哑中年");
    rerun();
    const packs = repo.listPacks().filter((p) => p.name === "音色库");
    expect(packs.map((p) => p.ownerId).sort()).toEqual([lin.id, null].sort());
    const mine = packs.find((p) => p.ownerId === lin.id)!;
    expect(repo.listPackResources(mine.id).map((r) => r.id).sort()).toEqual(["vo_a", "vo_b"]);
    expect(repo.getResource("vo_a")).toMatchObject({
      type: "voice", source: "upload", name: "旁白 · 沉稳男声", status: "ready", file: "files/voices/vo_a.wav", durationSec: 6.5,
      meta: { text: "旁白 · 沉稳男声的参考文本", lang: "中文普通话", peaks: [0.1, 0.9] },
    });
    expect(getDb().select().from(voices).all()).toEqual([]);
  });

  it("makes no pack for an owner without voices", () => {
    rerun();
    expect(repo.listPacks()).toEqual([]);
  });
});

describe("data migration — 全局主体 become references (design 2026-10-25)", () => {
  it("puts a video's subjects first in each 引用 segment's references, so every @N keeps its picture; a current rewrite stays current", () => {
    const p = repo.createPack();
    const pic = (n: string) => repo.createResource({ packId: p.id, type: "image", source: "upload", name: n, status: "ready", file: `files/uploads/${n}` });
    const a = pic("a.png"), b = pic("b.png"), street = pic("street.png");
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    const text = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.createSubject({ videoId: v.id, resId: a.id, name: "a" });
    repo.createSubject({ videoId: v.id, resId: b.id, name: "b" });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@1 与 @2 站在 @3 旁" });
    repo.updateSegment(s.id, { rewrite: { text: "t", model: "m", meta: "m", warnings: [], use: "rw", inputs: repo.segmentRewriteInputs(repo.getSegment(s.id)!) } });
    subjectsIntoRefs(getDb());
    const now = repo.getSegment(s.id)!;
    expect(now).toMatchObject({ refs: [a.id, b.id, street.id], prompt: "@1 与 @2 站在 @3 旁" });
    expect(repo.listSubjects()).toEqual([]);
    expect(repo.segmentRewriteChanges(now)).toEqual([]);
    expect(repo.getSegment(text.id)!.refs).toEqual([]);
  });
});

describe("data migration — 音色描述 (design 2026-10-25)", () => {
  it("a designed 音色 without a description takes its design description; one with a description keeps it", () => {
    const p = repo.createPack();
    const designed = repo.createResource({ packId: p.id, type: "voice", source: "design", name: "房东", status: "ready", meta: { voiceDesc: "四十多岁的女性，慵懒沙哑" } });
    const own = repo.updateResource(repo.createResource({ packId: p.id, type: "voice", source: "design", name: "阿离", status: "ready", meta: { voiceDesc: "x" } }).id, { description: "清冷女声" })!;
    voiceDescriptions(getDb());
    expect(repo.getResource(designed.id)!.description).toBe("四十多岁的女性，慵懒沙哑");
    expect(repo.getResource(own.id)!.description).toBe("清冷女声");
  });
});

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
  it("switches a saved Fast choice in both columns", () => {
    legacyApp({ runMode: "dev", workflows: { vid_fast: { dev: "fast-fused", prod: "fast-erosmax" }, vid_text: { dev: "h3-w6a8", prod: "h3-int8" } } });
    switchFastToErosMax6(getDb());
    expect(app().workflows).toEqual({ vid_fast: { dev: "fast-erosmax6", prod: "fast-erosmax6" }, vid_text: { dev: "h3-w6a8", prod: "h3-int8" } });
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
  it("new rows start from what the shared row held: Turbo from 标准 of its mode, Fast 首尾帧 / 引用 from Fast", () => {
    legacyApp({ workflows: {
      vid_text: { dev: "h3-int8", prod: "h3-int8" }, vid_frames: { dev: "h3-w6a8", prod: "h3-int8" }, vid_ref: { dev: "h3-int8", prod: "h3-w6a8" },
      vid_fast: { dev: "fast-fused", prod: "fast-erosmax" },
    } });
    splitVideoRows(getDb());
    const wf = app().workflows;
    expect(wf.vid_turbo_text).toEqual({ dev: "h3-int8", prod: "h3-int8" });
    expect(wf.vid_turbo_frames).toEqual({ dev: "h3-w6a8", prod: "h3-int8" });
    expect(wf.vid_turbo_ref).toEqual({ dev: "h3-int8", prod: "h3-w6a8" });
    expect(wf.vid_fast_frames).toEqual({ dev: "fast-fused", prod: "fast-erosmax" });
    expect(wf.vid_fast_ref).toEqual({ dev: "fast-fused", prod: "fast-erosmax" });
  });
  it("a row that is already stored keeps its choice", () => {
    legacyApp({ workflows: { vid_text: { dev: "h3-int8", prod: "h3-int8" }, vid_turbo_text: { dev: "h3-w6a8", prod: "h3-w6a8" }, vid_fast: { dev: "fast-fused", prod: "fast-fused" }, vid_fast_ref: { dev: "fast-erosmax6-r2vsa", prod: "fast-erosmax6-r2vsa" } } });
    splitVideoRows(getDb());
    const wf = app().workflows;
    expect(wf.vid_turbo_text).toEqual({ dev: "h3-w6a8", prod: "h3-w6a8" });
    expect(wf.vid_fast_ref).toEqual({ dev: "fast-erosmax6-r2vsa", prod: "fast-erosmax6-r2vsa" });
    expect(wf.vid_fast_frames).toEqual({ dev: "fast-fused", prod: "fast-fused" });
  });
});

describe("data migration — one config per user instead of Dev / Prod", () => {
  const model = { id: "m1", name: "DeepSeek-V3", provider: "DeepSeek", endpoint: "https://api.deepseek.com/v1", key: "sk-test" };
  const legacy = {
    runMode: "prod", comfyUrl: "http://100.64.0.16:8188", defRatio: "9:16", defRes: "720P", defMode: "ref", defDur: 8, defVideoModel: "turbo",
    rwModel: "DeepSeek-V3", autoUseRw: false, models: [model],
    workflows: { img_t2i_qwen: { dev: "qwen-12", prod: "qwen-25" }, vid_fast_ref: { dev: "fast-prism", prod: "fast-erosmax6" } },
    features: { tools: { dev: true, prod: false }, wfHint: { dev: false, prod: true } },
  };
  const stored = (owner: string) => getDb().select().from(userConfigs).all().find((r) => r.owner === owner)?.value as Record<string, unknown> | undefined;

  it("the template takes the Prod column, the first admin the column in use (here Dev), and only the ComfyUI address stays global", () => {
    const admin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    legacyApp({ ...legacy, runMode: "dev" });
    splitUserConfigs(getDb());
    // A Turbo default reads as Fast since Turbo left (2026-10-26).
    const shared = { defRatio: "9:16", defRes: "720P", defMode: "ref", defDur: 8, defVideoModel: "fast", rwModel: "DeepSeek-V3", autoUseRw: false, models: [model] };
    expect(repo.templateConfig()).toMatchObject({ ...shared, workflows: { img_t2i_qwen: "qwen-25", vid_fast_ref: "fast-erosmax6", vid_text: "h3-int8" }, features: { tools: false, wfHint: true, krea: false } });
    // Dev rows that were never saved get the Dev column's factory value (the lighter variants, experimental modules on).
    expect(repo.userConfig(admin.id)).toMatchObject({ ...shared, workflows: { img_t2i_qwen: "qwen-12", vid_fast_ref: "fast-prism", vid_text: "h3-w6a8" }, features: { tools: true, wfHint: false, krea: true } });
    expect(app()).toEqual({ comfyUrl: "http://100.64.0.16:8188" });
    expect(getDb().select().from(settings).where(eq(settings.key, "legacy:app")).get()?.value).toEqual({ ...legacy, runMode: "dev" }); // kept as it was
  });

  it("an install running in Prod: the first admin keeps the Prod column, the same as the template", () => {
    const admin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    legacyApp(legacy);
    splitUserConfigs(getDb());
    expect(repo.userConfig(admin.id)).toEqual(repo.templateConfig());
    expect(repo.userConfig(admin.id).workflows.img_t2i_qwen).toBe("qwen-25");
  });

  it("before any account exists, the column in use waits for the first admin", () => {
    legacyApp({ ...legacy, runMode: "dev" });
    splitUserConfigs(getDb());
    expect(stored("first-admin")).toMatchObject({ workflows: { img_t2i_qwen: "qwen-12" } });
    const admin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    repo.claimFirstAdminConfig(admin.id);
    expect(stored("first-admin")).toBeUndefined();
    expect(repo.userConfig(admin.id).workflows.img_t2i_qwen).toBe("qwen-12");
  });

  it("then every config takes the ComfyUI address everyone shared; one a config already has stays", () => {
    const admin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    legacyApp(legacy);
    splitUserConfigs(getDb());
    const su = repo.createUser({ name: "苏晴", email: "su@x.cn", role: "user", status: "active" });
    getDb().insert(userConfigs).values({ owner: su.id, value: { comfyUrl: "http://100.64.0.16:8288" }, updatedAt: 0 }).run();
    comfyPerUser(getDb());
    expect(repo.templateConfig().comfyUrl).toBe("http://100.64.0.16:8188");
    expect(repo.userConfig(admin.id).comfyUrl).toBe("http://100.64.0.16:8188");
    expect(repo.userConfig(su.id).comfyUrl).toBe("http://100.64.0.16:8288");
  });

  it("a new database has nothing to convert", () => {
    runDataMigrations(getDb());
    expect(getDb().select().from(userConfigs).all()).toEqual([]);
    expect(app()).toBeUndefined();
  });
});

describe("data migration — Turbo and Fast move to the defaults benchmarked in 2026-10", () => {
  const stored = (owner: string) => (getDb().select().from(userConfigs).all().find((r) => r.owner === owner)?.value as { workflows: Record<string, string> }).workflows;
  const put = (owner: string, workflows: Record<string, string>) =>
    getDb().insert(userConfigs).values({ owner, value: { comfyUrl: "http://100.64.0.16:8288", workflows }, updatedAt: 0 }).run();
  const rerun = () => {
    getDb().delete(settings).where(eq(settings.key, "migration:turbo-kitchen-fast-omni")).run();
    runDataMigrations(getDb());
  };

  it("a row still on the old default switches (Turbo INT8 → INT8 · kitchen, Fast ErosMax beta6 → Omni); a deliberate choice stays", () => {
    const admin = repo.createUser({ name: "林舟", email: "lin@x.cn", role: "admin", status: "active" });
    put(admin.id, {
      vid_text: "h3-int8", vid_turbo_text: "h3-int8", vid_turbo_frames: "h3-w6a8", vid_turbo_ref: "h3-int8",
      vid_fast: "fast-erosmax6", vid_fast_frames: "fast-fused", vid_fast_ref: "fast-erosmax6-r2vsa", img_t2i_qwen: "qwen-12",
    });
    rerun();
    expect(stored(admin.id)).toEqual({
      vid_text: "h3-int8", vid_turbo_text: "turbo-kitchen", vid_turbo_frames: "h3-w6a8", vid_turbo_ref: "turbo-kitchen",
      vid_fast: "fast-omni", vid_fast_frames: "fast-fused", vid_fast_ref: "fast-erosmax6-r2vsa", img_t2i_qwen: "qwen-12",
    });
  });

  it("covers the template and a config waiting for the first admin; the rest of a config is untouched", () => {
    put("template", { vid_turbo_frames: "h3-int8", vid_fast_ref: "fast-erosmax6" });
    put("first-admin", { vid_fast_frames: "fast-erosmax6" });
    getDb().insert(userConfigs).values({ owner: "bare", value: { comfyUrl: "http://100.64.0.16:8188" }, updatedAt: 0 }).run();
    rerun();
    expect(stored("template")).toEqual({ vid_turbo_frames: "turbo-kitchen", vid_fast_ref: "fast-omni" });
    expect(stored("first-admin")).toEqual({ vid_fast_frames: "fast-omni" });
    expect(getDb().select().from(userConfigs).all().find((r) => r.owner === "template")?.value).toMatchObject({ comfyUrl: "http://100.64.0.16:8288" });
    expect(getDb().select().from(userConfigs).all().find((r) => r.owner === "bare")?.value).toEqual({ comfyUrl: "http://100.64.0.16:8188" });
  });
});

describe("data migration — Turbo becomes Fast options (2026-10-26)", () => {
  const rerun = () => {
    getDb().delete(settings).where(eq(settings.key, "migration:turbo-into-fast")).run();
    runDataMigrations(getDb());
  };
  const stored = (owner: string) => getDb().select().from(userConfigs).all().find((r) => r.owner === owner)?.value as Record<string, unknown>;

  it("Turbo segments become Fast segments; the takes they made still say Turbo", () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const t = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    getDb().update(segments).set({ model: "turbo" as never }).where(eq(segments.id, t.id)).run();
    const take = repo.createTake({ segmentId: t.id, jobId: null, file: "files/segments/t.mp4", thumb: null, prompt: "雨夜", mode: "ref", model: "turbo", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    rerun();
    expect(repo.getSegment(t.id)?.model).toBe("fast");
    expect(repo.getSegment(s.id)?.model).toBe("standard");
    expect(getDb().select().from(segmentTakes).where(eq(segmentTakes.id, take.id)).get()?.model).toBe("turbo");
  });

  it("configs drop their Turbo rows and a Turbo default model becomes Fast; everything else stays", () => {
    const turboRows = { vid_turbo_text: "turbo-kitchen", vid_turbo_frames: "h3-w6a8", vid_turbo_ref: "turbo-v11-vsa" };
    getDb().insert(userConfigs).values([
      { owner: "template", value: { comfyUrl: "http://100.64.0.16:8188", defVideoModel: "turbo", workflows: { ...turboRows, vid_fast: "fast-omni", vid_text: "h3-int8" } }, updatedAt: 0 },
      { owner: "us_a", value: { comfyUrl: "http://100.64.0.16:8288", defVideoModel: "standard", workflows: { vid_turbo_ref: "turbo-kitchen", vid_fast_ref: "fast-lora4" } }, updatedAt: 0 },
      { owner: "bare", value: { comfyUrl: "http://100.64.0.16:8188" }, updatedAt: 0 },
    ]).run();
    rerun();
    expect(stored("template")).toEqual({ comfyUrl: "http://100.64.0.16:8188", defVideoModel: "fast", workflows: { vid_fast: "fast-omni", vid_text: "h3-int8" } });
    expect(stored("us_a")).toEqual({ comfyUrl: "http://100.64.0.16:8288", defVideoModel: "standard", workflows: { vid_fast_ref: "fast-lora4" } });
    expect(stored("bare")).toEqual({ comfyUrl: "http://100.64.0.16:8188" });
    expect(repo.templateConfig().defVideoModel).toBe("fast");
  });
});

describe("data migration — Fast as the model authors run it (2026-10-27)", () => {
  useTempDataDir();
  const rerun = () => {
    getDb().delete(settings).where(eq(settings.key, "migration:fast-as-authors-run")).run();
    runDataMigrations(getDb());
  };
  const workflows = (owner: string) => (getDb().select().from(userConfigs).all().find((r) => r.owner === owner)?.value as { workflows?: Record<string, string> }).workflows;

  it("文生 / 首尾帧 move from the 引用-only models (Omni, PRISM) to FastH3 V2, removed workflows to the nearest one left; other choices stay", () => {
    getDb().insert(userConfigs).values([
      { owner: "template", value: { comfyUrl: "c", workflows: { vid_fast: "fast-omni", vid_fast_frames: "fast-omni", vid_fast_ref: "fast-omni", vid_text: "h3-int8" } }, updatedAt: 0 },
      { owner: "us_a", value: { comfyUrl: "c", workflows: { vid_fast: "fast-fused", vid_fast_frames: "turbo-v11-vsa", vid_fast_ref: "turbo-v11-vsa" } }, updatedAt: 0 },
      { owner: "us_b", value: { comfyUrl: "c", workflows: { vid_fast: "fast-prism-10", vid_fast_frames: "fast-erosmax6", vid_fast_ref: "fast-erosmax6-r2vsa" } }, updatedAt: 0 },
      { owner: "us_c", value: { comfyUrl: "c", workflows: { vid_fast: "fast-lora4", vid_fast_frames: "fast-singularity-w6a8", vid_fast_ref: "fast-erosmax" } }, updatedAt: 0 },
      { owner: "us_d", value: { comfyUrl: "c", workflows: { vid_fast: "turbo-v11-w6a8", vid_fast_frames: "fast-prism", vid_fast_ref: "fast-singularity" } }, updatedAt: 0 },
      { owner: "us_e", value: { comfyUrl: "c", workflows: { vid_fast_ref: "fast-prism-10" } }, updatedAt: 0 },
      { owner: "bare", value: { comfyUrl: "c" }, updatedAt: 0 },
    ]).run();
    rerun();
    expect(workflows("template")).toEqual({ vid_fast: "fast-v2", vid_fast_frames: "fast-v2", vid_fast_ref: "fast-omni", vid_text: "h3-int8" });
    expect(workflows("us_a")).toEqual({ vid_fast: "fast-v2", vid_fast_frames: "turbo-v11-kitchen", vid_fast_ref: "turbo-v11-kitchen" });
    expect(workflows("us_b")).toEqual({ vid_fast: "fast-v2", vid_fast_frames: "fast-erosmax6", vid_fast_ref: "fast-omni" });
    expect(workflows("us_c")).toEqual({ vid_fast: "fast-v2", vid_fast_frames: "fast-v2", vid_fast_ref: "fast-omni" });
    expect(workflows("us_d")).toEqual({ vid_fast: "turbo-v11-w6a8", vid_fast_frames: "fast-v2", vid_fast_ref: "fast-omni" });
    expect(workflows("us_e")).toEqual({ vid_fast_ref: "fast-prism" });
    expect(workflows("bare")).toBeUndefined();
  });
});

describe("data migration — takes name their workflow (2026-10-28)", () => {
  useTempDataDir();
  it("takes made before it was recorded get their job's workflow name; takes without a job stay empty", () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    const job = repo.createJob({ kind: "segment", targetId: s.id, promptId: "p", status: "success", samplerNode: "sample", workflowName: "H3 · 参考生视频 · Fast · Omni", label: "x", whereLabel: "v", remoteInputs: [], meta: {} });
    const base = { segmentId: s.id, thumb: null, prompt: "p", mode: "ref" as const, model: "fast" as const, durationSec: 5, genRatio: null, genRes: null, genDims: null, genSig: null, seed: 1, createdAt: 1 };
    const a = repo.createTake({ ...base, jobId: job.id, file: "files/segments/a.mp4" });
    const b = repo.createTake({ ...base, jobId: null, file: "files/segments/b.mp4" });
    getDb().delete(settings).where(eq(settings.key, "migration:take-workflow-names")).run();
    runDataMigrations(getDb());
    expect(repo.listTakesForSegment(s.id).map((t) => [t.id, t.workflowName])).toEqual([[a.id, "H3 · 参考生视频 · Fast · Omni"], [b.id, null]]);
  });
});
