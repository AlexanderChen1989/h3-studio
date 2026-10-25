import { describe, expect, it } from "vitest";
import type { Resource, Segment } from "@/lib/types";
import { cantGenerate, continuesTake, effectivePrompt, pickPatch } from "./pick";

const seg = (p: Partial<Segment>): Segment => ({ id: "s", videoId: "v", position: 1, name: "片段 1", mode: "frames", model: "standard", durationSec: 5, prompt: "", rewrite: null, firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, faceFix: false, sharpen: false, motion: true, genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null, genFps: null, refVoice: {}, swDismiss: false, ...p });
const res = (id: string, type: Resource["type"], status: Resource["status"] = "ready") => ({ id, type, status, name: `${id}.x` }) as Resource;

describe("pickPatch", () => {
  it("fills first then last frame, honouring a focused slot", () => {
    expect(pickPatch(seg({}), res("a", "image"), null)).toMatchObject({ patch: { firstRes: "a" }, toast: "已设为首帧：a.x" });
    expect(pickPatch(seg({ firstRes: "a" }), res("b", "image"), null)).toMatchObject({ patch: { lastRes: "b" }, toast: "已设为尾帧：b.x" });
    expect(pickPatch(seg({ firstRes: "a", lastRes: "b" }), res("c", "image"), "first")).toMatchObject({ patch: { firstRes: "c" } });
    // continuing the previous take, the first frame is unused: a click fills the last frame unless 首帧 is focused
    expect(pickPatch(seg({}), res("a", "image"), null, undefined, [], true)).toMatchObject({ patch: { lastRes: "a" }, toast: "已设为尾帧：a.x" });
    expect(pickPatch(seg({}), res("a", "image"), "first", undefined, [], true)).toMatchObject({ patch: { firstRes: "a" } });
    expect(pickPatch(seg({}), res("v", "video"), null)).toEqual({ toast: "首尾帧仅支持图片" });
  });
  it("toggles refs with limits", () => {
    const r = seg({ mode: "ref", refs: ["a"] });
    expect(pickPatch(r, res("a", "image"), null)).toEqual({ patch: { refs: [] } });
    expect(pickPatch(r, res("b", "audio"), null)).toEqual({ patch: { refs: ["a", "b"] } });
    const refs = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
    expect(pickPatch(seg({ mode: "ref", refs: refs(9) }), res("x", "image"), null)).toEqual({ toast: "MiniMax H3 最多 9 个引用（全局主体 + 片段素材）" });
    // 全局主体 count toward the 9 (design v28)
    expect(pickPatch(seg({ mode: "ref", refs: refs(7) }), res("x", "image"), null, undefined, ["a", "b"])).toEqual({ toast: "MiniMax H3 最多 9 个引用（全局主体 + 片段素材）" });
    expect(pickPatch(seg({ mode: "ref", refs: refs(6) }), res("x", "image"), null, undefined, ["a", "b"])).toEqual({ patch: { refs: [...refs(6), "x"] } });
    // a 全局主体's image cannot also be a segment reference
    expect(pickPatch(seg({ mode: "ref", refs: [] }), res("b", "image"), null, undefined, ["a", "b"])).toEqual({ toast: "该图片已作为全局主体 @2 使用，不能再作为片段素材" });
    const three = (id: string) => res(id, "video");
    expect(pickPatch(seg({ mode: "ref", refs: ["v1", "v2", "v3"] }), three("v4"), null, (id) => three(id))).toEqual({ toast: "最多引用 3 段视频" });
    // 音色 are audio references too (design 2026-10-25): a 音色 can be picked, up to 3 audio in all
    const kind = (id: string) => res(id, id.startsWith("vo") ? "voice" : "audio");
    expect(pickPatch(seg({ mode: "ref", refs: ["a1", "vo1"] }), kind("vo2"), null, kind)).toEqual({ patch: { refs: ["a1", "vo1", "vo2"] } });
    expect(pickPatch(seg({ mode: "ref", refs: ["a1", "vo1", "a2"] }), kind("vo2"), null, kind)).toEqual({ toast: "音频引用最多 3 段" });
  });
  it("previews in text mode and refuses unfinished resources", () => {
    expect(pickPatch(seg({ mode: "text" }), res("a", "image"), null)).toEqual({ preview: true });
    expect(pickPatch(seg({ mode: "ref" }), res("a", "image", "generating"), null)).toEqual({ toast: "资源仍在生成中" });
  });
  it("decides when generation is possible", () => {
    expect(cantGenerate(seg({ mode: "text" }))).toBe(true);
    expect(cantGenerate(seg({ mode: "text", prompt: "x" }))).toBe(false);
    expect(cantGenerate(seg({ mode: "frames" }))).toBe(true);
    expect(cantGenerate(seg({ mode: "frames", firstRes: "a" }))).toBe(false);
    expect(cantGenerate(seg({ mode: "ref", refs: ["a"], status: "running" }))).toBe(false); // queues another, as in ComfyUI
    expect(cantGenerate(seg({ mode: "ref" }))).toBe(true);
    expect(cantGenerate(seg({ mode: "ref" }), true, 1)).toBe(false); // subjects alone are enough
    expect(cantGenerate(seg({ mode: "frames" }), true, 0, true)).toBe(false); // the previous take replaces the first frame
    expect(effectivePrompt(seg({ prompt: "orig", rewrite: { text: "rw", model: "m", meta: "", warnings: [], use: "rw" } }))).toBe("rw");
  });
});

describe("continuesTake", () => {
  it("is on when the segment keeps Motion and the previous segment has a finished take", () => {
    const done = seg({ status: "done", outputFile: "files/segments/a.mp4" });
    expect(continuesTake(seg({ motion: true }), 1, done)).toBe(true);
    expect(continuesTake(seg({ motion: true }), 0, done)).toBe(false);
    expect(continuesTake(seg({ motion: false }), 1, done)).toBe(false);
    expect(continuesTake(seg({ motion: true }), 1, seg({ status: "draft" }))).toBe(false);
    expect(continuesTake(seg({ motion: true }), 1, undefined)).toBe(false);
  });
});
