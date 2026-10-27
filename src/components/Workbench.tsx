"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { WbContext, viewFromQuery, viewToQuery, type Modal, type View, type Wb } from "./ctx";
import { Header } from "./Header";
import { Spinner } from "./ui/Icon";
import { useAppState } from "./useAppState";
import { Views } from "./Views";
import { Modals } from "./Modals";

export function Workbench() {
  const { state, error, refresh, optimistic } = useAppState();
  const [view, setView] = useState<View>({ v: "videos" });
  const [modal, setModal] = useState<Modal | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [lastPackId, setLastPackId] = useState<string | null>(null);
  const [pickResource, setPickResourceState] = useState<((resId: string) => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setView(viewFromQuery(window.location.search)); }, []);

  const go = useCallback((v: View) => {
    setView(v);
    setModal(null);
    if (v.v === "pack") setLastPackId(v.id);
    window.history.replaceState(null, "", viewToQuery(v));
  }, []);
  const toast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastMsg(msg);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2200);
  }, []);
  const run = useCallback(async <T,>(p: Promise<T>, okMsg?: string): Promise<T | undefined> => {
    try {
      const out = await p;
      if (okMsg) toast(okMsg);
      await refresh();
      return out;
    } catch (e) {
      toast((e as Error).message);
      await refresh();
      return undefined;
    }
  }, [refresh, toast]);
  const setPickResource = useCallback((fn: ((resId: string) => void) | null) => setPickResourceState(() => fn), []);
  const [describing, setDescribing] = useState<Record<string, boolean>>({});
  const describeRes = useCallback(async (resId: string, hint: string) => {
    setDescribing((d) => ({ ...d, [resId]: true }));
    const out = await run(api.post<{ resource: { name: string } }>(`/api/resources/${resId}/describe`, { hint }));
    if (out) toast(`描述已保存到资源「${out.resource.name}」`);
    setDescribing((d) => { const n = { ...d }; delete n[resId]; return n; });
  }, [run, toast]);

  const ctx: Wb | null = useMemo(() => state && ({
    state, refresh, optimistic, view, go, modal, open: setModal, close: () => setModal(null), toast, run,
    lastPackId: lastPackId && state.packs.some((p) => p.id === lastPackId) ? lastPackId : state.packs[0]?.id ?? null,
    pickResource, setPickResource, describing, describeRes,
  }), [state, refresh, optimistic, view, go, modal, toast, run, lastPackId, pickResource, setPickResource, describing, describeRes]);

  if (!ctx) {
    return (
      <div style={{ height: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "var(--color-neutral-600)" }}>
        <Spinner size={24} />
        <span>{error ?? "正在连接…"}</span>
      </div>
    );
  }
  return (
    <WbContext.Provider value={ctx}>
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", minHeight: 700, background: "var(--color-bg)", color: "var(--color-text)", fontFamily: "var(--font-body)", overflow: "hidden" }}>
        <Header />
        <main style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <Views />
        </main>
        <Modals />
        {toastMsg && (
          <div style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 60, padding: "10px 18px", borderRadius: 5, background: "var(--color-neutral-900)", color: "var(--color-bg)", fontSize: 13, boxShadow: "var(--shadow-md)", maxWidth: "80vw" }}>{toastMsg}</div>
        )}
      </div>
    </WbContext.Provider>
  );
}
