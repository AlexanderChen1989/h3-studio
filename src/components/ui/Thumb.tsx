"use client";
import { clock } from "@/lib/dims";
import { TYPE_LABEL } from "@/lib/labels";
import type { Resource, ResourceType } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { Icon, Spinner, type IconName } from "./Icon";

/** Placeholder visuals per type (design TYPES). */
export const TYPE_VISUAL = {
  image: { bg: "repeating-linear-gradient(135deg,var(--color-accent-200) 0 6px,var(--color-accent-100) 6px 12px)", fg: "var(--color-accent-700)" },
  video: { bg: "var(--color-accent-800)", fg: "var(--color-accent-200)" },
  audio: { bg: "var(--color-neutral-200)", fg: "var(--color-neutral-700)" },
  voice: { bg: "var(--color-accent-100)", fg: "var(--color-accent-800)" },
} as const;
/** The icon of a resource type (音色 use the microphone). */
export const typeIcon = (t: ResourceType): IconName => (t === "voice" ? "mic" : t);
/** The corner tag of a generated resource (design srcShort). */
const SRC_SHORT = { upload: "", comfy: "AI", tts: "TTS", design: "AI", record: "录制", camera: "拍摄" } as const;

export const resBadge = (r: Resource): string => (r.type !== "image" && r.durationSec ? clock(r.durationSec) : TYPE_LABEL[r.type]);

type Props = {
  res: Resource;
  size: "grid" | "panel" | "pick" | "preview";
  progress?: number;
  onCancel?: () => void;
  used?: boolean;
  aspect?: string;
  /** Picture only: no badges or overlays (pack-card mosaic). */
  bare?: boolean;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  /** In place of the picture or the type icon (预览 TTS 语音: an audio reference's player). */
  content?: React.ReactNode;
};

export function Thumb({ res, size, progress, onCancel, used, aspect, bare, style, children, content }: Props) {
  const v = TYPE_VISUAL[res.type];
  const iconSize = size === "grid" ? 26 : size === "preview" ? 56 : 16;
  const img = res.thumb ?? (res.type === "image" && res.status === "ready" ? res.file : null);
  // Whole picture is shown (contain); letterbox bars get a plain tone instead of the placeholder pattern.
  const bg = img ? (res.type === "video" ? "var(--color-neutral-900)" : "var(--color-neutral-200)") : v.bg;
  return (
    <div
      style={{
        position: "relative", width: "100%", aspectRatio: aspect ?? (size === "grid" ? "4/3" : "1"), background: bg, color: v.fg,
        display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
        ...(size === "grid" ? { border: "1px solid var(--color-divider)" } : {}),
        outline: used ? "2px solid var(--color-accent)" : "none", outlineOffset: 1, ...style,
      }}
    >
      {content ?? (img ? <img className="thumb-img" src={fileUrl(img)!} alt="" loading="lazy" /> : <Icon name={typeIcon(res.type)} size={iconSize} />)}
      {!bare && size === "grid" && res.source !== "upload" && (
        <span style={{ position: "absolute", left: 4, top: 4, fontSize: 9, letterSpacing: ".06em", padding: "1px 5px", background: "var(--color-bg)", color: "var(--color-accent-800)" }}>{SRC_SHORT[res.source]}</span>
      )}
      {!bare && size !== "preview" && (
        <span style={size === "grid"
          ? { position: "absolute", right: 4, bottom: 4, fontSize: 10, padding: "1px 5px", background: "color-mix(in srgb,var(--color-neutral-900) 72%,transparent)", color: "var(--color-bg)" }
          : { position: "absolute", left: 2, bottom: 2, fontSize: 9, padding: "0 3px", background: "color-mix(in srgb,var(--color-neutral-900) 72%,transparent)", color: "var(--color-bg)" }}>
          {resBadge(res)}
        </span>
      )}
      {!bare && res.status === "generating" && (size === "grid" || size === "preview" ? (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, background: "color-mix(in srgb,var(--color-bg) 84%,transparent)", color: "var(--color-accent-700)", fontSize: 11 }}>
          <Spinner size={16} />
          <span>生成中 {Math.round(progress ?? 0)}%</span>
          {onCancel && (
            <span onClick={(e) => { e.stopPropagation(); onCancel(); }} title="终止生成" style={{ display: "flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 5, background: "var(--color-surface)", border: "1px solid var(--color-divider)", color: "var(--color-neutral-800)", cursor: "pointer" }}>
              <Icon name="stop" size={11} />终止
            </span>
          )}
        </div>
      ) : (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "color-mix(in srgb,var(--color-bg) 80%,transparent)", color: "var(--color-accent-700)" }}>
          <Spinner size={16} />
        </div>
      ))}
      {!bare && res.status === "failed" && (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, background: "color-mix(in srgb,var(--color-neutral-200) 88%,transparent)", color: "var(--color-neutral-700)", fontSize: 11 }}>
          <Icon name="x" size={size === "grid" ? 18 : 14} />
          {size === "grid" && <span>失败</span>}
        </div>
      )}
      {children}
    </div>
  );
}
