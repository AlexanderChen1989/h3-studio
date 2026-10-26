"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { MemoryRisk } from "@/lib/comfy/memory";
import type { AppState } from "@/lib/types";
import { downloadUrl } from "@/lib/urls";
import { api } from "../api";
import { useAudio } from "../ui/useAudio";
import { useAppState } from "../useAppState";
import { MIcon, Spin } from "./MIcon";
import { newNotices, targetHref, videoQuota, type Quota } from "./mvm";
import { SheetHost } from "./sheets/SheetHost";

/** A picture in a segment whose 音色 is being chosen: what 录制新音色 binds the new voice to. */
export type Bind = { segId: string; resId: string; at: string; label: string };
/** The bottom sheets (design sheet.k); `back` returns to the sheet that opened this one. */
export type Sheet =
  | { k: "videoMore"; videoId: string }
  | { k: "link"; videoId: string }
  | { k: "export"; videoId: string }
  | { k: "segMore"; segId: string }
  | { k: "stale"; segId: string }
  | { k: "memory"; segId: string; risk: MemoryRisk; orig: boolean }
  | { k: "pick"; segId: string; slot: "ref" | "first" | "last" }
  | { k: "voice"; segId: string; resId: string }
  | { k: "record"; packId: string; bind?: Bind; back?: Sheet }
  | { k: "upload"; packId: string }
  | { k: "preview"; resId: string; back?: Sheet }
  | { k: "quota" };
/** 选音色 → 资源包 (design returnTo): the banner on the pack page that leads back to the segment. */
export type ReturnTo = Bind & { videoId: string; segLabel: string };
type ToastAct = { label: string; fn: () => void };

export type M = {
  state: AppState;
  /** The newest state, also between a refresh and the render that follows it. */
  latest: () => AppState;
  refresh: () => Promise<AppState | null>;
  /** Runs a request: its error as a toast (or `ok` on success), then refreshes either way. */
  run: <T>(p: Promise<T>, ok?: string) => Promise<T | undefined>;
  toast: (text: string, act?: ToastAct) => void;
  sheet: Sheet | null;
  /** Opens a sheet, or replaces the open one; the phone's back gesture closes it. */
  openSheet: (s: Sheet) => void;
  closeSheet: () => void;
  /** While set and returning true, closing the sheet (✕, backdrop, back gesture) is held: the sheet asks first. */
  setGuard: (g: (() => boolean) | null) => void;
  /** Goes to another page, closing any sheet without leaving a history entry behind. */
  go: (href: string) => void;
  hidden: ReadonlySet<string>;
  /** 撤销 for deletes (closure 06): hidden at once, sent when the toast ends (4.5 s) or the page goes away. */
  deferDelete: (o: { id: string; url: string; text: string }) => void;
  arm: string | null;
  /** Two taps to confirm (design armOr): the first arms `key` for 3 s, the second runs `fn`. */
  armOr: (key: string, fn: () => void) => void;
  dark: boolean;
  setDark: (d: boolean) => void;
  returnTo: ReturnTo | null;
  setReturnTo: (r: ReturnTo | null) => void;
  quota: Quota;
  player: ReturnType<typeof useAudio>;
  /** The segment whose AI 改写 is running (one at a time, as in the design). */
  rwBusy: string | null;
  setRwBusy: (id: string | null) => void;
};

const Ctx = createContext<M | null>(null);
export function useM(): M {
  const c = useContext(Ctx);
  if (!c) throw new Error("useM outside MobileShell");
  return c;
}

const THEME_KEY = "h3m-dark";
const TABS = [
  { href: "/mobile", label: "视频", icon: "film" }, { href: "/mobile/packs", label: "资源包", icon: "pkg" },
  { href: "/mobile/tasks", label: "任务", icon: "list" }, { href: "/mobile/me", label: "我的", icon: "user" },
] as const;
const tabOf = (path: string): number => (path.startsWith("/mobile/packs") ? 1 : path.startsWith("/mobile/tasks") ? 2 : path.startsWith("/mobile/me") ? 3 : 0);
/** The segment editor has its own bottom bar instead of the tabs. */
export const isSegPath = (path: string): boolean => /^\/mobile\/v\/[^/]+\/s\/[^/]+/.test(path);

/**
 * 员工移动端 shell (design EmployeeMobileApp): polls /api/state, keeps the sheets (each with a history entry, so the
 * back gesture closes it first), toasts with 撤销 / 查看, deletes that wait for 撤销, completion toasts, the tab bar
 * and its own light / dark theme (kept on this device).
 */
export function MobileShell({ children }: { children: React.ReactNode }) {
  const { state, error, load } = useAppState();
  const router = useRouter();
  const path = usePathname();
  const player = useAudio();
  const stateRef = useRef<AppState | null>(state);
  stateRef.current = state ?? stateRef.current;
  const refresh = useCallback(async () => {
    const s = await load();
    if (s) stateRef.current = s;
    return s;
  }, [load]);

  const [dark, setDarkState] = useState(false);
  useEffect(() => {
    try { setDarkState(localStorage.getItem(THEME_KEY) === "1"); } catch { /* storage unavailable */ }
  }, []);
  const setDark = useCallback((d: boolean) => {
    setDarkState(d);
    try { localStorage.setItem(THEME_KEY, d ? "1" : "0"); } catch { /* storage unavailable */ }
  }, []);

  const [toastV, setToastV] = useState<{ text: string; act?: ToastAct } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((text: string, act?: ToastAct) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastV({ text, act });
    toastTimer.current = setTimeout(() => setToastV(null), act ? 4500 : 2400);
  }, []);
  const run = useCallback(async <T,>(p: Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const out = await p;
      if (ok) toast(ok);
      await refresh();
      return out;
    } catch (e) {
      toast((e as Error).message);
      await refresh();
      return undefined;
    }
  }, [refresh, toast]);

  const [arm, setArm] = useState<string | null>(null);
  const armRef = useRef<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armOr = useCallback((key: string, fn: () => void) => {
    if (armTimer.current) clearTimeout(armTimer.current);
    if (armRef.current === key) {
      armRef.current = null;
      setArm(null);
      fn();
      return;
    }
    armRef.current = key;
    setArm(key);
    armTimer.current = setTimeout(() => { armRef.current = null; setArm(null); }, 3000);
  }, []);

  // Sheets: opening one pushes a history entry, so the back gesture pops it and closes the sheet. Closing from the UI
  // goes back too; anything opened or visited before that pop lands is held until it does.
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const pushed = useRef(false);
  const popping = useRef(false);
  const queued = useRef<{ sheet?: Sheet; href?: string } | null>(null);
  const guard = useRef<(() => boolean) | null>(null);
  const openSheet = useCallback((s: Sheet) => {
    if (popping.current) return void (queued.current = { sheet: s });
    setSheet(s);
    if (!pushed.current) {
      window.history.pushState(null, "", window.location.href);
      pushed.current = true;
    }
  }, []);
  const closeSheet = useCallback(() => {
    if (guard.current?.()) return;
    guard.current = null;
    setSheet(null);
    if (pushed.current) {
      pushed.current = false;
      popping.current = true;
      window.history.back();
    }
  }, []);
  const go = useCallback((href: string) => {
    if (popping.current) return void (queued.current = { href });
    guard.current = null;
    setSheet(null);
    if (pushed.current) {
      pushed.current = false;
      router.replace(href); // over the sheet's entry: back returns to this page
    } else router.push(href);
  }, [router]);
  useEffect(() => {
    const onPop = () => {
      if (popping.current) {
        popping.current = false;
        const q = queued.current;
        queued.current = null;
        if (q?.sheet) openSheet(q.sheet);
        else if (q?.href) router.push(q.href);
        return;
      }
      if (!pushed.current) return; // a page navigation
      if (guard.current?.()) {
        window.history.pushState(null, "", window.location.href);
        return;
      }
      pushed.current = false;
      guard.current = null;
      setSheet(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openSheet, router]);
  const setGuard = useCallback((g: (() => boolean) | null) => { guard.current = g; }, []);

  // 撤销 (closure 06): the item disappears now; the DELETE goes when the toast ends, or at once if the page goes away.
  const pending = useRef(new Map<string, { url: string; timer: ReturnType<typeof setTimeout> }>());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const hide = useCallback((id: string, on: boolean) => setHidden((h) => {
    const n = new Set(h);
    if (on) n.add(id);
    else n.delete(id);
    return n;
  }), []);
  const deferDelete = useCallback(({ id, url, text }: { id: string; url: string; text: string }) => {
    hide(id, true);
    const timer = setTimeout(async () => {
      if (!pending.current.delete(id)) return;
      try { await api.del(url); } catch (e) { toast((e as Error).message); }
      await refresh();
      hide(id, false);
    }, 4500);
    pending.current.set(id, { url, timer });
    toast(text, { label: "撤销", fn: () => { clearTimeout(timer); pending.current.delete(id); hide(id, false); } });
  }, [hide, refresh, toast]);
  useEffect(() => {
    const flush = () => {
      for (const [id, p] of pending.current) {
        clearTimeout(p.timer);
        void fetch(p.url, { method: "DELETE", keepalive: true });
        pending.current.delete(id);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  // 任务与通知 (closure 09): my jobs and exports that ended since the last poll.
  const seen = useRef<Set<string> | null>(null);
  const exportsSeen = useRef<Map<string, string> | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  useEffect(() => {
    if (!state?.me) return;
    if (!seen.current) seen.current = new Set(state.history.map((h) => h.id));
    else {
      for (const n of newNotices(seen.current, state, state.me.id)) {
        const href = n.to && targetHref(n.to);
        toast(n.text, href && pathRef.current !== href.split("?")[0] ? { label: "查看", fn: () => go(href) } : undefined);
      }
      for (const h of state.history) seen.current.add(h.id);
    }
    const prev = exportsSeen.current;
    exportsSeen.current = new Map(state.exports.map((e) => [e.id, e.status]));
    for (const e of prev ? state.exports : []) {
      if (prev!.get(e.id) !== "running" || e.status === "running") continue;
      const name = state.videos.find((v) => v.id === e.videoId)?.name ?? "视频";
      if (e.status === "done" && e.file) toast(`「${name}」导出完成`, { label: "下载", fn: () => { window.location.href = downloadUrl(e.file!, `${name}.mp4`); } });
      else toast(`「${name}」导出失败`);
    }
  }, [state, toast, go]);

  const [returnTo, setReturnTo] = useState<ReturnTo | null>(null);
  const [rwBusy, setRwBusy] = useState<string | null>(null);
  const quota = useMemo(() => (state?.me ? videoQuota(state.me, state.usage.videoSec, state.jobs) : { quota: 0, used: 0, reserved: 0, remaining: 0 }), [state]);
  const m: M | null = state && {
    state, latest: () => stateRef.current ?? state, refresh, run, toast, sheet, openSheet, closeSheet, setGuard, go, hidden, deferDelete,
    arm, armOr, dark, setDark, returnTo, setReturnTo, quota, player, rwBusy, setRwBusy,
  };
  const seg = isSegPath(path);
  const badge = state ? state.jobs.length + state.exports.filter((e) => e.status === "running").length : 0;
  return (
    <div data-mtheme={dark ? "dark" : "light"} className="m-root">
      <div style={{ flex: "none", height: "env(safe-area-inset-top)" }} />
      {!m ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "var(--color-neutral-600)" }}>
          <Spin size={24} /><span>{error ?? "正在连接…"}</span>
        </div>
      ) : (
        <Ctx.Provider value={m}>
          {children}
          {!seg && (
            <nav style={{ flex: "none", display: "flex", borderTop: "1px solid var(--color-divider)", background: "var(--color-surface)", paddingBottom: "max(env(safe-area-inset-bottom), 8px)" }}>
              {TABS.map((t, i) => (
                <button key={t.href} onClick={() => go(t.href)} style={{ position: "relative", flex: 1, height: 54, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, border: 0, background: "none", font: "inherit", fontSize: 11, fontWeight: 700, color: tabOf(path) === i ? "var(--color-accent-700)" : "var(--color-neutral-600)", cursor: "pointer" }}>
                  <MIcon name={t.icon} size={24} /><span>{t.label}</span>
                  {i === 2 && badge > 0 && (
                    <span style={{ position: "absolute", top: 4, left: "calc(50% + 6px)", minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: "var(--color-accent)", color: "var(--color-surface)", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{badge}</span>
                  )}
                </button>
              ))}
            </nav>
          )}
          {sheet && <SheetHost />}
        </Ctx.Provider>
      )}
      {toastV && (
        <div style={{ position: "absolute", left: 12, right: 12, bottom: `calc(${seg ? 96 : 80}px + env(safe-area-inset-bottom))`, zIndex: 120, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <div role="status" style={{ maxWidth: "100%", display: "flex", alignItems: "center", gap: 6, minHeight: 44, boxSizing: "border-box", padding: `4px ${toastV.act ? 5 : 16}px 4px 16px`, borderRadius: 22, background: "color-mix(in srgb,var(--color-neutral-900) 92%,transparent)", color: "var(--color-bg)", boxShadow: "var(--shadow-md)", pointerEvents: "auto" }}>
            <span style={{ flex: 1, minWidth: 0, padding: "6px 0", fontSize: 13, fontWeight: 700, lineHeight: 1.4 }}>{toastV.text}</span>
            {toastV.act && (
              <button onClick={() => { const a = toastV.act!; if (toastTimer.current) clearTimeout(toastTimer.current); setToastV(null); a.fn(); }}
                style={{ flex: "none", height: 36, padding: "0 14px", borderRadius: 18, border: 0, background: "color-mix(in srgb,var(--color-bg) 16%,transparent)", color: "var(--color-accent-300)", font: "inherit", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>{toastV.act.label}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
