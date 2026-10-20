export const RATIOS = [
  { r: "21:9", hint: "电影宽银幕" },
  { r: "16:9", hint: "横屏" },
  { r: "3:2", hint: "照片横版" },
  { r: "4:3", hint: "传统横屏" },
  { r: "1:1", hint: "方形" },
  { r: "3:4", hint: "竖版" },
  { r: "2:3", hint: "照片竖版" },
  { r: "9:16", hint: "全屏竖屏" },
] as const;
export type Ratio = (typeof RATIOS)[number]["r"];
/** A preset ("360P" | "480P" | "720P") or a custom pixel budget like "0.60MP" (0.1–0.98). */
export type Res = string;
export type Dims = { width: number; height: number };

export const RES_PRESETS = [
  { v: "360P", mp: 0.2304, hint: "预览" },
  { v: "480P", mp: 0.4096, hint: "标清" },
  { v: "720P", mp: 0.9216, hint: "高清" },
] as const;
export const MP_MIN = 0.1;
export const MP_MAX = 0.98;
export const DEFAULT_RES = "720P";

export const isRatio = (v: unknown): v is Ratio => typeof v === "string" && RATIOS.some((o) => o.r === v);
export const isPresetRes = (v: unknown): boolean => RES_PRESETS.some((o) => o.v === v);
export function isRes(v: unknown): v is Res {
  if (isPresetRes(v)) return true;
  if (typeof v !== "string" || !/^\d(\.\d{1,2})?MP$/.test(v)) return false;
  const n = parseFloat(v);
  return n >= MP_MIN && n <= MP_MAX;
}
export const customRes = (mp: number): Res => `${Math.min(MP_MAX, Math.max(MP_MIN, Math.round(mp * 100) / 100)).toFixed(2)}MP`;
export function mpOf(res: Res): number {
  const p = RES_PRESETS.find((o) => o.v === res);
  return p ? p.mp : isRes(res) ? parseFloat(res) : RES_PRESETS[2].mp;
}

/** Output size, exactly as the design computes it: width from the pixel budget, both sides multiples of 8, ≤ 0.98 MP. */
export function videoDims(ratio: Ratio, res: Res): Dims {
  const [a, b] = ratio.split(":").map(Number);
  const cap = MP_MAX * 1e6;
  let w = Math.round(Math.sqrt((mpOf(res) * 1e6 * a) / b) / 8) * 8;
  let h = Math.round((w * b) / a / 8) * 8;
  while (w * h > cap) {
    if (w >= h) w -= 8;
    else h -= 8;
  }
  return { width: Math.max(8, w), height: Math.max(8, h) };
}
/** H3 floors its canvas to multiples of 32, so generate at the next grid size up and crop back to videoDims. */
export function genDims(ratio: Ratio, res: Res): Dims {
  const d = videoDims(ratio, res);
  const up = (n: number) => Math.ceil(n / 32) * 32;
  return { width: up(d.width), height: up(d.height) };
}
export const dimsLabel = (d: Dims): string => `${d.width}×${d.height}`;
export function parseDims(label: string | null | undefined): Dims | null {
  const m = /^(\d+)×(\d+)$/.exec(label ?? "");
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/** MiniMax H3 needs 17k+5 frames: the first valid count at or above `frames`. */
export const h3Frames = (frames: number): number => frames + ((5 - (frames % 17) + 17) % 17);
/** A segment's length in whole seconds: 2 s (48 frames, sampled as 56) up to 15 s. */
export const SEG_MIN_SEC = 2;
export const SEG_MAX_SEC = 15;
/** Frames for a 24 fps duration, snapped upward to 17k+5. */
export function h3Length(durationSec: number, fps = 24): number {
  return h3Frames(Math.max(5, Math.round(durationSec * fps)));
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
