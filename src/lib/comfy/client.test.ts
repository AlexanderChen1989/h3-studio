import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ComfyClient, ComfyError, historyOutcome, outputFiles } from "./client";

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
    expect(await c.queue()).toEqual({ running: ["run"], pending: ["a", "b"] });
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
