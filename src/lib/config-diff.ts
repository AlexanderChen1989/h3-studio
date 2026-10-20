import type { UserConfig } from "./types";

/** 配置管理's sub-pages and the config fields each one edits (design v29 SUB / SECS). */
export const CONFIG_SECTIONS = [
  { k: "workflows", l: "工作流", d: "每项生成能力提交到 ComfyUI 时使用的工作流配方", keys: ["workflows"] },
  { k: "features", l: "功能开关", d: "工作台中各功能模块是否对该用户可见", keys: ["features"] },
  { k: "models", l: "模型管理", d: "提示词改写所用的 LLM 接口与默认模型", keys: ["models", "rwModel"] },
  { k: "comfy", l: "ComfyUI", d: "生成任务提交的 ComfyUI 服务", keys: ["comfyUrl"] },
  { k: "defaults", l: "默认值", d: "新建视频与片段时的默认参数", keys: ["defRatio", "defRes", "defMode", "defDur", "defVideoModel", "autoUseRw", "ttsSpeed"] },
] as const satisfies readonly { k: string; l: string; d: string; keys: readonly (keyof UserConfig)[] }[];
export type ConfigSection = (typeof CONFIG_SECTIONS)[number];

/** JSON with object keys sorted, so two configs compare equal however their keys were stored. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
export const sameValue = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/** The sections in which `c` differs from `template` (design diffSecs). */
export const configDiff = (c: UserConfig, template: UserConfig): ConfigSection[] =>
  CONFIG_SECTIONS.filter((s) => s.keys.some((k) => !sameValue(c[k], template[k])));
