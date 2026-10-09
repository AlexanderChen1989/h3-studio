import { describe, expect, it } from "vitest";
import { clock, dimsLabel, genDims, h3Length, isRatio, isRes, mpOf, RATIOS, videoDims } from "./dims";

describe("dims", () => {
  it("computes output dims with the design formula (multiples of 8, ≤ 0.98 MP)", () => {
    expect(videoDims("16:9", "720P")).toEqual({ width: 1280, height: 720 });
    expect(videoDims("16:9", "480P")).toEqual({ width: 856, height: 480 });
    expect(videoDims("16:9", "360P")).toEqual({ width: 640, height: 360 });
    expect(videoDims("9:16", "720P")).toEqual({ width: 720, height: 1280 });
    expect(videoDims("21:9", "720P")).toEqual({ width: 1464, height: 624 });
    expect(videoDims("1:1", "720P")).toEqual({ width: 960, height: 960 });
    expect(videoDims("16:9", "0.98MP")).toEqual({ width: 1312, height: 744 });
    expect(videoDims("16:9", "0.10MP")).toEqual({ width: 424, height: 240 });
    expect(dimsLabel(videoDims("1:1", "720P"))).toBe("960×960");
  });
  it("offers the photo ratios 3:2 and 2:3, widest first", () => {
    expect(RATIOS.map((o) => o.r)).toEqual(["21:9", "16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"]);
    expect(videoDims("3:2", "720P")).toEqual({ width: 1176, height: 784 });
    expect(videoDims("2:3", "720P")).toEqual({ width: 784, height: 1176 });
    expect(videoDims("3:2", "480P")).toEqual({ width: 784, height: 520 });
    expect(genDims("3:2", "720P")).toEqual({ width: 1184, height: 800 });
    expect(genDims("2:3", "720P")).toEqual({ width: 800, height: 1184 });
  });
  it("rounds generation dims up to H3's 32-pixel grid", () => {
    expect(genDims("16:9", "720P")).toEqual({ width: 1280, height: 736 });
    expect(genDims("16:9", "480P")).toEqual({ width: 864, height: 480 });
    expect(genDims("9:16", "720P")).toEqual({ width: 736, height: 1280 });
    expect(genDims("1:1", "720P")).toEqual({ width: 960, height: 960 });
  });
  it("validates resolution values", () => {
    expect(["360P", "480P", "720P", "0.60MP", "0.1MP", "0.98MP"].map(isRes)).toEqual([true, true, true, true, true, true]);
    expect(["768P", "2K", "0.99MP", "0.05MP", "1MP", "abc"].map(isRes)).toEqual([false, false, false, false, false, false]);
    expect(mpOf("480P")).toBe(0.4096);
    expect(mpOf("0.60MP")).toBe(0.6);
  });
  it("snaps H3 frame counts to 17k+5", () => {
    expect([1, 5, 8, 10, 15].map((s) => h3Length(s))).toEqual([39, 124, 192, 243, 362]);
  });
  it("validates ratios and formats clocks", () => {
    expect(isRatio("16:9")).toBe(true);
    expect(isRatio("3:2")).toBe(true);
    expect(isRatio("5:4")).toBe(false);
    expect(clock(5)).toBe("0:05");
    expect(clock(75)).toBe("1:15");
  });
});
