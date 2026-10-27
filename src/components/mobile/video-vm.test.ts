import { describe, expect, it } from "vitest";
import { paramSig } from "@/lib/param-sig";
import type { Video } from "@/lib/types";
import { outputLabel } from "../vm";
import { done, job, seg, take, V } from "./fixtures";
import { badText, exportDefaults, exportView, pickedTake, postDefaultScale, postView, segModified, specView, takeRows } from "./video-vm";

const wide: Video = { ...V, ratio: "21:9" };

describe("已修改 · 不一致 (round 3)", () => {
  it("a take is 已修改 once what it was generated from changes; takes without a signature never are", () => {
    const s = done(0, { prompt: "雨夜" });
    const t = take(s, { paramSig: paramSig(s, "雨夜") });
    const s1 = { ...s, takeId: t.id };
    expect(segModified(s1, [t], true)).toBe(false);
    expect(segModified({ ...s1, prompt: "雨夜，回头" }, [t], true)).toBe(true);
    expect(segModified({ ...s1, durationSec: 8 }, [t], true)).toBe(true);
    expect(segModified({ ...s1, prompt: "改了" }, [{ ...t, paramSig: null }], true)).toBe(false);
    // A rewrite in use is what was generated from.
    const rw = { ...s1, rewrite: { text: "改写稿", model: "m", meta: "m", warnings: [], use: "rw" as const } };
    expect(segModified(rw, [{ ...t, paramSig: paramSig(s, "改写稿") }], true)).toBe(false);
    expect(segModified(rw, [{ ...t, paramSig: paramSig(s, "改写稿") }], false)).toBe(true);
  });

  it("改用原文生成 on an outdated 改写稿: the take from the 原文 is not 已修改 while the 改写稿 stays outdated (final review)", () => {
    const s = done(0, { prompt: "雨夜", rewrite: { text: "改写稿", model: "m", meta: "m", warnings: [], use: "rw" as const } });
    const t = take(s, { paramSig: paramSig(s, "雨夜") });
    const s1 = { ...s, takeId: t.id };
    expect(segModified(s1, [t], true, true)).toBe(false);
    // Once the 改写稿 is current again, generating would use it: the 原文 take is behind.
    expect(segModified(s1, [t], true, false)).toBe(true);
    expect(segModified({ ...s1, prompt: "雨夜，回头" }, [t], true, true)).toBe(true);
  });

  it("names why a take no longer matches the video (闭环 04)", () => {
    const s = done(0);
    expect(badText(s, V, 0)).toBeNull();
    expect(badText(s, wide, 0)).toBe(`拼接版本是 ${outputLabel(V)}，视频当前是 ${outputLabel(wide)}，导出前需要重新生成。`);
    const refined: Video = { ...V, refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } };
    expect(badText({ ...s, genDims: outputLabel(refined) }, refined, 0)).toBe("拼接版本的 Motion / Refine 与视频当前设置不同（片段顺序变化也会影响衔接），导出前需要重新生成。");
  });

  it("the picked take and its vN", () => {
    const s = done(0);
    const t1 = take(s), t2 = take(s);
    expect(pickedTake(s, [t1, t2])).toMatchObject({ take: { id: t2.id }, label: "v2" });
    expect(pickedTake({ ...s, takeId: t1.id }, [t1, t2])).toMatchObject({ take: { id: t1.id }, label: "v1" });
    expect(pickedTake(seg(), [])).toBeNull();
  });
});

describe("输出设置 (round 3)", () => {
  it("counts the finished segments that no longer match, their seconds, and those generating with the old settings", () => {
    const a = done(0), b = done(1, { durationSec: 8 }), c = seg({ position: 2, status: "running" });
    const running = job({ targetId: c.id, meta: { durationSec: 5, genDims: outputLabel(V), genSig: "m0|r0" } });
    expect(specView(V, [a, b, c], [running])).toEqual({ offIds: [], offSec: 0, runOff: 0 });
    expect(specView(wide, [a, b, c], [running])).toEqual({ offIds: [a.id, b.id], offSec: 13, runOff: 1 });
  });
});

describe("导出拼接 (round 3)", () => {
  const mk = () => {
    const a = done(0, { name: "开场" }), b = done(1, { name: "追逐", durationSec: 8 }), c = seg({ position: 2, name: "收尾", status: "running" });
    return { a, b, c, segs: [a, b, c], takes: [take(a), take(b)] };
  };
  it("checks the finished, matching segments by default", () => {
    const { a, b, segs } = mk();
    expect(exportDefaults(V, segs)).toEqual({ [a.id]: true, [b.id]: true });
    expect(exportDefaults(wide, segs)).toEqual({});
  });
  it("rows in the chosen order, with notes; the total takes off 0.5 s per transition", () => {
    const { a, b, c, segs, takes } = mk();
    const v = exportView({ video: V, segs, takes, order: [b.id, a.id, c.id], sel: exportDefaults(V, segs), transition: "fade", rewriteOn: true });
    expect(v.rows.map((r) => [r.idx, r.name, r.on, r.note])).toEqual([["02", "追逐", true, "v1 · 8 秒"], ["01", "开场", true, "v1 · 5 秒"], ["03", "收尾", false, "生成中 · 不可导出"]]);
    expect(v.chosen).toEqual([b.id, a.id]);
    expect(v.totalSec).toBe(12.5);
    expect(v.blocked).toBeNull();
    expect(v.allOn).toBe(true);
    expect(exportView({ video: V, segs, takes, order: [], sel: exportDefaults(V, segs), transition: "none", rewriteOn: true }).totalSec).toBe(13);
  });
  it("a checked segment that no longer matches blocks the export; 已修改 ones are counted", () => {
    const { a, b, segs, takes } = mk();
    const v = exportView({ video: wide, segs, takes, order: [], sel: { [a.id]: true }, transition: "none", rewriteOn: true });
    expect(v.badIds).toEqual([a.id]);
    expect(v.rows[0]).toMatchObject({ note: "与视频当前设置不一致", danger: true });
    expect(v.blocked).toBe("1 个勾选的片段与视频当前设置不一致");
    const sig = [{ ...takes[0], paramSig: paramSig(a, "旧的") }, takes[1]];
    const m = exportView({ video: V, segs, takes: sig, order: [], sel: { [a.id]: true, [b.id]: true }, transition: "none", rewriteOn: true });
    expect(m.modN).toBe(1);
    expect(m.rows[0].note).toBe("v1 · 5 秒 · 已修改");
    expect(exportView({ video: V, segs, takes, order: [], sel: {}, transition: "none", rewriteOn: true }).blocked).toBe("请至少勾选一个已完成片段");
  });
  it("refuses takes at different frame rates", () => {
    const { a, b, segs, takes } = mk();
    const fps = segs.map((s) => (s.id === b.id ? { ...s, genFps: 48 } : s));
    expect(exportView({ video: V, segs: fps, takes, order: [], sel: { [a.id]: true, [b.id]: true }, transition: "none", rewriteOn: true }).blocked).toBe("所选片段帧率不一致（部分做过插帧），只选同一帧率的片段");
  });
});

describe("历史版本 (round 3)", () => {
  it("lists takes newest first, the picked one marked, upscales with their source", () => {
    const s = done(0);
    const t1 = take(s, { createdAt: 1 }), t2 = take(s, { createdAt: 2, post: "SeedVR2 ×2", sourceTakeId: t1.id, genDims: "2560×1440", baseDims: outputLabel(V) });
    const rows = takeRows({ ...s, takeId: t1.id }, V, 0, [t1, t2], 3);
    expect(rows.map((r) => [r.label, r.on, r.latest, r.bad, r.sub])).toEqual([["v2", false, true, false, "SeedVR2 ×2 · 基于 v1"], ["v1", true, false, false, "文字 · MiniMax H3 Fast 生成"]]);
    expect(rows[1].meta).toMatch(/ · 1280×720 · 5 秒$/);
    expect(takeRows(s, wide, 0, [t1], 3)[0].bad).toBe(true);
  });
});

describe("后处理 · SeedVR2 (round 3)", () => {
  it("rows for finished segments with a take; those queued for an upscale cannot be picked again", () => {
    const a = done(0, { name: "开场" }), b = done(1, { name: "追逐" }), c = seg({ position: 2 });
    const takes = [take(a), take(b)];
    const v = postView({ video: V, segs: [a, b, c], takes, jobs: [job({ kind: "post", targetId: b.id })], sel: { [a.id]: true, [b.id]: true }, scale: 2 });
    expect(v.rows.map((r) => [r.idx, r.queued, r.on, r.sub])).toEqual([["01", false, true, "v1 · 1280×720 → 2560×1440"], ["02", true, false, "超分排队中 · v1 · 1280×720 → 2560×1440"]]);
    expect(v.chosen).toEqual([a.id]);
    expect(v.allOn).toBe(true);
  });
  it("scales above 2K are off; the default is the smaller of ×2 and 1080p, as a listed scale", () => {
    const a = done(0);
    const v = postView({ video: V, segs: [a], takes: [take(a)], jobs: [], sel: {}, scale: 2 });
    expect(v.scales).toEqual([{ k: 1.5, ok: true }, { k: 2, ok: true }, { k: 3, ok: false }, { k: 4, ok: false }]);
    expect(postDefaultScale(v.rows)).toBe(1.5);
  });
});

describe("历史版本 · 工作流 (2026-10-28)", () => {
  it("each take says which workflow made it, with the link to its graph when kept", () => {
    const s = done(0);
    const t1 = take(s, { workflowName: "H3 · 文生视频 · Fast · FastH3 V2", recipe: "Fast · FastH3 V2 · VSA", workflowGraph: "jb_1" });
    const t2 = take(s);
    const rows = takeRows({ ...s, takeId: t1.id }, V, 0, [t1, t2], 3);
    expect(rows.find((r) => r.id === t1.id)).toMatchObject({ workflow: "H3 · 文生视频 · Fast · FastH3 V2", graphUrl: `/api/takes/${t1.id}/workflow` });
    expect(rows.find((r) => r.id === t2.id)).toMatchObject({ workflow: null, graphUrl: null });
  });
});
