import { describe, expect, it } from "vitest";
import { paramSig } from "./param-sig";

const base = { mode: "ref" as const, refs: ["a", "b"], refVoice: { a: "v1" } as Record<string, string>, firstRes: null, lastRes: null, durationSec: 5, model: "fast" as const, faceFix: false, sharpen: false, motion: true };

describe("paramSig (design GSIG, mobile round 3)", () => {
  it("is stable for the same inputs, whatever the refVoice key order", () => {
    expect(paramSig(base, "p")).toBe(paramSig({ ...base, refVoice: { a: "v1" } }, "p"));
    expect(paramSig({ ...base, refVoice: { b: "v2", a: "v1" } }, "p")).toBe(paramSig({ ...base, refVoice: { a: "v1", b: "v2" } }, "p"));
    expect(paramSig(base, " p ")).toBe(paramSig(base, "p"));
  });
  it("changes with each generation input", () => {
    const s = paramSig(base, "p");
    for (const v of [
      paramSig(base, "q"), paramSig({ ...base, refs: ["b", "a"] }, "p"), paramSig({ ...base, refVoice: {} }, "p"),
      paramSig({ ...base, durationSec: 8 }, "p"), paramSig({ ...base, model: "standard" }, "p"), paramSig({ ...base, faceFix: true }, "p"),
      paramSig({ ...base, sharpen: true }, "p"), paramSig({ ...base, motion: false }, "p"), paramSig({ ...base, mode: "text" }, "p"),
    ]) expect(v).not.toBe(s);
  });
  it("ignores inputs the mode does not use", () => {
    const t = { ...base, mode: "text" as const };
    expect(paramSig({ ...t, refs: ["x"], firstRes: "f" }, "p")).toBe(paramSig(t, "p"));
    const f = { ...base, mode: "frames" as const, firstRes: "f1" };
    expect(paramSig({ ...f, refs: [] }, "p")).toBe(paramSig(f, "p"));
    expect(paramSig({ ...f, firstRes: "f2" }, "p")).not.toBe(paramSig(f, "p"));
    expect(paramSig({ ...base, refVoice: { a: "v1", gone: "v9" } }, "p")).toBe(paramSig(base, "p"));
  });
});
