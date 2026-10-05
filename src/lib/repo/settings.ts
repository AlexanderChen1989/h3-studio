import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db";
import { settings } from "../db/schema";
import { DEFAULT_RES, isRes, RATIOS } from "../dims";
import { mergeRunMode } from "../run-mode";
import type { Settings } from "../types";

export const DEFAULT_SETTINGS = (): Settings => ({
  ...mergeRunMode({}),
  defRatio: "16:9", defRes: DEFAULT_RES, defMode: "text", defDur: 5, defVideoModel: "turbo",
  rwModel: "", autoUseRw: true, ttsSpeed: 1, comfyUrl: process.env.COMFY_URL || "http://100.64.0.16:8288", models: [],
});

export const SettingsSchema = z.object({
  defRatio: z.enum(RATIOS.map((r) => r.r) as [string, ...string[]]),
  defRes: z.string().refine(isRes, "默认分辨率无效"),
  defMode: z.enum(["text", "frames", "ref"]),
  defDur: z.number().int().min(5).max(15),
  defVideoModel: z.enum(["standard", "turbo", "fast"]),
  rwModel: z.string().max(100),
  autoUseRw: z.boolean(),
  ttsSpeed: z.union([z.literal(0.8), z.literal(1), z.literal(1.2)]),
  comfyUrl: z.string().url("ComfyUI 地址无效"),
  models: z.array(z.object({ id: z.string(), name: z.string().trim().min(1).max(100), provider: z.string().max(50), endpoint: z.string().max(500), key: z.string().max(500) })).max(20),
  runMode: z.enum(["dev", "prod"]),
  workflows: z.record(z.string(), z.object({ dev: z.string(), prod: z.string() })),
  features: z.record(z.string(), z.object({ dev: z.boolean(), prod: z.boolean() })),
});

const MASK = "••••";
function read<T>(key: string): T | undefined {
  return getDb().select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined;
}
function write(key: string, value: unknown): void {
  getDb().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function getSettings(): Settings {
  const stored = read<Partial<Settings>>("app");
  if (stored) {
    const s = { ...DEFAULT_SETTINGS(), ...stored, ...mergeRunMode(stored) };
    return isRes(s.defRes) ? s : { ...s, defRes: DEFAULT_RES }; // values from the old 768P/2K scheme
  }
  const s = DEFAULT_SETTINGS();
  const { LLM_BASE_URL: endpoint, LLM_MODEL: name, LLM_API_KEY: key } = process.env;
  if (endpoint && name && key) {
    s.models = [{ id: "m_env", name, provider: "OpenAI 兼容", endpoint, key }];
    s.rwModel = name;
  }
  write("app", s);
  return s;
}

export function saveSettings(input: Settings): Settings {
  const current = getSettings();
  const parsed = { ...(SettingsSchema.parse({ ...mergeRunMode({}), ...input }) as Settings) };
  Object.assign(parsed, mergeRunMode(parsed));
  parsed.models = parsed.models.map((m) => (m.key.startsWith(MASK) ? { ...m, key: current.models.find((c) => c.id === m.id)?.key ?? "" } : m));
  if (!parsed.models.some((m) => m.name === parsed.rwModel)) parsed.rwModel = parsed.models[0]?.name ?? "";
  write("app", parsed);
  return parsed;
}

export const maskSettings = (s: Settings): Settings => ({ ...s, models: s.models.map((m) => ({ ...m, key: m.key ? MASK + m.key.slice(-4) : "" })) });

export function getClientId(): string {
  const id = read<string>("clientId");
  if (id) return id;
  const fresh = `h3v-${randomUUID()}`;
  write("clientId", fresh);
  return fresh;
}
