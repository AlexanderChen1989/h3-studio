import { eq } from "drizzle-orm";
import { z } from "zod";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { userConfigs } from "../db/schema";
import { DEFAULT_RES, isRes, RATIOS, SEG_MAX_SEC, SEG_MIN_SEC } from "../dims";
import { VIDEO_MODELS, type VideoModel } from "../labels";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, normalizeFeatures, normalizeWorkflows, RECIPES } from "../recipes";
import type { UserConfig } from "../types";

/** 恢复出厂默认: the standard recipes and defaults, the rewrite model from LLM_* and the ComfyUI from COMFY_URL, if set. */
export function factoryConfig(): UserConfig {
  const { LLM_BASE_URL: endpoint, LLM_MODEL: name, LLM_API_KEY: key } = process.env;
  const env = endpoint && name && key ? [{ id: "m_env", name, provider: "OpenAI 兼容", endpoint, key }] : [];
  return {
    workflows: { ...DEFAULT_WORKFLOWS }, features: { ...DEFAULT_FEATURES },
    defRatio: "16:9", defRes: DEFAULT_RES, defMode: "text", defDur: 5, defVideoModel: "fast",
    rwModel: env[0]?.name ?? "", autoUseRw: true, models: env, comfyUrl: process.env.COMFY_URL || "http://100.64.0.16:8288",
  };
}

const ModelSchema = z.object({ id: z.string(), name: z.string().trim().min(1).max(100), provider: z.string().max(50), endpoint: z.string().max(500), key: z.string().max(500) });
export const ConfigSchema = z.object({
  workflows: z.object(Object.fromEntries(CAPS.map((c) => [c.k, z.enum(RECIPES[c.k].map((r) => r.id) as [string, ...string[]], `${c.l}：工作流无效`)]))),
  features: z.object(Object.fromEntries(FEATS.map((f) => [f.k, z.boolean()]))),
  defRatio: z.enum(RATIOS.map((r) => r.r) as [string, ...string[]]),
  defRes: z.string().refine(isRes, "默认分辨率无效"),
  defMode: z.enum(["text", "frames", "ref"]),
  defDur: z.number().int().min(SEG_MIN_SEC).max(SEG_MAX_SEC),
  defVideoModel: z.enum(VIDEO_MODELS as [VideoModel, ...VideoModel[]]),
  rwModel: z.string().max(100),
  autoUseRw: z.boolean(),
  models: z.array(ModelSchema).max(20),
  comfyUrl: z.url("ComfyUI 地址无效"),
});

/** A stored config with anything missing or stale filled in from the factory config. */
function normalize(stored: Partial<UserConfig>): UserConfig {
  const c = { ...factoryConfig(), ...stored, workflows: normalizeWorkflows(stored.workflows), features: normalizeFeatures(stored.features) };
  if (!VIDEO_MODELS.includes(c.defVideoModel)) c.defVideoModel = "fast"; // Turbo, gone since 2026-10-26
  return isRes(c.defRes) ? c : { ...c, defRes: DEFAULT_RES }; // values from the old 768P/2K scheme
}
const read = (owner: string): Partial<UserConfig> | undefined =>
  getDb().select().from(userConfigs).where(eq(userConfigs.owner, owner)).get()?.value as Partial<UserConfig> | undefined;
function write(owner: string, value: UserConfig): void {
  const updatedAt = Date.now();
  getDb().insert(userConfigs).values({ owner, value, updatedAt }).onConflictDoUpdate({ target: userConfigs.owner, set: { value, updatedAt } }).run();
}

/** The template new users copy; the factory config until an admin saves one. */
export function templateConfig(): UserConfig {
  const stored = read("template");
  if (stored) return normalize(stored);
  const c = factoryConfig();
  write("template", c);
  return c;
}
/** A user's config, copied from the template the first time it is needed. */
export function userConfig(userId: string): UserConfig {
  const stored = read(userId);
  if (stored) return normalize(stored);
  const c = templateConfig();
  write(userId, c);
  return c;
}
/** The config the workbench works with: the signed-in user's, or the template outside a request. */
export function currentConfig(): UserConfig {
  const u = maybeUser();
  return u ? userConfig(u.id) : templateConfig();
}

const MASK = "••••";
export const maskConfig = (c: UserConfig): UserConfig => ({ ...c, models: c.models.map((m) => ({ ...m, key: m.key ? MASK + m.key.slice(-4) : "" })) });

/**
 * Saves the template ("template") or a user's config. A masked key keeps the real key of the same model, looked up in
 * this config, then the template (a user reset to the template), then the factory config.
 */
export function saveConfig(owner: string, input: UserConfig): UserConfig {
  const c = ConfigSchema.parse(input) as UserConfig;
  const known = [read(owner)?.models, read("template")?.models, factoryConfig().models].flatMap((ms) => ms ?? []);
  c.models = c.models.map((m) => (m.key.startsWith(MASK) ? { ...m, key: known.find((k) => k.id === m.id)?.key ?? "" } : m));
  if (!c.models.some((m) => m.name === c.rwModel)) c.rwModel = c.models[0]?.name ?? "";
  write(owner, c);
  return c;
}

export const deleteConfig = (owner: string): void => void getDb().delete(userConfigs).where(eq(userConfigs.owner, owner)).run();

/** Every ComfyUI the configs name (no trailing slash), with the owners naming it: "template" and user ids. */
export function comfyUsers(): Map<string, string[]> {
  templateConfig(); // stored from here on
  const out = new Map<string, string[]>();
  for (const r of getDb().select().from(userConfigs).all()) {
    if (r.owner === "first-admin") continue; // set aside for /setup, nobody generates with it
    const url = normalize(r.value as Partial<UserConfig>).comfyUrl.replace(/\/+$/, "");
    out.set(url, [...(out.get(url) ?? []), r.owner]);
  }
  return out;
}

/** /setup: the first admin takes the former Dev settings that the run-mode migration set aside, if there are any. */
export function claimFirstAdminConfig(userId: string): void {
  const pending = read("first-admin");
  if (!pending) return;
  write(userId, normalize(pending));
  getDb().delete(userConfigs).where(eq(userConfigs.owner, "first-admin")).run();
}
