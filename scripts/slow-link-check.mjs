#!/usr/bin/env node
/**
 * Slow-link check (2026-10-27). A colleague reached the platform over a relayed tailnet link (~660 ms round trip,
 * ~80 KB/s), and a 时长 tap took several seconds to show while a job was running. This starts a throwaway `next start`
 * on 127.0.0.1:3196 with production-sized content (270 takes with long prompts) and a running job, opens the desktop
 * editor in headless Chrome throttled to that link, and reports what each poll downloads and how long 时长 taps take
 * to show.   pnpm build && node scripts/slow-link-check.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

const PORT = 3196, CDP_PORT = 9335, BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const LINK = { latency: 660, kbps: 80 };
const data = fs.mkdtempSync(path.join(os.tmpdir(), "h3v-slow-"));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "h3v-slow-chrome-"));
const kids = [];
const failures = [];
const check = (name, ok) => { if (!ok) failures.push(name); console.log(`${ok ? "✓" : "✗"} ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.on("exit", () => {
  for (const k of kids) { try { k.kill("SIGKILL"); } catch { /* gone */ } }
  for (const dir of [data, profile]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left */ } }
});
process.on("SIGINT", () => process.exit(130));

kids.push(spawn("./node_modules/.bin/next", ["start", "-H", "127.0.0.1", "-p", String(PORT)], {
  env: { ...process.env, H3V_DATA_DIR: data, COMFY_URL: "http://127.0.0.1:9", H3V_DISABLE_TRACKER: "1", LLM_API_KEY: "", LLM_BASE_URL: "", LLM_MODEL: "" },
  stdio: ["ignore", "ignore", "inherit"],
}));
for (let i = 0; ; i++) {
  try { if ((await fetch(`${BASE}/api/auth/me`)).status < 500) break; } catch { /* starting */ }
  if (i > 120) throw new Error("server did not start");
  await sleep(500);
}
async function api(method, url, body, cookie) {
  const res = await fetch(BASE + url, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { body: await res.json().catch(() => null), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? null };
}

// ── production-sized content: 10 segments × 27 takes, each with a ~1 KB prompt and a ~5 KB sent prompt ──
const A = (await api("POST", "/api/auth/setup", { name: "管理员", email: "admin@slow.local", password: "admin-pass-123" })).cookie;
const me = (await api("GET", "/api/auth/me", undefined, A)).body.user;
const { video, segment: first } = (await api("POST", "/api/videos", undefined, A)).body;
const segs = [first];
for (let i = 1; i < 10; i++) segs.push((await api("POST", `/api/videos/${video.id}/segments`, undefined, A)).body.segment);
for (const s of segs) await api("PATCH", `/api/segments/${s.id}`, { mode: "text", prompt: "雨夜城市航拍，镜头缓慢下压穿过霓虹招牌。".repeat(8) }, A);
const db = new Database(path.join(data, "app.sqlite"));
const now = Date.now();
const take = db.prepare("INSERT INTO segment_takes (id, segment_id, job_id, file, thumb, prompt, mode, model, duration_sec, gen_ratio, gen_res, gen_dims, gen_sig, seed, created_at, post, source_take_id, base_dims, fps, sent_prompt, param_sig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
const sent = "detailed_description: [Shot 1] A warm, nostalgic home scene in a soft amber grade; the off-screen narrator speaks: (S1)<d>[Chinese] 人这一生最难忘的味道。</d> ".repeat(28);
segs.forEach((s, i) => { for (let k = 0; k < 27; k++) take.run(`tk_slow_${i}_${k}`, s.id, null, "files/none.mp4", null, "雨夜城市航拍，霓虹招牌倒映在积水里。".repeat(20), "text", "fast", 5, "16:9", "720P", "1280×720", "m0|r0", k, now - k * 60_000, null, null, null, 24, sent + k, null); });
db.prepare("INSERT INTO jobs (id, kind, target_id, prompt_id, status, progress, sampler_node, workflow_name, label, where_label, remote_inputs, meta, error, created_at, started_at, finished_at, owner_id, comfy_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run("jb_slow_run", "segment", segs[1].id, "p-run", "running", 40, null, "H3 · 参考生视频 · Fast · Omni", "02 片段 2", "slow", "[]", JSON.stringify({ durationSec: 15, prompt: "x".repeat(3000), sentPrompt: sent }), null, now - 60_000, now - 50_000, null, me.id, null);
db.prepare("UPDATE segments SET status='running', job_id='jb_slow_run' WHERE id=?").run(segs[1].id);
db.close();

// ── headless Chrome over CDP, desktop ──
kids.push(spawn(CHROME, ["--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--no-proxy-server", "about:blank"], { stdio: "ignore" }));
let wsUrl = null;
for (let i = 0; !wsUrl; i++) {
  try { wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null; } catch { /* starting */ }
  if (!wsUrl) { if (i > 80) throw new Error("chrome did not start"); await sleep(250); }
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
/** /api/state responses: request id → bytes on the wire, in order of completion. */
const stateReqs = new Set();
const polls = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Network.requestWillBeSent" && new URL(msg.params.request.url).pathname === "/api/state") stateReqs.add(msg.params.requestId);
  if (msg.method === "Network.loadingFinished" && stateReqs.has(msg.params.requestId)) polls.push({ at: Date.now(), bytes: msg.params.encodedDataLength });
  const w = msg.id && waiting.get(msg.id);
  if (!w) return;
  waiting.delete(msg.id);
  if (msg.error) w.reject(new Error(msg.error.message));
  else w.resolve(msg.result);
});
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => (await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
await cdp("Page.enable");
await cdp("Network.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp("Network.setUserAgentOverride", { userAgent: MAC });
const [name, ...rest] = A.split("=");
await cdp("Network.setCookie", { name, value: rest.join("="), url: BASE });
// The page itself loads at full speed (it is cached after the first visit); the link is throttled from then on.
await cdp("Page.navigate", { url: `${BASE}/?v=video&id=${video.id}&seg=${segs[0].id}` });
const dur = (s) => `document.querySelector('label[title="${s} 秒"] input')`;
for (let i = 0; !(await js(`!!${dur(8)}`)); i++) { if (i > 120) throw new Error("editor did not open"); await sleep(250); }
await cdp("Network.emulateNetworkConditions", { offline: false, latency: LINK.latency, downloadThroughput: LINK.kbps * 1024, uploadThroughput: LINK.kbps * 1024 });
await sleep(8000);
const settle = polls.length;
await sleep(10_000);
const steady = polls.slice(settle);
const avg = steady.length ? Math.round(steady.reduce((a, p) => a + p.bytes, 0) / steady.length / 1024) : NaN;
console.log(`polls in 10 s: ${steady.length}, ${avg} KB each on the wire (link ${LINK.kbps} KB/s, ${LINK.latency} ms)`);
check("steady polls stay small (< 20 KB)", avg < 20);
/** A real tap on the 时长 option; ms until it shows as chosen. */
async function tapDuration(s) {
  const at = await js(`(() => { const r = document.querySelector('label[title="${s} 秒"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const t0 = Date.now();
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  for (;;) {
    if (await js(`${dur(s)}.checked`)) return Date.now() - t0;
    if (Date.now() - t0 > 30_000) return Infinity;
    await sleep(20);
  }
}
const shown = [];
for (const s of [8, 10, 5, 15]) { shown.push(await tapDuration(s)); await sleep(1500); }
console.log(`时长 taps showed after ${shown.map((ms) => `${ms} ms`).join(", ")}`);
check("a 时长 tap shows within 300 ms", Math.max(...shown) < 300);
await sleep(6000);
const saved = (await api("GET", "/api/state", undefined, A)).body.segments.find((s) => s.id === segs[0].id).durationSec;
check("…and the last one is saved", saved === 15);
console.log(failures.length ? `${failures.length} failed: ${failures.join("；")}` : "all checks passed");
process.exit(failures.length ? 1 : 0);
