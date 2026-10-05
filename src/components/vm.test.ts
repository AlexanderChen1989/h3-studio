import { describe, expect, it } from "vitest";
import type { ActiveJob, Segment, Video } from "@/lib/types";
import { editorLayout, exportCheck, isStale, nameWidth, queueTasks, resourceUsage, segStatus, syncDraft, videoSummary } from "./vm";

const seg = (p: Partial<Segment>): Segment => ({ id: "s", videoId: "v", position: 1, name: "片段 1", mode: "text", model: "turbo", durationSec: 5, prompt: "", rewrite: null, firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, genRatio: null, genRes: null, genDims: null, error: null, jobId: null, seed: null, ...p });
const video: Video = { id: "v", name: "雨夜追踪 · 预告片", ratio: "16:9", res: "768P", createdAt: 0, packIds: [] };
const job = (p: Partial<ActiveJob>): ActiveJob => ({ id: "j", kind: "segment", targetId: "s", promptId: "abcdef123456", status: "queued", progress: 0, samplerNode: "sample", workflowName: "H3 · 文生视频 · Turbo", label: "01 片段 1", whereLabel: "雨夜", remoteInputs: [], meta: {}, error: null, createdAt: 1, startedAt: null, finishedAt: null, queuePos: null, ...p });

describe("view models", () => {
  it("keeps the user's draft while focused or while a save is in flight", () => {
    expect(syncDraft({ focused: true, draft: "abc", incoming: "ab", pending: null })).toBe("abc");
    expect(syncDraft({ focused: false, draft: "abc", incoming: "ab", pending: "abc" })).toBe("abc");
    expect(syncDraft({ focused: false, draft: "abc", incoming: "abc", pending: "abc" })).toBe("abc");
    expect(syncDraft({ focused: false, draft: "old", incoming: "server", pending: null })).toBe("server");
  });
  it("labels segment states like the design", () => {
    expect(segStatus(seg({ status: "done" })).label).toBe("已完成");
    expect(segStatus(seg({ status: "running" })).tagClass).toBe("tag tag-outline");
    expect(segStatus(seg({ status: "draft", stopped: true })).label).toBe("已终止");
    expect(segStatus(seg({ status: "failed" })).label).toBe("失败");
  });
  it("summarises videos and detects stale takes", () => {
    expect(videoSummary([seg({ status: "done" }), seg({ durationSec: 8 })])).toBe("2 个片段 · 已完成 1 · 0:13");
    expect(isStale(seg({ status: "done", genDims: "1344×768" }), video)).toBe(false);
    expect(isStale(seg({ status: "done", genDims: "2560×1440" }), video)).toBe(true);
    const c = exportCheck([seg({ id: "a", status: "done", genDims: "1344×768" }), seg({ id: "b", status: "done", genDims: "768×1344" })], video, ["a", "b"]);
    expect(c).toMatchObject({ mismatch: true, blocked: true, totalSec: 10 });
  });
  it("orders queue tasks by ComfyUI position", () => {
    const t = queueTasks([job({ id: "b", queuePos: 2 }), job({ id: "a", status: "running", queuePos: 0, progress: 47.5 }), job({ id: "c", queuePos: null })]);
    expect(t.map((x) => [x.jobId, x.stateLabel, x.isHead])).toEqual([["a", "执行中", true], ["b", "排队中 · 第 2 位", false], ["c", "排队中", false]]);
    expect(t[0]).toMatchObject({ progress: 48, pid: "#abcdef", kind: "片段" });
  });
  it("lists where a resource is used", () => {
    const segs = [seg({ id: "s1", mode: "ref", refs: ["r1"] }), seg({ id: "s2", mode: "frames", firstRes: "r1" }), seg({ id: "s3", mode: "text", refs: ["r1"] })];
    expect(resourceUsage("r1", [video], segs)).toEqual(["雨夜追踪 · 01", "雨夜追踪 · 02"]);
  });
  it("computes editor layouts and name widths", () => {
    expect(editorLayout("A", false, false).cols).toBe("288px minmax(0,1fr)");
    expect(editorLayout("A", true, false).cols).toBe("40px minmax(0,1fr)");
    expect(editorLayout("B", false, true)).toMatchObject({ cols: "40px minmax(0,1fr) 288px", tlRail: true });
    expect(nameWidth("未命名视频")).toBe(12);
  });
});
