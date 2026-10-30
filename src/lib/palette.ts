/**
 * 主题配色 (2026-10-31): the colour palette, apart from light / dark. Remembered per browser like the theme, and set on
 * <html data-palette> (absent for the default), so the desktop, the phone, 后台 and the sign-in pages all follow it;
 * globals.css and mobile/mobile.css hold each palette's tokens, light and dark.
 */
export type PaletteId = "blue" | "organic" | "lime" | "lavender" | "sakura" | "graphite";
export const PALETTES: { id: PaletteId; name: string; desc: string; swatches: [string, string, string] }[] = [
  { id: "blue", name: "清透蓝", desc: "默认", swatches: ["#f2f6fa", "#3d86ca", "#235480"] },
  { id: "organic", name: "自然有机", desc: "亚麻米白、鼠尾草绿、陶土", swatches: ["#f3efe6", "#5b7b4d", "#b56d4a"] },
  { id: "lime", name: "柠檬绿", desc: "清爽柠檬绿、薄荷白、明黄", swatches: ["#f4f6ef", "#6e981b", "#ecc813"] },
  { id: "lavender", name: "薰衣草", desc: "雾紫、灰丁香、玫瑰", swatches: ["#f1eff5", "#7352ad", "#b24d80"] },
  { id: "sakura", name: "樱花粉", desc: "樱粉、奶白、珊瑚", swatches: ["#f5eff1", "#bd4261", "#c66339"] },
  { id: "graphite", name: "石墨", desc: "炭灰、纸白、铜色", swatches: ["#f0f2f5", "#4e565f", "#b57c4a"] },
];
export const PALETTE_KEY = "h3studio-palette";
export const normalizePalette = (v: unknown): PaletteId => PALETTES.find((p) => p.id === v)?.id ?? "blue";

const others = PALETTES.filter((p) => p.id !== "blue").map((p) => `'${p.id}'`).join(",");
/** Inline in <head>: the remembered theme and palette, applied before the first paint. */
export const themeBoot =
  `try{var d=document.documentElement,t=localStorage.getItem('h3studio-theme');if(t)d.setAttribute('data-theme',t);` +
  `var p=localStorage.getItem('${PALETTE_KEY}');if([${others}].indexOf(p)>=0)d.setAttribute('data-palette',p)}catch(e){}`;
