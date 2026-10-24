import { describe, expect, it } from "vitest";
import { captureDebugLog, restoreDebugLog } from "@/test/debug-log";
import { useTempDataDir } from "@/test/env";
import * as repo from "./index";

useTempDataDir();

describe("repositories", () => {
  it("creates packs and resources, strips deleted resources from segments", () => {
    const pack = repo.createPack();
    expect(pack.name).toBe("未命名资源包");
    const img = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "a.png", status: "ready", file: "files/uploads/a.png" });
    const vid = repo.createResource({ packId: pack.id, type: "video", source: "upload", name: "b.mp4", status: "ready" });
    const video = repo.createVideo({ name: "未命名视频", ratio: "16:9", res: "720P" });
    const seg = repo.createSegment({ videoId: video.id, mode: "ref", model: "turbo", durationSec: 5 });
    repo.updateSegment(seg.id, { refs: [img.id, vid.id], firstRes: img.id });
    repo.deleteResource(img.id);
    const after = repo.getSegment(seg.id)!;
    expect(after.refs).toEqual([vid.id]);
    expect(after.firstRes).toBeNull();
    expect(repo.listPackResources(pack.id).map((r) => r.id)).toEqual([vid.id]);
  });

  it("orders segments and names them sequentially", () => {
    const video = repo.createVideo({ name: "v", ratio: "9:16", res: "0.60MP" });
    const a = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 5 });
    const b = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 8 });
    expect([a.name, b.name]).toEqual(["片段 1", "片段 2"]);
    expect(repo.listSegmentsForVideo(video.id).map((s) => s.id)).toEqual([a.id, b.id]);
  });

  it("links packs to videos and cascades deletes", () => {
    const p = repo.createPack("城市夜景");
    const v = repo.createVideo({ name: "预告", ratio: "16:9", res: "720P" });
    repo.updateVideo(v.id, { packIds: [p.id] });
    expect(repo.getVideo(v.id)!.packIds).toEqual([p.id]);
    repo.deletePack(p.id);
    expect(repo.getVideo(v.id)!.packIds).toEqual([]);
    repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    repo.deleteVideo(v.id);
    expect(repo.listSegments()).toEqual([]);
  });

  it("tracks active jobs and looks them up by prompt id", () => {
    const job = repo.createJob({ kind: "segment", targetId: "sg_x", promptId: "p-1", status: "queued", samplerNode: "sample", workflowName: "wf", label: "01 x", whereLabel: "v", remoteInputs: ["h3v_a.png"], meta: { genDims: "1280×720" } });
    expect(repo.getJobByPromptId("p-1")!.id).toBe(job.id);
    expect(repo.listActiveJobs()).toHaveLength(1);
    repo.updateJob(job.id, { status: "success", progress: 100 });
    expect(repo.listActiveJobs()).toHaveLength(0);
    expect(repo.getJob(job.id)!.meta.genDims).toBe("1280×720");
  });

});

describe("对白 · TTS (design 2026-10-24)", () => {
  it("deleting a 音色 unbinds it from every video's roles; deleting a dialogue audio clears it from its segment", () => {
    const p = repo.createPack();
    const voice = repo.createResource({ packId: p.id, type: "voice", source: "upload", name: "阿离 · 清冷女声", status: "ready", meta: { text: "别回头" } });
    const keep = repo.createResource({ packId: p.id, type: "voice", source: "design", name: "旁白", status: "ready", meta: { text: "夜色" } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    expect(v.voiceBind).toEqual({});
    repo.updateVideo(v.id, { voiceBind: { 阿离: voice.id, 旁白: keep.id } });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    expect(s).toMatchObject({ dlg: [], dlgRes: null });
    const audio = repo.createResource({ packId: p.id, type: "audio", source: "tts", name: "对白_片段 1", status: "ready" });
    repo.updateSegment(s.id, { dlg: [{ id: "dl1", who: "阿离", text: "别回头" }], dlgRes: audio.id, refs: [audio.id] });
    repo.deleteResource(voice.id);
    expect(repo.getVideo(v.id)!.voiceBind).toEqual({ 旁白: keep.id });
    repo.deleteResource(audio.id);
    expect(repo.getSegment(s.id)).toMatchObject({ dlgRes: null, refs: [], dlg: [{ id: "dl1", who: "阿离", text: "别回头" }] });
  });
});

describe("videos — Motion / Refine", () => {
  it("defaults to Motion off and Refine off, stores updates, and segments keep the settings they were generated with", () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    expect(v).toMatchObject({ motion: { ctx: 22, actx: 22 }, refine: { on: false, scale: 1.5, steps: 4, denoise: 0.3 } });
    const u = repo.updateVideo(v.id, { motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } })!;
    expect(repo.getVideo(v.id)).toMatchObject({ motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } });
    expect(u.refine.on).toBe(true);
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    expect(s.genSig).toBeNull();
    expect(s.motion).toBe(false);
    expect(repo.updateSegment(s.id, { genSig: "m0|r2/6/0.4" })!.genSig).toBe("m0|r2/6/0.4");
  });
  it("a new segment starts with Motion off in every mode (it is turned on per segment)", () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    for (const mode of ["text", "frames", "ref"] as const) expect(repo.createSegment({ videoId: v.id, mode, model: "turbo", durationSec: 5 }).motion).toBe(false);
  });
});

describe("segment takes (历史片段, design v11)", () => {
  const take = (segmentId: string, n: number, extra: Partial<Parameters<typeof repo.createTake>[0]> = {}) => repo.createTake({
    segmentId, jobId: `jb_${n}`, file: `files/segments/t${n}.mp4`, thumb: `thumbs/t${n}.jpg`, prompt: `雨夜 ${n}`, mode: "text", model: "fast",
    durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: n, createdAt: n * 1000, ...extra,
  });
  it("keeps every take in order and picks one by copying its output onto the segment", () => {
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const seg = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 5 });
    const t1 = take(seg.id, 1, { genDims: "1920×1080", genSig: "m0|r1.5/4/0.3" });
    const t2 = take(seg.id, 2);
    expect(repo.listTakesForSegment(seg.id).map((t) => t.id)).toEqual([t1.id, t2.id]);
    repo.updateSegment(seg.id, { status: "done", error: "上次重新生成失败" });
    expect(repo.pickTake(seg.id, t1.id)).toMatchObject({
      takeId: t1.id, status: "done", outputFile: "files/segments/t1.mp4", thumb: "thumbs/t1.jpg", genRatio: "16:9", genRes: "720P",
      genDims: "1920×1080", genSig: "m0|r1.5/4/0.3", error: null,
    });
    const other = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 5 });
    expect(repo.pickTake(other.id, t1.id)).toBeUndefined();
    expect(repo.getSegment(other.id)!.takeId).toBeNull();
  });
  it("后处理 takes (design v24) carry their tag and pre-upscale size onto the segment when picked", () => {
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const seg = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 5 });
    const t1 = take(seg.id, 1);
    const up = take(seg.id, 2, { genDims: "2560×1440", post: "SeedVR2 ×2", sourceTakeId: t1.id, baseDims: "1280×720" });
    expect(repo.getTake(up.id)).toMatchObject({ post: "SeedVR2 ×2", sourceTakeId: t1.id, baseDims: "1280×720" });
    expect(repo.getTake(t1.id)).toMatchObject({ post: null, sourceTakeId: null, baseDims: null });
    expect(repo.pickTake(seg.id, up.id)).toMatchObject({ genDims: "2560×1440", genPost: "SeedVR2 ×2", genBaseDims: "1280×720" });
    expect(repo.pickTake(seg.id, t1.id)).toMatchObject({ genDims: "1280×720", genPost: null, genBaseDims: null });
  });
  it("drops a segment's takes with it", () => {
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const seg = repo.createSegment({ videoId: video.id, mode: "text", model: "fast", durationSec: 5 });
    take(seg.id, 1);
    repo.deleteSegment(seg.id);
    expect(repo.listTakesForSegment(seg.id)).toEqual([]);
    expect(repo.listTakes()).toEqual([]);
  });
});

describe("全局主体 (design v15)", () => {
  const setup = () => {
    const pack = repo.createPack();
    const img = (name: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name, status: "ready", file: `files/uploads/${name}` });
    const video = repo.createVideo({ name: "雨夜追踪", ratio: "16:9", res: "720P" });
    return { pack, img, video };
  };
  it("adds subjects to a video in order, edits and lists them", () => {
    const { img, video } = setup();
    const a = repo.createSubject({ videoId: video.id, resId: img("阿离_正面.png").id, name: "阿离" });
    const b = repo.createSubject({ videoId: video.id, resId: img("黑伞.png").id, name: "黑伞" });
    expect(repo.listSubjectsForVideo(video.id).map((s) => [s.name, s.position, s.description])).toEqual([["阿离", 1, ""], ["黑伞", 2, ""]]);
    expect(repo.updateSubject(a.id, { name: "阿离 · 主角", description: "黑色齐肩短发" })).toMatchObject({ name: "阿离 · 主角", description: "黑色齐肩短发" });
    expect(repo.listSubjects().map((s) => s.id)).toEqual([a.id, b.id]);
  });
  it("every 引用 segment uses all of the video's subjects in list order (design v27); other modes use none", () => {
    const { img, video } = setup();
    const r1 = img("a.png"), r2 = img("b.png");
    const a = repo.createSubject({ videoId: video.id, resId: r1.id, name: "A" });
    const b = repo.createSubject({ videoId: video.id, resId: r2.id, name: "B" });
    const seg = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    const frames = repo.createSegment({ videoId: video.id, mode: "frames", model: "fast", durationSec: 5 });
    expect(repo.segmentSubjects(repo.getSegment(seg.id)!).map((j) => j.id)).toEqual([a.id, b.id]);
    expect(repo.segmentSubjects(repo.getSegment(frames.id)!)).toEqual([]);
    repo.deleteSubject(a.id);
    expect(repo.segmentSubjects(repo.getSegment(seg.id)!).map((j) => j.id)).toEqual([b.id]);
    repo.deleteResource(r2.id);
    expect(repo.listSubjectsForVideo(video.id)).toEqual([]);
    repo.createSubject({ videoId: video.id, resId: img("c.png").id, name: "C" });
    repo.deleteVideo(video.id);
    expect(repo.listSubjects()).toEqual([]);
  });
  it("adding a subject moves each 引用 prompt's references up one; other modes' prompts stay", () => {
    const { img, video } = setup();
    const a = repo.createSubject({ videoId: video.id, resId: img("a.png").id, name: "A" });
    const x = img("x.png"), y = img("y.png");
    const seg = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(seg.id, { refs: [x.id, y.id], prompt: "@1 拿着 @2 站在 @3 旁" });
    const frames = repo.createSegment({ videoId: video.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(frames.id, { prompt: "邮箱 a@2 不是标签" });
    const b = repo.createSubject({ videoId: video.id, resId: img("b.png").id, name: "B" });
    expect(repo.getSegment(seg.id)).toMatchObject({ refs: [x.id, y.id], prompt: "@1 拿着 @3 站在 @4 旁" });
    expect(repo.segmentSubjects(repo.getSegment(seg.id)!).map((j) => j.id)).toEqual([a.id, b.id]);
    expect(repo.getSegment(frames.id)!.prompt).toBe("邮箱 a@2 不是标签");
  });
  it("an image that becomes a subject leaves the segment references, its @N following it", () => {
    const { img, video } = setup();
    repo.createSubject({ videoId: video.id, resId: img("a.png").id, name: "A" });
    const x = img("x.png"), y = img("y.png");
    const seg = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(seg.id, { refs: [x.id, y.id], prompt: "@1 看着 @2 和 @3" });
    repo.createSubject({ videoId: video.id, resId: y.id, name: "Y" });
    expect(repo.getSegment(seg.id)).toMatchObject({ refs: [x.id], prompt: "@1 看着 @3 和 @2" });
  });
});

describe("图片描述 (design v16)", () => {
  it("images start with an empty description that can be edited; a subject keeps its own copy", () => {
    const pack = repo.createPack();
    const r = repo.createResource({ packId: pack.id, type: "image", source: "upload", name: "a.png", status: "ready", file: "files/uploads/a.png" });
    expect(r.description).toBe("");
    expect(repo.updateResource(r.id, { description: "黑色齐肩短发" })!.description).toBe("黑色齐肩短发");
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const j = repo.createSubject({ videoId: video.id, resId: r.id, name: "a", description: "黑色齐肩短发" });
    repo.updateSubject(j.id, { description: "本视频：换成红色风衣" });
    expect(repo.getResource(r.id)!.description).toBe("黑色齐肩短发");
  });
});

import { allSubjectsInRefSegments, unifyRefPrompts } from "../db/data-migrations";
import { getDb } from "../db";

describe("one-time move to @N (design v19)", () => {
  it("rewrites 引用 prompts that used #n for subjects; others are left as they are", () => {
    const pack = repo.createPack();
    const img = (n: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name: n, status: "ready", file: `files/uploads/${n}` });
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = repo.createSubject({ videoId: video.id, resId: img("a.png").id, name: "a" });
    const b = repo.createSubject({ videoId: video.id, resId: img("b.png").id, name: "b" });
    const withSubj = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(withSubj.id, { subj: [b.id, a.id, "sj_gone"], refs: [img("s.png").id], prompt: "#2 撑着 #1 站在 @1 的车流旁" });
    const plain = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(plain.id, { refs: [img("x.png").id], prompt: "@1 回头" });
    expect(unifyRefPrompts(getDb())).toBe(1);
    expect(repo.getSegment(withSubj.id)!.prompt).toBe("@2 撑着 @1 站在 @3 的车流旁");
    expect(repo.getSegment(plain.id)!.prompt).toBe("@1 回头");
  });
});

describe("one-time move to all subjects in every 引用 segment (design v27)", () => {
  it("renumbers prompts written against ticked subjects, folds a subject's image out of the references and drops the ticks", () => {
    const pack = repo.createPack();
    const img = (n: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name: n, status: "ready", file: `files/uploads/${n}` });
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = repo.createSubject({ videoId: video.id, resId: img("a.png").id, name: "a" });
    const b = repo.createSubject({ videoId: video.id, resId: img("b.png").id, name: "b" });
    const c = repo.createSubject({ videoId: video.id, resId: img("c.png").id, name: "c" });
    const x = img("x.png"), y = img("y.png");
    const mk = (mode: "ref" | "frames", patch: object) => repo.updateSegment(repo.createSegment({ videoId: video.id, mode, model: "fast", durationSec: 5 }).id, patch)!;
    const ticked = mk("ref", { subj: [c.id, a.id, "sj_gone"], refs: [x.id], prompt: "@1 牵着 @2 走过 @3" });
    const unticked = mk("ref", { refs: [y.id, b.resId], prompt: "@1 里有 @2" });
    const frames = mk("frames", { subj: [a.id], prompt: "@1 不动" });
    allSubjectsInRefSegments(getDb());
    expect(repo.getSegment(ticked.id)).toMatchObject({ subj: [], refs: [x.id], prompt: "@3 牵着 @1 走过 @4" });
    expect(repo.getSegment(unticked.id)).toMatchObject({ subj: [], refs: [y.id], prompt: "@4 里有 @2" });
    expect(repo.getSegment(frames.id)).toMatchObject({ subj: [], prompt: "@1 不动" });
  });
});

describe("deleting keeps @N right (design v19 numbering)", () => {
  const setup = () => {
    const pack = repo.createPack();
    const img = (n: string) => repo.createResource({ packId: pack.id, type: "image", source: "upload", name: n, status: "ready", file: `files/uploads/${n}` });
    const video = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = repo.createSubject({ videoId: video.id, resId: img("a.png").id, name: "a" });
    const x = img("x.png"), y = img("y.png");
    const seg = repo.createSegment({ videoId: video.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(seg.id, { refs: [x.id, y.id], prompt: "@1 拿着 @2 站在 @3 旁" });
    const frames = repo.createSegment({ videoId: video.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(frames.id, { firstRes: x.id, prompt: "邮箱 a@2 不是标签" });
    return { a, x, y, seg, frames };
  };
  it("removes a deleted resource's tag and shifts the later ones", () => {
    const { x, seg, frames } = setup();
    repo.deleteResource(x.id);
    expect(repo.getSegment(seg.id)).toMatchObject({ refs: [expect.any(String)], prompt: "@1 拿着 站在 @2 旁" });
    expect(repo.getSegment(frames.id)!.prompt).toBe("邮箱 a@2 不是标签"); // only 引用 prompts are renumbered
  });
  it("does the same when a subject goes, directly or with its image", () => {
    const { a, seg } = setup();
    repo.deleteSubject(a.id);
    expect(repo.getSegment(seg.id)!.prompt).toBe("拿着 @1 站在 @2 旁");
  });
  it("…and when the subject's image is deleted", () => {
    const { a, seg } = setup();
    repo.deleteResource(a.resId);
    expect(repo.getSegment(seg.id)!.prompt).toBe("拿着 @1 站在 @2 旁");
  });
});

describe("图片超分 (design v25)", () => {
  it("lists an upscale right after the image it was made from, newest first, upscales of upscales after theirs", () => {
    const p = repo.createPack();
    const mk = (name: string, createdAt: number, upscaleOf?: string) =>
      repo.createResource({ packId: p.id, type: "image", source: upscaleOf ? "comfy" : "upload", name, status: "ready", createdAt, meta: upscaleOf ? { upscaleOf } : {} });
    const a = mk("a.png", 1), b = mk("b.png", 2), c = mk("c.png", 3);
    const a2 = mk("a_sv2x.png", 4, a.id), a4 = mk("a_sv4x.png", 5, a.id), a22 = mk("a_sv2x_sv2x.png", 6, a2.id);
    const gone = mk("x_sv2x.png", 7, "rs_deleted");
    expect(repo.listResources().map((r) => r.name)).toEqual([gone, c, b, a, a4, a2, a22].map((r) => r.name));
    expect(repo.listPackResources(p.id).map((r) => r.id)).toEqual([gone, c, b, a, a4, a2, a22].map((r) => r.id));
  });
});

describe("job debug log (H3V_DEBUG=1)", () => {
  restoreDebugLog();
  it("logs a job when it is queued and once when it settles", () => {
    const out = captureDebugLog();
    const job = repo.createJob({ kind: "segment", targetId: "sg_1", promptId: "p1", status: "queued", samplerNode: "sample", workflowName: "H3 · 引用生视频 · Fast", label: "01 片段 1", whereLabel: "雨夜", remoteInputs: ["h3v_jb_first.png"], meta: { sentPrompt: "<Picture 1> 走进雨里" } });
    expect(repo.transitionJob(job.id, { status: "error", error: "KSampler: CUDA out of memory", finishedAt: job.createdAt + 1500 })).toBe(true);
    expect(repo.transitionJob(job.id, { status: "cancelled", finishedAt: job.createdAt + 2000 })).toBe(false);
    expect(out).toEqual([
      `job     ${job.id} queued · segment sg_1 · H3 · 引用生视频 · Fast · prompt p1 · inputs h3v_jb_first.png`,
      `job     ${job.id} sent prompt: "<Picture 1> 走进雨里"`,
      `job     ${job.id} error after 1.5s: KSampler: CUDA out of memory`,
    ]);
  });
});
