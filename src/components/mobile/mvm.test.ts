import { describe, expect, it } from "vitest";
import { paramSig } from "@/lib/param-sig";
import { rewriteInputs } from "@/lib/rewrite-inputs";
import type { ActiveJob, ExportRun, HistoryJob, Pack, Resource, Segment, Video } from "@/lib/types";
import { DEF_MOTION, DEF_REFINE, segSig } from "@/lib/video-settings";
import { outputLabel } from "../vm";
import {
  addRefBlock, danglingRef, exportNotices, genNote, historyRows, myBadge, newNotices, packOrder, resourceUses, segBlocker, segStale, segView,
  parseRoute, regenSummary, rwModelName, staleText, tabMemory, targetHref, taskRows, videoCard, videoQuota, voiceBindRows, voiceFull, type SegView,
} from "./mvm";

const V: Video = { id: "v1", name: "雨夜追踪 · 预告片", ratio: "16:9", res: "720P", ownerId: "u1", createdAt: 1, packIds: ["p1"], motion: DEF_MOTION, refine: DEF_REFINE };
const P: Pack = { id: "p1", name: "角色 · 阿离", description: "", ownerId: "u1", createdAt: 1 };
let sn = 0;
const seg = (o: Partial<Segment> = {}): Segment => ({
  id: `s${++sn}`, videoId: "v1", position: sn, name: `片段${sn}`, mode: "text", model: "standard", durationSec: 5, prompt: "", rewrite: null,
  firstRes: null, lastRes: null, refs: [], status: "draft", stopped: false, outputFile: null, thumb: null, faceFix: false, sharpen: false, motion: false,
  genRatio: null, genRes: null, genDims: null, genSig: null, error: null, jobId: null, seed: null, takeId: null, subj: [], genPost: null, genBaseDims: null,
  genFps: null, refVoice: {}, swDismiss: false, ...o,
});
/** A finished take that matches the video at `index`. */
const done = (index: number, o: Partial<Segment> = {}): Segment => {
  const s = seg({ status: "done", outputFile: "files/t.mp4", position: index, ...o });
  return { ...s, genDims: outputLabel(V), genSig: segSig(V, s, index) };
};
const res = (id: string, type: Resource["type"], o: Partial<Resource> = {}): Resource => ({
  id, packId: "p1", type, source: "upload", name: type === "voice" ? `阿离 · ${id}` : `${id}.png`, file: `files/${id}`, thumb: null, width: null, height: null,
  durationSec: null, status: "ready", meta: {}, jobId: null, createdAt: 1, description: type === "voice" ? "清冷女声" : "", ...o,
});
const job = (o: Partial<ActiveJob> = {}): ActiveJob => ({
  id: "j1", kind: "segment", targetId: "s1", promptId: "p", status: "queued", progress: 0, samplerNode: null, workflowName: "wf", label: "片段", whereLabel: "雨夜追踪",
  remoteInputs: [], meta: { durationSec: 5 }, error: null, ownerId: "u1", comfyUrl: null, createdAt: 1, startedAt: null, finishedAt: null, queuePos: 1, ...o,
});
const exp = (o: Partial<ExportRun>): ExportRun => ({ id: "e1", videoId: "v1", status: "done", progress: 100, file: "exports/x.mp4", error: null, createdAt: 1, ...o });

describe("mvm — 额度与片段状态", () => {
  it("额度: my queued and running segments and 后处理 hold their seconds; others' jobs and images do not", () => {
    const jobs = [job({ meta: { durationSec: 5 } }), job({ kind: "post", meta: { durationSec: 8 } }), job({ ownerId: "u2", meta: { durationSec: 10 } }), job({ kind: "image", meta: {} })];
    expect(videoQuota({ id: "u1", quotaVideoSec: 300 }, 275.6, jobs)).toEqual({ quota: 300, used: 276, reserved: 13, remaining: 11 });
    expect(videoQuota({ id: "u1", quotaVideoSec: 300 }, 299, jobs).remaining).toBe(0);
  });

  it("segment states: 排队 · 第 n 位, 生成中 n%, 已完成 (· 已修改), 失败, 草稿 / 已终止", () => {
    const s = seg({ id: "s1", status: "running" });
    expect(segView(s, V, 0, [job({ queuePos: 2 })])).toMatchObject({ k: "queued", label: "排队 · 第 2 位", queuePos: 2, jobId: "j1" });
    expect(segView(s, V, 0, [job({ status: "running", queuePos: 0, progress: 37.6 })])).toMatchObject({ k: "running", label: "生成中 38%", progress: 38 });
    expect(segView(s, V, 0, [])).toMatchObject({ k: "running", label: "生成中 0%" });
    const d = done(1, { id: "s1" });
    expect(segView(d, V, 1, [])).toMatchObject({ k: "done", label: "已完成", modified: false });
    expect(segView({ ...d, motion: true }, V, 1, [])).toMatchObject({ k: "done", label: "已完成 · 已修改", modified: true });
    // Round 3: a take generated from other parameters (paramSig) is 已修改 too; without a signature it is not.
    const t = { id: "tk1", segmentId: d.id, jobId: null, file: "f", thumb: null, prompt: "", mode: d.mode, model: d.model, durationSec: 5, genRatio: null, genRes: null, genDims: d.genDims, genSig: d.genSig, seed: 1, createdAt: 1, post: null, sourceTakeId: null, baseDims: null, fps: 24, sentPrompt: null, paramSig: paramSig(d, d.prompt), workflowName: null, recipe: null, workflowGraph: null };
    expect(segView(d, V, 1, [], { takes: [t], rewriteOn: true })).toMatchObject({ label: "已完成", modified: false });
    expect(segView({ ...d, prompt: "回头" }, V, 1, [], { takes: [t], rewriteOn: true })).toMatchObject({ label: "已完成 · 已修改", modified: true });
    expect(segView({ ...d, prompt: "回头" }, V, 1, [], { takes: [{ ...t, paramSig: null }], rewriteOn: true })).toMatchObject({ modified: false });
    expect(segView(seg({ status: "failed" }), V, 0, []).label).toBe("失败");
    expect(segView(seg(), V, 0, []).label).toBe("草稿");
    expect(segView(seg({ stopped: true }), V, 0, []).label).toBe("已终止");
  });

  it("video card: the strip in segment order, totals and how many are generating", () => {
    const segs = [done(0, { id: "a" }), seg({ id: "b", position: 1, durationSec: 8, status: "running" }), seg({ id: "c", position: 2 }), seg({ id: "x", videoId: "v2" })];
    const c = videoCard(V, segs, [job({ targetId: "b", status: "running", queuePos: 0, progress: 40 })], [P]);
    expect(c.strip).toEqual([{ k: "done", progress: 0, sec: 5 }, { k: "running", progress: 40, sec: 8 }, { k: "draft", progress: 0, sec: 5 }]);
    expect(c).toMatchObject({ summary: "3 个片段 · 0:18 · 完成 1/3", generating: 1, packs: "角色 · 阿离", done: 1, total: 3, totalSec: 18 });
    expect(videoCard({ ...V, packIds: [] }, [], [], [P])).toMatchObject({ summary: "还没有片段", packs: "未关联资源包", generating: 0 });
  });
});

describe("mvm — 片段编辑", () => {
  it("改写稿已过期 as the server judges it, including an edited 原文; the reasons in the design's words", () => {
    const resources = [res("r1", "image"), res("vo1", "voice")];
    const s = seg({ mode: "ref", refs: ["r1"], refVoice: { r1: "vo1" }, prompt: "@1 回头" });
    const withRw = { ...s, rewrite: { text: "t", model: "m", meta: "m", warnings: [], use: "rw" as const, inputs: rewriteInputs(s, [], false, ["r1:vo1:清冷女声"]) } };
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources })).toEqual([]);
    const edited = { ...withRw, prompt: "@1 回头看" };
    expect(segStale(edited, { segments: [edited], subjects: [], resources })).toEqual(["原文"]);
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources: [res("r1", "image"), res("vo1", "voice", { description: "清冷女声，偏低" })] })).toEqual(["音色"]);
    expect(segStale(s, { segments: [s], subjects: [], resources })).toEqual([]);
    expect(staleText(["模式", "原文", "片段素材", "音色"])).toBe("模式已切换、原文已修改、引用素材已变化、音色已变化");
  });
  it("改写稿已过期 when a referenced picture's description changed (round 3)", () => {
    const s = seg({ mode: "ref", refs: ["r1"], prompt: "@1 回头" });
    const desc = (d: string) => [res("r1", "image", { description: d })];
    const withRw = { ...s, rewrite: { text: "t", model: "m", meta: "m", warnings: [], use: "rw" as const, inputs: rewriteInputs(s, [], false, [], ["r1:短发"]) } };
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources: desc("短发") })).toEqual([]);
    expect(segStale(withRw, { segments: [withRw], subjects: [], resources: desc("长发") })).toEqual(["图片描述"]);
    expect(staleText(["图片描述"])).toBe("图片描述已修改");
  });

  it("generation blockers: missing materials, a dangling @n, the 768p floor, an empty prompt", () => {
    const o = { resources: [res("r1", "image"), res("r2", "image", { status: "generating" })], subjects: 0, opensOnPrev: false, rewriteOn: true, resIssue: null };
    expect(danglingRef("@1 看向 @3", 2)).toBe(3);
    expect(danglingRef("@1 和 ＠２", 2)).toBeNull();
    expect(danglingRef("@0", 2)).toBe(0);
    expect(segBlocker(seg({ mode: "ref" }), o)).toEqual({ text: "先添加引用素材", danger: false });
    expect(segBlocker(seg({ mode: "ref", refs: ["r1", "gone"] }), o)).toEqual({ text: "有素材已被删除，先移除", danger: true });
    expect(segBlocker(seg({ mode: "ref", refs: ["r1", "r2"] }), o)?.text).toBe("素材还在生成中…");
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2" }), o)).toEqual({ text: "提示词里的 @2 没有对应素材", danger: true });
    const rw = { text: "<Picture 1> walks", model: "m", meta: "", warnings: [], use: "rw" as const };
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2", rewrite: rw }), o)).toBeNull(); // the rewrite is what is sent
    expect(segBlocker(seg({ mode: "ref", refs: ["r1"], prompt: "@1 走向 @2", rewrite: rw }), { ...o, rewriteOn: false })?.text).toBe("提示词里的 @2 没有对应素材");
    expect(segBlocker(seg({ mode: "frames" }), o)?.text).toBe("先选择首帧");
    expect(segBlocker(seg({ mode: "frames" }), { ...o, opensOnPrev: true })).toBeNull();
    expect(segBlocker(seg({ mode: "frames", firstRes: "gone" }), o)).toEqual({ text: "首帧图片已删除，请重选", danger: true });
    expect(segBlocker(seg({ mode: "text", prompt: " " }), o)?.text).toBe("先写提示词");
    const floor = "「Fast · 引用」是 768p 模型，分辨率需不低于 0.6MP";
    expect(segBlocker(seg({ mode: "text", prompt: "雨夜" }), { ...o, resIssue: floor })).toEqual({ text: "分辨率不够 · 在「输出设置」里调高", detail: floor, danger: true });
  });

  it("the bottom bar: cost and what is left, over quota, generating, blocked", () => {
    const quota = { quota: 300, used: 276, reserved: 13, remaining: 11 };
    const idle: SegView = { k: "draft", label: "草稿", progress: 0, queuePos: null, modified: false, jobId: null };
    const base = { view: idle, blocker: null, dur: 5, quota, requested: false, model: "MiniMax H3", workflow: "H3 · 参考生视频", rw: "none" as const };
    expect(genNote(base)).toEqual({ note1: "消耗 5 秒 · 剩余 11 秒", note2: "MiniMax H3 · H3 · 参考生视频", tone: "normal", over: false });
    expect(genNote({ ...base, rw: "stale" }).note2).toBe("MiniMax H3 · H3 · 参考生视频 · 改写稿已过期");
    expect(genNote({ ...base, dur: 15 })).toEqual({ note1: "额度不足 · 本月剩余 11 秒", note2: "可缩短时长，或向管理员申请额度", tone: "danger", over: true });
    expect(genNote({ ...base, dur: 15, requested: true }).note2).toBe("已申请，管理员处理后即可生成；也可缩短时长");
    expect(genNote({ ...base, view: { ...idle, k: "queued", queuePos: 2 } }).note1).toBe("排队中 · 第 2 位");
    expect(genNote({ ...base, view: { ...idle, k: "running", progress: 38 } })).toMatchObject({ note1: "生成中 38%", note2: "已预占 5 秒 · MiniMax H3 · H3 · 参考生视频" });
    expect(genNote({ ...base, blocker: { text: "先写提示词", danger: false } })).toMatchObject({ note1: "先写提示词", tone: "muted", over: false });
    expect(genNote({ ...base, view: { ...idle, k: "done", modified: true } }).note2).toBe("成片基于修改前的参数 · MiniMax H3 · H3 · 参考生视频");
  });

  it("音色绑定: each picture's 音色 and each 音色 reference with its <Audio N>; the note under it", () => {
    const resources = [res("r1", "image", { name: "阿离_正面.png" }), res("a1", "audio", { name: "雨声.wav" }), res("vo2", "voice", { name: "旁白 · 沉稳男声" }), res("r2", "image", { name: "黑伞.png" }), res("vo1", "voice", { name: "阿离 · 清冷女声" })];
    const s = seg({ mode: "ref", refs: ["r1", "a1", "vo2", "r2"], refVoice: { r1: "vo1" } });
    const b = voiceBindRows(s, resources);
    expect(b.rows).toEqual([
      { at: "@1", who: "阿离_正面", to: "清冷女声", audio: "Audio 1", ok: true },
      { at: "@3", who: "画外", to: "沉稳男声", audio: "Audio 3", ok: true },
    ]);
    expect(b).toMatchObject({ show: true, note: "未选音色的人物由 H3 自动配音。" });
    const gone = voiceBindRows({ ...s, refVoice: { r1: "vo9", r2: "vo1" } }, resources);
    expect(gone.rows[0]).toEqual({ at: "@1", who: "阿离_正面", to: "音色已删除 · H3 自动配音", audio: "", ok: false });
    expect(gone.note).toBe("改写时会把这些音色描述写进提示词。");
    expect(voiceBindRows(seg({ mode: "ref", refs: ["a1"] }), resources)).toMatchObject({ show: false, rows: [], note: "本片段没有音色引用，人声由 H3 自动配音。在人物图片下方选择音色。" });
  });

  it("reference limits: 9 in all (pictures' 音色 included), 3 audio, 3 videos", () => {
    const imgs = Array.from({ length: 8 }, (_, i) => res(`i${i}`, "image"));
    const resources = [...imgs, res("a1", "audio"), res("a2", "audio"), res("a3", "audio"), res("vo1", "voice"), res("v1", "video"), res("v2", "video"), res("v3", "video"), res("v4", "video")];
    expect(addRefBlock(seg({ mode: "ref", refs: imgs.map((r) => r.id), refVoice: { i0: "vo1" } }), res("x", "image"), resources, 0)).toBe("最多 9 个引用素材");
    expect(addRefBlock(seg({ mode: "ref", refs: ["a1", "a2", "a3"] }), res("vo1", "voice"), resources, 0)).toBe("音频位已满（3 段），先移除一段音频");
    expect(addRefBlock(seg({ mode: "ref", refs: ["v1", "v2", "v3"] }), res("v4", "video"), resources, 0)).toBe("最多引用 3 段视频");
    expect(addRefBlock(seg({ mode: "ref", refs: ["i0"] }), res("a1", "audio"), resources, 0)).toBeNull();
    expect(voiceFull(seg({ mode: "ref", refs: ["i0", "a1", "a2", "a3"] }), "i0", resources, 0)).toBe("本片段音频位已满（3 段）。先移除一段音频素材，再给这个人物选音色。");
    expect(voiceFull(seg({ mode: "ref", refs: ["i0", "a1", "a2", "a3"], refVoice: { i0: "vo1" } }), "i0", resources, 0)).toBeNull(); // changing its own is fine
  });

  it("where a material is used: 引用 @n, 首帧 / 尾帧, a picture's 音色", () => {
    const resources = [res("r1", "image", { name: "阿离_正面.png" }), res("vo1", "voice")];
    const segs = [
      seg({ id: "a", position: 0, name: "阿离登场", mode: "ref", refs: ["x", "r1"], refVoice: { r1: "vo1" } }),
      seg({ id: "b", position: 1, name: "街口推进", mode: "frames", lastRes: "r1" }),
      seg({ id: "c", position: 2, mode: "text", refs: ["r1"] }),
    ];
    expect(resourceUses("r1", [V], segs, resources)).toEqual([
      { title: "雨夜追踪 · 01 阿离登场", how: "引用 @2", videoId: "v1", segId: "a" },
      { title: "雨夜追踪 · 02 街口推进", how: "尾帧", videoId: "v1", segId: "b" },
    ]);
    expect(resourceUses("vo1", [V], segs, resources)).toEqual([{ title: "雨夜追踪 · 01 阿离登场", how: "@2 阿离_正面 的音色", videoId: "v1", segId: "a" }]);
  });
});

describe("mvm — 任务", () => {
  it("进行中: the queue in ComfyUI's order with what each is, then running exports", () => {
    const s1 = seg({ id: "s1", position: 0, name: "回头特写", mode: "ref", durationSec: 8 });
    const rows = taskRows({
      segments: [s1], videos: [V], resources: [res("r9", "image", { name: "阿离_雨中.png" })],
      jobs: [job({ id: "j2", targetId: "r9", kind: "image", queuePos: 2, whereLabel: "角色 · 阿离" }), job({ id: "j1", status: "running", queuePos: 0, progress: 41.2, meta: { durationSec: 8, mode: "ref" } })],
      exports: [exp({ status: "running", progress: 30, file: null })],
    });
    expect(rows).toEqual([
      { key: "j1", jobId: "j1", exportId: null, title: "01 回头特写", sub: "片段 · 雨夜追踪 · 8 秒 · 引用", icon: "film", head: true, progress: 41, wait: null, to: { k: "seg", videoId: "v1", segId: "s1" } },
      { key: "j2", jobId: "j2", exportId: null, title: "阿离_雨中.png", sub: "AI 生成图片 · 角色 · 阿离", icon: "image", head: false, progress: 0, wait: "排队中 · 第 2 位", to: { k: "res", packId: "p1" } },
      { key: "e1", jobId: null, exportId: "e1", title: "雨夜追踪 · 预告片.mp4", sub: "导出拼接", icon: "download", head: true, progress: 30, wait: null, to: { k: "video", videoId: "v1" } },
    ]);
  });

  it("进行中 · round 3: an upscale says which, opens the segment's 历史版本; a FaceSwap says so", () => {
    const s1 = seg({ id: "s1", position: 0, name: "回头特写" });
    const rows = taskRows({
      segments: [s1], videos: [V], exports: [], resources: [res("r9", "image", { name: "FaceSwap_阿离.png", status: "generating" })],
      jobs: [job({ id: "j1", kind: "post", targetId: "s1", meta: { post: "SeedVR2 ×2", durationSec: 5 } }), job({ id: "j2", kind: "image", targetId: "r9", whereLabel: "角色 · 阿离" })],
    });
    expect(rows.map((r) => [r.sub, r.icon, r.to])).toEqual([
      ["SeedVR2 ×2 · 雨夜追踪", "sparkle", { k: "seg", videoId: "v1", segId: "s1", sheet: "hist" }],
      ["FaceSwap · 角色 · 阿离", "image", { k: "res", packId: "p1" }],
    ]);
  });

  it("the 任务 badge counts my jobs and my running exports only", () => {
    const videos = [V, { ...V, id: "v2", ownerId: "u2" }];
    const exports = [exp({ status: "running" }), exp({ id: "e2", videoId: "v2", status: "running" }), exp({ id: "e3" })];
    expect(myBadge({ jobs: [job(), job({ id: "j2", ownerId: "u2" })], exports, videos }, "u1")).toBe(2);
  });

  it("最近: ended jobs and exports of the last 3 days, latest first, with 重试 / 查看 / 下载", () => {
    const at = (h: number, m: number, day = 26) => new Date(2026, 9, day, h, m).getTime();
    const hj = (o: Partial<HistoryJob>): HistoryJob => ({ id: "h", kind: "segment", label: "片段", whereLabel: "雨夜追踪", targetId: "s6", status: "success", error: null, finishedAt: at(9, 0), ownerId: "u1", ...o });
    const rows = historyRows({
      segments: [seg({ id: "s3", position: 2, name: "阿离登场" }), seg({ id: "s6", position: 5, name: "片尾标题", status: "failed" })], videos: [V], packs: [P], jobs: [],
      resources: [res("r9", "image", { name: "阿离_奔跑.png" })],
      history: [
        hj({ id: "h1", status: "error", error: "ComfyUI 节点超时", finishedAt: at(9, 12) }), hj({ id: "h2", targetId: "s3", finishedAt: at(8, 47) }),
        hj({ id: "h3", kind: "image", targetId: "r9", finishedAt: at(20, 5, 25) }), hj({ id: "h4", targetId: "gone", label: "旧片段", status: "cancelled", finishedAt: at(7, 0) }),
      ],
      exports: [exp({ id: "e1", createdAt: at(9, 30) }), exp({ id: "e0", file: "exports/old.mp4", createdAt: at(9, 0, 20) })],
    }, at(10, 0));
    expect(rows.map((x) => [x.title, x.sub, x.time, x.actLabel])).toEqual([
      ["雨夜追踪 · 预告片.mp4", "导出完成", "09:30", "下载"],
      ["02 片尾标题", "生成失败 · ComfyUI 节点超时", "09:12", "重试"],
      ["01 阿离登场", "片段 · 雨夜追踪 · 预告片", "08:47", "查看"],
      ["旧片段", "已终止", "07:00", ""],
      ["阿离_奔跑.png", "AI 生成图片 · 角色 · 阿离", "昨天", "查看"],
    ]);
    expect(rows[0].act).toEqual({ k: "download", file: "exports/x.mp4", name: "雨夜追踪 · 预告片.mp4" });
    expect(rows[1]).toMatchObject({ failed: true, act: { k: "retry", segId: "s6", to: { k: "seg", videoId: "v1", segId: "s6" } } });
    expect(rows[4].act).toEqual({ k: "open", to: { k: "res", packId: "p1", resId: "r9" } });
  });

  it("最近 · 重试 only while the segment is still failed and not generating (final review)", () => {
    const hj = (o: Partial<HistoryJob>): HistoryJob => ({ id: "h", kind: "segment", label: "片段", whereLabel: "", targetId: "f", status: "error", error: "超时", finishedAt: 3, ownerId: "u1", ...o });
    const rows = historyRows({
      segments: [seg({ id: "f", position: 0, name: "仍失败", status: "failed" }), seg({ id: "r", position: 1, name: "已重做", status: "done" }), seg({ id: "b", position: 2, name: "又在生成", status: "failed" })],
      jobs: [job({ targetId: "b" })], videos: [V], packs: [P], resources: [], exports: [],
      history: [hj({ id: "h1" }), hj({ id: "h2", targetId: "r", finishedAt: 2 }), hj({ id: "h3", targetId: "b", finishedAt: 1 })],
    }, 10);
    expect(rows.map((x) => [x.title, x.actLabel, x.act?.k])).toEqual([["01 仍失败", "重试", "retry"], ["02 已重做", "查看", "open"], ["03 又在生成", "查看", "open"]]);
  });

  it("completion toasts: only my jobs that ended since the last poll; stopped ones and others' say nothing", () => {
    const hj = (o: Partial<HistoryJob>): HistoryJob => ({ id: "h", kind: "segment", label: "片段", whereLabel: "", targetId: "s3", status: "success", error: null, finishedAt: 1, ownerId: "u1", ...o });
    const s = {
      segments: [seg({ id: "s3", position: 0, name: "阿离登场" })], videos: [V], packs: [P], resources: [res("r9", "image", { name: "阿离_奔跑.png" })],
      history: [hj({ id: "a" }), hj({ id: "b", status: "error" }), hj({ id: "c", ownerId: "u2" }), hj({ id: "d", status: "cancelled" }), hj({ id: "e", kind: "image", targetId: "r9" }), hj({ id: "old" })],
    };
    expect(newNotices(new Set(["old"]), s, "u1")).toEqual([
      { text: "01 阿离登场 生成完成", to: { k: "seg", videoId: "v1", segId: "s3" } },
      { text: "01 阿离登场 生成失败", to: { k: "seg", videoId: "v1", segId: "s3" } },
      { text: "「阿离_奔跑.png」已存入角色 · 阿离", to: { k: "res", packId: "p1", resId: "r9" } },
    ]);
    const post = { ...s, history: [hj({ id: "p", kind: "post" }), hj({ id: "q", kind: "post", status: "error" })] };
    expect(newNotices(new Set(), post, "u1")).toEqual([
      { text: "01 阿离登场 后处理完成 · 新版本已用于拼接", to: { k: "seg", videoId: "v1", segId: "s3", sheet: "hist" } },
      { text: "01 阿离登场 后处理失败", to: { k: "seg", videoId: "v1", segId: "s3", sheet: "hist" } },
    ]);
  });
});

describe("mvm — 导出与导航", () => {
  it("export toasts: my exports that finished since the last poll; others' (an admin's 全部) say nothing (final review)", () => {
    const videos = [V, { ...V, id: "v2", name: "别人的视频", ownerId: "u2" }];
    const prev = new Map([["e1", "running"], ["e2", "running"], ["e3", "running"], ["e4", "done"]]);
    const exports = [exp({ id: "e1" }), exp({ id: "e2", videoId: "v2" }), exp({ id: "e3", status: "failed", file: null, error: "x" }), exp({ id: "e4" }), exp({ id: "e5", status: "running", file: null })];
    expect(exportNotices(prev, { exports, videos }, "u1")).toEqual([
      { text: "「雨夜追踪 · 预告片」导出完成", download: { file: "exports/x.mp4", name: "雨夜追踪 · 预告片.mp4" } },
      { text: "「雨夜追踪 · 预告片」导出失败", download: null },
    ]);
    expect(exportNotices(null, { exports, videos }, "u1")).toEqual([]); // the first poll only learns what is there
  });

  it("links and pack order", () => {
    expect(targetHref({ k: "seg", videoId: "v1", segId: "s3" })).toBe("/mobile/v/v1/s/s3");
    expect(targetHref({ k: "res", packId: "p1", resId: "r9" })).toBe("/mobile/packs/p1?res=r9");
    expect(targetHref({ k: "video", videoId: "v1" })).toBe("/mobile/v/v1");
    expect(targetHref({ k: "seg", videoId: "v1", segId: "s3", sheet: "hist" })).toBe("/mobile/v/v1/s/s3?sheet=hist");
    expect(packOrder([P, { ...P, id: "p2" }, { ...P, id: "p3" }], ["p3"]).map((p) => p.id)).toEqual(["p3", "p1", "p2"]);
  });
});

describe("mvm — 标签页 (round 3)", () => {
  it("each tab remembers the page it was left on", () => {
    let mem = tabMemory([], "/mobile/v/v1/s/s3");
    mem = tabMemory(mem, "/mobile/packs/p1");
    expect(mem[0]).toBe("/mobile/v/v1/s/s3");
    expect(mem[1]).toBe("/mobile/packs/p1");
    mem = tabMemory(mem, "/mobile/v/v1");
    expect(mem[0]).toBe("/mobile/v/v1");
    expect(tabMemory(mem, "/mobile/me")[3]).toBe("/mobile/me");
  });
});

describe("mvm — 改写模型 (round 3)", () => {
  const c = { rwModel: "Qwen3-Max", models: [{ name: "Qwen3-Max", key: "" }, { name: "DeepSeek-V3", key: "••••91c0" }, { name: "Kimi", key: "••••aa00" }] };
  it("the one picked while the app is open, else the default, if it has a key; else the first keyed one", () => {
    expect(rwModelName(null, c)).toBe("DeepSeek-V3");
    expect(rwModelName("Kimi", c)).toBe("Kimi");
    expect(rwModelName(null, { ...c, rwModel: "Kimi" })).toBe("Kimi");
    expect(rwModelName(null, { ...c, models: [{ name: "Qwen3-Max", key: "" }] })).toBeNull();
  });
});

describe("mvm — 按当前设置重新生成 (final review)", () => {
  it("says what was queued, what needs fixing, what waits for the previous segment (Motion) and what the server refused", () => {
    expect(regenSummary(["ok", "ok"])).toBe("已按当前设置重新排队 2 个片段");
    expect(regenSummary(["ok", "motion", "motion"])).toBe("已按当前设置重新排队 1 个片段 · 2 个要等前一片段生成完（Motion 衔接）");
    expect(regenSummary(["ok", "blocked"])).toBe("已按当前设置重新排队 1 个片段 · 1 个需先修正");
    expect(regenSummary(["blocked", "blocked"])).toBe("这些片段需要先修正才能生成");
    expect(regenSummary([{ error: "无法连接 ComfyUI" }, { error: "无法连接 ComfyUI" }])).toBe("未能提交：无法连接 ComfyUI");
    expect(regenSummary(["motion", "blocked"])).toBe("1 个要等前一片段生成完（Motion 衔接） · 1 个需先修正");
    expect(regenSummary(["ok", { error: "额度不足" }])).toBe("已按当前设置重新排队 1 个片段 · 1 个未能提交：额度不足");
  });
});

describe("mvm — 取消导出 (final review)", () => {
  it("a cancelled export says nothing as a toast and reads 已取消 in 最近", () => {
    const prev = new Map([["e1", "running"]]);
    const cancelled = exp({ id: "e1", status: "failed", file: null, error: "已取消" });
    expect(exportNotices(prev, { exports: [cancelled], videos: [V] }, "u1")).toEqual([]);
    const rows = historyRows({ history: [], exports: [{ ...cancelled, createdAt: 5 }], segments: [], videos: [V], resources: [], packs: [P], jobs: [] }, 10);
    expect(rows[0]).toMatchObject({ sub: "已取消导出", failed: false, act: null });
  });
});

describe("mvm — 前端路由 (2026-10-27)", () => {
  it("reads which screen a /mobile path shows, ids decoded", () => {
    expect(parseRoute("/mobile")).toEqual({ k: "videos" });
    expect(parseRoute("/mobile/")).toEqual({ k: "videos" });
    expect(parseRoute("/mobile/v/vd_1")).toEqual({ k: "video", id: "vd_1" });
    expect(parseRoute("/mobile/v/vd_1/s/sg_2")).toEqual({ k: "seg", id: "vd_1", seg: "sg_2" });
    expect(parseRoute("/mobile/packs")).toEqual({ k: "packs" });
    expect(parseRoute("/mobile/packs/pk_3")).toEqual({ k: "pack", id: "pk_3" });
    expect(parseRoute("/mobile/tasks")).toEqual({ k: "tasks" });
    expect(parseRoute("/mobile/me")).toEqual({ k: "me" });
    expect(parseRoute("/mobile/v/a%20b")).toEqual({ k: "video", id: "a b" });
    expect(parseRoute("/mobile/nope")).toEqual({ k: "missing" });
    expect(parseRoute("/mobile/v/vd_1/x")).toEqual({ k: "missing" });
  });
});

import { STRIP_BG } from "./mvm";

describe("STRIP_BG — a video card's segment blocks, phone and desktop alike (2026-10-31)", () => {
  it("solid blocks per state; none so light it vanishes on a hovered card", () => {
    expect(STRIP_BG).toEqual({
      done: "var(--color-accent-600)", running: "var(--color-accent-300)", queued: "var(--color-neutral-400)",
      draft: "var(--color-neutral-300)", failed: "color-mix(in srgb,var(--color-danger,#b4443c) 30%,transparent)",
    });
    // The hovered card tints to about neutral-200 / accent-100: a block that light disappears into it.
    expect(Object.values(STRIP_BG).filter((c) => /(neutral|accent)-(100|200)\)/.test(c))).toEqual([]);
  });
});
