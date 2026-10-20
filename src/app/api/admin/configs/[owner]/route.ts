import { json, readJson, route, UserError } from "@/lib/http";
import * as repo from "@/lib/repo";
import type { UserConfig } from "@/lib/types";

/** 保存并生效: the template ("template") or one user's config. */
export const PUT = route(async (req: Request, { params }: { params: Promise<{ owner: string }> }) => {
  const { owner } = await params;
  if (owner !== "template" && !repo.getUser(owner)) throw new UserError("用户不存在", 404);
  const input = (await readJson(req, repo.ConfigSchema)) as UserConfig;
  return json({ config: repo.maskConfig(repo.saveConfig(owner, input)) });
}, { admin: true });
