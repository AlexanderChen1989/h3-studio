import { comfyKey } from "@/lib/comfy/client";
import { checkMemory, knownComfyUrls, memoryStatus } from "@/lib/comfy/memory";
import { ensureTracker } from "@/lib/comfy/tracker";
import { json, route } from "@/lib/http";
import * as repo from "@/lib/repo";

/** ComfyUI 服务: each ComfyUI the configs name (and H3V_COMFY_WATCH's), with its users, memory, queue and last free. */
export const GET = route(async () => {
  ensureTracker();
  const configs = repo.comfyUsers();
  const urls = knownComfyUrls();
  await checkMemory(urls);
  const names = new Map(repo.listUsers().map((u) => [u.id, u.name]));
  const template = comfyKey(repo.templateConfig().comfyUrl);
  const active = repo.listActiveJobs().map((j) => (j.comfyUrl ? comfyKey(j.comfyUrl) : template));
  return json({
    servers: urls.map((url) => {
      const { stats, lastFree } = memoryStatus(url);
      const users = (configs.get(url) ?? []).map((id) => ({ id, name: id === "template" ? "默认模板" : (names.get(id) ?? id) }));
      return { url, watched: !configs.has(url), online: !!stats, users, stats, lastFree, active: active.filter((u) => u === url).length };
    }),
  });
}, { admin: true });
