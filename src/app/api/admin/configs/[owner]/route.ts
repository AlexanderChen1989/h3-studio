import { json, readJson, route, UserError } from "@/lib/http";
import { configDiff } from "@/lib/config-diff";
import * as repo from "@/lib/repo";
import type { UserConfig } from "@/lib/types";

/** 保存并生效: the template ("template") or one user's config. */
export const PUT = route(async (req: Request, { params }: { params: Promise<{ owner: string }> }) => {
  const { owner } = await params;
  const user = owner === "template" ? null : repo.getUser(owner);
  if (owner !== "template" && !user) throw new UserError("用户不存在", 404);
  const input = (await readJson(req, repo.ConfigSchema)) as UserConfig;
  const before = user ? repo.userConfig(user.id) : repo.templateConfig();
  const saved = repo.saveConfig(owner, input);
  const changed = configDiff(saved, before).map((s) => s.l);
  if (changed.length) repo.logEvent("setting", "修改配置", `${user ? user.name : "默认模板"} · ${changed.join("、")}`);
  return json({ config: repo.maskConfig(saved) });
}, { admin: true });
