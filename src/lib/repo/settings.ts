import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db";
import { settings } from "../db/schema";
import type { Platform } from "../types";

export const PlatformSchema = z.object({ comfyUrl: z.url("ComfyUI 地址无效") });

function read<T>(key: string): T | undefined {
  return getDb().select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined;
}
function write(key: string, value: unknown): void {
  getDb().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

/** The platform settings (the `app` row); the ComfyUI address falls back to COMFY_URL until an admin saves one. */
export function getPlatform(): Platform {
  return { comfyUrl: read<Partial<Platform>>("app")?.comfyUrl || process.env.COMFY_URL || "http://100.64.0.16:8288" };
}
export function savePlatform(input: Platform): Platform {
  const p = PlatformSchema.parse(input);
  write("app", p);
  return p;
}

export function getClientId(): string {
  const id = read<string>("clientId");
  if (id) return id;
  const fresh = `h3v-${randomUUID()}`;
  write("clientId", fresh);
  return fresh;
}
