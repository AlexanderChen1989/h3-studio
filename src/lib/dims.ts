export const RATIOS = [
  { r: "21:9", hint: "电影宽银幕" },
  { r: "16:9", hint: "横屏" },
  { r: "4:3", hint: "传统横屏" },
  { r: "1:1", hint: "方形" },
  { r: "3:4", hint: "竖版" },
  { r: "9:16", hint: "全屏竖屏" },
] as const;
export type Ratio = (typeof RATIOS)[number]["r"];
export type Res = "768P" | "2K";
export type Dims = { width: number; height: number };

const TABLE: Record<Res, Record<Ratio, [number, number]>> = {
  "768P": { "21:9": [1792, 768], "16:9": [1344, 768], "4:3": [1024, 768], "1:1": [768, 768], "3:4": [768, 1024], "9:16": [768, 1344] },
  "2K": { "21:9": [2976, 1248], "16:9": [2560, 1440], "4:3": [1920, 1440], "1:1": [1440, 1440], "3:4": [1440, 1920], "9:16": [1440, 2560] },
};

export const isRatio = (v: unknown): v is Ratio => typeof v === "string" && RATIOS.some((o) => o.r === v);
export const isRes = (v: unknown): v is Res => v === "768P" || v === "2K";

export function videoDims(ratio: Ratio, res: Res): Dims {
  const [width, height] = TABLE[res][ratio];
  return { width, height };
}
export const genDims = (ratio: Ratio): Dims => videoDims(ratio, "768P");
export const dimsLabel = (d: Dims): string => `${d.width}×${d.height}`;

/** MiniMax H3 needs 17k+5 frames; snap the 24 fps duration upward. */
export function h3Length(durationSec: number, fps = 24): number {
  const raw = Math.max(5, Math.round(durationSec * fps));
  return raw + ((5 - (raw % 17) + 17) % 17);
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
