import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { makeAudio, makeImage, makeVideo } from "@/test/media-fixtures";
import { audioLevel, audioPeaks, changeTempo, joinLines, makeThumb, probe, remuxFaststart } from "./media";

const dir = useTempDataDir();

describe("media", () => {
  it("probes video, image and audio", async () => {
    const v = makeVideo(path.join(dir(), "v.mp4"), { seconds: 1 });
    expect(await probe(v)).toMatchObject({ width: 128, height: 72, hasVideo: true, hasAudio: true });
    expect((await probe(v)).durationSec).toBeCloseTo(1, 0);
    const i = makeImage(path.join(dir(), "i.png"));
    expect(await probe(i)).toMatchObject({ width: 320, height: 180 });
    const a = makeAudio(path.join(dir(), "a.wav"), 2);
    expect(await probe(a)).toMatchObject({ hasVideo: false, hasAudio: true });
  });
  it("thumbnails short videos and images", async () => {
    const v = makeVideo(path.join(dir(), "short.mp4"), { seconds: 0.3 });
    await makeThumb(v, path.join(dir(), "t1.jpg"), "video");
    await makeThumb(makeImage(path.join(dir(), "i.png")), path.join(dir(), "t2.jpg"), "image");
    expect(fs.statSync(path.join(dir(), "t1.jpg")).size).toBeGreaterThan(0);
    expect(fs.statSync(path.join(dir(), "t2.jpg")).size).toBeGreaterThan(0);
  });
  it("remuxes in place, changes tempo, computes peaks", async () => {
    const v = makeVideo(path.join(dir(), "r.mp4"));
    await remuxFaststart(v);
    expect((await probe(v)).hasVideo).toBe(true);
    const a = makeAudio(path.join(dir(), "a.wav"), 4);
    await changeTempo(a, path.join(dir(), "fast.wav"), 1.2);
    expect((await probe(path.join(dir(), "fast.wav"))).durationSec!).toBeLessThan(3.6);
    const peaks = await audioPeaks(a, 24);
    expect(peaks).toHaveLength(24);
    expect(Math.max(...peaks)).toBe(1);
  });
  it("levels each 对白 line, sets its tempo and joins them with silence between", async () => {
    const loud = makeAudio(path.join(dir(), "l0.flac"), 2);
    const quiet = makeAudio(path.join(dir(), "l1.flac"), 2, -10);
    expect((await audioLevel(quiet)).rms).toBeCloseTo((await audioLevel(loud)).rms - 10, 0);
    const out = path.join(dir(), "dlg.flac");
    await joinLines([{ abs: loud, tempo: 1 }, { abs: quiet, tempo: 1.25 }], 0.5, out);
    expect((await probe(out)).durationSec!).toBeCloseTo(2 + 0.5 + 1.6, 1);
    const part = (from: number, to: number) => {
      const abs = path.join(dir(), `part_${from}.wav`);
      execFileSync("ffmpeg", ["-y", "-v", "error", "-i", out, "-af", `atrim=${from}:${to}`, abs]);
      return audioLevel(abs);
    };
    const [a, b] = [await part(0.2, 1.8), await part(2.7, 3.9)];
    expect(a.rms).toBeCloseTo(-20, 0);
    expect(b.rms).toBeCloseTo(-20, 0);
    expect((await part(2.05, 2.45)).peak).toBeLessThan(-60); // the gap is silent
  });

  it("does not raise a line past -1 dBFS peak to level it", async () => {
    const spiky = path.join(dir(), "spiky.flac");
    // quiet on average, one loud click: levelling is held back by the click
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "aevalsrc='if(lt(t,0.01),0.9*sin(2*PI*330*t),0.01*sin(2*PI*330*t))':d=2", spiky]);
    const out = path.join(dir(), "held.flac");
    await joinLines([{ abs: spiky, tempo: 1 }], 0.25, out);
    expect((await audioLevel(out)).peak).toBeLessThanOrEqual(-0.9);
  });
});
