import { DEFAULT_WORKFLOWS, FEATS, type Features, type Workflows } from "@/lib/recipes";
import * as repo from "@/lib/repo";
import type { UserConfig } from "@/lib/types";

type Patch = Partial<Omit<UserConfig, "workflows" | "features">> & { workflows?: Partial<Workflows>; features?: Partial<Features> };
/**
 * Saves `patch` into the template, the config used outside a request, and into the test admin's config if it exists
 * (the one routes called through `call()` use). Workflows and features are merged row by row.
 */
export function setConfig(patch: Patch): UserConfig {
  const merge = (c: UserConfig): UserConfig => ({ ...c, ...patch, workflows: { ...c.workflows, ...patch.workflows }, features: { ...c.features, ...patch.features } });
  const admin = repo.getUserByEmail("test-admin@h3v.local");
  if (admin) repo.saveConfig(admin.id, merge(repo.userConfig(admin.id)));
  return repo.saveConfig("template", merge(repo.templateConfig()));
}

/** The values many older tests were written against: the former Dev column (lighter recipes, every module on). */
export const useDevConfig = (): UserConfig => setConfig({
  workflows: {
    ...DEFAULT_WORKFLOWS, img_t2i_qwen: "qwen-12", img_edit: "qwen-edit-12",
    vid_text: "h3-w6a8", vid_frames: "h3-w6a8", vid_ref: "h3-w6a8", vid_turbo_text: "h3-w6a8", vid_turbo_frames: "h3-w6a8", vid_turbo_ref: "h3-w6a8",
  },
  features: Object.fromEntries(FEATS.map((f) => [f.k, true])) as Features,
});
