import { describe, expect, it } from "vitest";
import type { ActiveJob, Segment, Video } from "@/lib/types";
import { DEF_MOTION, DEF_REFINE } from "@/lib/video-settings";
import { DEFAULT_WORKFLOWS } from "@/lib/recipes";
import { DEFAULT_LAYOUT, editorLayout, exportCheck, fsPick, isStale, latestOnly, liveLabels, outputLabel, previewResumeAt, resFloor, staleReason, nameWidth, queueTasks, resourceUsage, segmentJobs, segStatus, syncDraft, videoSummary } from "./vm";

const seg = (p: Partial<Segment>): Segment => ({ id: "s", videoId: "v", position: 1, name: "片段 1", mode: "text", model: "standard", durationSec: 5, prompt: "", rewrite: null, firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, faceFix: false, sharpen: false, motion: true, genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null, genFps: null, refVoice: {}, swDismiss: false, ...p });
const video: Video = { id: "v", name: "雨夜追踪 · 预告片", ratio: "16:9", res: "720P", ownerId: null, createdAt: 0, packIds: [], motion: DEF_MOTION, refine: DEF_REFINE };
const job = (p: Partial<ActiveJob>): ActiveJob => ({ id: "j", ownerId: null, comfyUrl: null, kind: "segment", targetId: "s", promptId: "abcdef123456", status: "queued", progress: 0, samplerNode: "sample", workflowName: "H3 · 文生视频 · Turbo", label: "01 片段 1", whereLabel: "雨夜", remoteInputs: [], meta: {}, error: null, createdAt: 1, startedAt: null, finishedAt: null, queuePos: null, ...p });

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
    expect(isStale(seg({ status: "done", genDims: "1280×720" }), video, 0)).toBe(false);
    expect(isStale(seg({ status: "done", genDims: "1344×768" }), video, 0)).toBe(true);
    const c = exportCheck([seg({ id: "a", status: "done", genDims: "1280×720" }), seg({ id: "b", status: "done", genDims: "768×1344" })], video, ["a", "b"]);
    expect(c).toMatchObject({ mismatch: true, blocked: true, totalSec: 10 });
    const f = exportCheck([seg({ id: "a", status: "done", genDims: "1280×720" }), seg({ id: "b", status: "done", genDims: "1280×720", genFps: 48 })], video, ["a", "b"]);
    expect(f).toMatchObject({ mismatch: false, fpsMismatch: true, blocked: true });
    expect(exportCheck([seg({ id: "b", status: "done", genDims: "1280×720", genFps: 48 })], video, ["b"])).toMatchObject({ fpsMismatch: false, blocked: false });
  });
  it("orders queue tasks by ComfyUI position", () => {
    const t = queueTasks([job({ id: "b", queuePos: 2 }), job({ id: "a", status: "running", queuePos: 0, progress: 47.5 }), job({ id: "c", queuePos: null })]);
    expect(t.map((x) => [x.jobId, x.stateLabel, x.isHead])).toEqual([["a", "执行中", true], ["b", "排队中 · 第 2 位", false], ["c", "排队中", false]]);
    expect(t[0]).toMatchObject({ progress: 48, pid: "#abcdef", kind: "片段" });
  });
  it("lists a segment's own generations, the one executing first, then in queue order", () => {
    const jobs = [
      job({ id: "q2", queuePos: 3, createdAt: 3 }), job({ id: "other", targetId: "t", status: "running", queuePos: 0 }),
      job({ id: "post", kind: "post", queuePos: 1 }), job({ id: "q1", queuePos: 2, createdAt: 2 }), job({ id: "run", status: "running", queuePos: 0, createdAt: 1 }),
    ];
    expect(segmentJobs(jobs, "s").map((j) => j.id)).toEqual(["run", "q1", "q2"]);
    expect(segmentJobs([job({ id: "b", createdAt: 2 }), job({ id: "a", createdAt: 1 })], "s").map((j) => j.id)).toEqual(["a", "b"]); // positions not known yet
    expect(segmentJobs([], "s")).toEqual([]);
  });
  it("lists where a resource is used", () => {
    const segs = [seg({ id: "s1", mode: "ref", refs: ["r1"] }), seg({ id: "s2", mode: "frames", firstRes: "r1" }), seg({ id: "s3", mode: "text", refs: ["r1"] })];
    expect(resourceUsage("r1", [video], segs)).toEqual(["雨夜追踪 · 01", "雨夜追踪 · 02"]);
  });
  it("computes editor layouts and name widths", () => {
    expect(DEFAULT_LAYOUT).toBe("B"); // 左侧分镜列表 · 右侧资源 until the browser remembers another choice
    expect(editorLayout("A", false, false).cols).toBe("288px minmax(0,1fr)");
    expect(editorLayout("A", true, false).cols).toBe("40px minmax(0,1fr)");
    expect(editorLayout("B", false, true)).toMatchObject({ cols: "40px minmax(0,1fr) 288px", tlRail: true });
    expect(nameWidth("未命名视频")).toBe(12);
  });
});

import { previewFacts, pseudoBars, resampleBars, resourceLive } from "./vm";
import type { Resource } from "@/lib/types";

describe("preview helpers", () => {
  it("makes deterministic waveform bars in 0.2–0.92", () => {
    const a = pseudoBars("rs_abc", 48);
    expect(a).toHaveLength(48);
    expect(pseudoBars("rs_abc", 48)).toEqual(a);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0.2);
    expect(Math.max(...a)).toBeLessThanOrEqual(0.92);
  });
  it("lists preview metadata in design order", () => {
    const r = { id: "r", packId: "p", type: "audio", source: "tts", name: "对话_夜色.flac", file: "f", thumb: null, width: null, height: null, durationSec: 4.2, status: "ready", jobId: null, createdAt: 0, meta: { workflow: "TTS · Ming 0.5B", voiceNames: "旁白 · 沉稳男声 / 阿离 · 清冷女声", text: "[旁白] 夜色" } } as Resource;
    expect(previewFacts(r, "配乐与音效")).toEqual([
      { k: "来源", v: "TTS（旧）" }, { k: "ComfyUI 工作流", v: "TTS · Ming 0.5B" }, { k: "音色", v: "旁白 · 沉稳男声 / 阿离 · 清冷女声" },
      { k: "合成文本", v: "[旁白] 夜色", scroll: true }, { k: "时长", v: "0:04" }, { k: "所属资源包", v: "配乐与音效" },
    ]);
  });
  it("lists a 音色's optional transcript and language (its 音色描述 has a box of its own)", () => {
    const r = { id: "vo", packId: "p", type: "voice", source: "design", name: "房东 · 慵懒中年女声", file: "f", thumb: null, width: null, height: null, durationSec: 7, status: "ready", jobId: null, createdAt: 0,
      description: "四十多岁的女性，慵懒沙哑", meta: { text: "这么晚了还往外跑。", lang: "中文普通话", voiceDesc: "四十多岁的女性，慵懒沙哑" } } as Resource;
    expect(previewFacts(r, "旁白与配角音色")).toEqual([
      { k: "来源", v: "AI 设计" }, { k: "逐字文本 · 可选", v: "这么晚了还往外跑。", scroll: true }, { k: "语言", v: "中文普通话" },
      { k: "时长", v: "0:07" }, { k: "所属资源包", v: "旁白与配角音色" },
    ]);
    const bare = { ...r, source: "upload", meta: { lang: "粤语" } } as Resource;
    expect(previewFacts(bare, "p").slice(0, 3)).toEqual([{ k: "来源", v: "上传" }, { k: "逐字文本 · 可选", v: "未填写" }, { k: "语言", v: "粤语" }]);
  });
  it("live view while a resource generates (design v10): waits for ComfyUI until sampling, then the real step", () => {
    expect(resourceLive(2, null)).toMatchObject({ wait: true });
    expect(resourceLive(40, { step: 4, total: 10 })).toEqual({ wait: false, step: "Step 4/10", blur: "blur(10px)", opacity: "0.61" });
    expect(resourceLive(40, null)).toMatchObject({ wait: false, step: "生成中" });
    expect(resourceLive(100, null)).toMatchObject({ blur: "blur(0px)", opacity: "1.00" });
  });
  it("marks free text (prompt / TTS text / error) as scrollable so a long prompt cannot stretch the dialog", () => {
    const r = { id: "r", packId: "p", type: "image", source: "comfy", name: "生成_01.png", file: "f", thumb: null, width: 1344, height: 736, durationSec: null, status: "failed", jobId: null, createdAt: 0, meta: { workflow: "Krea", prompt: "雨夜".repeat(200), error: "OOM" } } as Resource;
    expect(previewFacts(r, "p").filter((f) => f.scroll).map((f) => f.k)).toEqual(["提示词", "错误"]);
    expect(previewFacts(r, "p").filter((f) => f.copy).map((f) => f.k)).toEqual(["提示词"]);
  });
});

import { sizeAspect, sizeLabel } from "./vm";
import { size } from "@/lib/image-size";

describe("dialog helpers", () => {
  it("labels image sizes (design v13: 自定义宽 × 高 is 自定义)", () => {
    expect(sizeLabel(size({ ratio: "src", mp: 2 }))).toBe("跟随原图");
    expect(sizeLabel(size({ ratio: "16:9", mp: 1 }))).toBe("16:9 · 1MP");
    expect(sizeLabel(size({ sm: "cmp", ratio: "2:1", cmp: 1.5 }))).toBe("2:1 · 1.5MP");
    expect(sizeLabel(size({ sm: "wh", ratio: "src", cw: 1024, ch: 1536 }))).toBe("自定义");
  });
  it("shapes the size icon from w × h, the source image or the ratio", () => {
    expect(sizeAspect(size({ sm: "wh", cw: 1024, ch: 1536 }))).toEqual([1024, 1536]);
    expect(sizeAspect(size({ ratio: "src" }), { width: 640, height: 360 })).toEqual([640, 360]);
    expect(sizeAspect(size({ ratio: "src" }))).toEqual([1, 1]);
    expect(sizeAspect(size({ sm: "cmp", ratio: "3:4" }))).toEqual([3, 4]);
  });
});

import { downsample } from "./vm";

describe("downsample", () => {
  it("keeps bucket maxima", () => {
    expect(downsample([0.1, 0.5, 0.2, 1, 0.3, 0.3], 3)).toEqual([0.5, 1, 0.3]);
    expect(downsample([], 4)).toEqual([0, 0, 0, 0]);
  });
});

import { moveItem } from "./vm";

describe("moveItem", () => {
  it("swaps within bounds", () => {
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
  });
});

describe("FaceSwap picker", () => {
  const empty = { face: null, body: null, slot: "face" as const };
  it("fills the focused slot and moves focus to the other one while it is empty", () => {
    const a = fsPick(empty, "r1");
    expect(a).toEqual({ face: "r1", body: null, slot: "body" });
    expect(fsPick(a, "r2")).toEqual({ face: "r1", body: "r2", slot: "body" });
    expect(fsPick({ face: "r1", body: "r2", slot: "body" }, "r3")).toEqual({ face: "r1", body: "r3", slot: "body" });
  });
  it("moves an image already in the other slot instead of using it twice", () => {
    expect(fsPick({ face: "r1", body: "r2", slot: "face" }, "r2")).toEqual({ face: "r2", body: null, slot: "face" });
  });
  it("labels 跟随 with the caller's wording", () => {
    expect(sizeLabel(size({ ratio: "src", mp: 2 }), "跟随 Body")).toBe("跟随 Body");
    expect(sizeLabel(size({ ratio: "src", mp: 2 }))).toBe("跟随原图");
  });
});

describe("stale takes — Motion / Refine", () => {
  it("a take is stale when it was generated with other Motion / Refine settings or at another final size", () => {
    expect(isStale(seg({ status: "done", genDims: "1280×720", genSig: null }), video, 1)).toBe(false);
    expect(isStale(seg({ status: "done", genDims: "1280×720", genSig: "m0|r0" }), video, 0)).toBe(false);
    expect(isStale(seg({ status: "done", genDims: "1280×720", genSig: "m0|r0" }), video, 1)).toBe(true);
    expect(isStale(seg({ status: "done", genDims: "1280×720", genSig: "m0|r0", motion: false }), video, 1)).toBe(false);
    const refined = { ...video, refine: { ...DEF_REFINE, on: true } };
    expect(isStale(seg({ status: "done", genDims: "1920×1080", genSig: "m22/22|r1.5/4/0.3" }), refined, 1)).toBe(false);
    expect(isStale(seg({ status: "done", genDims: "1280×720", genSig: "m22/22|r0" }), refined, 1)).toBe(true);
    expect(staleReason(seg({ status: "done", genDims: "1280×720", genSig: "m0|r0" }), video, 3)).toBe("sig");
    expect(staleReason(seg({ status: "done", genDims: "1344×768" }), video, 0)).toBe("dims");
    expect(outputLabel(refined)).toBe("1920×1080");
  });
});

describe("LIVE preview labels (design v8)", () => {
  it("shows the sampler step from the preview and frame / time progress of the take", () => {
    expect(liveLabels(50, 5, { step: 2, total: 4 })).toEqual({ step: "Step 2/4", frame: "帧 60/120", time: "0:02 / 0:05", blur: "blur(7px)", opacity: "0.65" });
    expect(liveLabels(10, 8, null)).toMatchObject({ step: "等待预览", frame: "帧 19/192", time: "0:00 / 0:08" });
  });

  it("carries the live preview's playhead over to the next step's clip instead of restarting it", () => {
    expect(previewResumeAt({ t: 3.2, at: 1000 }, 1500, 10)).toBeCloseTo(3.7);
    expect(previewResumeAt({ t: 9.8, at: 1000 }, 1500, 10)).toBeCloseTo(0.3);
    expect(previewResumeAt(null, 1500, 10)).toBe(0);
    expect(previewResumeAt({ t: 2, at: 0 }, 500, NaN)).toBe(0);
  });
});

import { takeHistory, takeMeta, takeTime } from "./vm";
import type { Take } from "@/lib/types";

describe("历史片段 helpers (design v11)", () => {
  const tk = (id: string, createdAt: number, p: Partial<Take> = {}): Take => ({
    id, segmentId: "s", jobId: null, file: `files/segments/${id}.mp4`, thumb: null, prompt: "雨夜", mode: "text", model: "turbo",
    durationSec: 5, genRatio: "16:9", genRes: "720P", genDims: "1280×720", genSig: "m0|r0", seed: 1, createdAt, post: null, sourceTakeId: null, baseDims: null, sentPrompt: null, fps: 24, paramSig: null, workflowName: null, recipe: null, workflowGraph: null, ...p,
  });
  it("numbers takes v1…vn oldest first, lists them newest first, and marks the latest and the one used for export", () => {
    const h = takeHistory([tk("c", 3), tk("a", 1), tk("b", 2)], seg({ takeId: "a" }));
    expect(h).toMatchObject({ count: 3, pickLabel: "v1" });
    expect(h.rows.map((r) => [r.take.id, r.label, r.latest, r.picked])).toEqual([["c", "v3", true, false], ["b", "v2", false, false], ["a", "v1", false, true]]);
    expect(takeHistory([tk("a", 1), tk("b", 2)], seg({ takeId: null })).pickLabel).toBe("v2");
    expect(takeHistory([], seg({}))).toMatchObject({ count: 0, pickLabel: "", rows: [] });
  });
  it("tags a 后处理 take with the version it was made from (design v24)", () => {
    const h = takeHistory([tk("a", 1), tk("b", 2, { post: "SeedVR2 ×2", sourceTakeId: "a" }), tk("c", 3, { post: "SeedVR2 ×2" })], seg({}));
    expect(h.rows.map((r) => [r.label, r.post])).toEqual([["v3", "SeedVR2 ×2"], ["v2", "SeedVR2 ×2 · 源 v1"], ["v1", null]]);
  });
  it("times a take like the design: 今天 / 昨天 HH:MM, else the date", () => {
    const now = new Date(2026, 9, 6, 12, 0).getTime();
    expect(takeTime(new Date(2026, 9, 6, 9, 5).getTime(), now)).toBe("今天 09:05");
    expect(takeTime(new Date(2026, 9, 5, 16, 42).getTime(), now)).toBe("昨天 16:42");
    expect(takeTime(new Date(2026, 9, 1, 8, 0).getTime(), now)).toBe("10月1日 08:00");
    expect(takeTime(new Date(2025, 11, 31, 23, 59).getTime(), now)).toBe("2025年12月31日 23:59");
  });
  it("describes a take as mode · model · size · duration", () => {
    expect(takeMeta(tk("a", 1, { mode: "frames", model: "fast", genDims: "1920×1080", durationSec: 8 }))).toBe("首尾帧 · MiniMax H3 Fast · 1920×1080 · 8s");
  });
});

import { picOrder, segSubjects, subjectDescState, subjectUsage } from "./vm";
import type { Subject } from "@/lib/types";

describe("全局主体 helpers (design v15)", () => {
  const sj = (id: string, name: string, resId: string, position: number, videoId = "v"): Subject => ({ id, videoId, resId, position, name, description: "", createdAt: 0 });
  const subjects = [sj("j1", "阿离", "ra", 1), sj("j2", "黑伞", "rb", 2), sj("jx", "别的", "rc", 1, "other")];
  it("gives every 引用 segment all of its video's subjects in list order (design v27)", () => {
    const shuffled = [sj("j2", "黑伞", "rb", 2), sj("jx", "别的", "rc", 1, "other"), sj("j1", "阿离", "ra", 1)];
    expect(segSubjects(seg({ mode: "ref" }), shuffled).map((s) => s.id)).toEqual(["j1", "j2"]);
    expect(segSubjects(seg({ mode: "text" }), subjects)).toEqual([]);
  });
  it("shows the generation input order as one @N sequence, subjects first (design v19)", () => {
    expect(picOrder(seg({ mode: "ref", refs: ["r1"] }), subjects)).toEqual([
      { pic: "P1", label: "@1", subject: true }, { pic: "P2", label: "@2", subject: true }, { pic: "P3", label: "@3", subject: false },
    ]);
  });
  it("has no inputs outside 引用 mode", () => {
    expect(picOrder(seg({ mode: "text", refs: ["r1"] }), subjects)).toEqual([]);
  });
  it("tells whether a subject's description still matches its image's (design v16)", () => {
    expect(subjectDescState({ description: "黑色短发" }, { description: "黑色短发" })).toEqual({ custom: false, label: "与资源包描述一致" });
    expect(subjectDescState({ description: "红色风衣" }, { description: "黑色短发" })).toEqual({ custom: true, label: "本视频独立描述 · 与资源包不同" });
    expect(subjectDescState({ description: "" }, undefined)).toEqual({ custom: false, label: "与资源包描述一致" });
  });
  it("labels a subject with its fixed @N and the 引用 segments that all use it (design v27)", () => {
    const segs = [seg({ id: "a", mode: "ref" }), seg({ id: "b", mode: "text" }), seg({ id: "c", mode: "ref" })];
    expect(subjectUsage(0, segs)).toBe("@1 · 全部 2 个引用片段");
    expect(subjectUsage(1, [])).toBe("@2 · 全部 0 个引用片段");
  });
  it("counts a subject's image as used by every 引用 segment of its video", () => {
    const segs = [seg({ id: "a", position: 1, mode: "ref" }), seg({ id: "b", position: 2, mode: "ref", refs: ["rb"] }), seg({ id: "c", position: 3, mode: "text" })];
    expect(resourceUsage("ra", [video], segs, subjects)).toEqual(["雨夜追踪 · 01", "雨夜追踪 · 02"]);
    expect(resourceUsage("ra", [video], segs)).toEqual([]);
  });
});

import { batchDeleteNote } from "./vm";

describe("批量删除 note (design v20)", () => {
  const sj = { id: "j1", videoId: "v", resId: "ra", position: 1, name: "a", description: "", createdAt: 0 };
  it("counts the segments that use any chosen resource, including through the video's subjects", () => {
    const segs = [seg({ id: "s1", mode: "ref", refs: ["rb"] }), seg({ id: "s2", mode: "ref" }), seg({ id: "s3", mode: "frames", firstRes: "rb" }), seg({ id: "s4", mode: "frames", refs: ["rz"] })];
    expect(batchDeleteNote(["ra", "rb"], segs, [sj])).toBe("其中有资源被 3 个片段引用，删除后这些片段会移除对应引用。");
    expect(batchDeleteNote(["ra"], segs, [sj])).toBe("其中有资源被 2 个片段引用，删除后这些片段会移除对应引用。");
    expect(batchDeleteNote(["rq"], segs, [sj])).toBe("这些资源未被任何片段引用。");
  });
});

describe("后处理 takes (design v24)", () => {
  it("are judged by the size they were generated at, not the upscaled one", () => {
    expect(staleReason(seg({ status: "done", genDims: "2560×1440", genBaseDims: "1280×720", genPost: "SeedVR2 ×2" }), video, 0)).toBeNull();
    expect(staleReason(seg({ status: "done", genDims: "2560×1440", genBaseDims: "1344×768", genPost: "SeedVR2 ×2" }), video, 0)).toBe("dims");
    expect(staleReason(seg({ status: "done", genDims: "2560×1440", genBaseDims: "1280×720", genSig: "m0|r1.5/4/0.3" }), video, 0)).toBe("sig");
  });
});

import { takeSentPrompt } from "./vm";

describe("takeSentPrompt — 实际发送", () => {
  const take = (prompt: string, sentPrompt: string | null) => ({ prompt, sentPrompt }) as Take;
  it("shows what ComfyUI got when it differs from the prompt as written", () => {
    expect(takeSentPrompt(take("@1 撑伞", "<Picture 1> 撑伞"))).toBe("<Picture 1> 撑伞");
  });
  it("shows nothing for takes sent as written, or made before it was recorded", () => {
    expect(takeSentPrompt(take("推进", "推进"))).toBeNull();
    expect(takeSentPrompt(take("@1 撑伞", null))).toBeNull();
  });
});

describe("resampleBars (预览 TTS 语音)", () => {
  it("keeps the loudest of each stretch, and repeats bars when there are fewer than asked", () => {
    expect(resampleBars([0.1, 0.9, 0.2, 0.4, 1, 0.3], 3)).toEqual([0.9, 0.4, 1]);
    expect(resampleBars([0.2, 0.8], 4)).toEqual([0.2, 0.2, 0.8, 0.8]);
    expect(resampleBars([], 2)).toEqual([0, 0]);
  });
});

describe("图片音色 helpers (design 2026-10-25)", async () => {
  const { voiceRefSummary, voiceUses, voiceUseLine, voiceShort } = await import("./vm");
  const R = (id: string, type: Resource["type"], name = `${id}.png`) => ({ id, type, name, status: "ready" }) as Resource;
  const resources = [R("img1", "image", "阿离_正面.png"), R("img2", "image", "老陈.png"), R("vo1", "voice", "阿离 · 清冷女声"), R("vo2", "voice", "电话 · 沙哑男声")];
  it("sums up which 音色 a 引用 segment writes in, and which are left out", () => {
    expect(voiceShort("阿离 · 清冷女声")).toBe("清冷女声");
    const s = seg({ mode: "ref", refs: ["img1", "img2", "vo2"], refVoice: { img1: "vo1", img2: "gone" } });
    expect(voiceRefSummary(s, resources)).toEqual({ has: true, line: "@1 阿离_正面 → 清冷女声（Audio 1）；@2 老陈 → 音色已删除，H3 自动配音；@3 沙哑男声（Audio 2，画外）" });
    expect(voiceRefSummary(seg({ mode: "ref", refs: ["img1"] }), resources)).toEqual({ has: false, line: "本片段没有音色引用，人声由 H3 自动配音。可在引用素材的图片上选择音色。" });
    expect(voiceRefSummary(seg({ mode: "ref", refs: ["img2"], refVoice: { img2: "gone" } }), resources)).toEqual({ has: false, line: "@1 老陈 → 音色已删除，H3 自动配音。没有可用的音色引用，人声由 H3 自动配音。" });
  });
  it("lists where a 音色 is used, per video", () => {
    const v = { ...video, id: "v", name: "雨夜追踪 · 预告片" };
    const segs = [seg({ id: "s1", position: 1, mode: "text" }), seg({ id: "s2", position: 2, mode: "ref", refs: ["img1"], refVoice: { img1: "vo1" } }), seg({ id: "s3", position: 3, mode: "ref", refs: ["vo1"] })];
    const uses = voiceUses("vo1", [v], segs, resources);
    expect(uses.map((x) => x.uses)).toEqual([["02 · 阿离_正面", "03 · 直接引用"]]);
    expect(voiceUseLine(uses)).toBe("用于 · 雨夜追踪 02、03");
    expect(voiceUseLine(voiceUses("vo2", [v], segs, resources))).toBe("未使用");
  });
});

describe("voiceDescThin (2026-10-25 A/B: 「高冷学姐」 let H3 pick another voice)", async () => {
  const { voiceDescThin } = await import("./vm");
  it("flags a 音色描述 without a gender, or with neither pitch nor texture", () => {
    expect(voiceDescThin("高冷学姐")).toBe("音色描述太简略（缺年龄、音高、质感），H3 可能换成别的声音");
    expect(voiceDescThin("中年男性")).toBe("音色描述太简略（缺音高、质感），H3 可能换成别的声音");
    expect(voiceDescThin("声音低沉沙哑")).toBe("音色描述太简略（缺性别、年龄），H3 可能换成别的声音");
  });
  it("lets a description with gender and pitch or texture be, and leaves an empty one to its own warning", () => {
    for (const d of ["少女，明亮，俏皮，语速偏快", "二十出头的女性，声音清冷偏低，带一点气声", "七十多岁的老爷爷，声音非常低沉沙哑", "青年男性，明亮，坚定", "中年女性，温暖，慵懒"]) expect(voiceDescThin(d), d).toBeNull();
    expect(voiceDescThin("  ")).toBeNull();
  });
});

describe("tildeInLine (2026-10-25 A/B: 「来呀～快活呀～」 came out as 来压 on Turbo)", async () => {
  const { tildeInLine } = await import("./vm");
  it("finds a ～ inside a quoted line, in any quote style", () => {
    for (const p of ["@1 一边扭动一边唱着：“来呀～快活呀～反正有大把时光”", "@1 唱着「来呀〜快活呀」", '@1 says "hi~ there"', "@1 唱着：<d>[Chinese] 来呀～快活呀</d>"]) expect(tildeInLine(p), p).toBe(true);
  });
  it("leaves a ～ outside the lines, and lines without one, be", () => {
    for (const p of ["@1 一边扭动一边唱着：“来呀。。。快活呀。。。反正有大把时光”", "@1 转身～然后说：“走吧”", "@1 在雨中奔跑～", ""]) expect(tildeInLine(p), p).toBe(false);
  });
});

describe("768p workflows in a video (design 2026-10-26)", () => {
  const c = { workflows: { ...DEFAULT_WORKFLOWS, vid_fast_ref: "turbo-v11-kitchen", vid_fast_frames: "turbo-v11-w6a8" } };
  it("the smallest size its segments allow, and which segments on which workflows ask for it", () => {
    const segs = [
      seg({ id: "a", name: "开场", mode: "ref", model: "fast" }),
      seg({ id: "b", name: "追逐", mode: "text", model: "fast" }),
      seg({ id: "c", name: "回眸", mode: "frames", model: "fast" }),
      seg({ id: "d", name: "落幕", mode: "ref", model: "standard" }),
    ];
    expect(resFloor(segs, c)).toEqual({ mp: 0.6, line: "「开场」「回眸」用的「Turbo 8 步」「Turbo 8 步 W6A8」是 768p 模型，分辨率需不低于 0.6MP（建议 720P）" });
    expect(resFloor([segs[1], segs[3]], c)).toEqual({ mp: 0, line: "" });
  });
});

describe("live preview downloads (a slow link must not pile up one clip per step)", () => {
  it("fetches one at a time and then only the newest step", async () => {
    const started: string[] = [], done: string[] = [];
    const gates = new Map<string, () => void>();
    const q = latestOnly((src: string) => { started.push(src); return new Promise<string>((r) => gates.set(src, () => r(src))); }, (v) => done.push(v));
    q.want("s1");
    q.want("s2");
    q.want("s3");
    expect(started).toEqual(["s1"]);
    gates.get("s1")!();
    await Promise.resolve(); await Promise.resolve();
    expect(done).toEqual(["s1"]);
    expect(started).toEqual(["s1", "s3"]);
    q.stop();
    gates.get("s3")!();
    await Promise.resolve(); await Promise.resolve();
    expect(done).toEqual(["s1"]);
  });
  it("a failed download does not stop the next one", async () => {
    const started: string[] = [];
    const q = latestOnly((src: string) => { started.push(src); return src === "bad" ? Promise.reject(new Error("x")) : Promise.resolve(src); }, () => undefined);
    q.want("bad");
    q.want("ok");
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(["bad", "ok"]);
  });
});

import { exportMusicOptions, MUSIC_LEVELS } from "./vm";
import { res as resource } from "./mobile/fixtures";
describe("导出 · 背景音乐 (2026-10-27)", () => {
  it("offers the ready audio of the video's own packs, by name", () => {
    const rs = [
      resource("a2", "audio", { name: "钢琴.mp3" }), resource("a1", "audio", { name: "弦乐.mp3" }),
      resource("other", "audio", { packId: "p2" }), resource("v1", "voice"), resource("i1", "image"), resource("busy", "audio", { status: "generating" }),
    ];
    // 钢琴 (gāng) sorts before 弦乐 (xián).
    expect(exportMusicOptions(rs, { packIds: ["p1"] }).map((r) => r.id)).toEqual(["a2", "a1"]);
    expect(exportMusicOptions(rs, { packIds: [] })).toEqual([]);
  });
  it("three volume levels, a middle default", () => {
    expect(MUSIC_LEVELS.map((l) => l.v)).toEqual([0.2, 0.35, 0.6]);
  });
});

import { asksForMusic, linesTooLong, spokenText } from "./vm";
describe("prompt hints after the 2026-10-27 review of a colleague's takes", () => {
  it("背景音乐 asked for in the prompt (with a 音色, H3 makes the voices noisy), not when it is ruled out", () => {
    expect(asksForMusic("采用@2声音进行旁白：南方终年无雪\n背景音乐：浪漫柔情风格")).toBe(true);
    expect(asksForMusic("配乐：钢琴")).toBe(true);
    expect(asksForMusic("BGM 轻快")).toBe(true);
    expect(asksForMusic("无背景音乐，只有人声")).toBe(false);
    expect(asksForMusic("不要配乐")).toBe(false);
    expect(asksForMusic("音乐家在街头弹琴")).toBe(false);
  });
  it("the spoken lines: a rewrite's <d> lines, else quoted lines and narration after 旁白 …：", () => {
    expect(spokenText("x (S1)<d>[Chinese] 常温替代冷链，</d> y (S1)<d>[Chinese]科技锁住浪漫！</d>")).toBe("常温替代冷链，科技锁住浪漫！");
    expect(spokenText("采用@2声音进行旁白（女声声音清晰，有呼吸感，无杂音无回音）：南方终年无雪，北方冬雪漫天\n背景音乐：浪漫柔情风格")).toBe("南方终年无雪，北方冬雪漫天");
    expect(spokenText("@1 回头说：“别回头。”然后「走吧」")).toBe("别回头。走吧");
  });
  it("lines too long for the clip: over 3.5 字 per second left after Motion's pinned head", () => {
    const line = (n: number) => `旁白：${"雪".repeat(n)}`;
    expect(linesTooLong(line(56), 15, true)).toEqual({ chars: 56, seconds: 14.1 });
    expect(linesTooLong(line(39), 15, true)).toBeNull();
    expect(linesTooLong(line(29), 6, true)).toEqual({ chars: 29, seconds: 5.1 });
    expect(linesTooLong(line(35), 10, false)).toBeNull();
    expect(linesTooLong("雨夜街口，没有台词", 5, false)).toBeNull();
  });
});

import { lineHints } from "./vm";
describe("the hints under a segment's prompt (desktop and phone)", () => {
  it("背景音乐 only with a 音色; long lines with what they need and what the clip leaves", () => {
    const prompt = "旁白：南方终年无雪\n背景音乐：浪漫柔情风格";
    expect(lineHints({ prompt, sent: prompt, voiced: false, durationSec: 5, motion: false })).toEqual([]);
    expect(lineHints({ prompt, sent: prompt, voiced: true, durationSec: 5, motion: false })).toEqual(["提示词里写了背景音乐。H3 会把音乐和配音一起生成，配音容易带底噪、听着像有回声；建议这里不写，导出时在「背景音乐」里加。"]);
    const long = `旁白：${"雪".repeat(56)}`;
    expect(lineHints({ prompt: long, sent: long, voiced: false, durationSec: 15, motion: true })).toEqual(["台词约 56 字，按每秒 3.5 字要约 16 秒，片段除去衔接只剩 14.1 秒，结尾可能说不完或被截掉；可以删减台词或加长片段。"]);
    expect(lineHints({ prompt: long, sent: long, voiced: false, durationSec: 15, motion: false })[0]).toContain("片段只有 15 秒");
  });
});

import { stripSlot } from "./vm";

describe("stripSlot — the video card's segment strip", () => {
  it("fills a slot not generated yet with dashed diagonals inside a dashed frame; generated slots stay solid", () => {
    const draft = stripSlot("draft");
    expect(draft.box).toMatchObject({ border: "1px dashed var(--color-neutral-400)", position: "relative", borderRadius: 6, overflow: "hidden" });
    // The hatch is its own layer, so the mask that cuts its diagonals into dashes leaves the frame whole.
    expect(draft.hatch).toMatchObject({ position: "absolute", inset: 0 });
    expect(draft.hatch!.backgroundImage).toMatch(/^repeating-linear-gradient\(-45deg, var\(--color-neutral-400\)/);
    expect(draft.hatch!.maskImage).toMatch(/^repeating-linear-gradient\(45deg/);
    // Every slot is rounded like the card around it (design 2026-10-31).
    expect(stripSlot("done")).toEqual({ box: { background: "var(--color-accent-800)", border: "1px solid var(--color-divider)", borderRadius: 6 } });
    expect(stripSlot("failed").box.borderRadius).toBe(6);
  });
});
