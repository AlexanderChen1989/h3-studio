import fs from "node:fs";
import { dataPath } from "./files";

/** H3V_DEBUG=1 (`pnpm dev:debug`): ComfyUI calls, job lifecycle, tracker events, LLM calls and API errors go to stdout. */
export const debugOn = (): boolean => process.env.H3V_DEBUG === "1";

const pad = (n: number, w = 2): string => String(n).padStart(w, "0");

export function dlog(scope: string, msg: string): void {
  if (!debugOn()) return;
  const d = new Date();
  console.log(`[h3v ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}] ${scope.padEnd(7)} ${msg}`);
}

/** Saves a workflow about to be queued (API format: ComfyUI loads it as is); returns its path under the data dir. */
export function dumpWorkflow(workflow: unknown): string | null {
  if (!debugOn()) return null;
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
  fs.mkdirSync(dataPath("debug/workflows"), { recursive: true });
  for (let i = 0; ; i++) {
    const rel = `debug/workflows/${stamp}${i ? `-${i}` : ""}.json`;
    try {
      fs.writeFileSync(dataPath(rel), JSON.stringify(workflow, null, 2), { flag: "wx" });
      return rel;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}
