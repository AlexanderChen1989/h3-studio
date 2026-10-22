import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { FakeComfy } from "@/test/fake-comfy";
import { buildSegmentGraph, type SegmentGraphArgs } from "../workflows/h3";
import { H3 } from "../workflows/models";
import { setComfyClientFactory } from "./client";
import { beforeQueue, checkMemory, memoryStatus, modelFiles, resetMemoryForTests } from "./memory";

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
  it("asks ComfyUI to free memory before a job that loads models the last one there did not", async () => {
    await beforeQueue(fake.asClient(), text);
    await beforeQueue(fake.asClient(), text);
    expect(frees(fake)).toBe(0); // the first job (nothing known yet) and the same models again
    await beforeQueue(fake.asClient(), ref);
    expect(frees(fake)).toBe(1); // 文生 (FL2VA) → 引用 (REF2VA): both 21 GB models would stay in RAM
    expect(memoryStatus("http://c:8188").lastFree).toMatchObject({ at: Date.now(), reason: "换模型" });
    await beforeQueue(fake.asClient(), text);
    expect(frees(fake)).toBe(2);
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

  it("an unreachable server has no stats until it answers again", async () => {
    await checkMemory(["http://c:8188"]);
    fake.online = false;
    vi.setSystemTime(Date.now() + 15_000);
    await checkMemory(["http://c:8188"]);
    expect(memoryStatus("http://c:8188").stats).toBeUndefined();
  });
});
