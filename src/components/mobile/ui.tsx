"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Resource } from "@/lib/types";
import { fileUrl } from "@/lib/urls";
import { MIcon } from "./MIcon";
import type { SegKind } from "./mvm";

export const DANGER = "var(--color-danger,#b4443c)";
/** Tile colours per material type (design TYPES). */
export const TYPE_VIS = {
  image: { bg: "repeating-linear-gradient(135deg,var(--color-accent-200) 0 6px,var(--color-accent-100) 6px 12px)", fg: "var(--color-accent-700)", label: "图片" },
  video: { bg: "var(--color-accent-800)", fg: "var(--color-accent-200)", label: "视频" },
  audio: { bg: "var(--color-neutral-200)", fg: "var(--color-neutral-700)", label: "音频" },
  voice: { bg: "var(--color-accent-100)", fg: "var(--color-accent-800)", label: "音色" },
} as const;
/** Chip, thumbnail and strip colours per segment state (design stView, stripBg). */
export const SEG_VIS: Record<SegKind, { chipBg: string; chipFg: string; thBg: string; thFg: string; icon: string; strip: string }> = {
  done: { chipBg: "var(--color-accent-100)", chipFg: "var(--color-accent-800)", thBg: "var(--color-accent-800)", thFg: "var(--color-accent-200)", icon: "play", strip: "var(--color-accent-600)" },
  running: { chipBg: "var(--color-accent)", chipFg: "var(--color-surface)", thBg: "#1c2b3a", thFg: "#b9cde0", icon: "film", strip: "var(--color-accent-200)" },
  queued: { chipBg: "var(--color-neutral-200)", chipFg: "var(--color-neutral-800)", thBg: "#1c2b3a", thFg: "#b9cde0", icon: "loader", strip: "var(--color-neutral-300)" },
  draft: { chipBg: "var(--color-neutral-200)", chipFg: "var(--color-neutral-700)", thBg: "repeating-linear-gradient(135deg,var(--color-neutral-200) 0 6px,var(--color-neutral-100) 6px 12px)", thFg: "var(--color-neutral-500)", icon: "film", strip: "var(--color-neutral-200)" },
  failed: { chipBg: `color-mix(in srgb,${DANGER} 13%,transparent)`, chipFg: DANGER, thBg: "var(--color-neutral-200)", thFg: DANGER, icon: "x", strip: `color-mix(in srgb,${DANGER} 30%,transparent)` },
};
export const chipStyle = (bg: string, fg: string): React.CSSProperties => ({ alignSelf: "flex-start", fontSize: 11, fontWeight: 700, padding: "2px 7px", borderRadius: 5, background: bg, color: fg, whiteSpace: "nowrap" });

/** A tab's big title (视频 / 资源包 / 任务 / 我的), a line under it and an action on the right. */
export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "flex-end", gap: 12, padding: "8px 16px 12px" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: 0, fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 30, lineHeight: 1.15, letterSpacing: 0, textTransform: "none" }}>{title}</h1>
        {sub && <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--color-neutral-600)" }}>{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** A sub-page's bar: ‹ back, an optional centred title, actions on the right. */
export function TopBar({ back, onBack, title, right }: { back: string; onBack: () => void; title?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 2, height: 52, padding: "0 4px", borderBottom: "1px solid var(--color-divider)" }}>
      <button onClick={onBack} className="m-link" style={{ flex: "none", display: "flex", alignItems: "center", height: 44, maxWidth: title ? 96 : 200, padding: "0 6px 0 4px", fontSize: 16, overflow: "hidden" }}>
        <MIcon name="back" size={26} /><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{back}</span>
      </button>
      {title ? <div style={{ flex: 1, minWidth: 0, textAlign: "center", fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div> : <span style={{ flex: 1 }} />}
      {right}
    </div>
  );
}

export function Empty({ text, dashed }: { text: string; dashed?: boolean }) {
  return <div style={{ padding: dashed ? 22 : "24px 0", borderRadius: 12, border: dashed ? "1.5px dashed var(--color-neutral-300)" : 0, textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>{text}</div>;
}

/** A page whose video, segment or pack is gone (deleted elsewhere, or a stale link). */
export function Missing({ back, onBack, text }: { back: string; onBack: () => void; text: string }) {
  return (
    <>
      <TopBar back={back} onBack={onBack} />
      <div className="m-scroll" style={{ padding: 16 }}><Empty text={text} /></div>
    </>
  );
}

export function Switch({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled}
      style={{ flex: "none", width: 51, height: 31, borderRadius: 16, border: 0, padding: 2, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", display: "flex", justifyContent: on ? "flex-end" : "flex-start", cursor: "pointer", transition: "background .15s" }}>
      <span style={{ width: 27, height: 27, borderRadius: "50%", background: "#fff", boxShadow: "0 2px 4px rgba(0,0,0,.2)" }} />
    </button>
  );
}

/** The design's segmented control (.seg): one option pressed. `dot` marks the option generation uses. */
export function MSeg<T extends string | number>({ value, options, onChange, small, style }: { value: T; options: { value: T; label: React.ReactNode; dot?: boolean }[]; onChange: (v: T) => void; small?: boolean; style?: React.CSSProperties }) {
  return (
    <div className="m-seg" style={{ padding: small ? 2 : 3, ...style }}>
      {options.map((o) => (
        <button key={String(o.value)} aria-pressed={o.value === value} onClick={() => onChange(o.value)} style={small ? { padding: "4px 10px", fontSize: 13 } : undefined}>
          {o.label}
          {o.dot && <span title="生成使用此提示词" style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}
        </button>
      ))}
    </div>
  );
}

/** A sheet's head: title, a line under it, and ✕ or 完成. */
export function SheetHead({ title, sub, onClose, done }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; done?: boolean }) {
  return (
    <div style={{ flex: "none", display: "flex", alignItems: "flex-start", gap: 10, padding: "4px 8px 10px 16px" }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, paddingTop: 4 }}>
        <span style={{ fontWeight: 800, fontSize: 19 }}>{title}</span>
        {sub && <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--color-neutral-600)" }}>{sub}</span>}
      </div>
      {done
        ? <button onClick={onClose} className="m-link" style={{ height: 44, padding: "0 12px", fontSize: 16, fontWeight: 800 }}>完成</button>
        : <button onClick={onClose} aria-label="关闭" style={{ width: 44, height: 44, border: 0, background: "none", color: "var(--color-neutral-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="x" size={22} /></button>}
    </div>
  );
}

/** A material's tile: its thumbnail when it has one, else the type's pattern and icon (`icon` 0: none, e.g. under a play button). */
export function ResThumb({ r, icon = 24, style, children }: { r: Pick<Resource, "type" | "thumb">; icon?: number; style?: React.CSSProperties; children?: React.ReactNode }) {
  const t = TYPE_VIS[r.type];
  const src = fileUrl(r.thumb);
  return (
    <div style={{ position: "relative", background: t.bg, color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", ...style }}>
      {src ? <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : icon ? <MIcon name={r.type} size={icon} /> : null}
      {children}
    </div>
  );
}

export function Badge({ text }: { text: string }) {
  return <span style={{ position: "absolute", right: 4, bottom: 4, fontSize: 10, fontWeight: 700, padding: "0 5px", borderRadius: 4, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)" }}>{text}</span>;
}

/** One run at a time (a double tap on 生成 or 「+」): `busy` while it runs; taps in the meantime are dropped. */
export function useOnce() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const once = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, once };
}

/** Runs taps one after another, so each reads the state the previous one left (m.latest), not the last render's. */
export function useQueue() {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback((fn: () => Promise<unknown>) => { tail.current = tail.current.then(fn, fn); }, []);
}

/**
 * A field edited against a polled value: while focused or saving it keeps what is typed (the 1 s / 5 s poll must not
 * overwrite it); saves `delay` ms after typing stops (or only on blur when null), on blur, and when the page goes.
 * `settled()` resolves when the latest save has landed (生成 waits for the prompt). `sync(v)` takes a value the
 * client itself caused (the server renumbering @n) even while focused, unless keystrokes are still unsaved.
 */
export function useDraft(incoming: string, save: (v: string) => Promise<unknown>, delay: number | null = 800) {
  const [draft, setDraft] = useState(incoming);
  const [focused, setFocused] = useState(false);
  const [saved, setSaved] = useState(0);
  const pending = useRef<string | null>(null);
  const inflight = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => { if (!focused && pending.current === null) setDraft(incoming); }, [incoming, focused, saved]);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const v = pending.current;
    if (v === null) return inflight.current;
    inflight.current = saveRef.current(v).catch(() => undefined).finally(() => {
      if (pending.current === v) pending.current = null;
      setSaved((n) => n + 1);
    });
    return inflight.current;
  }, []);
  useEffect(() => () => void flush(), [flush]);
  return {
    value: draft,
    set: (v: string) => {
      setDraft(v);
      pending.current = v;
      if (timer.current) clearTimeout(timer.current);
      if (delay !== null) timer.current = setTimeout(() => void flush(), delay);
    },
    onFocus: () => setFocused(true),
    onBlur: () => { setFocused(false); void flush(); },
    settled: () => flush(),
    sync: (v: string) => { if (pending.current === null) setDraft(v); },
  };
}
