import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { setComfyClientFactory } from "@/lib/comfy/client";
import { resetTrackerForTests } from "@/lib/comfy/tracker";
import * as repo from "@/lib/repo";
import { setConfig } from "@/test/config";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { makeAudio, makeImage, makeVideo } from "@/test/media-fixtures";
import { dataPath } from "@/lib/files";
import { call, testCookie, uploadFixture } from "@/test/routes";
import * as packId from "./packs/[id]/route";
import * as packRes from "./packs/[id]/resources/route";
import * as packs from "./packs/route";
import * as cancel from "./queue/cancel/route";
import * as resource from "./resources/[id]/route";
import * as segment from "./segments/[id]/route";
import * as segTake from "./segments/[id]/take/route";
import * as segRewrite from "./segments/[id]/rewrite/route";
import * as subjectId from "./subjects/[id]/route";
import * as resourceId from "./resources/[id]/route";
import * as resourcesDelete from "./resources/delete/route";
import * as videoSubjects from "./videos/[id]/subjects/route";
import * as state from "./state/route";
import * as faceswap from "./tools/faceswap/route";
import * as jobPreview from "./jobs/[id]/preview/route";
import { handleMessage } from "@/lib/comfy/tracker";
import * as videoId from "./videos/[id]/route";
import * as videoPost from "./videos/[id]/post/route";
import * as resUpscale from "./resources/[id]/upscale/route";
import { DEF_SV } from "@/lib/video-settings";
import * as videoSegs from "./videos/[id]/segments/route";
import * as videos from "./videos/route";
import * as packVoices from "./packs/[id]/voices/route";
import * as voiceDesign from "./voice-design/route";
import * as voiceDesignId from "./voice-design/[id]/route";
import * as voiceDesignSave from "./voice-design/[id]/save/route";
import { settle } from "@/lib/comfy/tracker";
import * as segDialogueExtract from "./segments/[id]/dialogue/extract/route";
import * as segDialogueSynth from "./segments/[id]/dialogue/synth/route";

const dir = useTempDataDir();
let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy(); setComfyClientFactory(() => fake.asClient()); resetTrackerForTests(); });

describe("API", () => {
  it("creates a pack, uploads a Chinese-named image and lists it in state", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    await call(packId.PATCH, { method: "PATCH", params: { id: p.id }, body: { name: "角色 · 阿离", description: "主角" } });
    const up = await uploadFixture(makeImage(path.join(dir(), "x.png"), "640x360"), "阿离 正面.PNG");
    const r = await call(packRes.POST, { params: { id: p.id }, body: { uploads: [up] } });
    expect(r.status).toBe(200);
    expect(r.body.resources[0]).toMatchObject({ name: "阿离 正面.PNG", type: "image", source: "upload", width: 640, height: 360, status: "ready" });
    expect(r.body.resources[0].thumb).toMatch(/^thumbs\//);
    const s = (await call(state.GET, { method: "GET" })).body;
    expect(s.packs[0]).toMatchObject({ name: "角色 · 阿离", description: "主角" });
    expect(s.resources).toHaveLength(1);
    expect(s.comfy).toMatchObject({ connected: false });
  });

  it("creates videos from settings defaults with a first segment (Fast model by default)", async () => {
    const v = (await call(videos.POST, { body: {} })).body.video;
    expect(v).toMatchObject({ name: "未命名视频", ratio: "16:9", res: "720P", packIds: [] });
    const segs = repo.listSegmentsForVideo(v.id);
    expect(segs.map((s) => [s.name, s.mode, s.model, s.durationSec])).toEqual([["片段 1", "text", "fast", 5]]);
    const s2 = (await call(videoSegs.POST, { params: { id: v.id } })).body.segment;
    expect(s2.name).toBe("片段 2");
    const bad = await call(segment.PATCH, { method: "PATCH", params: { id: s2.id }, body: { durationSec: 16 } });
    expect(bad.status).toBe(400);
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s2.id }, body: { durationSec: 1 } })).body.error).toBe("时长 2–15 秒");
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s2.id }, body: { durationSec: 2 } })).body.segment.durationSec).toBe(2);
    const ok = await call(segment.PATCH, { method: "PATCH", params: { id: s2.id }, body: { prompt: "雨夜", mode: "frames", model: "fast" } });
    expect(ok.body.segment).toMatchObject({ prompt: "雨夜", mode: "frames", model: "fast" });
    const linked = await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { ratio: "9:16", res: "0.60MP", packIds: [] } });
    expect(linked.body.video).toMatchObject({ ratio: "9:16", res: "0.60MP" });
    const photo = await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { ratio: "2:3" } });
    expect(photo.body.video).toMatchObject({ ratio: "2:3" });
  });

  it("deleting a running segment cancels its ComfyUI job", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    const job = repo.createJob({ kind: "segment", targetId: s.id, promptId: "p1", status: "queued", samplerNode: "sample", workflowName: "w", label: "l", whereLabel: "v", remoteInputs: [], meta: {} });
    repo.updateSegment(s.id, { status: "running", jobId: job.id });
    expect((await call(segment.DELETE, { method: "DELETE", params: { id: s.id } })).status).toBe(200);
    expect(fake.calls.some((c) => c.method === "deletePending")).toBe(true);
    expect(repo.getJob(job.id)!.status).toBe("cancelled");
    expect(repo.getSegment(s.id)).toBeUndefined();
  });

  it("deleting a generating resource cancels it; cancel-all clears the queue", async () => {
    const p = repo.createPack();
    const r = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const j = repo.createJob({ kind: "image", targetId: r.id, promptId: "pi", status: "queued", samplerNode: "sample", workflowName: "Qwen", label: r.name, whereLabel: p.name, remoteInputs: [], meta: {} });
    repo.updateResource(r.id, { jobId: j.id });
    await call(resource.DELETE, { method: "DELETE", params: { id: r.id } });
    expect(repo.getResource(r.id)).toBeUndefined();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    const j2 = repo.createJob({ kind: "segment", targetId: s.id, promptId: "p2", status: "running", samplerNode: "sample", workflowName: "w", label: "l", whereLabel: "v", remoteInputs: [], meta: {} });
    repo.updateSegment(s.id, { status: "running", jobId: j2.id });
    await call(cancel.POST, { body: { all: true } });
    expect(repo.listActiveJobs()).toHaveLength(0);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "draft", stopped: true });
  });

  it("上传音色 saves a 音色 resource of the pack: any clip length, its transcript, language and peaks", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const short = await uploadFixture(makeAudio(path.join(dir(), "s.wav"), 3), "短.wav");
    const s = await call(packVoices.POST, { params: { id: p.id }, body: { ...short, name: "学姐", text: "别回头" } });
    expect(s.status).toBe(200);
    expect(s.body.resource.durationSec).toBeCloseTo(3, 0);
    const ok = await uploadFixture(makeAudio(path.join(dir(), "o.wav"), 6), "ok.wav");
    const v = (await call(packVoices.POST, { params: { id: p.id }, body: { ...ok, name: "阿离 · 清冷女声", text: "别回头，他们已经跟上来了。" } })).body.resource;
    expect(v).toMatchObject({ packId: p.id, type: "voice", source: "upload", name: "阿离 · 清冷女声", meta: { text: "别回头，他们已经跟上来了。", lang: "中文普通话" } });
    expect(v.meta.peaks).toHaveLength(48);
    const en = await uploadFixture(makeAudio(path.join(dir(), "e.wav"), 3), "e.wav");
    expect((await call(packVoices.POST, { params: { id: p.id }, body: { ...en, name: "Narrator", text: "Hello there.", lang: "English" } })).body.resource.meta.lang).toBe("English");
  });
});

describe("API — AI 设计音色 (Drama 3)", () => {
  const body = { desc: "四十多岁的女性，慵懒沙哑", text: "这么晚了还往外跑。", lang: "中文普通话" };
  const finish = (job: { id: string; promptId: string }) =>
    fake.finishMany(job.promptId, ["A", "B", "C"].map((k) => ({ node: `s${k}`, filename: `${job.id}_${k}_00001_.flac`, fixture: makeAudio(path.join(dir(), `${k}.flac`), 3) })));
  const status = async (id: string) => (await call(voiceDesignId.GET, { method: "GET", params: { id } })).body;

  it("queues three candidates, keeps them on the job when done, and saves the chosen one as a 音色 of the pack", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const r = await call(voiceDesign.POST, { body });
    expect(r.status).toBe(200);
    const job = r.body.job;
    expect(job).toMatchObject({ kind: "voice_design", status: "queued", workflowName: "AI 设计音色 · Drama 3" });
    expect(fake.queued[0].workflow.gA.inputs.text).toBe("[四十多岁的女性，慵懒沙哑] 这么晚了还往外跑。");
    expect(await status(job.id)).toMatchObject({ status: "queued", candidates: [] });
    finish(job);
    await settle(job.id);
    const done = await status(job.id);
    expect(done.status).toBe("success");
    expect(done.candidates.map((c: { k: string; note: string }) => [c.k, c.note])).toEqual([["A", "贴近描述"], ["B", "更明亮"], ["C", "更低沉"]]);
    expect(done.candidates[0].peaks).toHaveLength(40);
    expect(done.candidates[1].durationSec).toBeCloseTo(3, 0);
    expect(fs.existsSync(dataPath(done.candidates[2].file))).toBe(true);
    const saved = await call(voiceDesignSave.POST, { params: { id: job.id }, body: { pick: "B", name: "房东 · 慵懒中年女声", packId: p.id } });
    expect(saved.status).toBe(200);
    expect(saved.body.resource).toMatchObject({
      packId: p.id, type: "voice", source: "design", name: "房东 · 慵懒中年女声", status: "ready",
      meta: { text: "这么晚了还往外跑。", lang: "中文普通话", voiceDesc: "四十多岁的女性，慵懒沙哑，声音更明亮" },
    });
    expect(saved.body.resource.file).toMatch(/^files\/uploads\//);
    expect(fs.existsSync(dataPath(saved.body.resource.file))).toBe(true);
  });

  it("refuses an empty description, saving before the candidates exist, and a pack that does not exist", async () => {
    expect((await call(voiceDesign.POST, { body: { ...body, desc: " " } })).status).toBe(400);
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const job = (await call(voiceDesign.POST, { body })).body.job;
    const early = await call(voiceDesignSave.POST, { params: { id: job.id }, body: { pick: "A", name: "x", packId: p.id } });
    expect(early.status).toBe(400);
    expect(early.body.error).toMatch("候选");
    finish(job);
    await settle(job.id);
    expect((await call(voiceDesignSave.POST, { params: { id: job.id }, body: { pick: "A", name: "x", packId: "pk_missing" } })).status).toBe(404);
    expect((await status("jb_missing")).error).toMatch("不存在");
  });
});

describe("API — 对白 · TTS (design 2026-10-24)", () => {
  const S4 = "阿离奔入巷口，镜头跟随，水花四溅。阿离喘着气说：“别回头，他们已经跟上来了。”远处传来追兵的喊声：“站住！”";
  async function setupScene() {
    const p = (await call(packs.POST, { body: { name: "旁白与配角音色" } })).body.pack;
    const up = await uploadFixture(makeAudio(path.join(dir(), "v.wav"), 3), "v.wav");
    const ali = (await call(packVoices.POST, { params: { id: p.id }, body: { ...up, name: "阿离 · 清冷女声", text: "别回头" } })).body.resource;
    const up2 = await uploadFixture(makeAudio(path.join(dir(), "w.wav"), 3), "w.wav");
    const chaser = (await call(packVoices.POST, { params: { id: p.id }, body: { ...up2, name: "追兵 · 低沉男声", text: "站住" } })).body.resource;
    const { video: v, segment: s } = (await call(videos.POST, { body: {} })).body;
    await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { packIds: [p.id] } });
    await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { prompt: S4 } });
    return { p, ali, chaser, v, s };
  }

  it("仅抽离对白 → bind the rest → 合成对白 (into the video's pack, kept by the segment)", async () => {
    const { ali, chaser, v, s } = await setupScene();
    const ex = await call(segDialogueExtract.POST, { params: { id: s.id } });
    expect(ex.status).toBe(200);
    expect(ex.body.segment.dlg.map((l: { who: string }) => l.who)).toEqual(["阿离", "追兵"]);
    expect(ex.body.video.voiceBind).toEqual({ 阿离: ali.id, 追兵: chaser.id }); // both named like a 音色
    const edited = [...ex.body.segment.dlg, { id: "dl_new", who: "阿离", text: "快走。", emo: "恐惧", pace: "快", by: "user" }];
    const saved = (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { dlg: edited } })).body.segment.dlg;
    expect(saved).toHaveLength(3);
    expect(saved[2]).toEqual({ id: "dl_new", who: "阿离", text: "快走。", emo: "恐惧", pace: "快", by: "user" });
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { dlg: [{ ...edited[2], emo: "狂喜" }] } })).status).toBe(400);
    const syn = await call(segDialogueSynth.POST, { params: { id: s.id } });
    expect(syn.status).toBe(200);
    expect(syn.body.segment.dlgRes).toBe(syn.body.resource.id);
    expect(syn.body.resource).toMatchObject({ type: "audio", source: "tts", status: "generating" });
    expect(repo.getVideo(v.id)!.voiceBind).toEqual({ 阿离: ali.id, 追兵: chaser.id });
  });

  it("对白来源: 视频原生语音 takes the dialogue audio out of an 引用 segment's references, TTS 配音 puts it back", async () => {
    const { p, s } = await setupScene();
    const img = (await call(packRes.POST, { params: { id: p.id }, body: { uploads: [await uploadFixture(makeImage(path.join(dir(), "i.png"), "64x64"), "i.png")] } })).body.resources[0];
    const dub = repo.createResource({ packId: p.id, type: "audio", source: "tts", name: "对白_片段 1.flac", status: "ready" });
    repo.updateSegment(s.id, { mode: "ref", refs: [dub.id, img.id], dlgRes: dub.id, prompt: "@2 中的人说话" });
    const native = (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { voiceSrc: "native" } })).body.segment;
    expect(native).toMatchObject({ voiceSrc: "native", refs: [img.id], dlgRes: dub.id, prompt: "@1 中的人说话" });
    const tts = (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { voiceSrc: "tts" } })).body.segment;
    expect(tts).toMatchObject({ voiceSrc: "tts", refs: [img.id, dub.id], prompt: "@1 中的人说话" });
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { voiceSrc: "dub" } })).status).toBe(400);
  });

  it("角色音色: binds only 音色; unbinding with null", async () => {
    const { ali, v } = await setupScene();
    const img = (await call(packRes.POST, { params: { id: (await call(packs.POST, { body: {} })).body.pack.id }, body: { uploads: [await uploadFixture(makeImage(path.join(dir(), "i.png"), "64x64"), "i.png")] } })).body.resources[0];
    expect((await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { voiceBind: { 阿离: img.id } } })).status).toBe(400);
    expect((await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { voiceBind: { 阿离: ali.id } } })).body.video.voiceBind).toEqual({ 阿离: ali.id });
    expect((await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { voiceBind: { 阿离: null } } })).body.video.voiceBind).toEqual({});
  });

  it("保存并绑定「角色」: a designed 音色 is bound to the role of the video it was designed for", async () => {
    const { p, v } = await setupScene();
    const job = (await call(voiceDesign.POST, { body: { desc: "低沉紧张的中年男性", text: "站住！", lang: "中文普通话" } })).body.job;
    fake.finishMany(job.promptId, ["A", "B", "C"].map((k) => ({ node: `s${k}`, filename: `${job.id}_${k}_00001_.flac`, fixture: makeAudio(path.join(dir(), `${k}.flac`), 2) })));
    await settle(job.id);
    const saved = (await call(voiceDesignSave.POST, { params: { id: job.id }, body: { pick: "C", name: "追兵 · 低沉男声", packId: p.id, bind: { videoId: v.id, role: "追兵" } } })).body.resource;
    expect(repo.getVideo(v.id)!.voiceBind.追兵).toBe(saved.id);
  });
});

describe("API — 功能 · FaceSwap", () => {
  it("queues a FaceSwap into the Body's pack and returns 400 for an invalid pair", async () => {
    setConfig({ features: { tools: true } });
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const up = async (n: string) => (await call(packRes.POST, { params: { id: p.id }, body: { uploads: [await uploadFixture(makeImage(path.join(dir(), n), "640x360"), n)] } })).body.resources[0];
    const face = await up("face.png"), body = await up("body.png");
    const r = await call(faceswap.POST, { body: { faceId: face.id, bodyId: body.id, size: { mode: "preset", ratio: "src", mp: 2 } } });
    expect(r.status).toBe(200);
    expect(r.body.resource).toMatchObject({ packId: p.id, name: "FaceSwap_body.png", status: "generating" });
    expect(fake.queued).toHaveLength(1);
    const bad = await call(faceswap.POST, { body: { faceId: face.id, bodyId: face.id } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("不同");
  });
});

describe("API — video Motion / Refine", () => {
  it("PATCH stores Motion / Refine and rejects values the nodes cannot take", async () => {
    const v = (await call(videos.POST, { body: {} })).body.video;
    expect(v).toMatchObject({ motion: { ctx: 22, actx: 22 }, refine: { on: false } });
    const ok = await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } } });
    expect(ok.status).toBe(200);
    expect(ok.body.video).toMatchObject({ motion: { ctx: 39 }, refine: { on: true } });
    const bad = await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { motion: { ctx: 5, actx: 22 } } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("audio_context_length");
    expect((await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { refine: { on: true, scale: 3, steps: 4, denoise: 0.3 } } })).status).toBe(400);
    expect((await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: {} })).status).toBe(200);
    const sv = await call(videoId.PATCH, { method: "PATCH", params: { id: v.id }, body: { refine: { on: true, method: "seedvr2", scale: 1.5, steps: 4, denoise: 0.3, sv: { scale: 3, seed: 1, randSeed: false, sampler: "heun", scheduler: "karras", denoise: 0.8, color: "wavelet", split: false, overlap: 2, unet: "seedvr2/seedvr2_7b_int8_convrot.safetensors", vae: "seedvr2/seedvr2_ema_vae_fp16.safetensors" } } } });
    // Design v24: SeedVR2 left Refine for 后处理; a v23 client's method / sv are dropped.
    expect(sv.status).toBe(200);
    expect(sv.body.video.refine).toEqual({ on: true, scale: 1.5, steps: 4, denoise: 0.3 });
  });
});

describe("API — 人脸修复 flag", () => {
  it("segments start without face fix and PATCH can turn it on", async () => {
    const { segment: s } = (await call(videos.POST, { body: {} })).body;
    expect(s.faceFix).toBe(false);
    const r = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { faceFix: true } });
    expect(r.body.segment.faceFix).toBe(true);
    expect(s.motion).toBe(false);
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { motion: true } })).body.segment.motion).toBe(true);
  });
  it("清晰增强: segments start without it and PATCH can turn it on", async () => {
    const { segment: s } = (await call(videos.POST, { body: {} })).body;
    expect(s.sharpen).toBe(false);
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { sharpen: true } })).body.segment.sharpen).toBe(true);
  });
  it("switching mode turns Motion back off (the default); the same mode or an explicit value keeps it", async () => {
    const { segment: s } = (await call(videos.POST, { body: {} })).body;
    const patch = async (body: object) => (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body })).body.segment;
    expect(await patch({ motion: true })).toMatchObject({ motion: true });
    expect(await patch({ mode: "frames" })).toMatchObject({ mode: "frames", motion: false });
    expect(await patch({ motion: true })).toMatchObject({ mode: "frames", motion: true }); // turned on: connection leads
    expect(await patch({ mode: "frames" })).toMatchObject({ motion: true }); // same mode: nothing changes
    expect(await patch({ mode: "ref" })).toMatchObject({ mode: "ref", motion: false });
    expect(await patch({ mode: "frames", motion: true })).toMatchObject({ mode: "frames", motion: true }); // an explicit value wins
  });
});

describe("API — live preview", () => {
  it("serves the running job's latest preview and lists its step in /api/state", async () => {
    const { video: v, segment: s } = (await call(videos.POST, { body: {} })).body;
    const job = repo.createJob({ kind: "segment", targetId: s.id, promptId: "pp", status: "running", samplerNode: "sample", workflowName: "w", label: "l", whereLabel: v.name, remoteInputs: [], meta: {} });
    expect((await call(jobPreview.GET, { method: "GET", params: { id: job.id } })).status).toBe(404);
    handleMessage({ type: "execution_start", data: { prompt_id: "pp" } });
    handleMessage({ type: "kj_preview_override", data: { image: Buffer.from("webp-bytes").toString("base64"), mime: "image/webp", w: 256, h: 144, step: 3, total: 4 } });
    const res = await jobPreview.GET(new Request("http://x/api", { headers: { cookie: testCookie() } }), { params: Promise.resolve({ id: job.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("webp-bytes");
    const st = (await call(state.GET, { method: "GET" })).body;
    expect(st.jobs.find((j: { id: string }) => j.id === job.id).preview).toMatchObject({ mime: "image/webp", w: 256, h: 144, step: 3, total: 4 });
  });
});

describe("API — 历史片段 (design v11)", () => {
  it("lists takes in state, picks one for export, and deletes every take's files with the segment", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const mk = (n: number) => {
      const file = `files/segments/${s.id}_jb_${n}.mp4`, thumb = `thumbs/${s.id}_jb_${n}.jpg`;
      for (const f of [file, thumb]) { fs.mkdirSync(path.dirname(dataPath(f)), { recursive: true }); fs.writeFileSync(dataPath(f), "x"); }
      return repo.createTake({ segmentId: s.id, jobId: `jb_${n}`, file, thumb, prompt: `雨夜 ${n}`, mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: n, createdAt: n });
    };
    const t1 = mk(1), t2 = mk(2);
    repo.pickTake(s.id, t2.id);
    repo.updateSegment(s.id, { status: "done" });
    const st = (await call(state.GET, { method: "GET" })).body;
    expect(st.takes.map((t: { id: string }) => t.id)).toEqual([t1.id, t2.id]);
    const r = await call(segTake.POST, { params: { id: s.id }, body: { takeId: t1.id } });
    expect(r.body.segment).toMatchObject({ takeId: t1.id, outputFile: t1.file, thumb: t1.thumb });
    expect((await call(segTake.POST, { params: { id: s.id }, body: { takeId: "tk_nope" } })).status).toBe(404);
    await call(segment.DELETE, { method: "DELETE", params: { id: s.id } });
    for (const f of [t1.file, t1.thumb!, t2.file, t2.thumb!]) expect(fs.existsSync(dataPath(f))).toBe(false);
  });
});

describe("API — 全局主体 (design v15)", () => {
  const img = (packId: string, name: string, type: "image" | "audio" = "image") => repo.createResource({ packId, type, source: "upload", name, status: "ready", file: `files/uploads/${name}` });
  it("adds image resources as video subjects (named from the file), edits and deletes them, and lists them in state", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = img(p.id, "阿离_正面.png");
    const r = await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: a.id } });
    expect(r.body.subject).toMatchObject({ videoId: v.id, resId: a.id, name: "阿离", description: "", position: 1 });
    expect((await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: a.id } })).body.error).toBe("该图片已是主体");
    expect((await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: img(p.id, "x.wav", "audio").id } })).body.error).toBe("主体只能是图片");
    const id = r.body.subject.id;
    const e = await call(subjectId.PATCH, { method: "PATCH", params: { id }, body: { description: "黑色齐肩短发" } });
    expect(e.body.subject).toMatchObject({ name: "阿离", description: "黑色齐肩短发" });
    expect((await call(state.GET, { method: "GET" })).body.subjects.map((x: { id: string }) => x.id)).toEqual([id]);
    await call(subjectId.DELETE, { method: "DELETE", params: { id } });
    expect(repo.listSubjects()).toEqual([]);
  });
  it("a 引用 segment's references share MiniMax H3's 9 slots with all of the video's subjects (design v27, v28)", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    const j1 = (await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: img(p.id, "a.png").id } })).body.subject;
    await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: img(p.id, "b.png").id } });
    const refs = ["d", "e", "f", "g", "h", "i", "j"].map((n) => img(p.id, `${n}.png`).id);
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { refs } })).status).toBe(200);
    const bad = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { refs: [...refs, img(p.id, "k.png").id] } });
    expect(bad.body.error).toBe("MiniMax H3 最多 9 个引用（全局主体 + 片段素材）");
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { refs: [j1.resId] } })).body.error).toBe("同一图片不能既是全局主体又是片段素材");
    // a third subject would give this segment 10 inputs; a segment in another mode does not count
    repo.updateSegment(repo.createSegment({ videoId: v.id, mode: "frames", model: "fast", durationSec: 5 }).id, { refs: [...refs, img(p.id, "l.png").id] });
    const third = await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: img(p.id, "c.png").id } });
    expect(third.body.error).toBe("有引用片段将超过 9 个引用（MiniMax H3 上限），请先减少其片段素材");
    // …unless the new subject is one of its references: that reference becomes the subject
    expect((await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: refs[0] } })).status).toBe(200);
    expect(repo.getSegment(s.id)!.refs).toEqual(refs.slice(1));
  });
});

describe("API — 图片描述 (design v16)", () => {
  it("edits an image's description; a new subject copies it", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const r = repo.createResource({ packId: p.id, type: "image", source: "upload", name: "黑伞.png", status: "ready", file: "files/uploads/u.png" });
    const e = await call(resourceId.PATCH, { method: "PATCH", params: { id: r.id }, body: { description: "长柄黑色直伞，木质弯柄" } });
    expect(e.body.resource).toMatchObject({ id: r.id, description: "长柄黑色直伞，木质弯柄" });
    const j = (await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: r.id } })).body.subject;
    expect(j.description).toBe("长柄黑色直伞，木质弯柄");
    expect((await call(resourceId.PATCH, { method: "PATCH", params: { id: "rs_nope" }, body: { description: "x" } })).status).toBe(404);
  });
});

describe("API — 增删时自动重排 (design v19)", () => {
  it("renumbers the prompt's @N when subjects are added / removed or references added / removed", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const img = (n: string) => repo.createResource({ packId: p.id, type: "image", source: "upload", name: n, status: "ready", file: `files/uploads/${n}` });
    repo.createSubject({ videoId: v.id, resId: img("a.png").id, name: "a" });
    const street = img("street.png"), car = img("car.png");
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@1 站在 @2 旁" });
    const prompt = () => repo.getSegment(s.id)!.prompt;
    const patch = async (body: object) => (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body })).body.segment.prompt;
    const b = (await call(videoSubjects.POST, { params: { id: v.id }, body: { resId: img("b.png").id } })).body.subject;
    expect(prompt()).toBe("@1 站在 @3 旁");
    expect(await patch({ refs: [car.id, street.id] })).toBe("@1 站在 @4 旁");
    await call(subjectId.DELETE, { method: "DELETE", params: { id: b.id } });
    expect(prompt()).toBe("@1 站在 @3 旁");
    expect(await patch({ refs: [car.id], prompt: "我自己写的 @2" })).toBe("我自己写的 @2"); // an explicit prompt wins
  });
});

describe("API — 批量删除资源 (design v20)", () => {
  it("deletes the chosen resources with their files and takes them out of segments and subjects", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const mk = (n: string) => {
      const file = `files/uploads/${n}`;
      fs.mkdirSync(path.dirname(dataPath(file)), { recursive: true });
      fs.writeFileSync(dataPath(file), "x");
      return repo.createResource({ packId: p.id, type: "image", source: "upload", name: n, status: "ready", file });
    };
    const a = mk("a.png"), b = mk("b.png"), keep = mk("keep.png");
    repo.createSubject({ videoId: v.id, resId: a.id, name: "a" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [b.id, keep.id] });
    const r = await call(resourcesDelete.POST, { body: { ids: [a.id, b.id, "rs_gone"] } });
    expect(r.body).toEqual({ deleted: 2 });
    expect(repo.listPackResources(p.id).map((x) => x.id)).toEqual([keep.id]);
    expect(repo.getSegment(s.id)!.refs).toEqual([keep.id]);
    expect(repo.listSubjects()).toEqual([]);
    expect(fs.existsSync(dataPath("files/uploads/a.png"))).toBe(false);
    expect((await call(resourcesDelete.POST, { body: { ids: [] } })).status).toBe(400);
  });
});

describe("API — AI 改写 dialog (design v21)", () => {
  it("switches which prompt generation uses without resending the rewrite, and serves the copy instruction", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "雨夜城市航拍", rewrite: { text: "integrated_multimodal_description:\n[Shot 1] Rainy city.", model: "m", meta: "m", warnings: [], use: "orig" } });
    const r = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteUse: "rw" } });
    expect(r.body.segment.rewrite).toMatchObject({ use: "rw", text: "integrated_multimodal_description:\n[Shot 1] Rainy city." });
    const bare = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: bare.id }, body: { rewriteUse: "rw" } })).body.error).toBe("还没有改写结果");
    const g = await call(segRewrite.GET, { method: "GET", params: { id: s.id } });
    expect(g.body.instruction).toContain("integrated_multimodal_description, overall_soundscape, non_diegetic_music");
    expect(g.body.instruction).toContain('"prompt": "雨夜城市航拍"');
  });

  it("takes a pasted result from any LLM, and 采用 merges text and use onto the stored rewrite in either order", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const empty = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "  " } });
    expect(empty.body.segment.rewrite).toBeNull();
    const pasted = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "pasted" } });
    expect(pasted.body.segment.rewrite).toEqual({ text: "pasted", model: "手动", meta: "手动粘贴", warnings: [], use: "orig", inputs: '{"mode":"text"}' });
    repo.updateSegment(s.id, { rewrite: { text: "ai", model: "m", meta: "m · 3s", warnings: ["w"], use: "orig" } });
    const adopt = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "edited", rewriteUse: "rw" } });
    expect(adopt.body.segment.rewrite).toEqual({ text: "edited", model: "m", meta: "m · 3s", warnings: ["w"], use: "rw" });
    // The box's own blur-save landing after 采用 must not flip use back.
    const late = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "edited" } });
    expect(late.body.segment.rewrite.use).toBe("rw");
  });

  it("an edited rewrite stays written for its materials; 采用 or 仍用当前改写稿 takes it for the current ones", async () => {
    const p = repo.createPack();
    const a = repo.createResource({ packId: p.id, type: "image", source: "upload", name: "a.png", status: "ready", file: "files/uploads/a.png" });
    const b = repo.createResource({ packId: p.id, type: "image", source: "upload", name: "b.png", status: "ready", file: "files/uploads/b.png" });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 回头" });
    const was = (await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "<Picture 1> turns." } })).body.segment.rewrite.inputs;
    await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { refs: [b.id] } });
    const edited = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteText: "<Picture 1> turns back." } });
    expect(edited.body.segment.rewrite.inputs).toBe(was);
    const taken = await call(segment.PATCH, { method: "PATCH", params: { id: s.id }, body: { rewriteCurrent: true } });
    expect(taken.body.segment.rewrite.inputs).not.toBe(was);
    expect(taken.body.segment.rewrite.inputs).toContain(b.id);
    const bare = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    expect((await call(segment.PATCH, { method: "PATCH", params: { id: bare.id }, body: { rewriteCurrent: true } })).body.error).toBe("还没有改写结果");
  });
});

describe("API — 后处理 (design v24)", () => {
  it("queues SeedVR2 for the chosen finished segments and validates the parameters", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: rel, thumb: null, prompt: "雨夜", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, t.id);
    expect((await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], sv: { ...DEF_SV, scale: 5 } } })).status).toBe(400);
    const ok = await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], sv: DEF_SV } });
    expect(ok.status).toBe(200);
    expect(ok.body.jobs[0]).toMatchObject({ kind: "post", targetId: s.id, meta: { post: "SeedVR2 ×2", genDims: "2560×1440" } });
  });
  it("RTX instead of SeedVR2 when the body carries rtx (scale 1–4, deblur), never both", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: rel, thumb: null, prompt: "雨夜", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, t.id);
    expect((await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], sv: DEF_SV, rtx: { scale: 2, deblur: true } } })).status).toBe(400);
    expect((await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], rtx: { scale: 5, deblur: true } } })).status).toBe(400);
    const ok = await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], rtx: { scale: 2, deblur: true } } });
    expect(ok.status).toBe(200);
    expect(ok.body.jobs[0]).toMatchObject({ kind: "post", meta: { post: "RTX ×2", genDims: "2560×1440" } });
  });
  it("插帧: alone or after an upscale, but one of the two", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: rel, thumb: null, prompt: "雨夜", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, t.id);
    const none = await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id] } });
    expect(none).toMatchObject({ status: 400, body: { error: "请至少选择放大或插帧" } });
    const alone = await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], interp: true } });
    expect(alone.body.jobs[0]).toMatchObject({ kind: "post", meta: { post: "48fps", genDims: "1280×720", fps: 48 } });
    const both = await call(videoPost.POST, { params: { id: v.id }, body: { segmentIds: [s.id], rtx: { scale: 2, deblur: true }, interp: true } });
    expect(both.body.jobs[0]).toMatchObject({ meta: { post: "RTX ×2 · 48fps", genDims: "2560×1440", fps: 48 } });
  });
});


describe("API — 图片超分 (design v25)", () => {
  it("queues an upscale of an image into its pack and rejects bad parameters", async () => {
    const p = (await call(packs.POST, { body: {} })).body.pack;
    const img = (await call(packRes.POST, { params: { id: p.id }, body: { uploads: [await uploadFixture(makeImage(path.join(dir(), "u.png"), "640x360"), "u.png")] } })).body.resources[0];
    expect((await call(resUpscale.POST, { params: { id: img.id }, body: { model: "seedvr2/seedvr2_3b_int8_convrot.safetensors", scale: 5 } })).status).toBe(400);
    const ok = await call(resUpscale.POST, { params: { id: img.id }, body: { model: "seedvr2/seedvr2_3b_int8_convrot.safetensors", scale: 2 } });
    expect(ok.status).toBe(200);
    expect(ok.body.resource).toMatchObject({ packId: p.id, name: "u_sv2x.png", status: "generating", meta: { upscaleOf: img.id, size: "1280×720" } });
    expect(fake.queued).toHaveLength(1);
  });
});
