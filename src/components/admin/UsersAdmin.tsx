"use client";
import { useCallback, useEffect, useState } from "react";
import { ROLE_LABEL, STATUS_LABEL } from "@/lib/labels";
import type { Role, User } from "@/lib/types";
import { api } from "../api";
import { Dialog } from "../ui/Dialog";
import { copyText } from "../ui/clipboard";
import { Icon, Spinner } from "../ui/Icon";
import { QuotaBar } from "../UserMenu";
import { takeTime } from "../vm";
import { useAdmin } from "./AdminFrame";
import { QuotaRequests } from "./QuotaRequests";

type Row = { user: User; usage: { videoSec: number; images: number }; configDiff: number };
/** What a dialog shows: the 邀请 / 新建 form, a link or temporary password shown once, 重置密码, 调整额度 or 删除. */
type Dlg =
  | { k: "new" }
  | { k: "link"; user: User; url: string }
  | { k: "pwd"; user: User; pwd: string; title: string }
  | { k: "reset"; user: User }
  | { k: "quota"; row: Row }
  | { k: "delete"; user: User };
const STATUS_CLASS = { active: "tag tag-accent", invited: "tag tag-outline", disabled: "tag tag-neutral" } as const;
const PRESETS = [{ l: "标准 · 300 秒 / 200 张", v: 300, i: 200 }, { l: "进阶 · 600 秒 / 400 张", v: 600, i: 400 }, { l: "团队主力 · 900 秒 / 600 张", v: 900, i: 600 }];

/** 用户管理 (design v29): search and filters, the user table with its row actions, and the four dialogs. */
export function UsersAdmin() {
  const { me, toast } = useAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [roleF, setRoleF] = useState("all");
  const [statusF, setStatusF] = useState("all");
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const load = useCallback(async () => setRows((await api.get<{ users: Row[] }>("/api/admin/users")).users), []);
  useEffect(() => { load().catch((e: Error) => toast(e.message)); }, [load, toast]);
  const act = async <T,>(p: Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const out = await p;
      if (ok) toast(ok);
      await load();
      return out;
    } catch (e) {
      toast((e as Error).message);
      return undefined;
    }
  };
  if (!rows) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={20} /></div>;

  const needle = q.trim().toLowerCase();
  const shown = rows.filter(({ user: u }) => (!needle || u.name.toLowerCase().includes(needle) || u.email.includes(needle)) && (roleF === "all" || u.role === roleF) && (statusF === "all" || u.status === statusF));
  const patch = (u: User, body: Partial<Pick<User, "role" | "status" | "quotaVideoSec" | "quotaImages">>, ok: string) => act(api.patch(`/api/admin/users/${u.id}`, body), ok);
  const invite = (u: User) => act(api.post<{ inviteUrl: string }>(`/api/admin/users/${u.id}/invite`)).then((r) => r && setDlg({ k: "link", user: u, url: location.origin + r.inviteUrl }));
  const iconBtn: React.CSSProperties = { width: 30, height: 30 };
  return (
    <>
      <QuotaRequests onDecided={() => void load().catch(() => undefined)} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: "0 1 260px", minWidth: 180 }}>
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--color-neutral-500)" }}><Icon name="search" size={15} /></span>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索姓名或邮箱" style={{ width: "100%", paddingLeft: 32, boxSizing: "border-box" }} />
        </div>
        <select className="input" value={roleF} onChange={(e) => setRoleF(e.target.value)} style={{ width: 120 }}><option value="all">全部角色</option><option value="admin">管理员</option><option value="user">普通用户</option></select>
        <select className="input" value={statusF} onChange={(e) => setStatusF(e.target.value)} style={{ width: 130 }}><option value="all">全部状态</option><option value="active">正常</option><option value="invited">待接受邀请</option><option value="disabled">已禁用</option></select>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{shown.length} / {rows.length} 人 · 管理员 {rows.filter((r) => r.user.role === "admin").length}</span>
        <button className="btn btn-primary blueprint" onClick={() => setDlg({ k: "new" })} style={{ gap: 6 }}><Icon name="plus" size={15} />邀请 / 新建用户</button>
      </div>
      <div style={{ background: "var(--color-surface)", borderRadius: 8, boxShadow: "var(--shadow-sm)", overflow: "auto" }}>
        <table className="table" style={{ width: "100%", minWidth: 960 }}>
          <thead><tr><th>用户</th><th style={{ width: 120 }}>角色</th><th style={{ width: 110 }}>状态</th><th style={{ width: 200 }}>本月额度</th><th style={{ width: 110 }}>配置</th><th style={{ width: 110 }}>最近登录</th><th style={{ width: 150, textAlign: "right" }}>操作</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const u = r.user, self = u.id === me.id, invited = u.status === "invited";
              return (
                <tr key={u.id} style={{ opacity: u.status === "disabled" ? 0.6 : 1 }}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span style={{ width: 32, height: 32, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 13, fontWeight: 700, flex: "none" }}>{u.name.slice(0, 1)}</span>
                      <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 600 }}>{u.name}{self && <span className="tag tag-outline" style={{ fontSize: 10, padding: "0 5px" }}>你</span>}</span>
                        <span style={{ fontSize: 12, color: "var(--color-neutral-600)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.email}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select className="input" value={u.role} disabled={self} title={self ? "不能修改自己的角色" : "修改角色"} onChange={(e) => void patch(u, { role: e.target.value as Role }, `${u.name} 已设为${ROLE_LABEL[e.target.value as Role]}`)}
                      style={{ minHeight: 30, fontSize: 12, width: 104, padding: "2px 8px" }}>
                      <option value="admin">管理员</option><option value="user">普通用户</option>
                    </select>
                  </td>
                  <td><span className={STATUS_CLASS[u.status]} style={{ fontSize: 11, padding: "1px 8px" }}>{STATUS_LABEL[u.status]}</span></td>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <QuotaBar label="视频" used={r.usage.videoSec} quota={u.quotaVideoSec} unit="秒" />
                      <QuotaBar label="图片" used={r.usage.images} quota={u.quotaImages} unit="张" />
                    </div>
                  </td>
                  <td>
                    <a href={`/admin/configs?owner=${u.id}`} title="查看 / 调整该用户的配置" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 5, border: "1px solid var(--color-divider)", background: "var(--color-surface)", fontSize: 12, color: "inherit", textDecoration: "none", whiteSpace: "nowrap" }}>
                      {r.configDiff > 0 && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}{r.configDiff ? `已自定义 ${r.configDiff} 项` : "同模板"}
                    </a>
                  </td>
                  <td style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{u.lastLoginAt ? takeTime(u.lastLoginAt) : "—"}</td>
                  <td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 2 }}>
                      <button className="btn btn-ghost btn-icon" onClick={() => setDlg({ k: "quota", row: r })} title="调整额度" style={iconBtn}><Icon name="slider" /></button>
                      {invited
                        ? <button className="btn btn-ghost btn-icon" onClick={() => void invite(u)} title="重新发送邀请（生成新链接）" style={iconBtn}><Icon name="mail" /></button>
                        : <button className="btn btn-ghost btn-icon" onClick={() => setDlg({ k: "reset", user: u })} disabled={self} title={self ? "请在头像菜单里修改自己的密码" : "重置密码"} style={iconBtn}><Icon name="key" /></button>}
                      <button className="btn btn-ghost btn-icon" disabled={self || invited} title={u.status === "disabled" ? "启用用户" : "禁用用户"} style={iconBtn}
                        onClick={() => void patch(u, { status: u.status === "disabled" ? "active" : "disabled" }, u.status === "disabled" ? `已启用 ${u.name}` : `已禁用 ${u.name}，TA 将无法登录`)}>
                        <Icon name={u.status === "disabled" ? "unlock" : "lock"} />
                      </button>
                      <button className="btn btn-ghost btn-icon" onClick={() => setDlg({ k: "delete", user: u })} disabled={self} title={self ? "不能删除自己" : "删除用户"} style={iconBtn}><Icon name="trash" /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!shown.length && <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "var(--color-neutral-600)" }}>没有符合条件的用户</div>}
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: "var(--color-neutral-600)", lineHeight: 1.6 }}>
        <span><b style={{ color: "var(--color-text)" }}>管理员</b> 可进入后台：管理用户、额度与每个人的配置</span>
        <span><b style={{ color: "var(--color-text)" }}>普通用户</b> 仅使用工作台：生成、资源包、导出；受额度限制</span>
      </div>

      {dlg?.k === "new" && <NewUserDialog onClose={() => setDlg(null)} onDone={(d) => { setDlg(d); void load(); }} />}
      {dlg?.k === "link" && (
        <ShownOnce title={`邀请链接 · ${dlg.user.name}`} onClose={() => setDlg(null)} value={dlg.url} mono={false} toast={toast}
          note={<>请把链接发给 <b style={{ color: "var(--color-text)" }}>{dlg.user.name}</b>（{dlg.user.email}），对方打开后设置密码即可使用。链接 7 天内有效、只能用一次，关闭窗口后不会再显示（可以重新发送邀请生成新链接）。</>} />
      )}
      {dlg?.k === "pwd" && (
        <ShownOnce title={dlg.title} onClose={() => setDlg(null)} value={dlg.pwd} mono toast={toast}
          note={<>请通过安全渠道把临时密码发给 <b style={{ color: "var(--color-text)" }}>{dlg.user.name}</b>。首次登录时需要修改密码，关闭窗口后不会再显示。</>} />
      )}
      {dlg?.k === "reset" && (
        <Dialog width={440} onClose={() => setDlg(null)} corners={false} style={{ display: "flex", flexDirection: "column", gap: 14, background: "var(--color-surface)" }}>
          <DlgTitle title="重置密码" onClose={() => setDlg(null)} />
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>将为 <b style={{ color: "var(--color-text)" }}>{dlg.user.name}</b>（{dlg.user.email}）生成一个临时密码，原密码立即失效，已登录的会话会被退出。</p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button className="btn btn-secondary" onClick={() => setDlg(null)}>取消</button>
            <button className="btn btn-primary" onClick={() => void act(api.post<{ tempPassword: string }>(`/api/admin/users/${dlg.user.id}/password`)).then((r) => r && setDlg({ k: "pwd", user: dlg.user, pwd: r.tempPassword, title: "重置密码" }))}>生成临时密码</button>
          </div>
        </Dialog>
      )}
      {dlg?.k === "quota" && <QuotaDialog row={dlg.row} onClose={() => setDlg(null)} save={(v, i) => patch(dlg.row.user, { quotaVideoSec: v, quotaImages: i }, `已更新 ${dlg.row.user.name} 的额度`).then(() => setDlg(null))} />}
      {dlg?.k === "delete" && (
        <Dialog width={420} onClose={() => setDlg(null)} corners={false} style={{ display: "flex", flexDirection: "column", gap: 14, background: "var(--color-surface)" }}>
          <span className="dialog-title">删除用户 {dlg.user.name}？</span>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>删除后该账号无法再登录。TA 创建的视频、资源包和音色会保留，并转给你管理。此操作无法撤销。</p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button className="btn btn-secondary" onClick={() => setDlg(null)}>取消</button>
            <button className="btn btn-primary" onClick={() => void act(api.del(`/api/admin/users/${dlg.user.id}`), `已删除 ${dlg.user.name}`).then(() => setDlg(null))}>删除</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function DlgTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return <div style={{ display: "flex", alignItems: "center" }}><span className="dialog-title" style={{ flex: 1 }}>{title}</span><button className="btn btn-ghost btn-icon" onClick={onClose}><Icon name="x" /></button></div>;
}

/** A link or temporary password that is shown this once, with 复制. */
function ShownOnce({ title, note, value, mono, onClose, toast }: { title: string; note: React.ReactNode; value: string; mono: boolean; onClose: () => void; toast: (m: string) => void }) {
  return (
    <Dialog width={480} onClose={onClose} corners={false} style={{ display: "flex", flexDirection: "column", gap: 14, background: "var(--color-surface)" }}>
      <DlgTitle title={title} onClose={onClose} />
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>{note}</p>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderRadius: 8, background: "var(--color-neutral-100)" }}>
        <span style={{ flex: 1, minWidth: 0, wordBreak: "break-all", fontFamily: mono ? "var(--font-mono,monospace)" : undefined, fontSize: mono ? 18 : 12, fontWeight: mono ? 700 : 500, letterSpacing: mono ? ".06em" : undefined }}>{value}</span>
        <button className="btn btn-secondary" onClick={() => void copyText(value).then((ok) => toast(ok ? "已复制" : "复制失败，请手动选择复制"))} style={{ gap: 6, fontSize: 12, padding: "5px 10px", flex: "none" }}><Icon name="copy" size={14} />复制</button>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><button className="btn btn-primary" onClick={onClose}>完成</button></div>
    </Dialog>
  );
}

/** 邀请 / 新建用户: who, role, quotas, and 邀请链接 or 直接创建 (temporary password). */
function NewUserDialog({ onClose, onDone }: { onClose: () => void; onDone: (next: Dlg) => void }) {
  const [f, setF] = useState({ name: "", email: "", role: "user" as Role, quotaVideoSec: 300, quotaImages: 200, method: "link" as "link" | "pwd" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<typeof f>) => { setF({ ...f, ...x }); setErr(""); };
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ user: User; inviteUrl?: string; tempPassword?: string }>("/api/admin/users", f);
      onDone(r.inviteUrl ? { k: "link", user: r.user, url: location.origin + r.inviteUrl } : { k: "pwd", user: r.user, pwd: r.tempPassword!, title: `账号已创建 · ${r.user.name}` });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const methods = [
    { k: "link" as const, label: "邀请链接", desc: "生成一次性链接，由你复制发给对方，对方设置密码后启用" },
    { k: "pwd" as const, label: "直接创建账号", desc: "立即生成临时密码，首次登录时需要修改" },
  ];
  return (
    <Dialog width={520} onClose={onClose} corners={false} style={{ display: "flex", flexDirection: "column", gap: 14, background: "var(--color-surface)" }}>
      <DlgTitle title="邀请 / 新建用户" onClose={onClose} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
        <div className="field"><label>姓名</label><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="如 周宁" /></div>
        <div className="field"><label>邮箱（登录账号）</label><input className="input" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@example.com" /></div>
      </div>
      <div className="field"><label>角色</label>
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          {(["user", "admin"] as const).map((r) => <label key={r} className="seg-opt"><input type="radio" checked={f.role === r} onChange={() => set({ role: r })} />{ROLE_LABEL[r]}</label>)}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
        <div className="field"><label>视频额度（秒 / 月）</label><input className="input" type="number" min={0} step={30} value={f.quotaVideoSec} onChange={(e) => set({ quotaVideoSec: Math.max(0, parseInt(e.target.value) || 0) })} /></div>
        <div className="field"><label>图片额度（张 / 月）</label><input className="input" type="number" min={0} step={10} value={f.quotaImages} onChange={(e) => set({ quotaImages: Math.max(0, parseInt(e.target.value) || 0) })} /></div>
      </div>
      <div className="field"><label>开通方式</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 }}>
          {methods.map((m) => {
            const on = f.method === m.k;
            return (
              <button key={m.k} onClick={() => set({ method: m.k })} style={{ display: "flex", flexDirection: "column", gap: 2, padding: "10px 12px", borderRadius: 8, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{m.label}</span><span style={{ fontSize: 11, color: "var(--color-neutral-700)", lineHeight: 1.45 }}>{m.desc}</span>
              </button>
            );
          })}
        </div>
      </div>
      {err && <span style={{ fontSize: 12, color: "var(--color-danger,#b4443c)" }}>{err}</span>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button className="btn btn-secondary" onClick={onClose}>取消</button>
        <button className="btn btn-primary" onClick={() => void submit()} disabled={busy}>{f.method === "link" ? "生成邀请链接" : "创建并生成密码"}</button>
      </div>
    </Dialog>
  );
}

/** 调整额度 with the design's three presets; applies at once. */
function QuotaDialog({ row, onClose, save }: { row: Row; onClose: () => void; save: (video: number, images: number) => void }) {
  const [v, setV] = useState(row.user.quotaVideoSec);
  const [i, setI] = useState(row.user.quotaImages);
  return (
    <Dialog width={460} onClose={onClose} corners={false} style={{ display: "flex", flexDirection: "column", gap: 14, background: "var(--color-surface)" }}>
      <DlgTitle title={`调整额度 · ${row.user.name}`} onClose={onClose} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {PRESETS.map((p) => <button key={p.l} className="btn btn-secondary" onClick={() => { setV(p.v); setI(p.i); }} style={{ fontSize: 12, padding: "4px 10px", minHeight: 28 }}>{p.l}</button>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
        <div className="field"><label>视频（秒 / 月）· 已用 {row.usage.videoSec}</label><input className="input" type="number" min={0} step={30} value={v} onChange={(e) => setV(Math.max(0, parseInt(e.target.value) || 0))} /></div>
        <div className="field"><label>图片（张 / 月）· 已用 {row.usage.images}</label><input className="input" type="number" min={0} step={10} value={i} onChange={(e) => setI(Math.max(0, parseInt(e.target.value) || 0))} /></div>
      </div>
      <span style={{ fontSize: 12, color: "var(--color-neutral-600)", lineHeight: 1.5 }}>额度每月 1 日重置，修改立即生效。用尽后不能再提交新的生成任务，已在队列中的任务照常完成。</span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button className="btn btn-secondary" onClick={onClose}>取消</button>
        <button className="btn btn-primary" onClick={() => save(v, i)}>保存</button>
      </div>
    </Dialog>
  );
}
