import { comfyKey } from "@/lib/comfy/client";
import { checkMemory, knownComfyUrls, memoryStatus } from "@/lib/comfy/memory";
import { ensureTracker } from "@/lib/comfy/tracker";
import { json, route } from "@/lib/http";
import * as repo from "@/lib/repo";

/**
 * ComfyUI 服务: each ComfyUI the configs name, with its users, memory, queue and last free; and the latest segment
 * jobs with the machine's peak RAM while each ran (what the 内存风险 warning before 生成 goes by).
 */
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
      return { url, online: !!stats, users, stats, lastFree, active: active.filter((u) => u === url).length };
    }),
    jobs: repo.recentJobs("segment", 200).filter((j) => j.meta.mem).slice(0, 30).map((j) => ({
      id: j.id, at: j.createdAt, user: j.ownerId ? (names.get(j.ownerId) ?? "已删除的用户") : "—", workflowName: j.workflowName, label: j.label,
      whereLabel: j.whereLabel, genDims: j.meta.genDims, durationSec: j.meta.durationSec, status: j.status, server: comfyKey(j.comfyUrl ?? template),
      peakUsed: j.meta.mem!.total - j.meta.mem!.minFree, total: j.meta.mem!.total,
    })),
  });
}, { admin: true });
