import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { dataPath } from "./files";
import { dlog, dumpWorkflow } from "./log";

useTempDataDir();
let out: string[];
beforeEach(() => {
  out = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void out.push(line));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("debug log", () => {
  it("stays silent unless H3V_DEBUG=1", () => {
    dlog("comfy", "GET /queue 200 3ms");
    expect(out).toEqual([]);
    expect(dumpWorkflow({ a: 1 })).toBeNull();
    expect(fs.existsSync(dataPath("debug"))).toBe(false);
  });

  it("prints one timestamped line per event with its scope", () => {
    vi.stubEnv("H3V_DEBUG", "1");
    dlog("comfy", "POST /prompt 200 12ms");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^\[h3v \d\d:\d\d:\d\d\.\d{3}\] comfy {3}POST \/prompt 200 12ms$/);
  });

  it("saves queued workflows as ComfyUI API JSON under data/debug/workflows", () => {
    vi.stubEnv("H3V_DEBUG", "1");
    const wf = { sample: { class_type: "KSamplerAdvanced", inputs: { steps: 10 } } };
    const rel = dumpWorkflow(wf)!;
    expect(rel).toMatch(/^debug\/workflows\/\d{8}-\d{6}-\d{3}(-\d+)?\.json$/);
    expect(JSON.parse(fs.readFileSync(dataPath(rel), "utf8"))).toEqual(wf);
    expect(dumpWorkflow(wf)).not.toBe(rel); // two queues in the same millisecond keep both files
  });
});
