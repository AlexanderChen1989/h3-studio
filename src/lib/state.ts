import { ensureTracker, livePreview, queuePosition, trackerStatus } from "./comfy/tracker";
import { maybeUser } from "./auth/context";
import { monthUsage } from "./quota";
import * as repo from "./repo";
import { slimJob } from "./state-body";
import type { AppState } from "./types";

const HISTORY_DAYS = 3, HISTORY_MAX = 30;

/** The workbench state: the content in the current 查看范围 (one's own; an admin's choice of everyone or one user). */
export function getAppState(): AppState {
  const me = maybeUser();
  const config = repo.currentConfig();
  ensureTracker(config.comfyUrl);
  const packs = repo.listPacks().filter((p) => repo.inScope(p.ownerId));
  const videos = repo.listVideos().filter((v) => repo.inScope(v.ownerId));
  const packIds = new Set(packs.map((p) => p.id)), videoIds = new Set(videos.map((v) => v.id));
  const segments = repo.listSegments().filter((s) => videoIds.has(s.videoId));
  const segmentIds = new Set(segments.map((s) => s.id));
  return {
    me,
    usage: me ? monthUsage(me.id) : { videoSec: 0, images: 0 },
    quotaRequest: me ? repo.latestQuotaRequest(me.id) ?? null : null,
    scope: repo.viewScope(),
    owners: me?.role === "admin" ? Object.fromEntries(repo.listUsers().map((u) => [u.id, u.name])) : {},
    comfy: { url: config.comfyUrl, ...trackerStatus(config.comfyUrl) },
    config: repo.maskConfig(config),
    packs, resources: repo.listResources().filter((r) => packIds.has(r.packId)),
    videos, segments, takes: repo.listTakes().filter((t) => segmentIds.has(t.segmentId)), subjects: repo.listSubjects().filter((s) => videoIds.has(s.videoId)),
    jobs: repo.listActiveJobs().filter((j) => repo.inScope(j.ownerId)).map((j) => {
      const p = livePreview(j.id);
      return { ...slimJob(j), queuePos: queuePosition(j.id), preview: p && { mime: p.mime, w: p.w, h: p.h, step: p.step, total: p.total, at: p.at } };
    }),
    // Enough rows that a 查看范围 holding only some of them still fills the list.
    history: repo.listFinishedJobs(Date.now() - HISTORY_DAYS * 86_400_000, 500).filter((j) => repo.inScope(j.ownerId)).slice(0, HISTORY_MAX)
      .map(({ id, kind, label, whereLabel, targetId, status, error, finishedAt, ownerId }) => ({ id, kind, label, whereLabel, targetId, status, error, finishedAt, ownerId })),
    exports: repo.listRecentExports().filter((e) => videoIds.has(e.videoId)),
  };
}
