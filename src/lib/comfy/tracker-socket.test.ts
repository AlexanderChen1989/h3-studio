import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureDebugLog } from "@/test/debug-log";
import { useTempDataDir } from "@/test/env";
import * as repo from "../repo";
import { ComfyError, setComfyClientFactory, type ComfyClient } from "./client";
import { ensureTracker, reconcile, resetTrackerForTests, trackerStatus } from "./tracker";

useTempDataDir();

const freePort = () => new Promise<number>((res) => {
  const srv = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = srv.address() as net.AddressInfo;
    srv.close(() => res(port));
  });
});

/** Just enough of ComfyUI for the tracker: accepts the /ws upgrade and counts connection attempts. */
function comfyAt(port: number, { answer = true } = {}) {
  const sockets: net.Socket[] = [];
  let attempts = 0;
  const srv = http.createServer((_q, r) => { r.statusCode = 404; r.end(); });
  srv.on("upgrade", (req, socket: net.Socket) => {
    attempts++;
    sockets.push(socket);
    if (!answer) return; // a ComfyUI that hangs mid-handshake
    const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  const ready = new Promise<void>((res) => srv.listen(port, "127.0.0.1", () => res()));
  return {
    ready,
    attempts: () => attempts,
    close: () => new Promise<void>((res) => { for (const s of sockets) s.destroy(); srv.close(() => res()); }),
  };
}

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const end = performance.now() + ms; // Date may be faked
  while (!ok()) {
    if (performance.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

let port = 0;
let url = "";
let comfy: ReturnType<typeof comfyAt> | null = null;
beforeEach(async () => {
  port = await freePort();
  setComfyClientFactory(() => ({ wsUrl: (id: string) => `ws://127.0.0.1:${port}/ws?clientId=${id}` }) as unknown as ComfyClient);
  url = `http://127.0.0.1:${port}`;
  vi.stubEnv("H3V_DISABLE_TRACKER", "0");
  resetTrackerForTests();
});
afterEach(async () => {
  vi.restoreAllMocks();
  resetTrackerForTests();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await comfy?.close();
  comfy = null;
});

describe("ComfyUI WebSocket", () => {
  // Node's WebSocket reports a failed handshake with "error" only — no "close" follows.
  it("connects again once ComfyUI is back after a failed attempt (down or restarting)", async () => {
    ensureTracker(url);
    await until(() => trackerStatus(url).error !== undefined);
    comfy = comfyAt(port);
    await comfy.ready;
    await until(() => { ensureTracker(url); return trackerStatus(url).connected; });
  });

  it("gives up on an attempt that hangs mid-handshake and tries again", async () => {
    comfy = comfyAt(port, { answer: false });
    await comfy.ready;
    vi.useFakeTimers({ toFake: ["Date"] });
    ensureTracker(url);
    await until(() => comfy!.attempts() === 1);
    ensureTracker(url);
    vi.setSystemTime(Date.now() + 5_000);
    ensureTracker(url);
    await new Promise((r) => setTimeout(r, 200));
    expect(comfy.attempts()).toBe(1);
    vi.setSystemTime(Date.now() + 30_000);
    ensureTracker(url);
    await until(() => comfy!.attempts() === 2);
  });
});

describe("a ComfyUI that stops answering", () => {
  it("keeps its jobs while the socket is still connected (busy or slow, not stopped)", async () => {
    comfy = comfyAt(port);
    await comfy.ready;
    const queue = vi.fn(async () => { throw new ComfyError("ComfyUI 未连接：timeout"); });
    setComfyClientFactory(() => ({ base: url, queue, wsUrl: (id: string) => `ws://127.0.0.1:${port}/ws?clientId=${id}` }) as unknown as ComfyClient);
    const p = repo.createPack("包");
    const r = repo.createResource({ packId: p.id, type: "image", source: "comfy", name: "a.png", status: "generating" });
    const job = repo.createJob({ kind: "image", targetId: r.id, promptId: "p1", status: "running", samplerNode: "sample", workflowName: "Qwen", label: "a", whereLabel: "包", remoteInputs: [], meta: {}, comfyUrl: url });
    ensureTracker(url);
    await until(() => trackerStatus(url).connected);
    vi.useFakeTimers({ toFake: ["Date"] });
    await reconcile();
    vi.setSystemTime(Date.now() + 120_000);
    await reconcile();
    expect(queue).toHaveBeenCalled();
    expect(repo.getJob(job.id)!.status).toBe("running");
  });
});

describe("memory housekeeping", () => {
  it("checks the memory of the ComfyUIs the configs use while the tracker runs, and of no other", async () => {
    vi.stubEnv("H3V_COMFY_WATCH", "http://10.0.0.8:8188"); // gone: the platform keeps to its own servers
    const su = repo.createUser({ name: "su", email: "su@x.cn", role: "user", status: "active" });
    repo.saveConfig(su.id, { ...repo.userConfig(su.id), comfyUrl: "http://10.0.0.7:8288" });
    const asked = new Set<string>();
    setComfyClientFactory((u) => ({
      base: u, wsUrl: (id: string) => `ws://127.0.0.1:${port}/ws?clientId=${id}`, queue: async () => ({ running: ["x"], pending: [] }),
      systemStats: async () => { asked.add(u); return { ramTotal: 1, ramFree: 1, vramTotal: 1, vramFree: 1 }; },
    }) as unknown as ComfyClient);
    ensureTracker(url);
    const expected = [repo.templateConfig().comfyUrl.replace(/\/+$/, ""), "http://10.0.0.7:8288", url]; // url: the socket's server
    await until(() => expected.every((u) => asked.has(u)));
    expect([...asked].sort()).toEqual(expected.sort());
  });
});

describe("ComfyUI WebSocket debug log (H3V_DEBUG=1)", () => {
  it("logs a lost socket with its retry delay and the reconnect", async () => {
    const out = captureDebugLog();
    ensureTracker(url);
    await until(() => out.some((l) => /^ws +lost ws:\/\/127\.0\.0\.1:\d+\/ws\?clientId=\S+ \(无法连接 ComfyUI WebSocket\), retry in 1000ms$/.test(l)));
    comfy = comfyAt(port);
    await comfy.ready;
    await until(() => { ensureTracker(url); return trackerStatus(url).connected; });
    expect(out).toContainEqual(expect.stringMatching(/^ws +connected ws:\/\/127\.0\.0\.1:\d+\/ws\?clientId=/));
  });
});
