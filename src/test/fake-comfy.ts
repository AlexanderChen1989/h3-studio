import fs from "node:fs";
import path from "node:path";
import type { ComfyClient, ComfyFileRef, HistoryEntry } from "@/lib/comfy/client";
import { ComfyError, FREE_NODE } from "@/lib/comfy/client";
import type { Workflow } from "@/lib/workflows/types";

export class FakeComfy {
  /** The address this fake ComfyUI answers for (a test with several servers gives each its own). */
  constructor(readonly base = "http://fake") {}
  online = true;
  running: string[] = [];
  pending: string[] = [];
  histories = new Map<string, HistoryEntry>();
  fixtures = new Map<string, string>(); // remote filename -> local fixture path
  calls: { method: string; args: unknown[] }[] = [];
  /** The jobs queued, without the memory frees; `prompts` has everything in queue order. */
  queued: { workflow: Workflow; clientId: string }[] = [];
  prompts: { workflow: Workflow; clientId: string }[] = [];
  private n = 0;

  private log(method: string, ...args: unknown[]) {
    this.calls.push({ method, args });
    if (!this.online) throw new ComfyError("ComfyUI 未连接：offline");
  }
  async ping() { return this.online ? { ok: true as const, latencyMs: 1 } : { ok: false as const, error: "offline" }; }
  async upload(localPath: string, remoteName: string) { this.log("upload", localPath, remoteName); return remoteName; }
  /** Installed nodes that hasNode() reports (the queued memory free is, unless a test takes it out). */
  nodes = new Set([FREE_NODE]);
  /** Queued memory frees: in `pending` like any prompt, but listed apart by queue(). */
  frees = new Set<string>();
  async queuePrompt(workflow: Workflow, clientId: string) {
    this.log("queuePrompt");
    const id = `p${++this.n}`;
    this.prompts.push({ workflow, clientId });
    if (Object.values(workflow).some((n) => n.class_type === FREE_NODE)) this.frees.add(id);
    else this.queued.push({ workflow, clientId });
    this.pending.push(id);
    return id;
  }
  async interrupt(id: string) { this.log("interrupt", id); }
  async deletePending(ids: string[]) { this.log("deletePending", ids); this.pending = this.pending.filter((p) => !ids.includes(p)); }
  async queue() {
    this.log("queue");
    const jobs = (ids: string[]) => ids.filter((p) => !this.frees.has(p));
    return { running: jobs(this.running), pending: jobs(this.pending), free: [...this.running, ...this.pending].filter((p) => this.frees.has(p)) };
  }
  async hasNode(classType: string) { this.log("hasNode", classType); return this.nodes.has(classType); }
  stats = { ramTotal: 85 * 2 ** 30, ramFree: 60 * 2 ** 30, vramTotal: 32 * 2 ** 30, vramFree: 30 * 2 ** 30 };
  async systemStats() { this.log("systemStats"); return { ...this.stats }; }
  async free() { this.log("free"); }
  onHistory?: (id: string) => Promise<void>;
  failDownloads = false;
  async history(id: string) { this.log("history", id); if (this.onHistory) await this.onHistory(id); return this.histories.get(id) ?? null; }
  /** Runs as a download starts: lets a test change things while results are being fetched. */
  onDownload?: () => void;
  async download(ref: ComfyFileRef, dest: string) { this.log("download", ref.filename); this.onDownload?.(); if (this.failDownloads) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, "partial"); throw new ComfyError("ComfyUI 未连接：download reset"); } fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(this.fixtures.get(ref.filename)!, dest); }
  async cleanup(files: ComfyFileRef[]) { this.calls.push({ method: "cleanup", args: [files] }); }
  async deleteHistory(id: string) { this.calls.push({ method: "deleteHistory", args: [id] }); this.histories.delete(id); }
  wsUrl(clientId: string) { return `ws://fake/ws?clientId=${clientId}`; }

  /** Mark a prompt finished with one output file served from `fixture`. */
  finish(promptId: string, filename: string, fixture: string, key: "images" | "audio" = "images") {
    this.running = this.running.filter((p) => p !== promptId);
    this.pending = this.pending.filter((p) => p !== promptId);
    this.fixtures.set(filename, fixture);
    this.histories.set(promptId, { status: { status_str: "success", completed: true }, outputs: { save: { [key]: [{ filename, subfolder: "h3v", type: "output" }] } } });
  }
  /** Like finish(), with several output nodes (AI 设计音色 saves one candidate per node). */
  finishMany(promptId: string, outs: { node: string; filename: string; fixture: string; key?: "images" | "audio" }[]) {
    this.running = this.running.filter((p) => p !== promptId);
    this.pending = this.pending.filter((p) => p !== promptId);
    for (const o of outs) this.fixtures.set(o.filename, o.fixture);
    const outputs = Object.fromEntries(outs.map((o) => [o.node, { [o.key ?? "audio"]: [{ filename: o.filename, subfolder: "h3v", type: "output" }] }]));
    this.histories.set(promptId, { status: { status_str: "success", completed: true }, outputs });
  }
  asClient(): ComfyClient { return this as unknown as ComfyClient; }
}
