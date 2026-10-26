"use client";
import { usePathname } from "next/navigation";
import { MeScreen } from "./MeScreen";
import { parseRoute } from "./mvm";
import { PackScreen } from "./PackScreen";
import { PacksScreen } from "./PacksScreen";
import { SegmentScreen } from "./SegmentScreen";
import { useM } from "./shell";
import { TasksScreen } from "./TasksScreen";
import { Missing } from "./ui";
import { VideoScreen } from "./VideoScreen";
import { VideosScreen } from "./VideosScreen";

/**
 * The phone app's screens, picked from the address (2026-10-27): every /mobile path is one Next page, and moving
 * between them only changes the URL (the shell's go uses history.pushState), so a tap never waits for the server —
 * all data is already in the polled AppState. A screen is keyed by its path, so it starts fresh as a page would.
 */
export function MobileRouter() {
  const path = usePathname();
  const m = useM();
  const r = parseRoute(path);
  switch (r.k) {
    case "videos": return <VideosScreen key={path} />;
    case "video": return <VideoScreen key={path} id={r.id} />;
    case "seg": return <SegmentScreen key={path} videoId={r.id} segId={r.seg} />;
    case "packs": return <PacksScreen key={path} />;
    case "pack": return <PackScreen key={path} id={r.id} />;
    case "tasks": return <TasksScreen key={path} />;
    case "me": return <MeScreen key={path} />;
    default: return <Missing back="视频" onBack={() => m.go("/mobile")} text="页面不存在" />;
  }
}
