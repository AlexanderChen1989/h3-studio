import { describe, expect, it } from "vitest";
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

  it("counts voice uses", () => {
    const v = repo.createVoice({ name: "阿离 · 清冷女声", lang: "中文普通话", refFile: "files/voices/x.wav", refText: "别回头", durationSec: 9, peaks: [0.5] });
    repo.addVoiceUses([v.id, v.id]);
    expect(repo.getVoice(v.id)!.uses).toBe(2);
  });
});

describe("videos — Motion / Refine", () => {
  it("defaults to Motion on and Refine off, stores updates, and segments keep the settings they were generated with", () => {
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    expect(v).toMatchObject({ motion: { ctx: 22, actx: 22 }, refine: { on: false, scale: 1.5, steps: 4, denoise: 0.3 } });
    const u = repo.updateVideo(v.id, { motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } })!;
    expect(repo.getVideo(v.id)).toMatchObject({ motion: { ctx: 39, actx: 22 }, refine: { on: true, scale: 2, steps: 6, denoise: 0.4 } });
    expect(u.refine.on).toBe(true);
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "turbo", durationSec: 5 });
    expect(s.genSig).toBeNull();
    expect(s.motion).toBe(true);
    expect(repo.updateSegment(s.id, { genSig: "m0|r2/6/0.4" })!.genSig).toBe("m0|r2/6/0.4");
  });
});
