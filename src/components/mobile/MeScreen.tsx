"use client";
import { switchUi } from "@/lib/ui-mode";
import { PaletteChoices } from "../PaletteChoices";
import { MIcon } from "./MIcon";
import { useM } from "./shell";
import { DANGER, PageTitle, Switch } from "./ui";

const card: React.CSSProperties = { display: "flex", flexDirection: "column", borderRadius: 14, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)", overflow: "hidden" };
const rowBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "0 14px", border: 0, borderTop: "1px solid var(--color-divider)", background: "none", font: "inherit", fontSize: 15, color: "inherit", textAlign: "left", cursor: "pointer" };
const WEEK = 7 * 86_400_000;

/** 我的 (design isMe): account, this month's quota (used / held by generating / left), 申请额度 and its answer, settings. */
export function MeScreen() {
  const m = useM();
  const { state, quota: q } = m;
  const me = state.me!;
  const req = state.quotaRequest;
  const pct = (n: number, of: number) => `${of ? Math.min(100, (n / of) * 100) : 100}%`;
  const imgLeft = Math.max(0, me.quotaImages - state.usage.images);
  const answered = req && req.status !== "pending" && Date.now() - (req.decidedAt ?? 0) < WEEK
    ? req.status === "approved" ? `管理员已批准 · 视频额度调整为 ${req.granted} 秒` : "上次的额度申请未通过"
    : null;
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.replace("/login");
  };
  return (
    <>
      <PageTitle title="我的" />
      <div className="m-scroll" style={{ padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ ...card, flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
          <span style={{ flex: "none", width: 52, height: 52, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 20, fontWeight: 800 }}>{me.name.slice(0, 1) || "?"}</span>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 800, fontSize: 18 }}>{me.name}</span>
              <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 5, background: "var(--color-neutral-200)", color: "var(--color-neutral-800)" }}>{me.role === "admin" ? "管理员" : "普通用户"}</span>
            </div>
            <span style={{ fontSize: 13, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{me.email}</span>
          </div>
        </div>
        <div style={{ ...card, gap: 14, padding: 14 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" }}>本月额度 · {new Date().getMonth() + 1} 月</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ flex: 1, fontSize: 15 }}>视频</span><span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 22 }}>{q.used}</span><span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>/ {q.quota} 秒</span></div>
            <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--color-neutral-200)" }}>
              <span style={{ width: pct(q.used, q.quota), background: "var(--color-accent)" }} />
              <span style={{ width: pct(q.reserved, q.quota), background: "repeating-linear-gradient(135deg,var(--color-accent-400) 0 4px,var(--color-accent-200) 4px 8px)" }} />
            </div>
            <span style={{ fontSize: 12, color: q.remaining < 30 ? DANGER : "var(--color-neutral-600)" }}>剩余 {q.remaining} 秒{q.reserved ? `（另有 ${q.reserved} 秒被生成中的片段占用）` : ""}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ flex: 1, fontSize: 15 }}>图片</span><span style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: 22 }}>{state.usage.images}</span><span style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>/ {me.quotaImages} 张</span></div>
            <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--color-neutral-200)" }}><span style={{ width: pct(state.usage.images, me.quotaImages), background: "var(--color-accent)" }} /></div>
            <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>剩余 {imgLeft} 张</span>
          </div>
          {answered && <span style={{ fontSize: 12, fontWeight: 700, color: req!.status === "approved" ? "var(--color-accent-800)" : "var(--color-neutral-700)" }}>{answered}</span>}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1, fontSize: 12, lineHeight: 1.5, color: "var(--color-neutral-600)" }}>额度每月 1 日重置。</span>
            {req?.status === "pending"
              ? <span style={{ fontSize: 12, fontWeight: 700, padding: "6px 10px", borderRadius: 7, background: "var(--color-accent-100)", color: "var(--color-accent-800)" }}>已申请 · 等待管理员处理</span>
              : <button className="btn btn-secondary" onClick={() => m.openSheet({ k: "quota" })} style={{ minHeight: 40, fontSize: 13, padding: "0 14px" }}>申请增加额度</button>}
          </div>
        </div>
        <div style={card}>
          <button onClick={() => m.openSheet({ k: "defaults" })} style={{ ...rowBtn, borderTop: 0, minHeight: 60 }}>
            <span style={{ color: "var(--color-neutral-700)" }}><MIcon name="sliders" size={20} /></span>
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}><span>默认设置</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>画幅、清晰度、片段模式与时长、改写模型</span></span>
            <MIcon name="fwd" size={18} />
          </button>
          {me.role === "admin" && (
            <button onClick={() => m.openSheet({ k: "admin" })} style={{ ...rowBtn, minHeight: 60 }}>
              <span style={{ color: "var(--color-neutral-700)" }}><MIcon name="shield" size={20} /></span>
              <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}><span>管理员配置</span><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>模板与每位成员的工作流、功能开关、模型 Key</span></span>
              <MIcon name="fwd" size={18} />
            </button>
          )}
        </div>
        <div style={card}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "0 12px 0 14px" }}>
            <span style={{ color: "var(--color-neutral-700)" }}><MIcon name="moon" size={20} /></span><span style={{ flex: 1, fontSize: 15 }}>深色模式</span>
            <Switch on={m.dark} onClick={() => m.setDark(!m.dark)} label="深色模式" />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px 14px", borderTop: "1px solid var(--color-divider)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}><span style={{ color: "var(--color-neutral-700)" }}><MIcon name="sparkle" size={20} /></span><span style={{ fontSize: 15 }}>主题配色</span></div>
            <PaletteChoices large />
          </div>
          <button onClick={() => switchUi("desktop")} style={rowBtn}><span style={{ color: "var(--color-neutral-700)" }}><MIcon name="film" size={20} /></span><span style={{ flex: 1 }}>电脑版</span><MIcon name="fwd" size={18} /></button>
          <button onClick={() => { window.location.href = "/password"; }} style={rowBtn}><span style={{ color: "var(--color-neutral-700)" }}><MIcon name="user" size={20} /></span><span style={{ flex: 1 }}>修改密码</span><MIcon name="fwd" size={18} /></button>
          <button onClick={() => void logout()} style={{ ...rowBtn, color: DANGER }}><MIcon name="logout" size={20} />退出登录</button>
        </div>
      </div>
    </>
  );
}
