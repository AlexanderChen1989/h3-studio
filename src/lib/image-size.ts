import { z } from "zod";

export const IMAGE_MAX_MP = 2.4;
export const IMAGE_PRESET_RATIOS = ["src", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"] as const;
export const IMAGE_MP_LEVELS = [1, 2, 2.4] as const;
/** 自定义宽 × 高 range per side (the workflows need ≥ 256). */
export const IMAGE_WH_MIN = 256;
export const IMAGE_WH_MAX = 4096;

/**
 * 比例与分辨率 (design v13): 尺寸 is one of the MP levels (`mp`), 自定义像素数目 (`cmp`, with the chosen 比例) or
 * 自定义宽 × 高 (`wh`, the 比例 is ignored). The inactive fields are kept so the dialog remembers them.
 * 比例 `src` (跟随原图 / 跟随 Body) follows the source image whatever 尺寸 row was last used, except `wh`.
 */
export type SizeMode = "mp" | "cmp" | "wh";
export type ImageSizeSpec = { sm: SizeMode; ratio: string; mp: number; cmp: number; cw: number; ch: number };
const DEFAULTS: ImageSizeSpec = { sm: "mp", ratio: "16:9", mp: 1, cmp: 2, cw: 1280, ch: 720 };

/** A full spec from the fields that matter. */
export const size = (p: Partial<ImageSizeSpec>): ImageSizeSpec => ({ ...DEFAULTS, ...p });

/** Old `{mode: "preset", ratio, mp}` / `{mode: "custom", cw:ch ratio, cmp}` specs (saved drafts, older clients). */
function upgrade(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const o = raw as Record<string, unknown>;
  if ("sm" in o) return { ...DEFAULTS, ...o };
  if (o.mode === "preset") return { ...DEFAULTS, sm: "mp", ratio: o.ratio, mp: o.mp };
  if (o.mode === "custom") return { ...DEFAULTS, sm: "cmp", ratio: `${o.cw}:${o.ch}`, cmp: o.cmp };
  return raw;
}
export const ImageSizeSpecSchema = z.preprocess(upgrade, z.object({
  sm: z.enum(["mp", "cmp", "wh"]), ratio: z.string(), mp: z.number(), cmp: z.number(), cw: z.number(), ch: z.number(),
}));

type Dims = { width: number; height: number };
const snap = (n: number) => Math.max(32, Math.round(n / 32) * 32);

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
  if (spec.sm === "wh") {
    const d = { width: snap(spec.cw), height: snap(spec.ch) };
    if (![d.width, d.height].every((n) => n >= IMAGE_WH_MIN && n <= IMAGE_WH_MAX)) throw new Error(`宽高范围 ${IMAGE_WH_MIN}–${IMAGE_WH_MAX} 像素`);
    if (d.width * d.height > IMAGE_MAX_MP * 1e6) throw new Error(`宽 × 高不能超过 ${IMAGE_MAX_MP} MP`);
    return d;
  }
  if (spec.ratio === "src") {
    if (!src) throw new Error("跟随原图需要参考图 @1");
    return fit(src.width, src.height, Math.min(IMAGE_MAX_MP, (src.width * src.height) / 1e6));
  }
  const m = /^(\d+):(\d+)$/.exec(spec.ratio);
  if (!m) throw new Error(`未知比例 ${spec.ratio}`);
  if (spec.sm === "cmp") {
    if (!(spec.cmp >= 0.5 && spec.cmp <= IMAGE_MAX_MP)) throw new Error(`像素数目范围 0.5–${IMAGE_MAX_MP} MP`);
    return fit(Number(m[1]), Number(m[2]), spec.cmp);
  }
  if (!(IMAGE_MP_LEVELS as readonly number[]).includes(spec.mp)) throw new Error("像素数目须为 1 / 2 / 2.4 MP");
  return fit(Number(m[1]), Number(m[2]), spec.mp);
}
