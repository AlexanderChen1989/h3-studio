import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import * as repo from "../repo";
import type { JobMeta } from "../types";
import { buildSegmentGraph, type SegmentGraphArgs } from "../workflows/h3";
import { DRAMA3, H3, MING } from "../workflows/models";
import { FREE_NODE, setComfyClientFactory } from "./client";
import { beforeQueue, checkMemory, memoryRisk, memoryStatus, modelFiles, resetMemoryForTests } from "./memory";

useTempDataDir();
const GiB = 2 ** 30;
const seg: SegmentGraphArgs = { mode: "text", model: "turbo", prompt: "雨夜", width: 1280, height: 736, durationSec: 5, seed: 1, outputPrefix: "h3v/x" };
const text = buildSegmentGraph(seg).workflow;
const ref = buildSegmentGraph({ ...seg, mode: "ref", refs: { images: ["a.png"], videos: [], audios: [] } }).workflow;
const frees = (f: FakeComfy) => f.calls.filter((c) => c.method === "free").length;

let fake: FakeComfy;
beforeEach(() => { fake = new FakeComfy("http://c:8188"); setComfyClientFactory(() => fake.asClient()); resetMemoryForTests(); vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => vi.useRealTimers());

describe("model files", () => {
  it("are the weights a workflow loads: base model, text encoder, VAEs; not the LoRAs patched onto them", () => {
    const files = modelFiles(text);
    expect(files).toEqual(expect.arrayContaining([H3.fl2va, H3.textEncoder, H3.videoVae, H3.audioVae]));
    expect(files).not.toContain(H3.i2vTurboLora);
    expect(modelFiles(ref)).toContain(H3.ref2va);
  });
});

describe("free before a model switch", () => {
  const queuedFrees = (f: FakeComfy) => f.prompts.filter((q) => Object.values(q.workflow).some((n) => n.class_type === FREE_NODE));

  it("queues a memory free ahead of a job that loads models the jobs queued since the last free did not", async () => {
    await beforeQueue(fake.asClient(), text);
    await beforeQueue(fake.asClient(), text);
    expect(queuedFrees(fake)).toHaveLength(0); // the first job (nothing known yet) and the same models again
    await beforeQueue(fake.asClient(), ref);
    // 文生 (FL2VA) → 引用 (REF2VA): both 21 GB models would stay in RAM. A /free would only act once the prompt running
    // now ends, however many jobs are queued behind it; a queued free acts right where the switch is.
    expect(queuedFrees(fake)).toHaveLength(1);
    expect(frees(fake)).toBe(0);
    expect(memoryStatus("http://c:8188").lastFree).toMatchObject({ at: Date.now(), reason: "换模型" });
    await beforeQueue(fake.asClient(), text);
    expect(queuedFrees(fake)).toHaveLength(2);
    expect(fake.calls.filter((c) => c.method === "hasNode")).toHaveLength(1); // asked once per server
    expect(new Set(queuedFrees(fake).map((q) => JSON.stringify(q.workflow))).size).toBe(2); // never cached by ComfyUI
  });

  it("lets light models (Ming 0.5b TTS) load beside the others: no free going to them or back", async () => {
    const ming = { m: { class_type: "UNETLoader", inputs: { unet_name: MING.tts, weight_dtype: "default" } }, v: { class_type: "VAELoader", inputs: { vae_name: MING.vae } } };
    const drama = { m: { class_type: "Drama3Loader", inputs: { model_name: DRAMA3.model } }, c: { class_type: "Drama3CodecLoader", inputs: { codec_name: DRAMA3.codec } } };
    await beforeQueue(fake.asClient(), ming); // a dialogue first: nothing heavy is loaded yet
    await beforeQueue(fake.asClient(), text);
    await beforeQueue(fake.asClient(), ming); // video → dialogue → video, as segments alternate
    await beforeQueue(fake.asClient(), text);
    expect(queuedFrees(fake)).toHaveLength(0);
    await beforeQueue(fake.asClient(), drama); // Drama 3 pins ~39 GB: it never shares RAM with a video model
    await beforeQueue(fake.asClient(), text);
    expect(queuedFrees(fake)).toHaveLength(2);
  });

  it("falls back to /free on a ComfyUI without the node", async () => {
    fake.nodes.clear();
    await beforeQueue(fake.asClient(), text);
    await beforeQueue(fake.asClient(), ref);
    expect(queuedFrees(fake)).toHaveLength(0);
    expect(frees(fake)).toBe(1);
  });

  it("clears a queued free's history once it has run", async () => {
    await beforeQueue(fake.asClient(), text);
    await beforeQueue(fake.asClient(), ref);
    const [id] = fake.frees;
    await checkMemory(["http://c:8188"]);
    expect(fake.calls.some((c) => c.method === "deleteHistory")).toBe(false); // still queued
    fake.pending = fake.pending.filter((p) => p !== id);
    vi.setSystemTime(Date.now() + 15_000);
    await checkMemory(["http://c:8188"]);
    expect(fake.calls.filter((c) => c.method === "deleteHistory").map((c) => c.args[0])).toEqual([id]);
  });

  it("is best effort: a ComfyUI that does not answer still gets the job (which then reports the error)", async () => {
    await beforeQueue(fake.asClient(), text);
    fake.online = false;
    await expect(beforeQueue(fake.asClient(), ref)).resolves.toBeUndefined();
  });
});

describe("memory checks", () => {
  it("reads each server's memory and queue every 15 s", async () => {
    fake.running = ["x"];
    await checkMemory(["http://c:8188"]);
    expect(memoryStatus("http://c:8188").stats).toEqual({ ramTotal: 85 * GiB, ramFree: 60 * GiB, vramTotal: 32 * GiB, vramFree: 30 * GiB, running: 1, pending: 0, at: Date.now() });
    await checkMemory(["http://c:8188"]);
    expect(fake.calls.filter((c) => c.method === "systemStats")).toHaveLength(1);
    vi.setSystemTime(Date.now() + 15_000);
    await checkMemory(["http://c:8188"]);
    expect(fake.calls.filter((c) => c.method === "systemStats")).toHaveLength(2);
  });

  it("frees a server idle for 10 minutes once, then again only after it has been busy", async () => {
    const t0 = Date.now();
    fake.running = ["x"];
    await checkMemory(["http://c:8188"]);
    fake.running = [];
    for (const m of [1, 5, 9.5]) { vi.setSystemTime(t0 + m * 60_000); await checkMemory(["http://c:8188"]); }
    expect(frees(fake)).toBe(0);
    vi.setSystemTime(t0 + 10 * 60_000);
    await checkMemory(["http://c:8188"]);
    expect(frees(fake)).toBe(1);
    expect(memoryStatus("http://c:8188").lastFree?.reason).toBe("空闲 10 分钟");
    vi.setSystemTime(t0 + 30 * 60_000);
    await checkMemory(["http://c:8188"]);
    expect(frees(fake)).toBe(1);
    await beforeQueue(fake.asClient(), text); // a job counts as busy even when it ran between two checks
    vi.setSystemTime(t0 + 41 * 60_000);
    await checkMemory(["http://c:8188"]);
    expect(frees(fake)).toBe(2);
  });

  it("frees idle servers when the machine runs low on RAM (< 16 GB), at most every 2 minutes; never a busy one", async () => {
    const t0 = Date.now();
    const busy = new FakeComfy("http://c:8288");
    setComfyClientFactory((url) => (url === busy.base ? busy : fake).asClient());
    busy.running = ["big"];
    fake.stats.ramFree = busy.stats.ramFree = 10 * GiB;
    await checkMemory(["http://c:8188", "http://c:8288"]);
    expect([frees(fake), frees(busy)]).toEqual([1, 0]);
    expect(memoryStatus("http://c:8188").lastFree?.reason).toBe("内存不足（剩余 10.0 GB）");
    vi.setSystemTime(t0 + 60_000);
    await checkMemory(["http://c:8188", "http://c:8288"]);
    expect(frees(fake)).toBe(1);
    vi.setSystemTime(t0 + 120_000);
    await checkMemory(["http://c:8188", "http://c:8288"]);
    expect([frees(fake), frees(busy)]).toEqual([2, 0]);
  });

  it("checks a busy server every 5 s (to catch a job's peak), an idle one every 15 s", async () => {
    const stats = () => fake.calls.filter((c) => c.method === "systemStats").length;
    fake.running = ["x"];
    await checkMemory(["http://c:8188"]);
    vi.setSystemTime(Date.now() + 5_000);
    await checkMemory(["http://c:8188"]);
    expect(stats()).toBe(2);
    fake.running = [];
    vi.setSystemTime(Date.now() + 5_000);
    await checkMemory(["http://c:8188"]); // still counted from the busy check before it
    vi.setSystemTime(Date.now() + 5_000);
    await checkMemory(["http://c:8188"]);
    expect(stats()).toBe(3);
  });

  it("an unreachable server has no stats until it answers again", async () => {
    await checkMemory(["http://c:8188"]);
    fake.online = false;
    vi.setSystemTime(Date.now() + 15_000);
    await checkMemory(["http://c:8188"]);
    expect(memoryStatus("http://c:8188").stats).toBeUndefined();
  });
});

/** A finished segment job on `comfyUrl` whose run took the machine down to `minFree` of 85 GB. */
function pastSegment(genDims: string, durationSec: number, minFreeGB: number | null, comfyUrl = "http://c:8188", promptId = `p${Math.random()}`) {
  const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
  const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec });
  const meta: JobMeta = { genDims, durationSec, ...(minFreeGB === null ? {} : { mem: { total: 85 * GiB, minFree: minFreeGB * GiB } }) };
  return repo.createJob({ kind: "segment", targetId: s.id, promptId, status: "success", samplerNode: "sample", workflowName: "H3", label: "01", whereLabel: "v", remoteInputs: [], meta, comfyUrl });
}

describe("memory of each job", () => {
  it("records the machine's lowest free RAM while a job of ours runs", async () => {
    const job = pastSegment("1280×720", 15, null, "http://c:8188", "run1");
    repo.updateJob(job.id, { status: "running" });
    fake.running = ["run1"];
    fake.stats.ramFree = 30 * GiB;
    await checkMemory(["http://c:8188"]);
    expect(repo.getJob(job.id)!.meta.mem).toEqual({ total: 85 * GiB, minFree: 30 * GiB });
    for (const free of [12, 40]) {
      vi.setSystemTime(Date.now() + 5_000);
      fake.stats.ramFree = free * GiB;
      await checkMemory(["http://c:8188"]);
    }
    expect(repo.getJob(job.id)!.meta).toMatchObject({ genDims: "1280×720", mem: { total: 85 * GiB, minFree: 12 * GiB } });
  });
});

describe("memory risk of a segment", () => {
  it("warns when comparable segments (about as many frames × pixels, same ComfyUI) took the machine to ≥ 90% of its RAM", () => {
    pastSegment("1280×720", 15, 6);
    pastSegment("1280×720", 14, 5);
    expect(memoryRisk("http://c:8188", "1280×720", 15)).toEqual({ peakUsed: 79.5 * GiB, total: 85 * GiB, jobs: 2 });
    expect(memoryRisk("http://c:8188/", "1280×720", 13)).not.toBeNull();
    expect(memoryRisk("http://c:8188", "854×480", 15)).toBeNull(); // far lighter: not comparable
    expect(memoryRisk("http://c:8188", "1280×720", 5)).toBeNull();
    expect(memoryRisk("http://other:8188", "1280×720", 15)).toBeNull();
  });

  it("goes by the median of the last five comparable runs, so one bad run alone does not warn", () => {
    pastSegment("1280×720", 15, 4);
    for (let i = 0; i < 4; i++) pastSegment("1280×720", 15, 30);
    expect(memoryRisk("http://c:8188", "1280×720", 15)).toBeNull();
    for (let i = 0; i < 3; i++) pastSegment("1280×720", 15, 3);
    expect(memoryRisk("http://c:8188", "1280×720", 15)).toMatchObject({ jobs: 5, peakUsed: 82 * GiB });
  });

  it("says nothing without comparable runs on record", () => {
    pastSegment("1280×720", 15, null);
    expect(memoryRisk("http://c:8188", "1280×720", 15)).toBeNull();
  });
});
