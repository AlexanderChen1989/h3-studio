"use client";
import { createContext, useContext } from "react";
import type { AppState } from "@/lib/types";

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
  | { kind: "tts"; packId: string; voiceIds?: string[] }
  | { kind: "voiceUpload"; packId: string }
  | { kind: "voiceDesign"; packId?: string; text?: string; role?: string; videoId?: string }
  | { kind: "link"; videoId: string }
  | { kind: "output"; videoId: string }
  | { kind: "post"; videoId: string }
  | { kind: "export"; videoId: string }
  | { kind: "faceswap" }
  | { kind: "hist"; segId: string }
  | { kind: "subj"; videoId: string };

export type Wb = {
  state: AppState;
  refresh: () => Promise<void>;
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
