import { describe, expect, it } from "vitest";
import { imageSize } from "./image-size";

describe("imageSize", () => {
  it("computes preset sizes aligned to 32", () => {
    expect(imageSize({ mode: "preset", ratio: "16:9", mp: 1 })).toEqual({ width: 1344, height: 736 });
    expect(imageSize({ mode: "preset", ratio: "1:1", mp: 2 })).toEqual({ width: 1408, height: 1408 });
    expect(imageSize({ mode: "preset", ratio: "16:9", mp: 2.4 })).toEqual({ width: 2080, height: 1152 });
  });
  it("never exceeds 2.4 MP", () => {
    const d = imageSize({ mode: "preset", ratio: "3:2", mp: 2.4 });
    expect(d).toEqual({ width: 1888, height: 1248 });
    expect(d.width * d.height).toBeLessThanOrEqual(2_400_000);
  });
  it("follows the source image aspect, capped at 2.4 MP", () => {
    expect(imageSize({ mode: "preset", ratio: "src", mp: 2 }, { width: 4096, height: 2304 })).toEqual({ width: 2080, height: 1152 });
    expect(imageSize({ mode: "preset", ratio: "src", mp: 2 }, { width: 1000, height: 1000 })).toEqual({ width: 992, height: 992 });
  });
  it("validates custom input", () => {
    expect(imageSize({ mode: "custom", cw: 2, ch: 1, cmp: 1 })).toEqual({ width: 1408, height: 704 });
    expect(() => imageSize({ mode: "custom", cw: 16, ch: 9, cmp: 4 })).toThrow("0.5–2.4");
    expect(() => imageSize({ mode: "preset", ratio: "src", mp: 1 })).toThrow("参考图");
    expect(() => imageSize({ mode: "custom", cw: 40, ch: 1, cmp: 1 })).toThrow("256");
  });
});
