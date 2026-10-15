import { afterEach, vi } from "vitest";

/** Turns on H3V_DEBUG for one test and collects the debug lines (without their timestamp prefix). */
export function captureDebugLog(): string[] {
  vi.stubEnv("H3V_DEBUG", "1");
  const out: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void out.push(String(line).replace(/^\[h3v [^\]]+\] /, "")));
  return out;
}

export function restoreDebugLog(): void {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
}
