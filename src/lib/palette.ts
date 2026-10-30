/**
 * 主题配色 (2026-10-31): the colour palette, apart from light / dark. Remembered per browser like the theme, and set on
 * <html data-palette> (absent for the default), so the desktop, the phone, 后台 and the sign-in pages all follow it;
 * globals.css and mobile/mobile.css hold each palette's tokens, light and dark.
 */
export type PaletteId = "blue" | "organic" | "lime" | "lavender" | "sakura" | "graphite";
export const PALETTES: { id: PaletteId; name: string; desc: string; swatches: [string, string, string] }[] = [
  { id: "blue", name: "清透蓝", desc: "默认", swatches: ["#f2f5f8", "#5493c9", "#5493c9"] },
  { id: "organic", name: "自然有机", desc: "亚麻米白、鼠尾草绿、陶土", swatches: ["#f8f6f2", "#759e61", "#b96c46"] },
  { id: "lime", name: "柠檬绿", desc: "清爽柠檬绿、薄荷白、明黄", swatches: ["#f6f7f2", "#86b12f", "#caac16"] },
  { id: "lavender", name: "薰衣草", desc: "雾紫、灰丁香、玫瑰", swatches: ["#f4f2f7", "#8b74b4", "#b86f94"] },
  { id: "sakura", name: "樱花粉", desc: "樱粉、奶白、珊瑚", swatches: ["#f7f2f4", "#c1677d", "#c77f60"] },
  { id: "graphite", name: "石墨", desc: "炭灰、纸白、铜色", swatches: ["#f3f5f7", "#6b7580", "#a0724b"] },
];
export const PALETTE_KEY = "h3studio-palette";
export const normalizePalette = (v: unknown): PaletteId => PALETTES.find((p) => p.id === v)?.id ?? "blue";

const others = PALETTES.filter((p) => p.id !== "blue").map((p) => `'${p.id}'`).join(",");
/** Inline in <head>: the remembered theme and palette, applied before the first paint. */
export const themeBoot =
  `try{var d=document.documentElement,t=localStorage.getItem('h3studio-theme');if(t)d.setAttribute('data-theme',t);` +
  `var p=localStorage.getItem('${PALETTE_KEY}');if([${others}].indexOf(p)>=0)d.setAttribute('data-palette',p)}catch(e){}`;
