import { ensureTracker, livePreview, queuePosition, trackerStatus } from "./comfy/tracker";
import * as repo from "./repo";
import type { AppState } from "./types";

export function getAppState(): AppState {
  ensureTracker();
  const settings = repo.getSettings();
  return {
    comfy: { url: settings.comfyUrl, ...trackerStatus() },
    settings: repo.maskSettings(settings),
    packs: repo.listPacks(), resources: repo.listResources(), voices: repo.listVoices(),
    videos: repo.listVideos(), segments: repo.listSegments(), takes: repo.listTakes(), subjects: repo.listSubjects(),
    jobs: repo.listActiveJobs().map((j) => {
      const p = livePreview(j.id);
      return { ...j, queuePos: queuePosition(j.id), preview: p && { mime: p.mime, w: p.w, h: p.h, step: p.step, total: p.total, at: p.at } };
    }),
    exports: repo.listRecentExports(),
  };
}
