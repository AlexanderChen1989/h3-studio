import { beforeEach, describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { makeAudio, makeImage } from "@/test/media-fixtures";
import { setComfyClientFactory } from "../comfy/client";
import { resetTrackerForTests } from "../comfy/tracker";
import { dataPath } from "../files";
import * as repo from "../repo";
import { submitImages, submitSegment, submitTts } from "./submit";

useTempDataDir();
let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy(); setComfyClientFactory(() => fake.asClient()); resetTrackerForTests(); });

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
    const s = repo.createSegment({ videoId: v.id, mode: "ref", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { refs: [a.id], prompt: "@1 撑伞" });
    const j1 = await submitSegment(s.id);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "running", jobId: j1.id });
    expect(j1).toMatchObject({ kind: "segment", status: "queued", label: "01 片段 1", whereLabel: "雨夜", meta: { genRatio: "16:9", genRes: "720P", genDims: "1280×720" } });
    const wf = fake.queued[0].workflow;
    expect(String(wf.condition.inputs.prompt)).toContain("<Picture 1> 撑伞");
    expect(wf.condition.inputs).toMatchObject({ width: 1280, height: 736 });
    expect(wf.outFit.inputs).toMatchObject({ width: 1280, height: 720, crop: "center" });
    await expect(submitSegment(s.id)).rejects.toThrow("正在生成");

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
    await submitSegment(s.id);
    expect(fake.queued[0].workflow.condition.inputs).toMatchObject({ prompt: "改写后的提示词", width: 736, height: 1280, length: 192 });
    const f = repo.createSegment({ videoId: v.id, mode: "frames", model: "turbo", durationSec: 5 });
    await expect(submitSegment(f.id)).rejects.toThrow("首帧");
  });

  it("rolls back and cleans uploads when ComfyUI rejects the prompt", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "frames", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { firstRes: a.id, prompt: "x" });
    fake.queuePrompt = async () => { throw new Error("ComfyUI 拒绝任务：bad"); };
    await expect(submitSegment(s.id)).rejects.toThrow("拒绝");
    expect(repo.getSegment(s.id)!.status).toBe("draft");
    expect(fake.calls.some((c) => c.method === "cleanup")).toBe(true);
    expect(repo.listActiveJobs()).toHaveLength(0);
  });
});

describe("submitImages / submitTts", () => {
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

  it("queues TTS with uploaded reference voices", async () => {
    const p = repo.createPack();
    const rel = "files/voices/vo.wav";
    makeAudio(dataPath(rel), 6);
    const v1 = repo.createVoice({ name: "旁白 · 沉稳男声", lang: "中文普通话", refFile: rel, refText: "夜色", durationSec: 6, peaks: [] });
    const v2 = repo.createVoice({ name: "阿离 · 清冷女声", lang: "中文普通话", refFile: rel, refText: "别回头", durationSec: 6, peaks: [] });
    const r = await submitTts({ packId: p.id, voiceIds: [v1.id, v2.id], script: "[旁白] 夜色压低了城市。\n[阿离] 别回头", speed: 1 });
    expect(r).toMatchObject({ type: "audio", source: "tts", status: "generating", name: "对话_夜色压低了城" });
    const wf = fake.queued[0].workflow;
    expect(wf.tts.inputs.text).toBe("[speaker_1]: 夜色压低了城市。\n[speaker_2]: 别回头");
    await expect(submitTts({ packId: p.id, voiceIds: [v1.id], script: "[老陈] 你好", speed: 1 })).rejects.toThrow("未匹配");
  });
});

describe("submitSegment — review fixes", () => {
  it("I3: concurrent submits of one segment queue a single job", async () => {
    const p = repo.createPack();
    const a = image(p.id);
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "frames", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { firstRes: a.id, prompt: "x" });
    const results = await Promise.allSettled([submitSegment(s.id), submitSegment(s.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(fake.queued).toHaveLength(1);
    expect(repo.listActiveJobs()).toHaveLength(1);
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
});

describe("submit — run mode recipes", () => {
  const setMode = (runMode: "dev" | "prod") => repo.saveSettings({ ...repo.getSettings(), runMode });
  it("Qwen steps and H3 weights follow the current mode; job names carry the recipe", async () => {
    const p = repo.createPack();
    setMode("dev");
    await submitImages({ packId: p.id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(fake.queued[0].workflow.sample.inputs.steps).toBe(12);
    setMode("prod");
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "qwen", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(fake.queued[1].workflow.sample.inputs.steps).toBe(25);
    expect(r[0].meta.workflow).toBe("Qwen Image 2.1 · 文生图 · 25 步");
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "x" });
    setMode("dev");
    const j = await submitSegment(s.id);
    expect(fake.queued[2].workflow.unet.inputs.unet_name).toMatch(/w6a8/);
    expect(j.workflowName).toBe("H3 · 文生视频 · Turbo · W6A8");
  });
  it("Krea falls back to Qwen when the module is hidden in the current mode", async () => {
    const p = repo.createPack();
    setMode("prod");
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(r[0].meta.workflow).toMatch(/^Qwen Image 2.1/);
  });
});

describe("submit — hidden rewrite module", () => {
  it("uses the original prompt when AI 改写 is hidden in the current mode", async () => {
    const s0 = repo.getSettings();
    repo.saveSettings({ ...s0, runMode: "prod", features: { ...s0.features, rewrite: { dev: true, prod: false } } });
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "fast", durationSec: 5 });
    repo.updateSegment(s.id, { prompt: "原始", rewrite: { text: "改写", model: "m", meta: "", warnings: [], use: "rw" } });
    await submitSegment(s.id);
    expect(fake.queued[0].workflow.condition.inputs.prompt).toBe("原始");
  });
});

describe("submitImages — Krea 2 Turbo Free recipe", () => {
  it("is selected per mode inside 文生图 · Krea 2 Turbo and swaps base model + LoRA", async () => {
    const p = repo.createPack();
    const s0 = repo.getSettings();
    repo.saveSettings({ ...s0, runMode: "dev", workflows: { ...s0.workflows, img_t2i_krea: { dev: "krea-free", prod: "krea-realism" } } });
    const r = await submitImages({ packId: p.id, workflow: "t2i", model: "krea", refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } });
    expect(r[0].meta.workflow).toBe("Krea 2 Turbo · 文生图 · Free");
    expect(fake.queued[0].workflow.unet.inputs.unet_name).toBe("krea2/fineV5INT8FP8_v5FP8.safetensors");
    expect(fake.queued[0].workflow.lora.inputs.lora_name).toBe("krea2/krea2_better_p_poses_v4.2.1.safetensors");
    expect(fake.queued[0].workflow.lora.inputs.strength_model).toBe(0.6);
    expect(fake.queued[0].workflow.clip.inputs.clip_name).toBe("krea2/qwen3-vl-4b-heretic_mxfp8.safetensors");
  });
  it("no longer accepts a separate krea_free model", async () => {
    const p = repo.createPack();
    await expect(submitImages({ packId: p.id, workflow: "t2i", model: "krea_free" as never, refIds: [], prompt: "x", count: 1, size: { mode: "preset", ratio: "1:1", mp: 1 } })).rejects.toThrow();
  });
});
