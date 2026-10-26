"use client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { User } from "@/lib/types";
import { authRedirect } from "../api";
import { Icon, Spinner, type IconName } from "../ui/Icon";
import { UserMenu } from "../UserMenu";
import { useTheme } from "../useTheme";

/** 后台 pages (design v29 Admin.dc.html TABS): left nav grouped 成员 / 平台, with each page's title and description. */
export const ADMIN_PAGES: { href: string; group: "成员" | "平台"; label: string; icon: IconName; desc: string }[] = [
  { href: "/admin/users", group: "成员", label: "用户管理", icon: "users", desc: "邀请、禁用、删除成员，分配角色和每月生成额度。" },
  { href: "/admin/usage", group: "成员", label: "用量统计", icon: "chart", desc: "本月全体用户的生成用量与额度消耗。只计成功的任务；额度每月 1 日（北京时间）重置。" },
  { href: "/admin/log", group: "成员", label: "操作日志", icon: "list", desc: "登录、用户变更和设置修改的记录。" },
  {
    href: "/admin/configs", group: "平台", label: "配置管理", icon: "slider",
    desc: "每份配置是工作流、功能开关、模型、ComfyUI 和默认值的一整套组合。新用户会复制默认模板作为自己的配置，之后由管理员单独调整。",
  },
  { href: "/admin/comfy", group: "平台", label: "ComfyUI 服务", icon: "server", desc: "各台 ComfyUI 的内存、显存和队列，每 5 秒刷新；可手动释放内存，平台也会按下方规则自动释放。" },
];

type Admin = { me: User; toast: (msg: string) => void; pendingQuota: number; refreshPending: () => void };
const AdminCtx = createContext<Admin | null>(null);
export function useAdmin(): Admin {
  const c = useContext(AdminCtx);
  if (!c) throw new Error("useAdmin outside AdminFrame");
  return c;
}

/** The 后台 shell: header, admin check (仅管理员可访问后台), side nav and the page heading. */
export function AdminFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [theme, toggleTheme] = useTheme();
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [usage, setUsage] = useState<{ videoSec: number; images: number } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((msg: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToastMsg(msg);
    timer.current = setTimeout(() => setToastMsg(null), 2200);
  }, []);
  useEffect(() => {
    void fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).then(({ user, usage }: { user: User | null; usage: { videoSec: number; images: number } | null }) => {
      if (!user) return void authRedirect(401, null);
      if (user.mustChangePassword) return void authRedirect(403, { code: "must_change_password" });
      setMe(user);
      setUsage(usage);
    });
  }, []);
  // 额度申请 waiting for an admin: a count on 用户管理 (员工移动端 2026-10-26).
  const [pendingQuota, setPendingQuota] = useState(0);
  const refreshPending = useCallback(() => {
    void fetch("/api/admin/quota-requests", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((d: { requests: { status: string }[] } | null) => { if (d) setPendingQuota(d.requests.filter((r) => r.status === "pending").length); })
      .catch(() => undefined);
  }, []);
  useEffect(() => { if (me?.role === "admin") refreshPending(); }, [me, refreshPending]);
  const page = ADMIN_PAGES.find((p) => path.startsWith(p.href)) ?? ADMIN_PAGES[0];
  const groups = (["成员", "平台"] as const).map((g) => ({ g, items: ADMIN_PAGES.filter((p) => p.group === g) })).filter((x) => x.items.length);
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", minHeight: 640, background: "var(--color-bg)", color: "var(--color-text)", fontFamily: "var(--font-body)", overflow: "hidden" }}>
      <header className="nav" style={{ position: "relative", zIndex: 30, gap: "var(--space-4)", borderBottom: "1px solid var(--color-divider)", padding: "0 var(--space-6)", height: 56, flex: "none" }}>
        <a href="/" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: "inherit" }}>
          <div className="blueprint" style={{ width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-bg)", background: "var(--color-accent)", border: 0, borderRadius: 6 }}><Icon name="film" /></div>
          <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 19 }}>H3 视频工坊</span>
        </a>
        <span className="tag tag-neutral" style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12 }}><Icon name="shield" size={13} />后台管理</span>
        <span style={{ flex: 1 }} />
        <a className="btn btn-ghost" href="/" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, textDecoration: "none", padding: "6px 10px" }}><Icon name="back" size={15} />返回工作台</a>
        <button className="btn btn-secondary btn-icon" onClick={toggleTheme} title={theme === "dark" ? "切换到白天模式" : "切换到夜间模式"} style={{ width: 30, height: 30 }}><Icon name={theme === "dark" ? "sun" : "moon"} size={15} /></button>
        {me && <UserMenu me={me} usage={usage} />}
      </header>

      {me === undefined && <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><Spinner size={20} /></div>}

      {me && me.role !== "admin" && (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 40 }}>
          <div style={{ width: "min(420px,100%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", padding: "36px 28px", borderRadius: 10, background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}>
            <span style={{ width: 52, height: 52, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-neutral-200)", color: "var(--color-neutral-700)" }}><Icon name="lock" size={24} /></span>
            <h3 style={{ margin: 0, fontFamily: "var(--font-heading)" }}>仅管理员可访问后台</h3>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>当前身份「{me.name} · 普通用户」只有工作台的使用权限。需要调整用户或平台设置时，请联系管理员。</p>
            <a className="btn btn-primary" href="/" style={{ textDecoration: "none", marginTop: 6 }}>返回工作台</a>
          </div>
        </div>
      )}

      {me?.role === "admin" && (
        <AdminCtx.Provider value={{ me, toast, pendingQuota, refreshPending }}>
          <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
            <aside style={{ flex: "0 0 212px", borderRight: "1px solid var(--color-divider)", padding: "18px 12px", display: "flex", flexDirection: "column", gap: 18, overflow: "auto" }}>
              {groups.map(({ g, items }) => (
                <div key={g} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)", padding: "0 10px 6px" }}>{g}</span>
                  {items.map((p) => {
                    const on = p === page;
                    return (
                      <a key={p.href} href={p.href} className="hov-tint" style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", borderRadius: 6, background: on ? "var(--color-accent-100)" : "transparent", color: on ? "var(--color-accent-800)" : "var(--color-neutral-700)", fontSize: 13, fontWeight: on ? 700 : 500, textDecoration: "none" }}>
                        <Icon name={p.icon} />{p.label}
                        {p.href === "/admin/users" && pendingQuota > 0 && (
                          <span title="待处理的额度申请" style={{ marginLeft: "auto", minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: "var(--color-accent)", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{pendingQuota}</span>
                        )}
                      </a>
                    );
                  })}
                </div>
              ))}
            </aside>
            <main style={{ flex: 1, minWidth: 0, overflow: "auto", display: "flex", flexDirection: "column" }}>
              <div style={{ flex: 1, width: "100%", maxWidth: 1120, margin: "0 auto", padding: "24px 28px 32px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 20 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <h6 style={{ margin: 0, color: "var(--color-accent-700)" }}>{page.group}</h6>
                  <h2 style={{ margin: 0, fontFamily: "var(--font-heading)" }}>{page.label}</h2>
                  <p style={{ margin: 0, fontSize: 13, color: "var(--color-neutral-700)" }}>{page.desc}</p>
                </div>
                {children}
              </div>
            </main>
          </div>
        </AdminCtx.Provider>
      )}

      {toastMsg && <div style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 60, padding: "10px 18px", borderRadius: 5, background: "var(--color-neutral-900)", color: "var(--color-bg)", fontSize: 13, boxShadow: "var(--shadow-md)", maxWidth: "80vw" }}>{toastMsg}</div>}
    </div>
  );
}
