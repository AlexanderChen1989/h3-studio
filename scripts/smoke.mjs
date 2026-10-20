// Live smoke test against a running app (pnpm dev / pnpm start) and its ComfyUI.
// Usage: H3V_EMAIL=… H3V_PASSWORD=… node scripts/smoke.mjs   (H3V_URL overrides http://127.0.0.1:3100)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.H3V_URL ?? "http://127.0.0.1:3100";
const DATA = process.env.H3V_DATA_DIR ?? path.join(process.cwd(), "data");

let cookie = "";
async function call(method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${j.error ?? ""}`);
  return { ...j, setCookie: r.headers.get("set-cookie") };
}
const state = () => call("GET", "/api/state");
async function waitFor(pred, label, timeoutMs = 15 * 60_000) {
  if (!process.env.H3V_EMAIL || !process.env.H3V_PASSWORD) throw new Error("需要 H3V_EMAIL 和 H3V_PASSWORD（一个已启用的账号）");
cookie = (await call("POST", "/api/auth/login", { email: process.env.H3V_EMAIL, password: process.env.H3V_PASSWORD })).setCookie.split(";")[0];
const t0 = Date.now();
  for (;;) {
    const v = pred(await state());
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`timeout: ${label}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
const ready = (list, id, what) => (s) => {
  const r = s[list].find((x) => x.id === id);
  if (r?.status === "failed") throw new Error(`${what} failed: ${r.meta?.error ?? r.error}`);
  return (r?.status === "ready" || r?.status === "done") && r;
};
const probe = (rel) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", path.join(DATA, rel)]).toString());

if (!process.env.H3V_EMAIL || !process.env.H3V_PASSWORD) throw new Error("需要 H3V_EMAIL 和 H3V_PASSWORD（一个已启用的账号）");
cookie = (await call("POST", "/api/auth/login", { email: process.env.H3V_EMAIL, password: process.env.H3V_PASSWORD })).setCookie.split(";")[0];
const t0 = Date.now();
const s0 = await state();
if (!s0.comfy.connected) console.warn(`! header reports ComfyUI disconnected (${s0.comfy.url}) — continuing, jobs will fail fast if it is really down`);
const { pack } = await call("POST", "/api/packs", { name: `冒烟测试 ${new Date().toLocaleTimeString()}` });

console.log("1/4 Qwen Image t2i 1MP …");
const { resources } = await call("POST", "/api/generate/image", { packId: pack.id, workflow: "t2i", refIds: [], prompt: "rainy neon street corner at night, wet asphalt reflections, cinematic 35mm", count: 1, size: { mode: "preset", ratio: "16:9", mp: 1 } });
const img = await waitFor(ready("resources", resources[0].id, "image"), "image");
console.log(`    ok ${img.width}×${img.height}`);

console.log("2/4 FishS2 TTS (synthetic reference voice) …");
const tmp = path.join(os.tmpdir(), "h3v-smoke-voice.wav");
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=6", tmp]);
const up = await (await fetch(`${BASE}/api/uploads?filename=voice.wav`, { method: "POST", body: fs.readFileSync(tmp), headers: { cookie } })).json();
const { voice } = await call("POST", "/api/voices", { ...up, name: "冒烟 · 测试音色", text: "这是一段测试参考语音。" });
const { resource: tts } = await call("POST", "/api/generate/tts", { packId: pack.id, voiceIds: [voice.id], script: "[冒烟] 你好，这是一次冒烟测试。", speed: 1 });
const audio = await waitFor(ready("resources", tts.id, "tts"), "tts");
console.log(`    ok ${audio.durationSec?.toFixed(1)} s`);

const cases = [
  { tag: "3/4", res: "720P", ratio: "16:9", mode: "text", model: "fast", expect: "1280×720" },
  { tag: "4/4", res: "0.40MP", ratio: "9:16", mode: "frames", model: "turbo", expect: "472×840" },
];
for (const c of cases) {
  console.log(`${c.tag} H3 ${c.mode} · ${c.model} · ${c.res} …`);
  const { video, segment } = await call("POST", "/api/videos");
  await call("PATCH", `/api/videos/${video.id}`, { name: `冒烟 ${c.mode} ${c.res}`, ratio: c.ratio, res: c.res, packIds: [pack.id] });
  await call("PATCH", `/api/segments/${segment.id}`, { mode: c.mode, model: c.model, durationSec: 5, prompt: "镜头缓慢推进，雨夜霓虹街口，路面反光", ...(c.mode === "frames" ? { firstRes: img.id } : {}) });
  await call("POST", `/api/segments/${segment.id}/generate`);
  const done = await waitFor(ready("segments", segment.id, "segment"), "segment");
  const info = probe(done.outputFile);
  const v = info.streams.find((x) => x.codec_type === "video");
  const dims = `${v.width}×${v.height}`;
  if (dims !== c.expect) throw new Error(`expected ${c.expect}, got ${dims}`);
  console.log(`    ok ${dims} · ${Number(info.format.duration).toFixed(2)} s · audio: ${info.streams.some((x) => x.codec_type === "audio")}`);
  if (c.res === "720P") {
    const { export: run } = await call("POST", `/api/videos/${video.id}/export`, { segmentIds: [segment.id], transition: "none" });
    const ex = await waitFor((s) => { const e = s.exports.find((x) => x.id === run.id); if (e?.status === "failed") throw new Error(e.error); return e?.status === "done" && e; }, "export", 120_000);
    console.log(`    export ok → data/${ex.file}`);
  }
}
console.log(`smoke passed in ${Math.round((Date.now() - t0) / 1000)} s`);
