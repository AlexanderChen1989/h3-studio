import { ensureTracker, queuePosition, trackerStatus } from "./comfy/tracker";
import * as repo from "./repo";
import type { AppState } from "./types";

export function getAppState(): AppState {
  ensureTracker();
  const settings = repo.getSettings();
  return {
    comfy: { url: settings.comfyUrl, ...trackerStatus() },
    settings: repo.maskSettings(settings),
    packs: repo.listPacks(), resources: repo.listResources(), voices: repo.listVoices(),
    videos: repo.listVideos(), segments: repo.listSegments(),
    jobs: repo.listActiveJobs().map((j) => ({ ...j, queuePos: queuePosition(j.id) })),
    exports: repo.listRecentExports(),
  };
}
