import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { makeAudio, makeVideo } from "@/test/media-fixtures";
import { cancelExport, exportPlan, startExport } from "./export";
import { dataPath } from "./files";
import { probe } from "./media";
import * as repo from "./repo";

const dir = useTempDataDir();
const dims = { width: 128, height: 72 };

describe("exportPlan", () => {
  it("concats without transitions and chains xfade/acrossfade with offsets", () => {
    const a = { file: "a.mp4", durationSec: 5, hasAudio: true }, b = { file: "b.mp4", durationSec: 5, hasAudio: false }, c = { file: "c.mp4", durationSec: 8, hasAudio: true };
    const none = exportPlan([a, b], "none", dims, "o.mp4");
    expect(none.totalSec).toBe(10);
    expect(none.args.join(" ")).toContain("concat=n=2:v=1:a=1[vout][aout]");
    expect(none.args.join(" ")).toContain("aevalsrc=0:c=stereo:s=48000:d=5.000");
    const fade = exportPlan([a, b, c], "fadewhite", dims, "o.mp4");
    expect(fade.totalSec).toBe(17);
    const fg = fade.args[fade.args.indexOf("-filter_complex") + 1];
    expect(fg).toContain("[v0][v1]xfade=transition=fadewhite:duration=0.5:offset=4.500[vx1]");
    expect(fg).toContain("[vx1][v2]xfade=transition=fadewhite:duration=0.5:offset=9.000[vx2]");
    expect(fg).toContain("[ax1][a2]acrossfade=d=0.5[ax2]");
  });

  it("runs ffmpeg for each transition with the expected duration", () => {
    const a = makeVideo(path.join(dir(), "a.mp4"), { seconds: 1 });
    const b = makeVideo(path.join(dir(), "b.mp4"), { seconds: 1, audio: false });
    for (const [t, expected] of [["none", 2], ["fade", 1.5]] as const) {
      const out = path.join(dir(), `${t}.mp4`);
      const { args } = exportPlan([{ file: a, durationSec: 1, hasAudio: true }, { file: b, durationSec: 1, hasAudio: false }], t, dims, out);
      execFileSync("ffmpeg", args.filter((x) => !["-progress", "pipe:1"].includes(x)));
      const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).toString());
      expect(d).toBeCloseTo(expected, 0);
    }
  });
});

describe("startExport", () => {
  it("validates segments and writes the stitched file", async () => {
    const v = repo.createVideo({ name: "雨夜 追踪", ratio: "16:9", res: "720P" });
    const mk = (name: string, genDims: string | null, status: "done" | "draft" = "done") => {
      const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
      const rel = `files/segments/${s.id}.mp4`;
      if (status === "done") makeVideo(dataPath(rel), { seconds: 1, size: "1280x720" });
      return repo.updateSegment(s.id, { name, status, outputFile: status === "done" ? rel : null, genDims })!;
    };
    const s1 = mk("城市俯瞰", "1280×720"), s2 = mk("街口推进", "1280×720"), stale = mk("错尺寸", "768×1344"), draft = mk("草稿", null, "draft");
    await expect(startExport(v.id, [], "none")).rejects.toThrow("至少");
    await expect(startExport(v.id, [s1.id, stale.id], "none")).rejects.toThrow("不一致");
    await expect(startExport(v.id, [draft.id], "none")).rejects.toThrow("尚未完成");
    const run = await startExport(v.id, [s2.id, s1.id], "fade");
    // Readable, plus 64 random bits: /api/files only asks for a session, so a path must not be guessable (design v29).
    expect(run.file).toMatch(/^exports\/雨夜追踪_\d{8}-\d{6}_[0-9a-f]{16}\.mp4$/);
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 20_000, interval: 200 });
    const info = await probe(dataPath(run.file!));
    expect(info).toMatchObject({ width: 1280, height: 720, hasAudio: true });
    expect(info.durationSec!).toBeCloseTo(1.5, 0);
  });
});

describe("export — 背景音乐 (2026-10-27: music H3 generates together with the voices comes out noisy; it is added here instead)", () => {
  it("loops the music under the cut, fades it out, ducks it under the voices and mixes it in", () => {
    const a = { file: "a.mp4", durationSec: 5, hasAudio: true }, b = { file: "b.mp4", durationSec: 5, hasAudio: true };
    const { args, totalSec } = exportPlan([a, b], "fade", dims, "o.mp4", 24, { file: "bgm.mp3", volume: 0.3 });
    expect(totalSec).toBe(9.5);
    const at = args.indexOf("bgm.mp3");
    expect(args.slice(at - 3, at + 1)).toEqual(["-stream_loop", "-1", "-i", "bgm.mp3"]);
    const fg = args[args.indexOf("-filter_complex") + 1];
    expect(fg).toContain("[ax1]asplit=2[am][ak]");
    expect(fg).toContain("[2:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.30,atrim=0:9.500,asetpts=PTS-STARTPTS,afade=t=out:st=7.500:d=2.000[bg]");
    expect(fg).toMatch(/\[bg\]\[ak\]sidechaincompress=[^;]+\[duck\]/);
    expect(fg).toContain("[am][duck]amix=inputs=2:duration=first:normalize=0[amix]");
    expect(args.filter((x, i) => args[i - 1] === "-map")).toEqual(["[vx1]", "[amix]"]);
    // Without music nothing changes.
    expect(exportPlan([a, b], "fade", dims, "o.mp4").args.join(" ")).not.toContain("amix");
  });
  it("runs in ffmpeg: a silent cut keeps its length and gets the (looped) music under it", () => {
    const silent = makeVideo(path.join(dir(), "m1.mp4"), { seconds: 2, audio: false });
    const music = makeAudio(path.join(dir(), "bgm.wav"), 1);
    const loudness = (withMusic: boolean) => {
      const out = path.join(dir(), `bgm-${withMusic}.mp4`);
      const { args } = exportPlan([{ file: silent, durationSec: 2, hasAudio: false }], "none", dims, out, 24, withMusic ? { file: music, volume: 0.5 } : undefined);
      execFileSync("ffmpeg", args.filter((x) => !["-progress", "pipe:1"].includes(x)));
      expect(Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).toString())).toBeCloseTo(2, 0);
      // The last second too: the 1 s music loops.
      const r = spawnSync("ffmpeg", ["-v", "info", "-ss", "1.1", "-i", out, "-t", "0.6", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr;
      return Number(/mean_volume: (-?[\d.]+) dB/.exec(r)?.[1] ?? -999);
    };
    expect(loudness(false)).toBeLessThan(-80);
    expect(loudness(true)).toBeGreaterThan(-40);
  });
  it("startExport takes a ready audio resource as the music; anything else is refused", async () => {
    const v = repo.createVideo({ name: "配乐", ratio: "16:9", res: "720P" });
    const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
    const rel = `files/segments/${s.id}.mp4`;
    makeVideo(dataPath(rel), { seconds: 1, size: "1280x720" });
    repo.updateSegment(s.id, { status: "done", outputFile: rel, genDims: "1280×720" });
    const p = repo.createPack();
    makeAudio(dataPath("files/uploads/bgm.wav"), 3);
    const bgm = repo.createResource({ packId: p.id, type: "audio", source: "upload", name: "bgm.wav", status: "ready", file: "files/uploads/bgm.wav", durationSec: 3 });
    const pic = repo.createResource({ packId: p.id, type: "image", source: "upload", name: "a.png", status: "ready", file: "files/uploads/a.png" });
    await expect(startExport(v.id, [s.id], "none", { resId: pic.id, volume: 0.3 })).rejects.toThrow("背景音乐");
    await expect(startExport(v.id, [s.id], "none", { resId: "rs_none", volume: 0.3 })).rejects.toThrow("背景音乐");
    const run = await startExport(v.id, [s.id], "none", { resId: bgm.id, volume: 0.3 });
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 20_000, interval: 200 });
    expect((await probe(dataPath(run.file!))).hasAudio).toBe(true);
  });
});

describe("startExport — Motion / Refine", () => {
  it("refuses takes generated with other Motion / Refine settings and exports refined takes at their size", async () => {
    const v = repo.createVideo({ name: "精修", ratio: "16:9", res: "720P" });
    repo.updateVideo(v.id, { refine: { on: true, scale: 1.5, steps: 4, denoise: 0.3 } });
    const mk = (name: string, genSig: string) => {
      const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
      const rel = `files/segments/${s.id}.mp4`;
      makeVideo(dataPath(rel), { seconds: 1, size: "1920x1080" });
      return repo.updateSegment(s.id, { name, status: "done", outputFile: rel, genDims: "1920×1080", genSig })!;
    };
    const ok = mk("精修片段", "m0|r1.5/4/0.3"), old = mk("旧设置", "m22/22|r0");
    await expect(startExport(v.id, [ok.id, old.id], "none")).rejects.toThrow("Motion / Refine");
    const run = await startExport(v.id, [ok.id], "none");
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 20_000, interval: 200 });
    expect(await probe(dataPath(run.file!))).toMatchObject({ width: 1920, height: 1080 });
  });
});

describe("startExport — 后处理 takes (design v24)", () => {
  it("accepts upscaled takes and exports every segment at the largest picked size", async () => {
    const v = repo.createVideo({ name: "放大", ratio: "16:9", res: "720P" });
    const mk = (name: string, size: string, p: Partial<Parameters<typeof repo.updateSegment>[1]>) => {
      const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
      const rel = `files/segments/${s.id}.mp4`;
      makeVideo(dataPath(rel), { seconds: 1, size });
      return repo.updateSegment(s.id, { name, status: "done", outputFile: rel, ...p })!;
    };
    const up = mk("放大片段", "2560x1440", { genDims: "2560×1440", genBaseDims: "1280×720", genPost: "SeedVR2 ×2" });
    const plain = mk("原片段", "1280x720", { genDims: "1280×720" });
    const wrong = mk("错底稿", "2560x1440", { genDims: "2560×1440", genBaseDims: "1344×768", genPost: "SeedVR2 ×2" });
    await expect(startExport(v.id, [up.id, wrong.id], "none")).rejects.toThrow("不一致");
    const run = await startExport(v.id, [plain.id, up.id], "none");
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 30_000, interval: 200 });
    expect(await probe(dataPath(run.file!))).toMatchObject({ width: 2560, height: 1440 });
  });
});

describe("export — 帧率", () => {
  it("runs at the takes' frame rate (48 fps after 插帧)", () => {
    const { args } = exportPlan([{ file: "a.mp4", durationSec: 2, hasAudio: true }], "none", dims, "out.mp4", 48);
    expect(args[args.indexOf("-filter_complex") + 1]).toContain("fps=48,");
    expect(args[args.indexOf("-r") + 1]).toBe("48");
    expect(exportPlan([{ file: "a.mp4", durationSec: 2, hasAudio: true }], "none", dims, "out.mp4").args).toContain("24");
  });
  it("refuses segments whose picked takes run at different frame rates, naming them", async () => {
    const v = repo.createVideo({ name: "帧率", ratio: "16:9", res: "720P" });
    const mk = (name: string, genFps: number | null) => {
      const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
      const rel = `files/segments/${s.id}.mp4`;
      makeVideo(dataPath(rel), { seconds: 1, size: "1280x720" });
      return repo.updateSegment(s.id, { name, status: "done", outputFile: rel, genDims: "1280×720", genFps })!;
    };
    const a = mk("开场", null), b = mk("追逐", 48), c = mk("收尾", 48);
    await expect(startExport(v.id, [a.id, b.id], "none")).rejects.toThrow("所选片段帧率不一致：「开场」24 fps，「追逐」48 fps。请给其余片段也做插帧，或只选同一帧率的片段");
    const run = await startExport(v.id, [b.id, c.id], "none");
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 30_000, interval: 200 });
    const fps = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", dataPath(run.file!)]).toString().trim();
    expect(fps).toBe("48/1");
  });
});

describe("export — review fixes", () => {
  it("I4: exports left running by a restart are marked failed and no longer block", async () => {
    const { recoverInterruptedExports } = await import("./export");
    const v = repo.createVideo({ name: "v", ratio: "16:9", res: "720P" });
    repo.createExport({ id: "ex_stuck", videoId: v.id, status: "running", progress: 40, file: "exports/x.mp4" });
    recoverInterruptedExports();
    expect(repo.getExport("ex_stuck")).toMatchObject({ status: "failed", error: "服务重启，导出中断" });
  });
});

describe("cancelExport (mobile round 3)", () => {
  const seed = (name: string, seconds: number, n: number) => {
    const v = repo.createVideo({ name, ratio: "16:9", res: "720P" });
    const segs = Array.from({ length: n }, (_, i) => {
      const s = repo.createSegment({ videoId: v.id, mode: "text", model: "standard", durationSec: 5 });
      const rel = `files/segments/${s.id}.mp4`;
      makeVideo(dataPath(rel), { seconds, size: "1280x720" });
      return repo.updateSegment(s.id, { name: `片段${i + 1}`, status: "done", outputFile: rel, genDims: "1280×720" })!;
    });
    return { v, ids: segs.map((s) => s.id) };
  };

  it("stops a running export: failed 已取消, the partial file removed", async () => {
    const { v, ids } = seed("长导出", 6, 3);
    const run = await startExport(v.id, ids, "fade");
    cancelExport(run.id);
    expect(repo.getExport(run.id)).toMatchObject({ status: "failed", error: "已取消" });
    await vi.waitFor(() => expect(fs.existsSync(dataPath(run.file!))).toBe(false), { timeout: 5000, interval: 100 });
    // The killed ffmpeg's close must not turn it into another failure (or done).
    await new Promise((r) => setTimeout(r, 300));
    expect(repo.getExport(run.id)).toMatchObject({ status: "failed", error: "已取消" });
  });

  it("refuses an export that already ended (409) and an unknown one (404)", async () => {
    const { v, ids } = seed("短导出", 1, 1);
    const run = await startExport(v.id, ids, "none");
    await vi.waitFor(() => expect(repo.getExport(run.id)!.status).toBe("done"), { timeout: 20_000, interval: 200 });
    expect(() => cancelExport(run.id)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => cancelExport("ex_nope")).toThrow(expect.objectContaining({ status: 404 }));
  });
});
