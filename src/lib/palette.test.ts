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
    expect(PALETTES.map((p) => [p.id, p.name])).toEqual([["blue", "清透蓝"], ["organic", "自然有机"]]);
    expect(normalizePalette("organic")).toBe("organic");
    expect(normalizePalette("neon")).toBe("blue");
    expect(normalizePalette(null)).toBe("blue");
  });
  it("the page applies the remembered theme and palette before it paints; the default palette sets nothing", () => {
    expect(boot({ "h3studio-theme": "dark", "h3studio-palette": "organic" })).toEqual({ "data-theme": "dark", "data-palette": "organic" });
    expect(boot({ "h3studio-palette": "blue" })).toEqual({});
    expect(boot({ "h3studio-palette": "x\" onload=\"alert(1)" })).toEqual({});
    expect(boot({}, true)).toEqual({});
  });
  it("自然有机 sets every colour the default palette sets, light and dark, on the desktop and the phone", () => {
    const g = css("globals.css");
    const base = tokens(g, ":root");
    expect(base.size).toBeGreaterThan(30);
    for (const sel of ['html[data-palette="organic"]', 'html[data-palette="organic"][data-theme="dark"]']) {
      expect([...base].filter((t) => !tokens(g, sel).has(t)), sel).toEqual([]);
    }
    const m = css("mobile/mobile.css");
    const mBase = tokens(m, "[data-mtheme]");
    expect(mBase.size).toBeGreaterThan(30);
    for (const sel of ['html[data-palette="organic"] [data-mtheme]', 'html[data-palette="organic"] [data-mtheme="dark"]']) {
      expect([...mBase].filter((t) => !tokens(m, sel).has(t)), sel).toEqual([]);
    }
  });
});
