import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizePalette, PALETTES, themeBoot } from "./palette";

const css = (f: string) => fs.readFileSync(path.join(__dirname, "..", "app", f), "utf8");
/** The custom properties a rule block defines, by the block's selector (the last block with that exact selector). */
function tokens(text: string, selector: string): Set<string> {
  const at = text.lastIndexOf(`${selector}{`) >= 0 ? text.lastIndexOf(`${selector}{`) : text.lastIndexOf(`${selector} {`);
  if (at < 0) return new Set();
  const body = text.slice(text.indexOf("{", at) + 1, text.indexOf("}", at));
  return new Set([...body.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}
/** A rule block's colour values by token name (the last block with that exact selector at the start of a line). */
function values(text: string, selector: string): Record<string, string> {
  const hits = [...text.matchAll(new RegExp(`(?:^|\\n)${selector.replace(/[[\]()".*+?^$|\\]/g, "\\$&")}\\s*\\{`, "g"))];
  const at = hits.length ? hits[hits.length - 1].index! : -1;
  if (at < 0) return {};
  const body = text.slice(text.indexOf("{", at) + 1, text.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/(--color-[a-z0-9-]+)\s*:\s*([^;]+)/g)].map((m) => [m[1], m[2].trim()]));
}
/** HSL lightness of a #rrggbb colour, 0–1. */
const lightness = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
};
/** Runs the boot script against a stored theme / palette; returns the <html> attributes it set. */
function boot(stored: Record<string, string>, throws = false): Record<string, string> {
  const attrs: Record<string, string> = {};
  const localStorage = { getItem: (k: string) => { if (throws) throw new Error("blocked"); return stored[k] ?? null; } };
  const document = { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } };
  new Function("localStorage", "document", themeBoot)(localStorage, document);
  return attrs;
}

describe("主题配色 (2026-10-31)", () => {
  it("offers the current blue and a natural, organic palette; anything else stored reads as the default", () => {
    expect(PALETTES.map((p) => [p.id, p.name])).toEqual([["blue", "清透蓝"], ["organic", "自然有机"], ["lime", "柠檬绿"], ["lavender", "薰衣草"], ["sakura", "樱花粉"], ["graphite", "石墨"]]);
    expect(normalizePalette("organic")).toBe("organic");
    expect(normalizePalette("graphite")).toBe("graphite");
    expect(normalizePalette("neon")).toBe("blue");
    expect(normalizePalette(null)).toBe("blue");
  });
  it("the page applies the remembered theme and palette before it paints; the default palette sets nothing", () => {
    expect(boot({ "h3studio-theme": "dark", "h3studio-palette": "organic" })).toEqual({ "data-theme": "dark", "data-palette": "organic" });
    expect(boot({ "h3studio-palette": "lime" })).toEqual({ "data-palette": "lime" });
    expect(boot({ "h3studio-palette": "blue" })).toEqual({});
    expect(boot({ "h3studio-palette": "x\" onload=\"alert(1)" })).toEqual({});
    expect(boot({}, true)).toEqual({});
  });
  it("every other palette sets every colour the default palette sets, light and dark, on the desktop and the phone", () => {
    const g = css("globals.css");
    const base = tokens(g, ":root");
    expect(base.size).toBeGreaterThan(30);
    const others = PALETTES.filter((p) => p.id !== "blue").map((p) => p.id);
    for (const sel of others.flatMap((id) => [`html[data-palette="${id}"]`, `html[data-palette="${id}"][data-theme="dark"]`])) {
      expect([...base].filter((t) => !tokens(g, sel).has(t)), sel).toEqual([]);
    }
    const m = css("mobile/mobile.css");
    const mBase = tokens(m, "[data-mtheme]");
    expect(mBase.size).toBeGreaterThan(30);
    for (const sel of others.flatMap((id) => [`html[data-palette="${id}"] [data-mtheme]`, `html[data-palette="${id}"] [data-mtheme="dark"]`])) {
      expect([...mBase].filter((t) => !tokens(m, sel).has(t)), sel).toEqual([]);
    }
  });
  it("no palette is dark and heavy (2026-10-31): finished-segment blocks stay mid-tone in light mode, dark mode is lifted off black", () => {
    const g = css("globals.css");
    const m = css("mobile/mobile.css");
    const others = PALETTES.filter((p) => p.id !== "blue").map((p) => p.id);
    const light = [values(g, ":root"), values(m, "[data-mtheme]"), ...others.flatMap((id) => [values(g, `html[data-palette="${id}"]`), values(m, `html[data-palette="${id}"] [data-mtheme]`)])];
    const dark = [values(g, 'html[data-theme="dark"]'), values(m, '[data-mtheme="dark"]'), ...others.flatMap((id) => [values(g, `html[data-palette="${id}"][data-theme="dark"]`), values(m, `html[data-palette="${id}"] [data-mtheme="dark"]`)])];
    expect(light).toHaveLength(12);
    for (const t of light) expect(lightness(t["--color-accent-800"]), t["--color-accent-800"]).toBeGreaterThanOrEqual(0.33);
    for (const t of dark) expect(lightness(t["--color-bg"]), t["--color-bg"]).toBeGreaterThanOrEqual(0.08);
  });
});
