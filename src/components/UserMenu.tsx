"use client";
import { useState, useSyncExternalStore } from "react";
import type { User } from "@/lib/types";
import { switchUi } from "@/lib/ui-mode";
import { getLayout, setLayout, subscribeLayout } from "./layoutPref";
import { PaletteChoices } from "./PaletteChoices";
import { Seg } from "./ui/Seg";
import { useTheme } from "./useTheme";
import { DEFAULT_LAYOUT, LAYOUT_KEYS, layoutMeta } from "./vm";
import { Icon } from "./ui/Icon";

const ROLE_LABEL = { admin: "管理员", user: "普通用户" } as const;
const roleClass = (r: User["role"]) => (r === "admin" ? "tag tag-accent" : "tag tag-neutral");

/** A month-so-far bar (design v29): darker from 90 % of the quota on. */
export function QuotaBar({ label, used, quota, unit, height = 4 }: { label?: string; used: number; quota: number; unit: string; height?: number }) {
  const pct = quota ? Math.min(100, Math.round((used / quota) * 100)) : 100;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      {label && <span style={{ fontSize: 11, color: "var(--color-neutral-700)" }}>{label} {used} / {quota} {unit}</span>}
      <span style={{ height, borderRadius: height / 2, background: "var(--color-neutral-200)", display: "block" }}>
        <span style={{ display: "block", height: "100%", width: `${pct}%`, borderRadius: height / 2, background: pct >= 90 ? "var(--color-accent-800)" : "var(--color-accent)" }} />
      </span>
    </div>
  );
}

/**
 * 当前身份 (design v29): avatar and name; the menu shows the account and this month's quota bars, 外观 (2026-10-31:
 * 明暗, 编辑器布局, 主题配色 — the top bar's theme and 后台管理 buttons moved here), admins' 我的配置 / 后台管理, and signs out.
 */
export function UserMenu({ me, usage, admin = false }: { me: User; usage?: { videoSec: number; images: number } | null; admin?: boolean }) {
  const [open, setOpen] = useState(false);
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.replace("/login");
  };
  const initial = me.name.slice(0, 1) || "?";
  const avatar = (size: number, font: number) => (
    <span style={{ width: size, height: size, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: font, fontWeight: 700, flex: "none" }}>{initial}</span>
  );
  const item: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", border: 0, background: "none", font: "inherit", fontSize: 13, color: "inherit", textAlign: "left", textDecoration: "none", cursor: "pointer" };
  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} title="当前身份" style={{ display: "flex", alignItems: "center", gap: 7, padding: "2px 9px 2px 2px", borderRadius: 16, border: "1px solid var(--color-divider)", background: "var(--color-surface)", font: "inherit", color: "inherit", cursor: "pointer" }}>
        {avatar(24, 11)}<span style={{ fontSize: 12, fontWeight: 600 }}>{me.name}</span>
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div style={{ position: "absolute", right: 0, top: 38, zIndex: 41, width: 316, display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: 10, boxShadow: "var(--shadow-lg)", border: "1px solid var(--color-divider)", overflow: "hidden", whiteSpace: "normal" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 14px", borderBottom: "1px solid var(--color-divider)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 14, flex: 1 }}>{me.name}</span>
                <span className={roleClass(me.role)} style={{ fontSize: 10, padding: "0 6px" }}>{ROLE_LABEL[me.role]}</span>
              </div>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{me.email}</span>
              {usage && (
                <>
                  <QuotaBar label="本月视频" used={usage.videoSec} quota={me.quotaVideoSec} unit="秒" />
                  <QuotaBar label="本月图片" used={usage.images} quota={me.quotaImages} unit="张" />
                </>
              )}
            </div>
            <Appearance admin={admin} />
            {me.role === "admin" && (
              <>
                <a href={`/admin/configs?owner=${me.id}`} className="hov-tint" style={{ ...item, borderBottom: "1px solid var(--color-divider)" }}><Icon name="slider" size={15} />我的配置</a>
                <a href="/admin" className="hov-tint" style={{ ...item, fontWeight: 600, borderBottom: "1px solid var(--color-divider)" }}><Icon name="gear" size={15} />后台管理</a>
              </>
            )}
            <button onClick={() => switchUi("mobile")} className="hov-tint" style={{ ...item, borderBottom: "1px solid var(--color-divider)" }}>手机版</button>
            <a href="/password" className="hov-tint" style={{ ...item, borderBottom: "1px solid var(--color-divider)" }}>修改密码</a>
            <button onClick={() => void logout()} className="hov-tint" style={item}>退出登录</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 外观 in the avatar menu (design 2026-10-31): 明暗, 编辑器布局 (with what the chosen one looks like) and 主题配色. In 后台,
 * which has no editor, the layout line says it is the video editor's.
 */
function Appearance({ admin }: { admin: boolean }) {
  const [theme, setTheme] = useTheme();
  const layout = useSyncExternalStore(subscribeLayout, getLayout, () => DEFAULT_LAYOUT);
  const label: React.CSSProperties = { width: 34, flex: "none", fontSize: 12, color: "var(--color-neutral-700)" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px", borderBottom: "1px solid var(--color-divider)" }}>
      <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".04em", color: "var(--color-neutral-700)" }}>外观</span>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={label}>明暗</span>
        <Seg<"light" | "dark"> small value={theme === "dark" ? "dark" : "light"} onChange={setTheme} style={{ flex: 1 }} optStyle={{ flex: 1, justifyContent: "center", gap: 5 }}
          options={[{ value: "light", label: <><Icon name="sun" size={13} />浅色</> }, { value: "dark", label: <><Icon name="moon" size={13} />深色</> }]} />
      </div>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span style={{ ...label, paddingTop: 5 }} title="编辑器布局">布局</span>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
          <Seg small value={layout} onChange={setLayout} optStyle={{ flex: 1, justifyContent: "center" }}
            options={LAYOUT_KEYS.map((k) => ({ value: k, label: layoutMeta(k).label, title: layoutMeta(k).title }))} />
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{layoutMeta(layout).title}{admin ? "（视频编辑器）" : ""}</span>
        </div>
      </div>
      <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>主题配色</span>
      <PaletteChoices />
    </div>
  );
}
