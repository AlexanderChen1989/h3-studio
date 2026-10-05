import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import { makeAudio, makeImage, makeVideo } from "@/test/media-fixtures";
import { audioPeaks, changeTempo, makeThumb, probe, remuxFaststart } from "./media";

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
});
