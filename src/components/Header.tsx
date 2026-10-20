"use client";
import { useEffect, useState } from "react";
import { useWb, type View } from "./ctx";
import { featureOn } from "@/lib/run-mode";
import { QueuePopover } from "./QueuePopover";
import { UserMenu } from "./UserMenu";
import { TOOLS } from "./tools/tools";
import { Icon, Spinner, type IconName } from "./ui/Icon";

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState("light");
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const toggle = () => {
    const t = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("h3studio-theme", t); } catch { /* storage unavailable */ }
    setTheme(t);
  };
  return [theme, toggle];
}

export function Header() {
  const { state, view, go, open } = useWb();
  const [theme, toggleTheme] = useTheme();
  const [queueOpen, setQueueOpen] = useState(false);
  const nav: { label: string; icon: IconName; count: number; target: View; active: boolean }[] = [
    { label: "资源包", icon: "pkg", count: state.packs.length, target: { v: "packs" }, active: view.v === "packs" || view.v === "pack" },
    { label: "视频", icon: "film", count: state.videos.length, target: { v: "videos" }, active: view.v === "videos" || view.v === "video" },
    { label: "音色管理", icon: "mic", count: state.voices.length, target: { v: "voices" }, active: view.v === "voices" },
    ...(featureOn(state.settings, "tools") ? [{ label: "功能", icon: "ref" as IconName, count: TOOLS.length, target: { v: "tools" } as View, active: view.v === "tools" }] : []),
  ];
  const n = state.jobs.length;
  const prod = state.settings.runMode === "prod";
  const showQueue = featureOn(state.settings, "queue");
  const showStatus = featureOn(state.settings, "comfyStatus");
  return (
    <header className="nav" style={{ position: "relative", zIndex: 30, gap: "var(--space-6)", borderBottom: "1px solid var(--color-divider)", padding: "0 var(--space-6)", height: 56, flex: "none" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div className="blueprint" style={{ width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-bg)", background: "var(--color-accent)", border: 0, borderRadius: 6 }}>
          <Icon name="film" />
        </div>
        <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 19 }}>H3 视频工坊</span>
      </div>
      <nav style={{ display: "flex", alignSelf: "stretch", gap: "var(--space-2)", flex: 1, minWidth: 0, overflowX: "auto", whiteSpace: "nowrap" }}>
        {nav.map((item) => (
          <button key={item.label} className="hov-accent" onClick={() => go(item.target)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 var(--space-3)", border: 0, borderBottom: `2px solid ${item.active ? "var(--color-accent)" : "transparent"}`, background: "none", color: item.active ? "var(--color-accent-800)" : "var(--color-neutral-700)", font: "inherit", fontSize: 14, cursor: "pointer" }}>
            <Icon name={item.icon} />{item.label}<span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{item.count}</span>
          </button>
        ))}
      </nav>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", fontSize: 12, whiteSpace: "nowrap", flex: "none" }}>
        <button className="btn btn-secondary btn-icon" onClick={() => open({ kind: "settings" })} title="全局设置" style={{ width: 30, height: 30 }}><Icon name="gear" size={15} /></button>
        <button className="btn btn-secondary btn-icon" onClick={toggleTheme} title={theme === "dark" ? "切换到白天模式" : "切换到夜间模式"} style={{ width: 30, height: 30 }}><Icon name={theme === "dark" ? "sun" : "moon"} size={15} /></button>
        {/* Only DEV is flagged; in PROD the mode is switched from 设置 → 运行模式. */}
        {!prod && <button onClick={() => open({ kind: "settings", tab: "mode" })} title="运行模式（点击切换）" style={{ padding: "4px 9px", borderRadius: 6, border: "1px solid var(--color-divider)", background: "var(--color-accent-100)", color: "var(--color-accent-800)", font: "inherit", fontSize: 11, fontWeight: 700, letterSpacing: ".06em", cursor: "pointer" }}>DEV</button>}
        {showStatus && (
          <>
            <span title={state.comfy.url + (state.comfy.error ? ` · ${state.comfy.error}` : "")} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: state.comfy.connected ? "var(--color-accent)" : "var(--color-neutral-500)" }} />
              {state.comfy.connected ? "ComfyUI 已连接" : "ComfyUI 未连接"}
            </span>
            <span className="tag tag-accent">MiniMax H3</span>
          </>
        )}
        {showQueue && <button onClick={() => setQueueOpen((o) => !o)} title="ComfyUI 任务队列" style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 6, border: "1px solid var(--color-divider)", background: n ? "var(--color-accent-100)" : "transparent", color: n ? "var(--color-accent-800)" : "var(--color-neutral-700)", font: "inherit", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
          {n ? <Spinner size={13} /> : <Icon name="check" size={13} />}队列 {n}
        </button>}
        {state.me && <UserMenu me={state.me} />}
      </div>
      {queueOpen && showQueue && <QueuePopover onClose={() => setQueueOpen(false)} />}
    </header>
  );
}
