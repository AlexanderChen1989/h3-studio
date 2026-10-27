import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureDebugLog, restoreDebugLog } from "@/test/debug-log";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { makeAudio, makeImage, makeVideo } from "@/test/media-fixtures";
import { dataPath } from "../files";
import { removeSegment } from "../ops";
import * as repo from "../repo";
import { setComfyClientFactory } from "./client";
import { cancelJob, handleBinary, handleMessage, livePreview, queuePosition, reconcile, resetTrackerForTests, settle, trackerStatus } from "./tracker";

const dir = useTempDataDir();
let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy(); setComfyClientFactory(() => fake.asClient()); resetTrackerForTests(); });
afterEach(() => vi.useRealTimers());

function segmentJob(promptId = "p1") {
  const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
  const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
  const job = repo.createJob({ kind: "segment", targetId: s.id, promptId, status: "queued", samplerNode: "sample", workflowName: "H3 · 文生视频 · Turbo", label: "01 片段 1", whereLabel: v.name, remoteInputs: ["h3v_x_first.png"], meta: { genRatio: "16:9", genRes: "720P", genDims: "1280×720" } });
  repo.updateSegment(s.id, { status: "running", jobId: job.id });
  return { v, s, job };
}

describe("tracker", () => {
  it("works on everyone's jobs, also when it is reached inside one user's request", async () => {
    const { withAuth } = await import("../auth/context");
    const a = repo.createUser({ name: "a", email: "a@x.cn", role: "user", status: "active" });
    const b = repo.createUser({ name: "b", email: "b@x.cn", role: "user", status: "active" });
    const { s, job } = withAuth({ user: b, token: "t" }, () => segmentJob());
    const asA = <T>(fn: () => T): T => withAuth({ user: a, token: "t" }, fn);
    asA(() => handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 4, max: 8 } }));
    expect(repo.getJob(job.id)).toMatchObject({ status: "running", progress: 47.5 });
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    await asA(() => reconcile());
    expect(repo.getJob(job.id)!.status).toBe("success");
    expect(repo.getSegment(s.id)!.status).toBe("done");
  });

  it("maps sampler progress and finalizes a segment", async () => {
    const { s, job } = segmentJob();
    handleMessage({ type: "execution_start", data: { prompt_id: "p1" } });
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 4, max: 8 } });
    expect(repo.getJob(job.id)).toMatchObject({ status: "running", progress: 47.5 });
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "other", value: 1, max: 1 } });
    expect(repo.getJob(job.id)!.progress).toBe(47.5);
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    await settle(job.id);
    const seg = repo.getSegment(s.id)!;
    expect(seg).toMatchObject({ status: "done", genDims: "1280×720", genRatio: "16:9", error: null });
    expect(fs.existsSync(dataPath(seg.outputFile!))).toBe(true);
    expect(fs.existsSync(dataPath(seg.thumb!))).toBe(true);
    expect(repo.getJob(job.id)).toMatchObject({ status: "success", progress: 100 });
    const cleaned = fake.calls.find((c) => c.method === "cleanup")!.args[0] as { filename: string; type: string }[];
    expect(cleaned).toEqual(expect.arrayContaining([{ type: "input", subfolder: "", filename: "h3v_x_first.png" }, { type: "output", subfolder: "h3v", filename: "jb_00001_.mp4" }]));
    expect(fake.calls.some((c) => c.method === "deleteHistory")).toBe(true);
  });

  it("spreads progress over both sampler passes when Refine runs a second one", () => {
    const { job } = segmentJob();
    repo.updateJob(job.id, { samplerNode: "sample,refineSample" });
    handleMessage({ type: "execution_start", data: { prompt_id: "p1" } });
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 4, max: 8 } });
    expect(repo.getJob(job.id)!.progress).toBe(26.3);
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 8, max: 8 } });
    handleMessage({ type: "executing", data: { prompt_id: "p1", node: "upscale" } });
    expect(repo.getJob(job.id)!.progress).toBe(47.5);
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "refineSample", value: 2, max: 4 } });
    expect(repo.getJob(job.id)!.progress).toBe(68.8);
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "refineSample", value: 4, max: 4 } });
    handleMessage({ type: "executing", data: { prompt_id: "p1", node: "decode" } });
    expect(repo.getJob(job.id)!.progress).toBe(92);
  });

  it("stamps the finished take with the Motion / Refine settings it was generated with", async () => {
    const { s, job } = segmentJob();
    repo.updateJob(job.id, { meta: { ...job.meta, genSig: "m0|r1.5/4/0.3" } });
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fs.mp4"), { size: "1920x1080" }));
    await settle(job.id);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", genDims: "1920×1080", genSig: "m0|r1.5/4/0.3" });
  });

  it("stamps the finished take with the generation-parameter signature (已修改, mobile round 3)", async () => {
    const { s, job } = segmentJob();
    repo.updateJob(job.id, { meta: { ...job.meta, paramSig: "sig-1" } });
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "ps.mp4"), { size: "1280x720" }));
    await settle(job.id);
    expect(repo.listTakesForSegment(s.id)[0].paramSig).toBe("sig-1");
  });

  it("keeps the latest live preview (KJ preview override) of the prompt that is executing", async () => {
    const { job } = segmentJob();
    const img = Buffer.from("fake-mp4").toString("base64");
    handleMessage({ type: "kj_preview_override", data: { node_id: "preview", image: img, mime: "video/mp4", w: 512, h: 288, step: 1, total: 4 } });
    expect(livePreview(job.id)).toBeNull();
    handleMessage({ type: "execution_start", data: { prompt_id: "p1" } });
    handleMessage({ type: "kj_preview_override", data: { node_id: "preview", step: 0, total: 4, sigmas: [1, 0.5, 0] } });
    expect(livePreview(job.id)).toBeNull();
    handleMessage({ type: "kj_preview_override", data: { node_id: "preview", image: img, mime: "video/mp4", w: 512, h: 288, step: 2, total: 4 } });
    const p = livePreview(job.id)!;
    expect(p).toMatchObject({ mime: "video/mp4", w: 512, h: 288, step: 2, total: 4 });
    expect(p.data.toString()).toBe("fake-mp4");
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fp.mp4"), { size: "1280x720" }));
    await settle(job.id);
    expect(livePreview(job.id)).toBeNull();
  });

  it("picks the live preview back up after reconnecting mid-run, when execution_start was missed", () => {
    const { job } = segmentJob();
    const img = Buffer.from("fake-mp4").toString("base64");
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 2, max: 8 } });
    handleMessage({ type: "kj_preview_override", data: { node_id: "preview", image: img, mime: "video/mp4", w: 512, h: 288, step: 2, total: 8 } });
    expect(livePreview(job.id)).toMatchObject({ step: 2, total: 8 });
  });

  it("keeps ComfyUI's per-step JPEG previews for image jobs, with the sampler step they belong to", () => {
    const p = repo.createPack();
    const r = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating", meta: {} });
    const job = repo.createJob({ kind: "image", targetId: r.id, promptId: "pi", status: "queued", samplerNode: "sample", workflowName: "Krea", label: r.name, whereLabel: p.name, remoteInputs: [], meta: {} });
    const frame = (fmt: number, body: string) => Buffer.concat([Buffer.from([0, 0, 0, 1, 0, 0, 0, fmt]), Buffer.from(body)]);
    handleBinary(frame(1, "too-early"));
    expect(livePreview(job.id)).toBeNull();
    handleMessage({ type: "execution_start", data: { prompt_id: "pi" } });
    handleMessage({ type: "progress", data: { prompt_id: "pi", node: "sample", value: 3, max: 10 } });
    handleBinary(frame(1, "jpeg-3"));
    expect(livePreview(job.id)).toMatchObject({ mime: "image/jpeg", step: 3, total: 10 });
    expect(livePreview(job.id)!.data.toString()).toBe("jpeg-3");
    handleBinary(frame(2, "png-3"));
    expect(livePreview(job.id)).toMatchObject({ mime: "image/png" });
    const meta = Buffer.from(JSON.stringify({ prompt_id: "pi", image_type: "image/jpeg" }));
    const len = Buffer.alloc(4); len.writeUInt32BE(meta.length);
    handleBinary(Buffer.concat([Buffer.from([0, 0, 0, 4]), len, meta, Buffer.from("jpeg-meta")]));
    expect(livePreview(job.id)!.data.toString()).toBe("jpeg-meta");
  });

  it("leaves a segment's KJ preview alone when default previews arrive (e.g. the face pass)", () => {
    const { job } = segmentJob();
    handleMessage({ type: "execution_start", data: { prompt_id: "p1" } });
    handleBinary(Buffer.concat([Buffer.from([0, 0, 0, 1, 0, 0, 0, 1]), Buffer.from("face-crop")]));
    expect(livePreview(job.id)).toBeNull();
  });

  it("records ComfyUI execution errors on the segment", async () => {
    const { s, job } = segmentJob();
    handleMessage({ type: "execution_error", data: { prompt_id: "p1", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(repo.getSegment(s.id)).toMatchObject({ status: "failed", error: "VAEDecode CUDA out of memory" });
  });

  it("does not fail jobs while ComfyUI is unreachable, fails lost jobs after 30 s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { s, job } = segmentJob();
    fake.pending = [];
    fake.online = false;
    vi.setSystemTime(Date.now() + 60_000);
    await reconcile();
    expect(repo.getJob(job.id)!.status).toBe("queued");
    fake.online = true;
    await reconcile();
    expect(repo.getJob(job.id)).toMatchObject({ status: "error", error: "ComfyUI 丢失了该任务（服务可能已重启）" });
    expect(repo.getSegment(s.id)!.status).toBe("failed");
  });

  it("fails the jobs of a ComfyUI that has not answered for a minute (stopped, e.g. killed for memory); one back in time keeps them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { s, job } = segmentJob();
    const stopped = "ComfyUI 已停止响应超过 1 分钟（可能因内存不足被系统终止），任务未完成";
    fake.pending = ["p1"];
    fake.online = false;
    const t0 = Date.now();
    await reconcile();
    expect(trackerStatus(fake.base)).toMatchObject({ connected: false, downSince: t0 });
    vi.setSystemTime(t0 + 45_000);
    await reconcile();
    expect(repo.getJob(job.id)!.status).toBe("queued");
    fake.online = true;
    await reconcile(); // answered again: the clock starts over
    expect(trackerStatus(fake.base).downSince).toBeUndefined();
    fake.online = false;
    vi.setSystemTime(t0 + 90_000);
    await reconcile();
    vi.setSystemTime(t0 + 145_000);
    await reconcile();
    expect(repo.getJob(job.id)!.status).toBe("queued");
    vi.setSystemTime(t0 + 151_000);
    await reconcile();
    expect(repo.getJob(job.id)).toMatchObject({ status: "error", error: stopped });
    expect(repo.getSegment(s.id)).toMatchObject({ status: "failed", error: stopped });
  });

  it("reports queue positions including foreign tasks", async () => {
    const { job } = segmentJob("p1");
    fake.running = ["foreign"];
    fake.pending = ["other", "p1"];
    await reconcile();
    expect(queuePosition(job.id)).toBe(2);
  });

  it("每次生成 becomes a take (历史片段): the newest is picked and older takes stay on disk", async () => {
    const { s, job } = segmentJob();
    repo.updateJob(job.id, { meta: { ...job.meta, prompt: "雨夜追踪", sentPrompt: "<Picture 1> 雨夜追踪", seed: 42, mode: "text", model: "turbo", durationSec: 5 } });
    repo.updateSegment(s.id, { prompt: "已改成别的" });
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "t1.mp4"), { size: "1280x720" }));
    await settle(job.id);
    const first = repo.getSegment(s.id)!;
    const [t1] = repo.listTakesForSegment(s.id);
    expect(t1).toMatchObject({ jobId: job.id, file: first.outputFile, thumb: first.thumb, prompt: "雨夜追踪", sentPrompt: "<Picture 1> 雨夜追踪", seed: 42, mode: "text", model: "turbo", durationSec: 5, genDims: "1280×720" });
    expect(first.takeId).toBe(t1.id);
    const job2 = repo.createJob({ ...job, id: undefined, promptId: "p2", status: "running", meta: { ...job.meta } });
    repo.updateSegment(s.id, { status: "running", jobId: job2.id });
    fake.finish("p2", "jb_00002_.mp4", makeVideo(path.join(dir(), "t2.mp4"), { size: "1280x720" }));
    await settle(job2.id);
    const takes = repo.listTakesForSegment(s.id);
    expect(takes.map((t) => t.jobId)).toEqual([job.id, job2.id]);
    expect(takes[1].prompt).toBe("已改成别的"); // no prompt in the job meta (submitted before takes existed): the segment's
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", takeId: takes[1].id, outputFile: takes[1].file });
    expect(fs.existsSync(dataPath(takes[0].file))).toBe(true);
    expect(fs.existsSync(dataPath(takes[1].file))).toBe(true);
  });

  it("cancel keeps a previous take", async () => {
    const { s, job } = segmentJob();
    repo.updateSegment(s.id, { outputFile: "files/segments/old.mp4", genDims: "1280×720" });
    await cancelJob(job.id);
    expect(fake.calls.map((c) => c.method)).toEqual(expect.arrayContaining(["deletePending"]));
    expect(repo.getJob(job.id)!.status).toBe("cancelled");
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", outputFile: "files/segments/old.mp4" });
  });

  it("a segment with several queued generations: each one that finishes becomes a take, the last to finish is picked", async () => {
    const { s, job } = segmentJob();
    const second = repo.createJob({ ...job, id: undefined, promptId: "p2" });
    repo.updateSegment(s.id, { jobId: second.id });
    fake.finish("p2", "b.mp4", makeVideo(path.join(dir(), "b.mp4"), { size: "1280x720" }));
    await settle(second.id);
    const [tb] = repo.listTakesForSegment(s.id);
    // The first is still queued: the segment keeps generating, already showing the finished take.
    expect(repo.getSegment(s.id)).toMatchObject({ status: "running", takeId: tb.id, outputFile: tb.file });
    fake.finish("p1", "a.mp4", makeVideo(path.join(dir(), "a.mp4"), { size: "1280x720" }));
    await settle(job.id);
    const takes = repo.listTakesForSegment(s.id);
    expect(takes.map((t) => t.jobId)).toEqual([second.id, job.id]);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", takeId: takes[1].id });
  });

  it("a failed or cancelled generation leaves the segment generating while another is queued; the last one to end decides", async () => {
    const { s, job } = segmentJob();
    const second = repo.createJob({ ...job, id: undefined, promptId: "p2" });
    handleMessage({ type: "execution_error", data: { prompt_id: "p1", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(repo.getSegment(s.id)).toMatchObject({ status: "running", error: "VAEDecode CUDA out of memory" });
    await cancelJob(second.id);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "draft", stopped: true });

    const { s: t, job: j1 } = segmentJob("q1");
    const j2 = repo.createJob({ ...j1, id: undefined, promptId: "q2" });
    await cancelJob(j1.id);
    expect(repo.getSegment(t.id)!.status).toBe("running");
    handleMessage({ type: "execution_error", data: { prompt_id: "q2", node_type: "VAEDecode", exception_message: "boom" } });
    await vi.waitFor(() => expect(repo.getSegment(t.id)).toMatchObject({ status: "failed", error: "VAEDecode boom" }));
    expect(repo.getJob(j2.id)!.status).toBe("error");
  });

  it("a generation that finishes after another one failed clears the error", async () => {
    const { s, job } = segmentJob();
    const second = repo.createJob({ ...job, id: undefined, promptId: "p2" });
    handleMessage({ type: "execution_error", data: { prompt_id: "p1", node_type: "VAEDecode", exception_message: "boom" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    fake.finish("p2", "b.mp4", makeVideo(path.join(dir(), "b.mp4"), { size: "1280x720" }));
    await settle(second.id);
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", error: null });
  });

  it("cancelling a generating image resource removes it", async () => {
    const p = repo.createPack("包");
    const r = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const job = repo.createJob({ kind: "image", targetId: r.id, promptId: "p9", status: "running", samplerNode: "sample", workflowName: "Qwen", label: r.name, whereLabel: p.name, remoteInputs: [], meta: {} });
    repo.updateResource(r.id, { jobId: job.id });
    fake.running = ["p9"];
    await cancelJob(job.id);
    expect(fake.calls.some((c) => c.method === "interrupt")).toBe(true);
    expect(repo.getResource(r.id)).toBeUndefined();
  });

  it("finalizes images into resources", async () => {
    const p = repo.createPack("包");
    const img = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const j1 = repo.createJob({ kind: "image", targetId: img.id, promptId: "pi", status: "running", samplerNode: "sample", workflowName: "Qwen", label: img.name, whereLabel: p.name, remoteInputs: [], meta: {} });
    repo.updateResource(img.id, { jobId: j1.id });
    fake.finish("pi", "img_00001_.png", makeImage(path.join(dir(), "g.png"), "1344x736"));
    await settle(j1.id);
    expect(repo.getResource(img.id)).toMatchObject({ status: "ready", width: 1344, height: 736 });
  });
});

describe("tracker — usage (design v29 额度)", () => {
  it("records successful work for the job's owner: segment seconds, a 后处理's take length, one per image; not TTS or failures", async () => {
    const { withAuth } = await import("../auth/context");
    const { monthUsage } = await import("../quota");
    const u = repo.createUser({ name: "su", email: "su@x.cn", role: "user", status: "active" });
    const as = <T>(fn: () => T): T => withAuth({ user: u, token: "t" }, fn);
    const { s, job } = as(() => segmentJob());
    repo.updateJob(job.id, { meta: { ...job.meta, durationSec: 8 } });
    fake.finish("p1", "a.mp4", makeVideo(path.join(dir(), "a.mp4"), { size: "1280x720" }));
    await settle(job.id);
    expect(monthUsage(u.id)).toEqual({ videoSec: 8, images: 0 });

    const [take] = repo.listTakesForSegment(s.id);
    const post = as(() => repo.createJob({ kind: "post", targetId: s.id, promptId: "pp", status: "running", samplerNode: null, workflowName: "后处理", label: "l", whereLabel: "w", remoteInputs: [], meta: { sourceTakeId: take.id, post: "SeedVR2 ×2" } }));
    fake.finish("pp", "b.mp4", makeVideo(path.join(dir(), "b.mp4"), { size: "2560x1440" }));
    await settle(post.id);
    expect(monthUsage(u.id)).toEqual({ videoSec: 16, images: 0 });

    const p = as(() => repo.createPack("包"));
    const img = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const ji = as(() => repo.createJob({ kind: "image", targetId: img.id, promptId: "pi", status: "running", samplerNode: "sample", workflowName: "Qwen", label: img.name, whereLabel: p.name, remoteInputs: [], meta: {} }));
    repo.updateResource(img.id, { jobId: ji.id });
    fake.finish("pi", "img.png", makeImage(path.join(dir(), "g.png"), "1344x736"));
    await settle(ji.id);
    const tts = repo.createResource({ packId: p.id, type: "audio", source: "tts", name: "独白", status: "generating" });
    const jt = as(() => repo.createJob({ kind: "tts", targetId: tts.id, promptId: "pt", status: "running", samplerNode: "tts", workflowName: "TTS", label: tts.name, whereLabel: p.name, remoteInputs: [], meta: {} }));
    repo.updateResource(tts.id, { jobId: jt.id });
    fake.finish("pt", "t.flac", makeAudio(path.join(dir(), "t.flac"), 2), "audio");
    await settle(jt.id);
    expect(monthUsage(u.id)).toEqual({ videoSec: 16, images: 1 });

    // Two generations queued for one segment: the one that finishes is kept and counts, the one that fails costs nothing.
    const kept = as(() => repo.createJob({ ...job, id: undefined, promptId: "ps", status: "running", meta: { ...job.meta, durationSec: 5 } }));
    const failed = as(() => repo.createJob({ ...job, id: undefined, promptId: "pc", status: "running", meta: { ...job.meta, durationSec: 5 } }));
    repo.updateSegment(s.id, { status: "running", jobId: failed.id });
    fake.finish("ps", "c.mp4", makeVideo(path.join(dir(), "c.mp4"), { size: "1280x720" }));
    await settle(kept.id);
    handleMessage({ type: "execution_error", data: { prompt_id: "pc", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(failed.id)!.status).toBe("error"));
    expect(monthUsage(u.id)).toEqual({ videoSec: 21, images: 1 });
  });
});

describe("tracker — several ComfyUI servers", () => {
  it("settles, reconciles and cancels each job on the server it was sent to", async () => {
    const A = new FakeComfy("http://a:8188"), B = new FakeComfy("http://b:8288");
    setComfyClientFactory((url) => (url === A.base ? A : B).asClient());
    const p = repo.createPack("包");
    const imageJob = (promptId: string, comfyUrl: string) => {
      const r = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: `${promptId}.png`, status: "generating" });
      const j = repo.createJob({ kind: "image", targetId: r.id, promptId, status: "running", samplerNode: "sample", workflowName: "Qwen", label: r.name, whereLabel: p.name, remoteInputs: [], meta: {}, comfyUrl });
      repo.updateResource(r.id, { jobId: j.id });
      return { r, j };
    };
    const onA = imageJob("pa", A.base), onB = imageJob("pb", B.base), cancelMe = imageJob("pc", B.base);
    A.running = ["pa"]; B.running = ["pb", "pc"];
    await reconcile();
    expect([queuePosition(onA.j.id), queuePosition(onB.j.id), queuePosition(cancelMe.j.id)]).toEqual([0, 0, 1]);
    A.finish("pa", "a.png", makeImage(path.join(dir(), "a.png"), "640x360"));
    B.finish("pb", "b.png", makeImage(path.join(dir(), "b.png"), "640x360"));
    await reconcile();
    expect([repo.getJob(onA.j.id)!.status, repo.getJob(onB.j.id)!.status]).toEqual(["success", "success"]);
    expect(A.calls.filter((c) => c.method === "download").map((c) => c.args[0])).toEqual(["a.png"]);
    expect(B.calls.filter((c) => c.method === "download").map((c) => c.args[0])).toEqual(["b.png"]);
    await cancelJob(cancelMe.j.id);
    expect(B.calls.some((c) => c.method === "interrupt" && c.args[0] === "pc")).toBe(true);
    expect(A.calls.some((c) => c.method === "interrupt")).toBe(false);
  });

  it("an error reported by one server fails the job there and cleans up there", async () => {
    const A = new FakeComfy("http://a:8188"), B = new FakeComfy("http://b:8288");
    setComfyClientFactory((url) => (url === A.base ? A : B).asClient());
    const { s, job } = segmentJob("pe");
    repo.updateJob(job.id, { comfyUrl: B.base });
    handleMessage({ type: "execution_error", data: { prompt_id: "pe", node_type: "VAEDecode", exception_message: "CUDA out of memory" } }, B.base);
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(repo.getSegment(s.id)!.status).toBe("failed");
    expect(B.calls.some((c) => c.method === "cleanup")).toBe(true);
    expect(A.calls).toEqual([]);
  });
});

describe("tracker — usage of discarded results", () => {
  it("a result thrown away because its target went while it was being fetched costs nothing", async () => {
    const { withAuth } = await import("../auth/context");
    const { monthUsage } = await import("../quota");
    const u = repo.createUser({ name: "su", email: "su@x.cn", role: "user", status: "active" });
    const as = <T>(fn: () => T): T => withAuth({ user: u, token: "t" }, fn);
    const p = as(() => repo.createPack("包"));
    const img = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "生成_01.png", status: "generating" });
    const job = as(() => repo.createJob({ kind: "image", targetId: img.id, promptId: "pi", status: "running", samplerNode: "sample", workflowName: "Qwen", label: img.name, whereLabel: p.name, remoteInputs: [], meta: {} }));
    repo.updateResource(img.id, { jobId: job.id });
    fake.finish("pi", "img.png", makeImage(path.join(dir(), "g.png"), "1344x736"));
    fake.onDownload = () => repo.deleteResource(img.id);
    await settle(job.id);
    expect(repo.getJob(job.id)!.status).toBe("success");
    expect(monthUsage(u.id)).toEqual({ videoSec: 0, images: 0 });
  });
});

describe("tracker — review fixes", () => {
  it("I1: a stale reconcile snapshot does not fail a job another pass just finalized", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const a = segmentJob("pA");
    const b = segmentJob("pB");
    vi.setSystemTime(Date.now() + 60_000);
    fake.pending = [];
    fake.finish("pA", "a.mp4", makeVideo(path.join(dir(), "a.mp4")));
    fake.finish("pB", "b.mp4", makeVideo(path.join(dir(), "b.mp4")));
    let hooked = false;
    fake.onHistory = async (id) => { if (id === "pA" && !hooked) { hooked = true; await settle(b.job.id); } };
    await reconcile();
    expect(repo.getJob(b.job.id)!.status).toBe("success");
    expect(repo.getSegment(b.s.id)!.status).toBe("done");
    expect(repo.getJob(a.job.id)!.status).toBe("success");
  });

  it("I1: terminal transitions are one-shot — a late failJob cannot overwrite a finished job", async () => {
    const { s, job } = segmentJob();
    fake.finish("p1", "ok.mp4", makeVideo(path.join(dir(), "ok.mp4")));
    await settle(job.id);
    const { failJob } = await import("./finalize");
    await failJob(job, "late failure", fake.asClient());
    expect(repo.getJob(job.id)!.status).toBe("success");
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", error: null });
  });

  it("I2: a network error while downloading keeps the job active and the history intact", async () => {
    const { s, job } = segmentJob();
    fake.finish("p1", "big.mp4", makeVideo(path.join(dir(), "big.mp4")));
    fake.failDownloads = true;
    await settle(job.id);
    expect(repo.getJob(job.id)!.status).toBe("queued");
    expect(repo.getSegment(s.id)!.status).toBe("running");
    expect(fake.calls.some((c) => c.method === "deleteHistory")).toBe(false);
    const segs = fs.existsSync(dataPath("files/segments")) ? fs.readdirSync(dataPath("files/segments")) : [];
    expect(segs.filter((f) => f.startsWith(`${s.id}_${job.id}`))).toEqual([]);
    fake.failDownloads = false;
    await settle(job.id);
    expect(repo.getSegment(s.id)!.status).toBe("done");
  });

  it("I6: a failed re-roll keeps the previous take playable", async () => {
    const { s, job } = segmentJob();
    repo.updateSegment(s.id, { outputFile: "files/segments/old.mp4", genDims: "1280×720" });
    handleMessage({ type: "execution_error", data: { prompt_id: "p1", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", outputFile: "files/segments/old.mp4", error: "VAEDecode CUDA out of memory" });
  });

  it("M2: cancel interrupts a job ComfyUI is running even if the DB still says queued, deleting pending first", async () => {
    const { job } = segmentJob("pq");
    fake.running = ["pq"];
    await cancelJob(job.id);
    const order = fake.calls.map((c) => c.method).filter((m) => m === "deletePending" || m === "interrupt");
    expect(order).toEqual(["deletePending", "interrupt"]);
    expect(fake.calls.find((c) => c.method === "interrupt")!.args[0]).toBe("pq");
  });
});

describe("后处理 jobs (design v24)", () => {
  function postJob(promptId = "pp1", source: Partial<Parameters<typeof repo.createTake>[0]> = {}) {
    const v = repo.createVideo({ name: "雨夜", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    const t = repo.createTake({ segmentId: s.id, jobId: null, file: "files/segments/src.mp4", thumb: null, prompt: "雨夜追踪", mode: "text", model: "turbo", durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 7, createdAt: 1, ...source });
    repo.updateSegment(s.id, { status: "done" });
    repo.pickTake(s.id, t.id);
    const job = repo.createJob({ kind: "post", targetId: s.id, promptId, status: "queued", samplerNode: "svSample", workflowName: "后处理 · SeedVR2 ×2", label: "01 片段 1 · SeedVR2 ×2", whereLabel: v.name, remoteInputs: ["h3v_x_src.mp4"], meta: { sourceTakeId: t.id, post: "SeedVR2 ×2", genDims: "2560×1440" } });
    return { s, t, job };
  }
  it("adds the upscaled take after its source and uses it for export", async () => {
    const { s, t, job } = postJob("pp1", { sentPrompt: "<Picture 1> 雨夜追踪" });
    fake.finish("pp1", "up.mp4", makeVideo(path.join(dir(), "up.mp4"), { size: "640x360" }));
    await settle(job.id);
    const takes = repo.listTakesForSegment(s.id);
    expect(takes).toHaveLength(2);
    expect(takes[1]).toMatchObject({
      jobId: job.id, post: "SeedVR2 ×2", sourceTakeId: t.id, baseDims: "1280×720", genDims: "640×360", genSig: "m0|r0", genRatio: "16:9", genRes: "720P",
      prompt: "雨夜追踪", sentPrompt: "<Picture 1> 雨夜追踪", seed: 7, durationSec: 5,
    });
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", takeId: takes[1].id, genPost: "SeedVR2 ×2", genBaseDims: "1280×720" });
  });
  it("an upscaled take keeps its source's generation-parameter signature", async () => {
    const { s, job } = postJob("pp9", { paramSig: "sig-src" });
    fake.finish("pp9", "up9.mp4", makeVideo(path.join(dir(), "up9.mp4"), { size: "640x360" }));
    await settle(job.id);
    expect(repo.listTakesForSegment(s.id)[1].paramSig).toBe("sig-src");
  });
  it("upscaling an upscaled take keeps the size it was generated at", async () => {
    const { s, job } = postJob("pp1", { genDims: "2560×1440", post: "SeedVR2 ×2", baseDims: "1280×720" });
    fake.finish("pp1", "up.mp4", makeVideo(path.join(dir(), "up.mp4"), { size: "640x360" }));
    await settle(job.id);
    expect(repo.listTakesForSegment(s.id)[1].baseDims).toBe("1280×720");
  });
  it("keeps a newer pick: the upscaled take only joins the history", async () => {
    const { s, t, job } = postJob();
    const { id: _source, ...copy } = t;
    const newer = repo.createTake({ ...copy, jobId: "jb_new", createdAt: 2 });
    repo.pickTake(s.id, newer.id);
    fake.finish("pp1", "up.mp4", makeVideo(path.join(dir(), "up.mp4"), { size: "640x360" }));
    await settle(job.id);
    expect(repo.getSegment(s.id)!.takeId).toBe(newer.id);
    expect(repo.listTakesForSegment(s.id)).toHaveLength(3);
  });
  it("插帧: the new take runs at the job's frame rate, and the segment uses it at that rate", async () => {
    const { s, t: take, job } = postJob("pf");
    repo.updateJob(job.id, { meta: { sourceTakeId: take.id, post: "48fps", genDims: "1280×720", fps: 48 } });
    expect(take.fps).toBe(24);
    fake.finish("pf", "f.mp4", makeVideo(path.join(dir(), "f.mp4"), { size: "1280x720" }));
    await settle(job.id);
    const t = repo.listTakesForSegment(s.id).at(-1)!;
    expect(t).toMatchObject({ post: "48fps", fps: 48, sourceTakeId: take.id });
    expect(repo.getSegment(s.id)).toMatchObject({ takeId: t.id, genFps: 48 });
  });
  it("a failed or cancelled upscale leaves the segment as it was", async () => {
    const { s, job } = postJob();
    handleMessage({ type: "execution_error", data: { prompt_id: "pp1", node_type: "KSampler", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(repo.getSegment(s.id)).toMatchObject({ status: "done", error: null });
    const second = postJob("pp2");
    await cancelJob(second.job.id);
    expect(repo.getJob(second.job.id)!.status).toBe("cancelled");
    expect(repo.getSegment(second.s.id)).toMatchObject({ status: "done", error: null });
  });
});


describe("tracker debug log (H3V_DEBUG=1)", () => {
  restoreDebugLog();
  const ws = (out: string[]) => out.filter((l) => l.startsWith("ws "));

  it("logs the job's ComfyUI events, sampler steps only", async () => {
    const { job } = segmentJob();
    const out = captureDebugLog();
    handleMessage({ type: "execution_start", data: { prompt_id: "p1" } });
    handleMessage({ type: "executing", data: { prompt_id: "p1", node: "sample" } });
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "sample", value: 4, max: 8 } });
    handleMessage({ type: "progress", data: { prompt_id: "p1", node: "vae", value: 1, max: 3 } });
    handleMessage({ type: "progress_state", data: { prompt_id: "p1", nodes: {} } }); // per-node state, every node: not logged
    handleMessage({ type: "execution_error", data: { prompt_id: "p1", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(job.id)!.status).toBe("error"));
    expect(ws(out)).toEqual([
      `ws      ${job.id} execution_start`,
      `ws      ${job.id} executing sample`,
      `ws      ${job.id} sample step 4/8`,
      `ws      ${job.id} execution_error VAEDecode: CUDA out of memory`,
    ]);
  });

  it("logs outputs it downloads and a download it will retry", async () => {
    const { job } = segmentJob();
    fake.finish("p1", "big.mp4", makeVideo(path.join(dir(), "big.mp4")));
    fake.failDownloads = true;
    const out = captureDebugLog();
    await settle(job.id);
    expect(out).toEqual([
      `job     ${job.id} outputs: big.mp4`,
      `job     ${job.id} download failed (try 1/5, will retry): ComfyUI 未连接：download reset`,
    ]);
  });
});

describe("tracker — two platforms on one data dir (2026-10-27: an orphaned dev server kept tracking)", () => {
  it("a second finalize of the same job never deletes the take the first one kept", async () => {
    const { finalizeJob } = await import("./finalize");
    const { s, job } = segmentJob();
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    const client = fake.asClient();
    const entry = (await client.history("p1"))!;
    await Promise.all([finalizeJob(job, entry, client), finalizeJob(job, entry, client)]);
    const seg = repo.getSegment(s.id)!;
    expect(repo.listTakesForSegment(s.id)).toHaveLength(1);
    expect(fs.existsSync(dataPath(seg.outputFile!))).toBe(true);
    expect(fs.existsSync(dataPath(seg.thumb!))).toBe(true);
  });
});

describe("tracker — the workflow a take is made with (2026-10-28)", () => {
  it("the take keeps the job's workflow name, recipe and graph; a failed job's graph is dropped", async () => {
    const { s, job } = segmentJob();
    repo.saveWorkflowGraph(job.id, { sample: { class_type: "KSampler", inputs: { seed: 1 } } });
    repo.updateJob(job.id, { meta: { ...job.meta, recipe: "Fast · FastH3 V2" } });
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    await settle(job.id);
    expect(repo.listTakesForSegment(s.id)[0]).toMatchObject({ workflowName: job.workflowName, recipe: "Fast · FastH3 V2", workflowGraph: job.id });
    expect(repo.getWorkflowGraph(job.id)).toEqual({ sample: { class_type: "KSampler", inputs: { seed: 1 } } });
    const { job: bad } = segmentJob("p2");
    repo.saveWorkflowGraph(bad.id, {});
    handleMessage({ type: "execution_error", data: { prompt_id: "p2", node_type: "VAEDecode", exception_message: "CUDA out of memory" } });
    await vi.waitFor(() => expect(repo.getJob(bad.id)!.status).toBe("error"));
    expect(repo.getWorkflowGraph(bad.id)).toBeUndefined();
    expect(repo.getWorkflowGraph(job.id)).toBeDefined();
  });
  it("a job queued before graphs were kept makes a take with no graph link", async () => {
    const { s, job } = segmentJob();
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    await settle(job.id);
    expect(repo.listTakesForSegment(s.id)[0]).toMatchObject({ workflowName: job.workflowName, workflowGraph: null });
  });
  it("deleting a segment drops the graphs only its takes used", async () => {
    const { s, job } = segmentJob();
    repo.saveWorkflowGraph(job.id, {});
    fake.finish("p1", "jb_00001_.mp4", makeVideo(path.join(dir(), "fx.mp4"), { size: "1280x720" }));
    await settle(job.id);
    await removeSegment(s.id);
    expect(repo.getWorkflowGraph(job.id)).toBeUndefined();
  });
});
