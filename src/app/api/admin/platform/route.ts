import { json, readJson, route } from "@/lib/http";
import * as repo from "@/lib/repo";

/** The ComfyUI address every user's jobs go to. */
export const PUT = route(async (req: Request) => {
  const before = repo.getPlatform();
  const platform = repo.savePlatform(await readJson(req, repo.PlatformSchema));
  if (platform.comfyUrl !== before.comfyUrl) repo.logEvent("setting", "修改平台设置", `ComfyUI 地址 ${before.comfyUrl} → ${platform.comfyUrl}`);
  return json({ platform });
}, { admin: true });
