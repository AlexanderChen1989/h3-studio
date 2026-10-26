import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ff = (args: string[]) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args]);
const prep = (abs: string) => fs.mkdirSync(path.dirname(abs), { recursive: true });

export function makeVideo(abs: string, o: { seconds?: number; size?: string; audio?: boolean } = {}): string {
  prep(abs);
  const s = o.seconds ?? 1;
  const audio = o.audio ?? true;
  ff(["-f", "lavfi", "-i", `testsrc=size=${o.size ?? "128x72"}:rate=24:duration=${s}`, ...(audio ? ["-f", "lavfi", "-i", `sine=frequency=440:duration=${s}`] : []), "-c:v", "libx264", "-pix_fmt", "yuv420p", ...(audio ? ["-c:a", "aac", "-shortest"] : []), abs]);
  return abs;
}
export function makeImage(abs: string, size = "320x180"): string {
  prep(abs);
  ff(["-f", "lavfi", "-i", `testsrc=size=${size}:duration=1`, "-frames:v", "1", abs]);
  return abs;
}
/** A 330 Hz tone (RMS about -21 dBFS), `gainDb` louder or quieter; `codec` for containers ffmpeg has no default for (WebM, Ogg: libopus). */
export function makeAudio(abs: string, seconds = 6, gainDb = 0, codec?: string): string {
  prep(abs);
  ff(["-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`, ...(gainDb ? ["-af", `volume=${gainDb}dB`] : []), ...(codec ? ["-c:a", codec] : []), abs]);
  return abs;
}
