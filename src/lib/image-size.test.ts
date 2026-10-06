import { describe, expect, it } from "vitest";
import { imageSize, ImageSizeSpecSchema, size, type ImageSizeSpec } from "./image-size";

const mp = (ratio: string, m: number): ImageSizeSpec => size({ sm: "mp", ratio, mp: m });

describe("imageSize (design v13: 比例 + 尺寸 1/2/2.4MP · 自定义像素数目 · 自定义宽 × 高)", () => {
  it("computes ratio × MP sizes aligned to 32", () => {
    expect(imageSize(mp("16:9", 1))).toEqual({ width: 1344, height: 736 });
    expect(imageSize(mp("1:1", 2))).toEqual({ width: 1408, height: 1408 });
    expect(imageSize(mp("16:9", 2.4))).toEqual({ width: 2080, height: 1152 });
    expect(() => imageSize(mp("16:9", 3))).toThrow("1 / 2 / 2.4");
  });
  it("never exceeds 2.4 MP", () => {
    const d = imageSize(mp("3:2", 2.4));
    expect(d).toEqual({ width: 1888, height: 1248 });
    expect(d.width * d.height).toBeLessThanOrEqual(2_400_000);
  });
  it("自定义像素数目 uses the chosen ratio, 0.5–2.4 MP", () => {
    expect(imageSize(size({ sm: "cmp", ratio: "2:1", cmp: 1 }))).toEqual({ width: 1408, height: 704 });
    expect(() => imageSize(size({ sm: "cmp", ratio: "16:9", cmp: 4 }))).toThrow("0.5–2.4");
    expect(() => imageSize(size({ sm: "cmp", ratio: "40:1", cmp: 1 }))).toThrow("256");
  });
  it("自定义宽 × 高 ignores the ratio and snaps to 32 (256–4096 a side, ≤ 2.4 MP)", () => {
    expect(imageSize(size({ sm: "wh", ratio: "1:1", cw: 1280, ch: 720 }))).toEqual({ width: 1280, height: 736 });
    expect(imageSize(size({ sm: "wh", ratio: "src", cw: 1000, ch: 1500 }))).toEqual({ width: 992, height: 1504 });
    expect(() => imageSize(size({ sm: "wh", cw: 200, ch: 1024 }))).toThrow("256–4096");
    expect(() => imageSize(size({ sm: "wh", cw: 2048, ch: 2048 }))).toThrow("2.4 MP");
    expect(() => imageSize(size({ sm: "wh", cw: Number.NaN, ch: 720 }))).toThrow("256–4096");
  });
  it("跟随原图 follows the source aspect (capped at 2.4 MP) whatever 尺寸 row was last used", () => {
    expect(imageSize(mp("src", 2), { width: 4096, height: 2304 })).toEqual({ width: 2080, height: 1152 });
    expect(imageSize(size({ sm: "cmp", ratio: "src", cmp: 99 }), { width: 1000, height: 1000 })).toEqual({ width: 992, height: 992 });
    expect(() => imageSize(mp("src", 1))).toThrow("参考图");
  });
  it("accepts the old {mode: preset | custom} shape (saved drafts, older clients)", () => {
    expect(ImageSizeSpecSchema.parse({ mode: "preset", ratio: "src", mp: 2 })).toEqual(size({ sm: "mp", ratio: "src", mp: 2 }));
    expect(imageSize(ImageSizeSpecSchema.parse({ mode: "custom", cw: 2, ch: 1, cmp: 1 }))).toEqual({ width: 1408, height: 704 });
    expect(ImageSizeSpecSchema.parse({ sm: "wh", cw: 1024, ch: 1536 })).toEqual({ sm: "wh", ratio: "16:9", mp: 1, cmp: 2, cw: 1024, ch: 1536 });
  });
});
