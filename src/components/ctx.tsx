"use client";
import { createContext, useContext } from "react";
import type { Res } from "@/lib/dims";
import type { AppState, Segment } from "@/lib/types";

export type View =
  | { v: "packs" }
  | { v: "pack"; id: string; type?: "voice" }
  | { v: "videos" }
  | { v: "video"; id: string; seg?: string }
  | { v: "tools" };

export type Modal =
  | { kind: "preview"; resId: string }
  | { kind: "upload"; packId: string }
  | { kind: "imageGen"; packId: string }
  | { kind: "voiceUpload"; packId: string }
  | { kind: "voiceDesign"; packId?: string }
  | { kind: "link"; videoId: string }
  /** suggestRes: preselected when the dialog opens (a 768p workflow below its floor suggests 720P). */
  | { kind: "output"; videoId: string; suggestRes?: Res }
  | { kind: "post"; videoId: string }
  | { kind: "export"; videoId: string }
  | { kind: "faceswap" }
  | { kind: "hist"; segId: string };

export type Wb = {
  state: AppState;
  refresh: () => Promise<void>;
  /** Shows a segment change at once (the 时长 tap on a slow link); call the result once the save is refreshed. */
  optimistic: (segId: string, patch: Partial<Segment>) => () => void;
  view: View;
  go: (v: View) => void;
  modal: Modal | null;
  open: (m: Modal) => void;
  close: () => void;
  toast: (msg: string) => void;
  run: <T>(p: Promise<T>, okMsg?: string) => Promise<T | undefined>;
  lastPackId: string | null;
  /** Registered by the video editor: applies a resource to the current segment. */
  pickResource: ((resId: string) => void) | null;
  setPickResource: (fn: ((resId: string) => void) | null) => void;
  /** 图片描述 · AI 识图 in flight, shared by the pack grid and the preview (design v16). */
  describing: Record<string, boolean>;
  describeRes: (resId: string, hint: string) => Promise<void>;
};

export const WbContext = createContext<Wb | null>(null);
export function useWb(): Wb {
  const c = useContext(WbContext);
  if (!c) throw new Error("useWb outside Workbench");
  return c;
}

export function viewToQuery(v: View): string {
  const q = new URLSearchParams({ v: v.v });
  if ("id" in v) q.set("id", v.id);
  if (v.v === "video" && v.seg) q.set("seg", v.seg);
  if (v.v === "pack" && v.type) q.set("type", v.type);
  return `?${q}`;
}
export function viewFromQuery(search: string): View {
  const q = new URLSearchParams(search);
  const id = q.get("id");
  switch (q.get("v")) {
    case "packs": return { v: "packs" };
    case "pack": return id ? { v: "pack", id, type: q.get("type") === "voice" ? "voice" : undefined } : { v: "packs" };
    case "video": return id ? { v: "video", id, seg: q.get("seg") ?? undefined } : { v: "videos" };
    case "tools": return { v: "tools" };
    default: return { v: "videos" };
  }
}
