import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test/env";
import { dataPath } from "../files";
import { ComfyClient, ComfyError, FREE_NODE, historyOutcome, outputFiles } from "./client";

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as unknown as typeof fetch;
}

describe("ComfyClient", () => {
  it("queues prompts with the client id and surfaces node errors", async () => {
    const calls: unknown[] = [];
    const ok = new ComfyClient("http://c:8288/", fakeFetch((url, init) => { calls.push([url, JSON.parse(String(init?.body))]); return Response.json({ prompt_id: "p1" }); }));
    expect(await ok.queuePrompt({ a: { class_type: "X", inputs: {} } }, "h3v-1")).toBe("p1");
    expect(calls[0]).toEqual(["http://c:8288/prompt", { prompt: { a: { class_type: "X", inputs: {} } }, client_id: "h3v-1" }]);
    const bad = new ComfyClient("http://c:8288", fakeFetch(() => Response.json({ error: { message: "Prompt outputs failed validation" }, node_errors: { "7": { class_type: "UNETLoader", errors: [{ message: "Value not in list", details: "unet_name: x" }] } } }, { status: 400 })));
    await expect(bad.queuePrompt({}, "c")).rejects.toThrow(/UNETLoader: Value not in list \(unet_name: x\)/);
  });

  it("orders the queue by number", async () => {
    const c = new ComfyClient("http://c", fakeFetch(() => Response.json({ queue_running: [[5, "run"]], queue_pending: [[9, "b"], [7, "a"]] })));
    expect(await c.queue()).toEqual({ running: ["run"], pending: ["a", "b"], free: [] });
  });

  it("lists the queued memory frees apart from the jobs", async () => {
    const free = { f: { class_type: FREE_NODE, inputs: { nonce: "n" } } };
    const job = { s: { class_type: "SaveVideo", inputs: {} } };
    const c = new ComfyClient("http://c", fakeFetch(() => Response.json({ queue_running: [[5, "fr1", free]], queue_pending: [[8, "b", job], [6, "a", job], [7, "fr2", free]] })));
    expect(await c.queue()).toEqual({ running: [], pending: ["a", "b"], free: ["fr1", "fr2"] });
  });

  it("tells whether the server has a node", async () => {
    const c = new ComfyClient("http://c", fakeFetch((url) => Response.json(url.endsWith(`/object_info/${FREE_NODE}`) ? { [FREE_NODE]: { input: {} } } : {})));
    expect(await c.hasNode(FREE_NODE)).toBe(true);
    expect(await c.hasNode("Missing")).toBe(false);
  });

  it("reads RAM / VRAM from /system_stats and asks /free to unload models and clear the cache", async () => {
    const GiB = 2 ** 30;
    const posts: unknown[] = [];
    const c = new ComfyClient("http://c", fakeFetch((url, init) => {
      if (url.endsWith("/free")) { posts.push(JSON.parse(String(init?.body))); return new Response(null, { status: 200 }); }
      return Response.json({ system: { ram_total: 85 * GiB, ram_free: 12 * GiB, comfyui_version: "0.4.1" }, devices: [{ vram_total: 32 * GiB, vram_free: 30 * GiB }] });
    }));
    expect(await c.systemStats()).toEqual({ ramTotal: 85 * GiB, ramFree: 12 * GiB, vramTotal: 32 * GiB, vramFree: 30 * GiB });
    await c.free();
    expect(posts).toEqual([{ unload_models: true, free_memory: true }]);
  });

  it("maps network failures to ComfyError", async () => {
    const c = new ComfyClient("http://c", fakeFetch(() => { throw new TypeError("fetch failed"); }));
    await expect(c.queue()).rejects.toBeInstanceOf(ComfyError);
    expect(await c.ping()).toMatchObject({ ok: false });
  });

  it("uploads as multipart and downloads to disk", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "h3v-c-"));
    const src = path.join(dir, "a.png");
    fs.writeFileSync(src, "png-bytes");
    let form: FormData | undefined;
    const c = new ComfyClient("http://c", fakeFetch((url, init) => {
      if (url.endsWith("/upload/image")) { form = init?.body as FormData; return Response.json({ name: "h3v_jb_1_0.png", subfolder: "" }); }
      return new Response("video-bytes");
    }));
    expect(await c.upload(src, "h3v_jb_1_0.png")).toBe("h3v_jb_1_0.png");
    expect(form?.get("type")).toBe("input");
    expect(form?.get("overwrite")).toBe("true");
    expect((form?.get("image") as File).name).toBe("h3v_jb_1_0.png");
    const dest = path.join(dir, "out", "x.mp4");
    await c.download({ filename: "x.mp4", subfolder: "h3v", type: "output" }, dest);
    expect(fs.readFileSync(dest, "utf8")).toBe("video-bytes");
  });

  it("extracts outputs and outcomes from history", () => {
    const entry = { status: { status_str: "success", completed: true }, outputs: { save: { images: [{ filename: "a_00001_.mp4", subfolder: "h3v", type: "output" }], animated: [true] }, prev: { images: [{ filename: "t.png", subfolder: "", type: "temp" }] } } };
    expect(outputFiles(entry)).toEqual([{ filename: "a_00001_.mp4", subfolder: "h3v", type: "output" }]);
    expect(historyOutcome(entry)).toEqual({ kind: "success" });
    expect(historyOutcome({ status: { status_str: "error", messages: [["execution_error", { node_type: "KSampler", exception_message: "CUDA out of memory" }]] } })).toEqual({ kind: "error", message: "KSampler: CUDA out of memory" });
    expect(historyOutcome({ status: { status_str: "error", messages: [["execution_interrupted", {}]] } })).toEqual({ kind: "interrupted" });
  });
});

describe("ComfyClient debug log (H3V_DEBUG=1)", () => {
  const dir = useTempDataDir();
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
  function capture(): string[] {
    vi.stubEnv("H3V_DEBUG", "1");
    const out: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void out.push(line));
    return out;
  }

  it("logs each call and the queued prompt with its saved workflow, but not idle queue polls", async () => {
    const out = capture();
    const wf = { sample: { class_type: "KSamplerAdvanced", inputs: { steps: 10 } } };
    const c = new ComfyClient("http://c", fakeFetch((url) => url.endsWith("/prompt") ? Response.json({ prompt_id: "p9" }) : Response.json({ queue_running: [], queue_pending: [] })));
    await c.queue();
    expect(await c.queuePrompt(wf, "cid")).toBe("p9");
    expect(out).toEqual([expect.stringMatching(/ comfy +workflow · 1 nodes → .+\.json$/), expect.stringMatching(/ comfy +POST \/prompt 200 \d+ms$/), expect.stringMatching(/ comfy +queued p9$/)]);
    const saved = out[0].split(" → ")[1];
    expect(saved.startsWith(dataPath("debug/workflows"))).toBe(true);
    expect(JSON.parse(fs.readFileSync(saved, "utf8"))).toEqual(wf);
  });

  it("logs rejected prompts, failed calls and uploads", async () => {
    const out = capture();
    const bad = new ComfyClient("http://c", fakeFetch(() => Response.json({ error: { message: "Prompt outputs failed validation" } }, { status: 400 })));
    await expect(bad.queuePrompt({}, "c")).rejects.toThrow(ComfyError);
    expect(out[2]).toMatch(/ comfy +rejected: ComfyUI 拒绝任务：Prompt outputs failed validation$/);
    const down = new ComfyClient("http://c", fakeFetch(() => { throw new TypeError("fetch failed"); }));
    await expect(down.queuePrompt({ a: { class_type: "X", inputs: {} } }, "c")).rejects.toBeInstanceOf(ComfyError);
    expect(out.slice(3)).toEqual([expect.stringMatching(/ comfy +workflow · 1 nodes → .+\.json$/), expect.stringMatching(/ comfy +POST \/prompt failed after \d+ms: fetch failed$/)]);
    out.length = 0;
    const src = path.join(dir(), "first.png");
    fs.writeFileSync(src, Buffer.alloc(2 * 1024 * 1024));
    const up = new ComfyClient("http://c", fakeFetch(() => Response.json({ name: "h3v_jb_1_first.png", subfolder: "" })));
    await up.upload(src, "h3v_jb_1_first.png");
    expect(out).toEqual([expect.stringMatching(/POST \/upload\/image 200/), expect.stringMatching(/ comfy +uploaded first\.png \(2\.0 MB\) → h3v_jb_1_first\.png$/)]);
  });
});
