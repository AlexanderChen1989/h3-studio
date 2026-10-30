import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { setConfig, useDevConfig } from "@/test/config";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { makeAudio, makeImage, makeVideo } from "@/test/media-fixtures";
import { FREE_NODE, setComfyClientFactory } from "../comfy/client";
import { resetTrackerForTests } from "../comfy/tracker";
import { dataPath } from "../files";
import { patchSegment } from "../ops";
import * as repo from "../repo";
import { paramSig } from "../param-sig";
import { DEF_SV, SV_OPTS } from "../video-settings";

const SV_UNET0 = SV_OPTS.unet[0];
import { submitFaceSwap, submitImages, submitPost, submitSegment, submitUpscale, submitVoiceDesign } from "./submit";

useTempDataDir();
let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy(); setComfyClientFactory(() => fake.asClient()); resetTrackerForTests(); useDevConfig(); });

function image(packId: string, name = "a.png") {
  const rel = `files/uploads/${name}`;
  makeImage(dataPath(rel), "640x360");
  return repo.createResource({ packId, type: "image", source: "upload", name, status: "ready", file: rel, width: 640, height: 360 });
}

describe("submitSegment", () => {
  it("uploads job-unique inputs, maps @n tags and marks the segment running", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 撑伞" });
    const j1 = await submitSegment(s.id);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "running", jobId: j1.id });
    expect(j1).toMatchObject({ kind: "segment", status: "queued", label: "01 片段 1", whereLabel: "雨夜", meta: { genRatio: "16:9", genRes: "720P", genDims: "1280×720" } });
    const wf = fake.queued[0].workflow;
    expect(String(wf.condition.inputs.prompt)).toContain("<Picture 1> 撑伞");
    // 实际发送: the job keeps the prompt as written and the one ComfyUI got.
    expect(j1.meta).toMatchObject({ prompt: "@1 撑伞", sentPrompt: wf.condition.inputs.prompt });
    expect(wf.condition.inputs).toMatchObject({ width: 1280, height: 736 });
    expect(wf.outFit.inputs).toMatchObject({ width: 1280, height: 720, crop: "center" });

    const s2 = repo.createSegment({ videoId: v.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(s2.id, { firstRes: a.id, prompt: "推进" });
    const j2 = await submitSegment(s2.id);
    expect(j1.remoteInputs).toEqual([`h3v_${j1.id}_ref0.png`]);
    expect(j2.remoteInputs).toEqual([`h3v_${j2.id}_first.png`]);
    expect(j1.remoteInputs).not.toEqual(j2.remoteInputs);
  });

  it("uses the rewrite when selected and validates prerequisites", async () => {
    const v = repo.createVideo({ name: "v", ratio: "9:16", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 8 });
    await expect(submitSegment(s.id)).rejects.toThrow("提示词");
    repo.updateSegment(s.id, { prompt: "原始", rewrite: { text: "改写后的提示词", model: "m", meta: "", warnings: [], use: "rw" } });
    const job = await submitSegment(s.id);
    expect(fake.queued[0].workflow.condition.inputs).toMatchObject({ prompt: "改写后的提示词", width: 736, height: 1280, length: 192 });
    // 历史片段: the take records what it was generated with, even if the segment is edited before it finishes.
    expect(job.meta).toMatchObject({ prompt: "改写后的提示词", seed: repo.getSegment(s.id)!.seed, mode: "text", model: "standard", durationSec: 8 });
    const f = repo.createSegment({ videoId: v.id, mode: "frames", model: "standard", durationSec: 5 });
    await expect(submitSegment(f.id)).rejects.toThrow("首帧");
  });

  it("rolls back and cleans uploads when ComfyUI rejects the prompt", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "frames", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { firstRes: a.id, prompt: "x" });
    fake.queuePrompt = async () => { throw new Error("ComfyUI 拒绝任务：bad"); };
    await expect(submitSegment(s.id)).rejects.toThrow("拒绝");
    expect(repo.getSegment(s.id)!.status).toBe("draft");
    expect(fake.calls.some((c) => c.method === "cleanup")).toBe(true);
    expect(repo.listActiveJobs()).toHaveLength(0);
  });
});

describe("submitVoiceDesign (AI 设计音色)", () => {
  it("queues a free right behind the candidates: Drama 3 pins ~39 GB, so it never stays loaded after a design", async () => {
    const job = await submitVoiceDesign({ desc: "四十多岁的女性，慵懒沙哑", text: "这么晚了还往外跑。", lang: "中文普通话" });
    const kinds = fake.prompts.map((q) => (Object.values(q.workflow).some((n) => n.class_type === FREE_NODE) ? "free" : q.workflow.gA ? "design" : "?"));
    expect(kinds).toEqual(["design", "free"]);
    expect(job).toMatchObject({ kind: "voice_design", targetId: job.id, meta: { voiceDesc: "四十多岁的女性，慵懒沙哑", voiceText: "这么晚了还往外跑。", voiceLang: "中文普通话" } });
  });
});

describe("submitImages", () => {
  it("creates N generating resources with distinct seeds", async () => {
    const p = repo.createPack("城市夜景");
    const res = await submitImages({ packId: p.id, workflow: "t2i", refIds: [], prompt: "雨夜霓虹", count: 2, size: { mode: "preset", ratio: "16:9", mp: 1 }, seed: 100 });
    expect(res.map((r) => [r.status, r.source, r.name])).toEqual([["generating", "comfy", "生成_01.png"], ["generating", "comfy", "生成_02.png"]]);
    expect(fake.queued.map((q) => q.workflow.sample.inputs.seed)).toEqual([100, 101]);
    expect(fake.queued[0].workflow.latent.inputs).toMatchObject({ width: 1344, height: 736 });
  });

  it("edit follows @1's aspect and maps @n tokens", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    await submitImages({ packId: p.id, workflow: "edit", refIds: [a.id], prompt: "把 @1 改成雨夜", count: 1, size: { mode: "preset", ratio: "src", mp: 2 } });
    const wf = fake.queued[0].workflow;
    expect(wf.encode.inputs.prompt).toBe("把 <image1> 改成雨夜");
    expect(wf.latent.inputs).toMatchObject({ width: 640, height: 352 });
    await expect(submitImages({ packId: p.id, workflow: "edit", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "src", mp: 2 } })).rejects.toThrow("参考图");
  });
});

describe("submitSegment — 图片音色 (design 2026-10-25)", () => {
  const voice = (packId: string, name: string, desc: string) => {
    const rel = `files/uploads/${name}.wav`;
    makeAudio(dataPath(rel), 4);
    return repo.updateResource(repo.createResource({ packId, type: "voice", source: "upload", name, status: "ready", file: rel, durationSec: 4 }).id, { description: desc })!;
  };
  it("a picture's 音色 is an audio reference of its own, numbered in reference order; a 音色 can be one directly", async () => {
    const p = repo.createPack();
    const a = image(p.id, "阿离.png"), b = image(p.id, "老陈.png");
    const music = repo.createResource({ packId: p.id, type: "audio", source: "upload", name: "雨声.wav", status: "ready", file: "files/uploads/雨声.wav" });
    makeAudio(dataPath("files/uploads/雨声.wav"), 3);
    const ali = voice(p.id, "阿离 · 清冷女声", "清冷女声"), phone = voice(p.id, "电话 · 沙哑男声", "沙哑男声");
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [music.id, a.id, phone.id, b.id], refVoice: { [a.id]: ali.id }, prompt: "@2 听着 @1，电话里 @3 说话，@4 在旁边" });
    const job = await submitSegment(s.id);
    const wf = fake.queued.at(-1)!.workflow;
    const audio = (i: number) => String(wf[String((wf.condition.inputs[`ref_audios.ref_audio_${i}`] as unknown[])[0])].inputs.audio);
    expect([0, 1, 2].map(audio)).toEqual([`h3v_${job.id}_aud1.wav`, `h3v_${job.id}_aud2.wav`, `h3v_${job.id}_aud3.wav`]);
    expect(job.remoteInputs).toEqual(expect.arrayContaining([`h3v_${job.id}_ref1.png`, `h3v_${job.id}_ref3.png`]));
    expect(String(wf.condition.inputs.prompt)).toContain("<Picture 1> 听着 <Audio 1>，电话里 <Audio 3> 说话，<Picture 2> 在旁边");
  });
  it("a picture's 音色 past H3's 3 audio references is left out (H3 voices that person itself)", async () => {
    const p = repo.createPack();
    const pic = image(p.id);
    const audios = ["1", "2", "3"].map((n) => { makeAudio(dataPath(`files/uploads/${n}.wav`), 2); return repo.createResource({ packId: p.id, type: "audio", source: "upload", name: `${n}.wav`, status: "ready", file: `files/uploads/${n}.wav` }); });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [pic.id, ...audios.map((x) => x.id)], refVoice: { [pic.id]: voice(p.id, "v", "d").id }, prompt: "@1" });
    const job = await submitSegment(s.id);
    expect(job.remoteInputs.filter((n) => n.includes("_aud"))).toHaveLength(3);
  });
});

describe("submitSegment — a queue like ComfyUI's", () => {
  it("each 生成 queues another generation, also while the segment is generating, with what it says at that moment", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "frames", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { firstRes: a.id, prompt: "推进" });
    const j1 = await submitSegment(s.id);
    repo.updateSegment(s.id, { prompt: "拉远" });
    const j2 = await submitSegment(s.id);
    expect(fake.queued.map((q) => q.workflow.condition.inputs.prompt)).toEqual(["推进", "拉远"]);
    expect([j1.meta.prompt, j2.meta.prompt]).toEqual(["推进", "拉远"]);
    expect(j1.remoteInputs).not.toEqual(j2.remoteInputs);
    expect(repo.listActiveJobs().map((j) => j.id)).toEqual([j1.id, j2.id]);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "running", jobId: j2.id });
  });

  it("submits made at the same moment each queue their own job", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "frames", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { firstRes: a.id, prompt: "x" });
    await Promise.all([submitSegment(s.id), submitSegment(s.id)]);
    expect(fake.queued).toHaveLength(2);
    expect(repo.listActiveJobs()).toHaveLength(2);
  });
});

describe("submitSegment — 改写稿已过期", () => {
  function staleRewrite() {
    const p = repo.createPack();
    const a = image(p.id, "旧图.png"), b = image(p.id, "新图.png");
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 回头" });
    patchSegment(s.id, {}, { rewriteText: "<Subject 1> is the man in <Picture 1>, with a grey coat.", rewriteUse: "rw" });
    patchSegment(s.id, { refs: [b.id], prompt: "@1 回头" });
    return s;
  }
  it("refuses to use a rewrite written for other materials unless told which prompt to use", async () => {
    const s = staleRewrite();
    await expect(submitSegment(s.id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("改写稿已过期") });
    expect(fake.queued).toHaveLength(0);
    const job = await submitSegment(s.id, undefined, { prompt: "orig" });
    expect(job.meta.prompt).toBe("@1 回头");
    expect(String(fake.queued[0].workflow.condition.inputs.prompt)).toContain("<Picture 1> 回头");
  });
  it("uses the rewrite once it is taken for the current materials", async () => {
    const s = staleRewrite();
    patchSegment(s.id, {}, { rewriteCurrent: true });
    const job = await submitSegment(s.id);
    expect(job.meta.prompt).toBe("<Subject 1> is the man in <Picture 1>, with a grey coat.");
  });
  it("an edited 图片描述 makes the rewrite stale too (mobile round 3)", async () => {
    const p = repo.createPack();
    const a = image(p.id, "阿离.png");
    repo.updateResource(a.id, { description: "黑色短发" });
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 回头" });
    patchSegment(s.id, {}, { rewriteText: "<Subject 1> is the woman in <Picture 1>.", rewriteUse: "rw" });
    repo.updateResource(a.id, { description: "黑色长发" });
    await expect(submitSegment(s.id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("改写稿已过期") });
  });
});

describe("submitSegment — 全局主体 (design v15)", () => {
  it("puts all of the video's subjects first as Picture 1…k in list order, then the segment's references (design v27)", async () => {
    const p = repo.createPack();
    const a = image(p.id, "阿离.png"), b = image(p.id, "黑伞.png"), street = image(p.id, "街口.png");
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    repo.createSubject({ videoId: v.id, resId: a.id, name: "阿离" });
    repo.createSubject({ videoId: v.id, resId: b.id, name: "黑伞" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [street.id], prompt: "@2 撑着 @1 站在 @3 的车流旁" });
    const job = await submitSegment(s.id);
    expect(job.remoteInputs).toEqual([`h3v_${job.id}_subj0.png`, `h3v_${job.id}_subj1.png`, `h3v_${job.id}_ref0.png`]);
    const sent = fake.calls.filter((c) => c.method === "upload").map((c) => path.basename(String(c.args[0])));
    expect(sent).toEqual(["阿离.png", "黑伞.png", "街口.png"]);
    const wf = fake.queued[0].workflow;
    expect(wf.ri0.inputs.image).toBe(`h3v_${job.id}_subj0.png`);
    expect(wf.ri2.inputs.image).toBe(`h3v_${job.id}_ref0.png`);
    expect(String(wf.condition.inputs.prompt)).toContain("<Picture 2> 撑着 <Picture 1> 站在 <Picture 3> 的车流旁");
  });
  it("a 引用 segment can run on subjects alone", async () => {
    const p = repo.createPack();
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    repo.createSubject({ videoId: v.id, resId: image(p.id, "阿离.png").id, name: "阿离" });
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "阿离回头" });
    const job = await submitSegment(s.id);
    expect(job.remoteInputs).toEqual([`h3v_${job.id}_subj0.png`]);
  });
});

describe("submitImages — 自定义宽 × 高 (design v13)", () => {
  it("generates at the exact width × height, snapped to 32", async () => {
    const p = repo.createPack();
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "灯塔", count: 1, size: { sm: "wh", ratio: "16:9", mp: 1, cmp: 2, cw: 1024, ch: 1530 } });
    expect(r[0].meta.size).toBe("1024×1536");
    expect(fake.queued[0].workflow.latent.inputs).toMatchObject({ width: 1024, height: 1536 });
  });
});

describe("submitImages — model choice", () => {
  it("text-to-image can use Krea 2 Turbo; reference edit always uses Qwen", async () => {
    const p = repo.createPack();
    const k = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "雨夜", count: 1, size: { mode: "preset", ratio: "16:9", mp: 1 } });
    expect(k[0].meta.workflow).toBe("Krea 2 Turbo · 文生图 · Realism");
    expect(fake.queued[0].workflow.unet.inputs.unet_name).toMatch(/krea2_turbo/);
    expect(repo.listActiveJobs()[0].workflowName).toBe("Krea 2 Turbo · 文生图 · Realism");
    const a = image(p.id);
    const e = await submitImages({ packId: p.id, workflow: "edit", model: "krea", refIds: [a.id], prompt: "把 @1 改成雨夜", count: 1, size: { mode: "preset", ratio: "src", mp: 2 } });
    expect(e[0].meta.workflow).toBe("Qwen Image 2.1 · 引用编辑 · 12 步");
    expect(fake.queued[1].workflow.encode.class_type).toBe("TextEncodeQwenImage21");
  });
  it("text-to-image can use MOSS Image SFT (its config row), unless its switch is off; reference edit stays Qwen", async () => {
    const p = repo.createPack();
    const m = await submitImages({ packId: p.id, workflow: "t2i", model: "moss", refIds: [], prompt: "雨夜", count: 1, size: { mode: "preset", ratio: "2:3", mp: 2 } });
    expect(m[0].meta.workflow).toBe("MOSS Image · 文生图 · SFT 50 步");
    const wf = fake.queued[0].workflow;
    expect(wf.unet.inputs.unet_name).toBe("moss/moss_image_sft_int8_convrot.safetensors");
    expect(wf.sample.inputs).toMatchObject({ steps: 50, cfg: 3 });
    expect(wf.latent).toMatchObject({ class_type: "EmptyFlux2LatentImage", inputs: { width: 1152, height: 1728 } });
    setConfig({ workflows: { img_t2i_moss: "moss-sft-dmd2" } });
    await submitImages({ packId: p.id, workflow: "t2i", model: "moss", refIds: [], prompt: "雨夜", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(fake.queued[1].workflow.sample.inputs).toMatchObject({ steps: 8, cfg: 1 });
    setConfig({ features: { moss: false } });
    const q = await submitImages({ packId: p.id, workflow: "t2i", model: "moss", refIds: [], prompt: "雨夜", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(q[0].meta.workflow).toMatch(/^Qwen Image 2\.1 · 文生图/);
  });
  it("Krea 2 Turbo Free: moodyKrea2Mix v8 + better_p_poses LoRA 0.6, 10-step euler", async () => {
    setConfig({ workflows: { img_t2i_krea: "krea-free" } });
    const p = repo.createPack();
    const k = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "雨夜", count: 1, size: { mode: "preset", ratio: "16:9", mp: 1 } });
    expect(k[0].meta.workflow).toBe("Krea 2 Turbo · 文生图 · Free");
    const wf = fake.queued[0].workflow;
    expect(wf.unet.inputs.unet_name).toBe("krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors");
    expect(wf.lora.inputs).toMatchObject({ lora_name: "krea2/krea2_better_p_poses_v4.2.1.safetensors", strength_model: 0.6 });
    expect(wf.sample.inputs).toMatchObject({ steps: 10, sampler_name: "euler", scheduler: "simple", cfg: 1 });
  });
});

describe("submit — ComfyUI memory", () => {
  it("frees ComfyUI's memory before a job that loads other models than the last one (文生 FL2VA → 引用 REF2VA)", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 挥手", motion: false });
    await submitSegment(t.id);
    await submitSegment(r.id);
    expect(queueOrder()).toEqual(["fl2va", "free", "ref2va"]);
  });

  it("keeps each free right in front of its job when submissions overlap", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const seg = (mode: "text" | "ref") => {
      const s = repo.createSegment({ videoId: v.id, mode, model: "standard", durationSec: 5 });
      return repo.updateSegment(s.id, mode === "ref" ? { refs: [a.id], prompt: "@1 挥手", motion: false } : { prompt: "雨夜街口", motion: false })!;
    };
    const slow = fake.queuePrompt.bind(fake);
    fake.queuePrompt = async (wf, id) => { await new Promise((r) => setTimeout(r, 5)); return slow(wf, id); };
    await submitSegment(seg("text").id);
    // A 文生 arrives while the free in front of a 引用 is still being queued: it must not slip in between the two.
    const r = submitSegment(seg("ref").id);
    await new Promise((res) => setTimeout(res, 2));
    await Promise.all([r, submitSegment(seg("text").id)]);
    expect(queueOrder()).toEqual(["fl2va", "free", "ref2va", "free", "fl2va"]);
  });
});

/** The queued prompts in order: "free" for a memory free, otherwise the H3 base model a job loads (fl2va / ref2va). */
const queueOrder = () => fake.prompts.map((q) => (Object.values(q.workflow).some((n) => n.class_type === FREE_NODE) ? "free" : /ref2va/.test(String(q.workflow.unet.inputs.unet_name)) ? "ref2va" : "fl2va"));

describe("submit — config recipes", () => {
  it("Qwen steps and H3 weights follow the config; job names carry the recipe", async () => {
    const p = repo.createPack();
    await submitImages({ packId: p.id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(fake.queued[0].workflow.sample.inputs.steps).toBe(12);
    setConfig({ workflows: { img_t2i_qwen: "qwen-25" } });
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(fake.queued[1].workflow.sample.inputs.steps).toBe(25);
    expect(r[0].meta.workflow).toBe("Qwen Image 2.1 · 文生图 · 25 步");
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    const j = await submitSegment(s.id);
    expect(fake.queued[2].workflow.unet.inputs.unet_name).toMatch(/w6a8/);
    expect(j.workflowName).toBe("H3 · 文生视频 · 标准 · W6A8");
  });
  it("Krea falls back to Qwen when the module is hidden in the config", async () => {
    const p = repo.createPack();
    setConfig({ features: { krea: false } });
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(r[0].meta.workflow).toMatch(/^Qwen Image 2.1/);
  });
});

describe("submit — each person's config", () => {
  it("a job is built with the workflows of the person who submits it", async () => {
    const { withAuth } = await import("../auth/context");
    const a = repo.createUser({ name: "a", email: "a@x.cn", role: "user", status: "active" });
    const b = repo.createUser({ name: "b", email: "b@x.cn", role: "user", status: "active" });
    for (const [u, img_t2i_qwen] of [[a, "qwen-12"], [b, "qwen-25"]] as const) repo.saveConfig(u.id, { ...repo.userConfig(u.id), workflows: { ...repo.userConfig(u.id).workflows, img_t2i_qwen } });
    const size = { mode: "preset" as const, ratio: "1:1" as const, mp: 1 };
    const gen = (u: typeof a) => withAuth({ user: u, token: "t" }, () => submitImages({ packId: repo.createPack().id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size }));
    const ja = await gen(a);
    const jb = await gen(b);
    expect([ja[0].meta.workflow, jb[0].meta.workflow]).toEqual(["Qwen Image 2.1 · 文生图 · 12 步", "Qwen Image 2.1 · 文生图 · 25 步"]);
    expect(fake.queued.map((q) => q.workflow.sample.inputs.steps)).toEqual([12, 25]);
  });
});

describe("submit — each person's ComfyUI", () => {
  it("a job goes to the ComfyUI of the person who submits it, and remembers which one", async () => {
    const { withAuth } = await import("../auth/context");
    const servers = { "http://100.64.0.16:8188": new FakeComfy("http://100.64.0.16:8188"), "http://100.64.0.16:8288": new FakeComfy("http://100.64.0.16:8288") };
    setComfyClientFactory((url) => servers[url as keyof typeof servers].asClient());
    const a = repo.createUser({ name: "a", email: "a@x.cn", role: "user", status: "active" });
    const b = repo.createUser({ name: "b", email: "b@x.cn", role: "user", status: "active" });
    repo.saveConfig(a.id, { ...repo.userConfig(a.id), comfyUrl: "http://100.64.0.16:8188" });
    repo.saveConfig(b.id, { ...repo.userConfig(b.id), comfyUrl: "http://100.64.0.16:8288/" }); // a trailing slash is the same server
    const size = { mode: "preset" as const, ratio: "1:1" as const, mp: 1 };
    const gen = (u: typeof a) => withAuth({ user: u, token: "t" }, () => submitImages({ packId: repo.createPack().id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size }));
    const [ra] = await gen(a);
    const [rb] = await gen(b);
    expect([servers["http://100.64.0.16:8188"].queued.length, servers["http://100.64.0.16:8288"].queued.length]).toEqual([1, 1]);
    expect(repo.getJob(ra.jobId!)!.comfyUrl).toBe("http://100.64.0.16:8188");
    expect(repo.getJob(rb.jobId!)!.comfyUrl).toBe("http://100.64.0.16:8288");
  });
});

describe("submit — monthly quota (design v29)", () => {
  it("refuses a segment or images that would go over the month's quota, counting queued jobs; nothing is queued", async () => {
    const { withAuth } = await import("../auth/context");
    const u = repo.createUser({ name: "su", email: "su@x.cn", role: "user", status: "active", quotaVideoSec: 12, quotaImages: 3 });
    const as = <T>(fn: () => T): T => withAuth({ user: u, token: "t" }, fn);
    const v = as(() => repo.createVideo({ name: "v", ratio: "16:9", res: "720P" }));
    const a = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 8 });
    const b = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    for (const x of [a, b]) repo.updateSegment(x.id, { prompt: "雨夜" });
    await as(() => submitSegment(a.id));
    await expect(as(() => submitSegment(b.id))).rejects.toThrow("本月视频额度剩余 4 秒（排队中的任务已预留 8 秒），本片段需要 5 秒");
    const p = as(() => repo.createPack());
    const images = (count: 1 | 2 | 4) => as(() => submitImages({ packId: p.id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count, size: { mode: "preset", ratio: "1:1", mp: 1 } }));
    await expect(images(4)).rejects.toThrow("本月图片额度剩余 3 张，本次需要 4 张");
    expect(fake.queued).toHaveLength(1);
    expect(repo.listResources()).toHaveLength(0);
    expect(await images(2)).toHaveLength(2);
  });
});

describe("submit — monthly quota under parallel submissions", () => {
  it("two generates at once cannot both spend the same remaining seconds", async () => {
    const { withAuth } = await import("../auth/context");
    const u = repo.createUser({ name: "su", email: "su@x.cn", role: "user", status: "active", quotaVideoSec: 10, quotaImages: 0 });
    const as = <T>(fn: () => T): T => withAuth({ user: u, token: "t" }, fn);
    const v = as(() => repo.createVideo({ name: "v", ratio: "16:9", res: "720P" }));
    const segs = [0, 1, 2].map(() => repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 8 }));
    for (const x of segs) repo.updateSegment(x.id, { prompt: "雨夜" });
    const results = await Promise.allSettled(segs.map((x) => as(() => submitSegment(x.id))));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected", "rejected"]);
    expect(fake.queued).toHaveLength(1);
    // Once the job is queued it counts as such; nothing stays held.
    await expect(as(() => submitSegment(segs[1].id))).rejects.toThrow("本月视频额度剩余 2 秒（排队中的任务已预留 8 秒），本片段需要 8 秒");
  });
});

describe("submit — hidden rewrite module", () => {
  it("uses the original prompt when AI 改写 is hidden in the config", async () => {
    setConfig({ features: { rewrite: false } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "原始", rewrite: { text: "改写", model: "m", meta: "", warnings: [], use: "rw" } });
    await submitSegment(s.id);
    expect(fake.queued[0].workflow.condition.inputs.prompt).toBe("原始");
  });
});

describe("submitImages — Krea 2 Turbo Free recipe", () => {
  it("is a recipe of 文生图 · Krea 2 Turbo and swaps base model + LoRA", async () => {
    const p = repo.createPack();
    setConfig({ workflows: { img_t2i_krea: "krea-free" } });
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(r[0].meta.workflow).toBe("Krea 2 Turbo · 文生图 · Free");
    expect(fake.queued[0].workflow.unet.inputs.unet_name).toBe("krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors");
    expect(fake.queued[0].workflow.lora.inputs.lora_name).toBe("krea2/krea2_better_p_poses_v4.2.1.safetensors");
    expect(fake.queued[0].workflow.lora.inputs.strength_model).toBe(0.6);
    expect(fake.queued[0].workflow.clip.inputs.clip_name).toBe("krea2/qwen3-vl-4b-heretic_mxfp8.safetensors");
  });
  it("no longer accepts a separate krea_free model", async () => {
    const p = repo.createPack();
    await expect(submitImages({ packId: p.id, workflow: "t2i", model: "krea_free" as never, refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } })).rejects.toThrow();
  });
});

describe("submitFaceSwap", () => {
  const src = { mode: "preset" as const, ratio: "src", mp: 2 };
  it("queues headswap with Body as <image1>, saving FaceSwap_<body>.png into the Body's pack", async () => {
    const pa = repo.createPack(), pb = repo.createPack();
    const face = image(pa.id, "face.png"), body = image(pb.id, "street.png");
    const r = await submitFaceSwap({ faceId: face.id, bodyId: body.id, size: src, seed: 11 });
    expect(r).toMatchObject({ packId: pb.id, type: "image", source: "comfy", name: "FaceSwap_street.png", status: "generating" });
    expect(r.meta).toMatchObject({ workflow: "FaceSwap · HeadSwap BF16", prompt: "Face：face.png → Body：street.png", seed: 11, size: "640×352", refIds: [face.id, body.id] });
    const job = repo.listActiveJobs()[0];
    expect(job).toMatchObject({ kind: "image", targetId: r.id, workflowName: "FaceSwap · HeadSwap BF16", label: "FaceSwap_street.png", whereLabel: pb.name });
    expect(job.remoteInputs).toEqual([`h3v_${job.id}_body.png`, `h3v_${job.id}_face.png`]);
    const wf = fake.queued[0].workflow;
    expect(wf.body.inputs.image).toBe(`h3v_${job.id}_body.png`);
    expect(wf.face.inputs.image).toBe(`h3v_${job.id}_face.png`);
    expect(wf.latent.inputs).toMatchObject({ width: 640, height: 352 });
    expect(wf.sample.inputs).toMatchObject({ seed: 11, sampler_name: "deis_2m", steps: 8 });
  });
  it("can save into another chosen pack (default stays the Body's pack)", async () => {
    const pa = repo.createPack(), pb = repo.createPack(), out = repo.createPack();
    const face = image(pa.id, "f.png"), body = image(pb.id, "b.png");
    const r = await submitFaceSwap({ faceId: face.id, bodyId: body.id, size: src, packId: out.id });
    expect(r.packId).toBe(out.id);
    expect(repo.listActiveJobs()[0].whereLabel).toBe(out.name);
    await expect(submitFaceSwap({ faceId: face.id, bodyId: body.id, size: src, packId: "pk_gone" })).rejects.toThrow("资源包不存在");
    expect(fake.queued).toHaveLength(1);
  });
  it("uses the chosen size and the config's recipe", async () => {
    const p = repo.createPack();
    const face = image(p.id, "f.png"), body = image(p.id, "b.png");
    setConfig({ workflows: { faceswap: "headswap-int8" } });
    const r = await submitFaceSwap({ faceId: face.id, bodyId: body.id, size: { mode: "preset", ratio: "3:4", mp: 1 } });
    expect(r.meta).toMatchObject({ workflow: "FaceSwap · HeadSwap INT8", size: "864×1152" });
    expect(fake.queued[0].workflow.model.inputs.unet_name).toBe("qwenimg21/qwen_image_2.1_int8_convrot.safetensors");
  });
  it("rejects a missing, identical or non-image pair, and is off when 功能分页 is hidden", async () => {
    const p = repo.createPack();
    const a = image(p.id, "a.png");
    const au = repo.createResource({ packId: p.id, type: "audio", source: "upload", name: "x.wav", status: "ready", file: "files/uploads/x.wav" });
    await expect(submitFaceSwap({ faceId: a.id, bodyId: a.id, size: src })).rejects.toThrow("不同");
    await expect(submitFaceSwap({ faceId: au.id, bodyId: a.id, size: src })).rejects.toThrow("图片");
    await expect(submitFaceSwap({ faceId: "nope", bodyId: a.id, size: src })).rejects.toThrow("Face");
    const b = image(p.id, "b.png");
    setConfig({ features: { tools: false } });
    await expect(submitFaceSwap({ faceId: a.id, bodyId: b.id, size: src })).rejects.toThrow("功能");
    expect(fake.queued).toHaveLength(0);
    expect(repo.listResources().filter((r) => r.name.startsWith("FaceSwap_"))).toHaveLength(0);
  });
});

describe("submitSegment — H3 Fast base model", () => {
  it("by default Fast 引用 runs FastH3-Omni: shift 12 / 3 → comfy kitchen attention → VSA from the first step, 8 steps euler", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 撑伞", motion: false });
    const j = await submitSegment(r.id);
    const wf = fake.queued[0].workflow;
    expect(j.workflowName).toBe("H3 · 参考生视频 · Fast · Omni");
    expect(wf.model.inputs.unet_name).toBe("minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors");
    expect(wf.sparse.inputs).toMatchObject({ selection: "vsa", "selection.keep_percent": 10, start_percent: 0 });
    expect(wf.attention.inputs.attention).toBe("comfy kitchen attention");
    expect(wf.shift.inputs).toMatchObject({ shift_video: 12, shift_audio: 3 });
    expect(wf.sigmas.inputs).toMatchObject({ steps: 8, scheduler: "simple" });
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
  });
  it("Omni 引用 prompts carry the reference tags, as the REF2VA base model's do", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 撑伞", motion: false });
    const j = await submitSegment(r.id);
    expect(fake.queued[0].workflow.condition.class_type).toBe("MiniMaxH3ReferenceToVideo");
    expect(String(j.meta.sentPrompt)).toMatch(/^使用 <Picture 1> 作为引用素材/);
  });
  it("文生 / 首尾帧 default to FastH3 V2, loaded as Comfy-Org's t2v / i2v templates; the face pass refines in its 8 steps", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const f = repo.createSegment({ videoId: v.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(f.id, { firstRes: a.id, prompt: "推近", motion: false, faceFix: true });
    expect((await submitSegment(f.id)).workflowName).toBe("H3 · 首尾帧生视频 · Fast · FastH3 V2");
    const wf = fake.queued[0].workflow;
    expect(wf.model.inputs.unet_name).toBe("minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors");
    expect(wf.shift.inputs).toMatchObject({ model: ["model", 0], shift_video: 10, shift_audio: 3 });
    expect(wf.sparse.inputs).toMatchObject({ model: ["attention", 0], selection: "vsa", "selection.keep_percent": 10, start_percent: 0.2 });
    expect(wf.sampler.inputs.sampler_name).toBe("res_multistep");
    expect(wf.sigmas.inputs.steps).toBe(8);
    expect(wf.faceFix.inputs.steps).toBe(8);
  });
  it("Fast segments use the Fast base-model rows (文生 / 首尾帧, and 引用's own); 标准 ignores them", async () => {
    setConfig({ workflows: { vid_fast: "fast-erosmax6", vid_fast_ref: "fast-erosmax6" } });
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口" });
    const jt = await submitSegment(t.id);
    expect(jt.workflowName).toBe("H3 · 文生视频 · Fast · ErosMax β6");
    expect(fake.queued[0].workflow.model.inputs.unet_name).toBe("minimaxh3/h3ErosMax_beta6.safetensors");
    expect(fake.queued[0].workflow.attention.inputs.attention).toBe("comfy kitchen attention");
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 撑伞", motion: false });
    await submitSegment(r.id);
    expect(fake.queued[1].workflow.model.inputs.unet_name).toBe("minimaxh3/h3ErosMax_beta6.safetensors");
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x", motion: false });
    const js = await submitSegment(s.id);
    expect(js.workflowName).toBe("H3 · 文生视频 · 标准 · W6A8");
    expect(fake.queued[2].workflow.attention).toBeUndefined();
    setConfig({ workflows: { vid_fast: "turbo-v11-kitchen" } });
    const f = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(f.id, { prompt: "x", motion: false });
    expect((await submitSegment(f.id)).workflowName).toBe("H3 · 文生视频 · Fast · Turbo 8 步");
    expect(fake.queued[3].workflow.lora.inputs.lora_name).toMatch(/fl2v_turbo_8step_v1\.1/);
  });
});

describe("submitSegment — Motion / Refine", () => {
  function doneTake(videoId: string, name: string) {
    const s = repo.createSegment({ videoId, mode: "text", model: "standard", durationSec: 5 });
    const rel = `files/segments/${s.id}_take.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    return repo.updateSegment(s.id, { status: "done", outputFile: rel, prompt: name })!;
  }
  it("Motion turned on: the next segment pins the previous take; the first one has nothing to continue", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = doneTake(v.id, "开场");
    repo.updateSegment(a.id, { status: "draft", motion: true });
    const ja = await submitSegment(a.id);
    expect(fake.queued[0].workflow.motion).toBeUndefined();
    expect(ja.meta).toMatchObject({ genSig: "m0|r0", paramSig: paramSig(repo.getSegment(a.id)!, "开场") });
    const b0 = doneTake(v.id, "x");
    repo.updateSegment(a.id, { status: "done", jobId: null });
    repo.updateSegment(b0.id, { status: "draft", outputFile: null, motion: true });
    const jb = await submitSegment(b0.id);
    expect(jb.remoteInputs).toEqual([`h3v_${jb.id}_prev.mp4`]);
    expect(jb.meta).toMatchObject({ genSig: "m22/22|r0", motionFrom: a.id });
    expect(fake.queued[1].workflow.prev.inputs.file).toBe(`h3v_${jb.id}_prev.mp4`);
    expect(fake.queued[1].workflow.motion.inputs).toMatchObject({ context_length: 22, audio_context_length: 22 });
  });
  it("skips the context while the previous segment has no finished take, and when the segment turns Motion off", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    const b = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(b.id, { prompt: "x" });
    const j = await submitSegment(b.id);
    expect(fake.queued[0].workflow.motion).toBeUndefined();
    expect(j.meta.motionFrom).toBeUndefined();
    const w = repo.createVideo({ name: "w", ratio: "16:9", res: "720P" });
    doneTake(w.id, "a");
    const c = repo.createSegment({ videoId: w.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(c.id, { prompt: "x", motion: false });
    const jc = await submitSegment(c.id);
    expect(fake.queued[1].workflow.motion).toBeUndefined();
    expect(jc.meta.genSig).toBe("m0|r0");
  });
  it("refuses to continue a previous segment that is still generating (its take is not there yet); Motion off goes ahead", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = doneTake(v.id, "开场");
    const b = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(b.id, { prompt: "x", motion: true });
    await submitSegment(a.id); // 重新生成 the first: running again, its old take still there
    await expect(submitSegment(b.id)).rejects.toThrow("前一片段还在生成");
    expect(fake.queued).toHaveLength(1);
    repo.updateSegment(b.id, { motion: false });
    await expect(submitSegment(b.id)).resolves.toMatchObject({ kind: "segment" });
  });
  it("continues the 24 fps take an interpolated (48 fps) take was made from: H3 runs at 24 fps", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const a = doneTake(v.id, "开场");
    const base = repo.createTake({ segmentId: a.id, jobId: null, file: a.outputFile!, thumb: null, prompt: "开场", mode: "text", model: "turbo", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    const rel48 = `files/segments/${a.id}_48.mp4`;
    makeVideo(dataPath(rel48), { size: "1280x720" });
    const t48 = repo.createTake({ segmentId: a.id, jobId: null, file: rel48, thumb: null, prompt: "开场", mode: "text", model: "turbo", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 2, post: "48fps", sourceTakeId: base.id, fps: 48 });
    repo.pickTake(a.id, t48.id);
    const b = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(b.id, { prompt: "x", motion: true });
    await submitSegment(b.id);
    const upload = fake.calls.find((c) => c.method === "upload" && String(c.args[1]).endsWith("_prev.mp4"))!;
    expect(upload.args[0]).toBe(dataPath(a.outputFile!));
  });
  it("首尾帧 with Motion on: the previous take leads instead of the first frame, which is neither uploaded nor required", async () => {
    const p = repo.createPack();
    const first = image(p.id, "first.png"), last = image(p.id, "last.png");
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    doneTake(v.id, "a");
    const b = repo.createSegment({ videoId: v.id, mode: "frames", model: "standard", durationSec: 5 });
    repo.updateSegment(b.id, { motion: true, firstRes: first.id, lastRes: last.id, prompt: "x" });
    const jb = await submitSegment(b.id);
    expect(jb.remoteInputs).toEqual([`h3v_${jb.id}_prev.mp4`, `h3v_${jb.id}_last.png`]);
    expect(fake.queued[0].workflow.first).toBeUndefined();
    expect(fake.queued[0].workflow.motion.inputs.context_length).toBe(22);
    repo.updateSegment(b.id, { status: "draft", jobId: null, firstRes: null });
    await expect(submitSegment(b.id)).resolves.toMatchObject({ kind: "segment" });
    // Nothing to continue yet: the first frame is required again.
    const w = repo.createVideo({ name: "w", ratio: "16:9", res: "720P" });
    repo.createSegment({ videoId: w.id, mode: "text", model: "standard", durationSec: 5 });
    const c = repo.createSegment({ videoId: w.id, mode: "frames", model: "standard", durationSec: 5 });
    repo.updateSegment(c.id, { motion: true, prompt: "x" });
    await expect(submitSegment(c.id)).rejects.toThrow("首尾帧模式需要首帧图片");
  });
  it("Refine: upscales to the planned canvas and delivers output size × scale", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    repo.updateVideo(v.id, { refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    const j = await submitSegment(s.id);
    const wf = fake.queued[0].workflow;
    expect(wf.refineCond.inputs).toMatchObject({ width: 1920, height: 1088 });
    expect(wf.upParams.inputs).toMatchObject({ width: 1920, height: 1088 });
    expect(wf.refineSigmas.inputs).toMatchObject({ steps: 4, denoise: 0.3 });
    expect(wf.outFit.inputs).toMatchObject({ width: 1920, height: 1080 });
    expect(j).toMatchObject({ samplerNode: "sample,refineSample", meta: { genDims: "1920×1080", genSig: "m0|r1.5/4/0.3" } });
  });
});

describe("submitSegment — live preview / 人脸修复", () => {
  it("always attaches the live preview; face refine only when the segment asks for it", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    const j1 = await submitSegment(s.id);
    expect(fake.queued[0].workflow.preview.class_type).toBe("ModelPreviewOverrideKJ");
    expect(fake.queued[0].workflow.faceFix).toBeUndefined();
    expect(j1.samplerNode).toBe("sample");
    repo.updateSegment(s.id, { status: "done", faceFix: true });
    const j2 = await submitSegment(s.id);
    expect(fake.queued[1].workflow.faceFix.class_type).toBe("H3VFaceRefine");
    expect(j2.samplerNode).toBe("sample,faceFix");
  });
  it("清晰增强 (RTX Deblur) only when the segment asks for it", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x", motion: false });
    await submitSegment(s.id);
    expect(fake.queued[0].workflow.sharpen).toBeUndefined();
    repo.updateSegment(s.id, { status: "done", sharpen: true });
    await submitSegment(s.id);
    expect(fake.queued[1].workflow.sharpen.class_type).toBe("DenoRTXVFXEasyUpscale");
  });
});

describe("submitPost — 后处理 · SeedVR2 (design v24)", () => {
  function doneSeg(videoId: string, name: string) {
    const s = repo.createSegment({ videoId, mode: "text", model: "fast", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: rel, thumb: null, prompt: "雨夜", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    repo.updateSegment(s.id, { name, status: "done" });
    repo.pickTake(s.id, t.id);
    return { s: repo.getSegment(s.id)!, t };
  }
  it("queues one job per segment from its picked take, at take × multiplier on the 8-pixel grid", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const a = doneSeg(v.id, "城市"), b = doneSeg(v.id, "街口");
    const jobs = await submitPost(v.id, [a.s.id, b.s.id], { ...DEF_SV, scale: 1.5, seed: 42 });
    expect(jobs).toHaveLength(2);
    const wf = fake.queued[0].workflow;
    expect(wf.src.inputs.file).toBe(`h3v_${jobs[0].id}_src.mp4`);
    expect(wf.svResize.inputs["resize_type.multiplier"]).toBe(1.5);
    expect(wf.svSample.inputs.seed).toBe(42);
    expect(wf.fit.inputs).toMatchObject({ width: 1920, height: 1080 });
    expect(jobs[0]).toMatchObject({
      kind: "post", targetId: a.s.id, samplerNode: "svSample", label: "01 城市 · SeedVR2 ×1.5", whereLabel: "雨夜", workflowName: "后处理 · SeedVR2 ×1.5",
      meta: { sourceTakeId: a.t.id, post: "SeedVR2 ×1.5", genDims: "1920×1080" },
    });
    expect(jobs[1].label).toBe("02 街口 · SeedVR2 ×1.5");
    expect(repo.getSegment(a.s.id)).toMatchObject({ status: "done", jobId: null }); // stays exportable while it runs
  });
  it("RTX (fast): Deblur Ultra, then High Bitrate straight to the take × multiplier; tagged RTX ×k like a SeedVR2 take", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const a = doneSeg(v.id, "城市");
    const [job] = await submitPost(v.id, [a.s.id], { method: "rtx", scale: 1.5, deblur: true });
    const wf = fake.queued[0].workflow;
    expect(wf.src.inputs.file).toBe(`h3v_${job.id}_src.mp4`);
    expect(wf.rtx).toMatchObject({
      class_type: "DenoRTXVFXVideoFinisher",
      inputs: { images: ["parts", 0], first_pass: "Deblur", first_quality: "Ultra", upscale_pass: "High Bitrate", upscale_quality: "High", resize_type: "Manual", width: 1920, height: 1080 },
    });
    expect(wf.video.inputs).toMatchObject({ images: ["rtx", 0], audio: ["parts", 1], fps: ["parts", 2], bit_depth: ["parts", 3] });
    expect(wf.svUnet).toBeUndefined();
    expect(job).toMatchObject({ kind: "post", workflowName: "后处理 · RTX ×1.5", label: "01 城市 · RTX ×1.5", meta: { sourceTakeId: a.t.id, post: "RTX ×1.5", genDims: "1920×1080" } });
    const b = doneSeg(v.id, "街口");
    await submitPost(v.id, [b.s.id], { method: "rtx", scale: 2, deblur: false });
    expect(fake.queued[1].workflow.rtx.inputs).toMatchObject({ first_pass: "Off", width: 2560, height: 1440 });
  });
  it("draws a fresh seed when 每次随机, queues more of them for one segment, and refuses segments without a take", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const a = doneSeg(v.id, "城市");
    await submitPost(v.id, [a.s.id], { ...DEF_SV, randSeed: true, seed: 42 });
    expect(fake.queued[0].workflow.svSample.inputs.seed).not.toBe(42);
    await submitPost(v.id, [a.s.id], { method: "rtx", scale: 1.5, deblur: true });
    expect(repo.listActiveJobs().filter((j) => j.kind === "post" && j.targetId === a.s.id)).toHaveLength(2);
    // Generating again: its picked take can still be upscaled meanwhile.
    repo.updateSegment(a.s.id, { status: "running" });
    await expect(submitPost(v.id, [a.s.id], DEF_SV)).resolves.toHaveLength(1);
    expect(fake.queued.at(-1)!.workflow.src.inputs.file).toContain("_src");
    const d = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    await expect(submitPost(v.id, [d.id], DEF_SV)).rejects.toThrow("尚未完成");
    await expect(submitPost(v.id, [], DEF_SV)).rejects.toThrow("请选择");
  });
});


describe("submitPost — 插帧", () => {
  function doneSeg(videoId: string, fps?: number) {
    const s = repo.createSegment({ videoId, mode: "text", model: "fast", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { size: "1280x720" });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: rel, thumb: null, prompt: "雨夜", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1, ...(fps ? { fps } : {}) });
    repo.updateSegment(s.id, { name: "城市", status: "done" });
    repo.pickTake(s.id, t.id);
    return repo.getSegment(s.id)!;
  }
  it("alone: the take's frames at twice its frame rate, its size kept, tagged 48fps", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = doneSeg(v.id);
    const [job] = await submitPost(v.id, [s.id], null, { interp: true });
    expect(job.meta).toMatchObject({ post: "48fps", genDims: "1280×720", fps: 48 });
    expect(job.workflowName).toBe("后处理 · 48fps");
    const wf = fake.queued[0].workflow;
    expect(wf.fg.class_type).toBe("RTXVideoFrameGeneration");
    expect(wf.video.inputs.fps).toBe(48);
    expect(wf.rtx ?? wf.svSample).toBeUndefined();
  });
  it("after an RTX or SeedVR2 upscale in the same job", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = doneSeg(v.id);
    const [r] = await submitPost(v.id, [s.id], { method: "rtx", scale: 1.5, deblur: true }, { interp: true });
    expect(r.meta).toMatchObject({ post: "RTX ×1.5 · 48fps", genDims: "1920×1080", fps: 48 });
    expect(fake.queued[0].workflow.fg.inputs.images).toEqual(["rtx", 0]);
    const [sv] = await submitPost(v.id, [s.id], DEF_SV, { interp: true });
    expect(sv.meta).toMatchObject({ post: "SeedVR2 ×2 · 48fps", fps: 48 });
    const [plain] = await submitPost(v.id, [s.id], DEF_SV);
    expect(plain.meta).toMatchObject({ post: "SeedVR2 ×2", fps: 24 });
  });
  it("refuses an upscale beyond 2K's pixel count, naming the size", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = doneSeg(v.id);
    await expect(submitPost(v.id, [s.id], { ...DEF_SV, scale: 2.5 })).rejects.toThrow("片段「城市」放大后 3200×1800 超过 2K（2560×1440 的像素数）上限，请调小倍数");
    await expect(submitPost(v.id, [s.id], { ...DEF_SV, scale: 2 })).resolves.toHaveLength(1); // 2560×1440: 2K itself is allowed
    expect(fake.queued).toHaveLength(1);
    // 插帧 alone keeps the size: a take already beyond 2K (e.g. an older upscale) can still be interpolated.
    const { id: _id, ...base } = repo.getTake(s.takeId!)!;
    const big = repo.createTake({ ...base, genDims: "3200×1800", createdAt: 2 });
    repo.pickTake(s.id, big.id);
    await expect(submitPost(v.id, [s.id], null, { interp: true })).resolves.toHaveLength(1);
  });
  it("needs an upscale or 插帧, and does not interpolate a take that already has its frames doubled", async () => {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = doneSeg(v.id, 48);
    await expect(submitPost(v.id, [s.id], null)).rejects.toThrow("请至少选择放大或插帧");
    await expect(submitPost(v.id, [s.id], null, { interp: true })).rejects.toThrow("片段「城市」的版本已是 48 fps");
    const [up] = await submitPost(v.id, [s.id], { method: "rtx", scale: 2, deblur: false });
    expect(up.meta).toMatchObject({ post: "RTX ×2", fps: 48 });
    expect(fake.queued[0].workflow.video.inputs.fps).toEqual(["parts", 2]);
  });
});

describe("submitUpscale — 图片超分 (design v25)", () => {
  const nvfp4 = "seedvr2/seedvr2_7b_sharp_nvfp4.safetensors";
  it("queues SeedVR2 on the image and saves <name>_sv<k>x.png beside it in its pack, keeping its prompt and description", async () => {
    const p = repo.createPack();
    const a = image(p.id, "street.png");
    repo.updateResource(a.id, { description: "红伞，黑色长发", meta: { prompt: "雨夜街口", seed: 3 } });
    const r = await submitUpscale({ resId: a.id, model: nvfp4, scale: 2, color: "wavelet" });
    expect(r).toMatchObject({ packId: p.id, type: "image", source: "comfy", name: "street_sv2x.png", status: "generating", description: "红伞，黑色长发" });
    expect(r.meta).toEqual({ workflow: "SeedVR2 超分 · seedvr2_7b_sharp_nvfp4", prompt: "雨夜街口", seed: expect.any(Number), size: "1280×720", refIds: [a.id], upscaleOf: a.id });
    const job = repo.listActiveJobs()[0];
    expect(job).toMatchObject({ kind: "image", targetId: r.id, workflowName: "SeedVR2 超分 · seedvr2_7b_sharp_nvfp4", label: "street_sv2x.png", whereLabel: p.name, samplerNode: "svSample" });
    expect(job.remoteInputs).toEqual([`h3v_${job.id}_src.png`]);
    const wf = fake.queued[0].workflow;
    expect(wf.src.inputs.image).toBe(`h3v_${job.id}_src.png`);
    expect(wf.svUnet.inputs.unet_name).toBe(nvfp4);
    expect(wf.svResize.inputs["resize_type.multiplier"]).toBe(2);
    // utility_seedvr2_7b_int8_upscale_image randomises its seed on every run; the take records the one it used.
    expect(wf.svSample.inputs).toMatchObject({ seed: r.meta.seed, sampler_name: "euler", scheduler: "simple", denoise: 1 });
    expect(wf.svPost.inputs.color_correction_method).toBe("wavelet");
    expect(wf.fit.inputs).toMatchObject({ width: 1280, height: 720 });
    expect(wf.save.inputs.filename_prefix).toBe(`h3v/${job.id}`);
    expect(repo.listPackResources(p.id).map((x) => x.id)).toEqual([a.id, r.id]);
    repo.updateResource(r.id, { status: "ready" });
    const again = await submitUpscale({ resId: a.id, model: nvfp4, scale: 2 });
    expect(again.name).toBe("street_sv2x_2.png");
    expect(again.meta.seed).not.toBe(r.meta.seed);
  });
  it("keeps the 8-pixel grid (×1.5 of 640×360 is 960×544) and names any source as a PNG", async () => {
    const p = repo.createPack();
    const a = image(p.id, "photo.jpg");
    const r = await submitUpscale({ resId: a.id, model: SV_UNET0, scale: 1.5 });
    expect(r).toMatchObject({ name: "photo_sv1.5x.png", meta: { size: "960×544" } });
    expect(fake.queued[0].workflow.svPost.inputs.color_correction_method).toBe("lab");
    expect(fake.queued[0].workflow.fit.inputs).toMatchObject({ width: 960, height: 544 });
  });
  it("refuses what it cannot upscale: another kind, beyond 8192 px, unknown model or scale; the same image can queue again", async () => {
    const p = repo.createPack();
    const a = image(p.id, "a.png");
    const big = repo.createResource({ packId: p.id, type: "image", source: "upload", name: "big.png", status: "ready", file: a.file, width: 4096, height: 2304 });
    const sound = repo.createResource({ packId: p.id, type: "audio", source: "upload", name: "s.wav", status: "ready", file: a.file });
    await expect(submitUpscale({ resId: sound.id, model: SV_UNET0, scale: 2 })).rejects.toThrow("只能超分图片");
    await expect(submitUpscale({ resId: big.id, model: SV_UNET0, scale: 3 })).rejects.toThrow("8192");
    await expect(submitUpscale({ resId: a.id, model: "seedvr2/seedvr2_3b_fp16.safetensors" as never, scale: 2 })).rejects.toThrow();
    await expect(submitUpscale({ resId: a.id, model: SV_UNET0, scale: 2.5 as never })).rejects.toThrow();
    await expect(submitUpscale({ resId: a.id, model: SV_UNET0, scale: 2, color: "vivid" as never })).rejects.toThrow();
    expect(fake.queued).toHaveLength(0);
    await submitUpscale({ resId: a.id, model: SV_UNET0, scale: 2 });
    await submitUpscale({ resId: a.id, model: SV_UNET0, scale: 2 });
    expect(fake.queued).toHaveLength(2);
    expect(repo.listPackResources(p.id).map((r) => r.name)).toEqual(expect.arrayContaining(["a_sv2x.png", "a_sv2x_2.png"]));
  });
});

describe("submitSegment — Fast · Turbo (lightx2v 8-step LoRA v1.1 768p, 2026-10-26)", () => {
  it("引用: the REF2V v1.1 LoRA on the INT8 base model → comfy kitchen attention, 8 steps euler at the model's own shift", async () => {
    setConfig({ workflows: { vid_fast_ref: "turbo-v11-kitchen" } });
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 挥手", motion: false });
    const j = await submitSegment(r.id);
    const wf = fake.queued[0].workflow;
    expect(j.workflowName).toBe("H3 · 参考生视频 · Fast · Turbo 8 步");
    expect(wf.unet.inputs.unet_name).toBe("minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors");
    expect(wf.lora.inputs.lora_name).toBe("minimaxh3/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors");
    expect(wf.attention.inputs).toEqual({ model: ["lora", 0], attention: "comfy kitchen attention" });
    expect(wf.sparse).toBeUndefined();
    expect(wf.shift).toBeUndefined();
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
    expect(wf.sigmas.inputs.steps).toBe(8);
    expect(String(j.meta.sentPrompt)).toMatch(/^使用 <Picture 1> 作为引用素材/);
  });
  it("文生: the FL2V v1.1 LoRA → shift 6 / 3 → comfy kitchen attention, 8 steps euler", async () => {
    setConfig({ workflows: { vid_fast: "turbo-v11-kitchen" } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    expect((await submitSegment(t.id)).workflowName).toBe("H3 · 文生视频 · Fast · Turbo 8 步");
    const wf = fake.queued[0].workflow;
    expect(wf.lora.inputs.lora_name).toBe("minimaxh3/minimax_h3_fl2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors");
    expect(wf.shift.inputs).toMatchObject({ model: ["lora", 0], shift_video: 6, shift_audio: 3 });
    expect(wf.attention.inputs).toEqual({ model: ["shift", 0], attention: "comfy kitchen attention" });
    expect(wf.sparse).toBeUndefined();
    expect(wf.sampler.inputs.sampler_name).toBe("euler");
  });
});

describe("submitSegment — 768p models need at least 0.6 MP (design 2026-10-26)", () => {
  it("refuses a 768p workflow below 0.6 MP, suggesting 720P, before anything is uploaded or queued", async () => {
    setConfig({ workflows: { vid_fast: "turbo-v11-kitchen" } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "480P" });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    await expect(submitSegment(t.id)).rejects.toThrow("「Turbo 8 步」是 768p 模型，分辨率需不低于 0.6MP（建议 720P）");
    expect(fake.queued).toEqual([]);
    expect(fake.calls.filter((c) => c.method === "upload")).toEqual([]);
    expect(repo.getSegment(t.id)?.status).toBe("draft");
  });
  it("takes 0.6 MP and up; other workflows and 标准 take any size", async () => {
    setConfig({ workflows: { vid_fast: "turbo-v11-kitchen", vid_fast_frames: "fast-erosmax6" } });
    const p = repo.createPack();
    const a = image(p.id);
    const ok = repo.createVideo({ name: "ok", ratio: "16:9", res: "0.60MP" });
    const t = repo.createSegment({ videoId: ok.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    await submitSegment(t.id);
    const low = repo.createVideo({ name: "low", ratio: "16:9", res: "360P" });
    const f = repo.createSegment({ videoId: low.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(f.id, { firstRes: a.id, prompt: "推近", motion: false });
    expect((await submitSegment(f.id)).workflowName).toBe("H3 · 首尾帧生视频 · Fast · ErosMax β6");
    const std = repo.createSegment({ videoId: low.id, mode: "text", model: "standard", durationSec: 5 });
    repo.updateSegment(std.id, { prompt: "雨夜街口", motion: false });
    await submitSegment(std.id);
    expect(fake.queued).toHaveLength(3);
  });
});

describe("submitSegment — a workflow row per mode and tier", () => {
  it("标准 and Fast of the same mode follow their own rows", async () => {
    setConfig({ workflows: { vid_text: "h3-int8", vid_fast: "turbo-v11-w6a8" } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const std = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    const tur = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    for (const x of [std, tur]) repo.updateSegment(x.id, { prompt: "雨夜街口", motion: false });
    expect((await submitSegment(std.id)).workflowName).toBe("H3 · 文生视频 · 标准 · INT8");
    expect(fake.queued[0].workflow.unet.inputs.unet_name).toBe("minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors");
    expect((await submitSegment(tur.id)).workflowName).toBe("H3 · 文生视频 · Fast · Turbo 8 步 W6A8");
    expect(fake.queued[1].workflow.unet.inputs.unet_name).toBe("minimaxh3/minimax_h3_fl2va_pruned_w6a8.safetensors");
  });
  it("each mode uses its own Fast row", async () => {
    setConfig({ workflows: { vid_fast_ref: "fast-prism", vid_fast_frames: "fast-erosmax6" } });
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const r = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(r.id, { refs: [a.id], prompt: "@1 挥手", motion: false });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    expect((await submitSegment(r.id)).workflowName).toBe("H3 · 参考生视频 · Fast · PRISM");
    expect(fake.queued[0].workflow.sparse.inputs.selection).toBe("sol-attn");
    expect((await submitSegment(t.id)).workflowName).toBe("H3 · 文生视频 · Fast · FastH3 V2");
    expect(fake.queued[1].workflow.sampler.inputs.sampler_name).toBe("res_multistep");
    const f = repo.createSegment({ videoId: v.id, mode: "frames", model: "fast", durationSec: 5 });
    repo.updateSegment(f.id, { firstRes: a.id, prompt: "推近" });
    expect((await submitSegment(f.id)).workflowName).toBe("H3 · 首尾帧生视频 · Fast · ErosMax β6");
    expect(fake.queued[2].workflow.sampler.inputs.sampler_name).toBe("lcm");
  });
});

describe("submitSegment — Fast · Pika H3 Flex (2026-10-31)", () => {
  it("文生 runs Pika's FL2VA LoRA and 引用 its Ref2VA LoRA on the INT8 base, 6 steps lcm on the fixed sigmas", async () => {
    setConfig({ workflows: { vid_fast: "pika-flex", vid_fast_ref: "pika-flex" } });
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const text = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    const ref = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    repo.updateSegment(text.id, { prompt: "雨夜街头", motion: false });
    repo.updateSegment(ref.id, { refs: [a.id], prompt: "@1 回头", motion: false });
    expect((await submitSegment(text.id)).workflowName).toBe("H3 · 文生视频 · Fast · Pika Flex");
    expect((await submitSegment(ref.id)).workflowName).toBe("H3 · 参考生视频 · Fast · Pika Flex");
    const [t, r] = fake.queued.map((q) => q.workflow);
    expect(t.unet.inputs.unet_name).toBe("minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors");
    expect(t.lora.inputs.lora_name).toBe("minimaxh3/pika_h3_flex_fl2va_comfy_bf16.safetensors");
    expect(r.unet.inputs.unet_name).toBe("minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors");
    expect(r.lora.inputs.lora_name).toBe("minimaxh3/pika_h3_flex_ref2va_comfy_bf16.safetensors");
    for (const wf of [t, r]) {
      expect(wf.sigmas).toEqual({ class_type: "ManualSigmas", inputs: { sigmas: "1, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0" } });
      expect(wf.sampler.inputs.sampler_name).toBe("lcm");
    }
  });
});

describe("submitSegment — Hybrid 45–49 + Orion4D (2026-10-27)", () => {
  it("标准 and Fast 引用 run the hybrid loader and the Orion4D finish when chosen", async () => {
    setConfig({ workflows: { vid_ref: "h3-hybrid-orion", vid_fast_ref: "turbo-hybrid-orion" } });
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const std = repo.createSegment({ videoId: v.id, mode: "ref", model: "standard", durationSec: 5 });
    const fast = repo.createSegment({ videoId: v.id, mode: "ref", model: "fast", durationSec: 5 });
    for (const s of [std, fast]) repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 回头", motion: false });
    expect((await submitSegment(std.id)).workflowName).toBe("H3 · 参考生视频 · 标准 · Hybrid 45–49");
    expect((await submitSegment(fast.id)).workflowName).toBe("H3 · 参考生视频 · Fast · Hybrid 45–49");
    for (const { workflow: wf } of fake.queued) {
      expect(wf.unet.class_type).toBe("MiniMaxH3HybridLoader");
      expect(wf.unet.inputs).toMatchObject({ block_range_start: 45, block_range_end: 49 });
      expect(wf.finish.class_type).toBe("H3VOrionFinish");
    }
    expect(fake.queued[0].workflow.sigmas.inputs.steps).toBe(20);
    expect(fake.queued[1].workflow.lora.inputs.lora_name).toBe("minimaxh3/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors");
  });
});

describe("submitSegment — the workflow a take is made with (2026-10-28)", () => {
  it("keeps the graph it queued in the database (no file), with the recipe on the job", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const t = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(t.id, { prompt: "雨夜街口", motion: false });
    const j = await submitSegment(t.id);
    expect(repo.getWorkflowGraph(j.id)).toEqual(fake.queued[0].workflow);
    expect(j.meta.recipe).toBe("Fast · FastH3 V2 · VSA + comfy kitchen attention · 8 步 res_multistep");
    expect(fs.existsSync(dataPath("files/workflows"))).toBe(false);
  });
  it("后处理 keeps its graph too", async () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    makeVideo(dataPath("files/segments/a.mp4"), { size: "1280x720" });
    const tk = repo.createTake({ segmentId: s.id, jobId: null, file: "files/segments/a.mp4", thumb: null, prompt: "p", mode: "text", model: "fast", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt: 1 });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, tk.id);
    const [j] = await submitPost(v.id, [s.id], { method: "rtx", scale: 1.5, deblur: true });
    expect(repo.getWorkflowGraph(j.id)).toEqual(fake.queued.at(-1)!.workflow);
  });
});
