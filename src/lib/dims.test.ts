import { describe, expect, it } from "vitest";
import { clock, dimsLabel, genDims, h3Length, isRatio, videoDims } from "./dims";

describe("dims", () => {
  it("maps ratio × res to the design table", () => {
    expect(videoDims("16:9", "768P")).toEqual({ width: 1344, height: 768 });
    expect(videoDims("21:9", "2K")).toEqual({ width: 2976, height: 1248 });
    expect(videoDims("9:16", "2K")).toEqual({ width: 1440, height: 2560 });
    expect(genDims("3:4")).toEqual({ width: 768, height: 1024 });
    expect(dimsLabel(videoDims("1:1", "2K"))).toBe("1440×1440");
  });
  it("snaps H3 frame counts to 17k+5", () => {
    expect([1, 5, 8, 10, 15].map((s) => h3Length(s))).toEqual([39, 124, 192, 243, 362]);
  });
  it("validates ratios and formats clocks", () => {
    expect(isRatio("16:9")).toBe(true);
    expect(isRatio("3:2")).toBe(false);
    expect(clock(5)).toBe("0:05");
    expect(clock(75)).toBe("1:15");
  });
});
