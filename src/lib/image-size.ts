import { z } from "zod";

export const IMAGE_MAX_MP = 2.4;
export const IMAGE_PRESET_RATIOS = ["src", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"] as const;
export const IMAGE_MP_LEVELS = [1, 2, 2.4] as const;

export const ImageSizeSpecSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("preset"), ratio: z.string(), mp: z.number() }),
  z.object({ mode: z.literal("custom"), cw: z.number(), ch: z.number(), cmp: z.number() }),
]);
export type ImageSizeSpec = z.infer<typeof ImageSizeSpecSchema>;
type Dims = { width: number; height: number };

function fit(a: number, b: number, mp: number): Dims {
  const px = mp * 1e6;
  const calc = (op: (x: number) => number): Dims => ({
    width: op(Math.sqrt((px * a) / b) / 32) * 32,
    height: op(Math.sqrt((px * b) / a) / 32) * 32,
  });
  let d = calc(Math.round);
  if (d.width * d.height > IMAGE_MAX_MP * 1e6) d = calc(Math.floor);
  if (d.width < 256 || d.height < 256) throw new Error("比例过于极端，宽高需至少 256 像素");
  return d;
}

export function imageSize(spec: ImageSizeSpec, src?: Dims): Dims {
  if (spec.mode === "custom") {
    if (!(spec.cw > 0 && spec.ch > 0)) throw new Error("自定义比例需为正数");
    if (!(spec.cmp >= 0.5 && spec.cmp <= IMAGE_MAX_MP)) throw new Error("像素数目范围 0.5–2.4 MP");
    return fit(spec.cw, spec.ch, spec.cmp);
  }
  if (spec.ratio === "src") {
    if (!src) throw new Error("跟随原图需要参考图 @1");
    return fit(src.width, src.height, Math.min(IMAGE_MAX_MP, (src.width * src.height) / 1e6));
  }
  const m = /^(\d+):(\d+)$/.exec(spec.ratio);
  if (!m) throw new Error(`未知比例 ${spec.ratio}`);
  if (!(IMAGE_MP_LEVELS as readonly number[]).includes(spec.mp)) throw new Error("像素数目须为 1 / 2 / 2.4 MP");
  return fit(Number(m[1]), Number(m[2]), spec.mp);
}
