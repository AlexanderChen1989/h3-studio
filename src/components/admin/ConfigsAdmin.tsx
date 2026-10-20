"use client";
import { useCallback, useEffect, useState } from "react";
import { configDiff, CONFIG_SECTIONS, sameValue, type ConfigSection } from "@/lib/config-diff";
import { featureOn } from "@/lib/recipes";
import type { Platform, User, UserConfig } from "@/lib/types";
import { api } from "../api";
import { Icon, Spinner } from "../ui/Icon";
import { useAdmin } from "./AdminFrame";
import { DefaultsPanel, FeaturesPanel, ModelsPanel, WorkflowsPanel } from "./ConfigPanels";

type Data = { template: UserConfig; factory: UserConfig; users: { user: User; config: UserConfig }[]; platform: Platform };
/** What the left list selects: the template, a user's config, or the platform-wide ComfyUI address. */
type Sel = "template" | "platform" | string;
const ROLE_LABEL = { admin: "管理员", user: "普通用户" } as const;
const PANELS = { workflows: WorkflowsPanel, features: FeaturesPanel, models: ModelsPanel, defaults: DefaultsPanel };
const featCount = (c: UserConfig) => `${(Object.keys(c.features) as (keyof UserConfig["features"])[]).filter((k) => featureOn(c, k)).length} 个功能开启`;

/** 配置管理 (design v29): the template and each user's config, four sub-pages, a sticky 保存并生效 bar. */
export function ConfigsAdmin() {
  const { toast } = useAdmin();
  const [data, setData] = useState<Data | null>(null);
  const [sel, setSel] = useState<Sel>("template");
  const [sub, setSub] = useState<ConfigSection["k"]>("workflows");
  const [draft, setDraft] = useState<UserConfig | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setData(await api.get<Data>("/api/admin/configs")), []);
  useEffect(() => {
    const owner = new URLSearchParams(window.location.search).get("owner");
    if (owner) setSel(owner);
    load().catch((e: Error) => toast(e.message));
  }, [load, toast]);
  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={20} /></div>;

  const row = data.users.find((u) => u.user.id === sel);
  const isTpl = sel === "template", isPlatform = sel === "platform";
  const saved = isTpl ? data.template : row?.config ?? null;
  const c = draft ?? saved;
  const dirty = isPlatform ? url !== null && url !== data.platform.comfyUrl : !!draft && !!saved && !sameValue(draft, saved);
  const diff = c && !isTpl ? configDiff(c, data.template) : [];
  const select = (s: Sel) => {
    if (s === sel) return;
    if (dirty && !window.confirm("有未保存的更改，切换后会丢失。继续吗？")) return;
    setDraft(null);
    setUrl(null);
    setSel(s);
    window.history.replaceState(null, "", s === "template" ? "/admin/configs" : `/admin/configs?owner=${s}`);
  };
  const set = (patch: Partial<UserConfig>) => setDraft({ ...(c as UserConfig), ...patch });
  const save = async () => {
    setBusy(true);
    try {
      if (isPlatform) {
        const { platform } = await api.put<{ platform: Platform }>("/api/admin/platform", { comfyUrl: url });
        setData({ ...data, platform });
        setUrl(null);
        toast("ComfyUI 地址已保存");
      } else {
        const { config } = await api.put<{ config: UserConfig }>(`/api/admin/configs/${sel}`, c);
        setData(isTpl ? { ...data, template: config } : { ...data, users: data.users.map((u) => (u.user.id === sel ? { ...u, config } : u)) });
        setDraft(null);
        toast(isTpl ? "模板已保存" : `已保存 ${row?.user.name ?? ""} 的配置`);
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const testComfy = async () => {
    const target = url ?? data.platform.comfyUrl;
    try {
      const r = await api.post<{ ok: boolean; latencyMs?: number; error?: string }>("/api/admin/platform/test-comfy", { url: target });
      toast(r.ok ? `连接成功 · ${target} · 延迟 ${r.latencyMs}ms` : `连接失败：${r.error}`);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const entry = (on: boolean): React.CSSProperties => ({ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 7, border: 0, background: on ? "var(--color-accent-100)" : "transparent", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" });
  const section = CONFIG_SECTIONS.find((s) => s.k === sub)!;
  const Panel = PANELS[sub];
  const saveLabel = !dirty ? "已保存"
    : isPlatform ? "ComfyUI 地址有未保存的更改 · 保存后所有新任务提交到新地址"
    : isTpl ? "模板有未保存的更改 · 保存后用于之后新建的用户"
    : `有未保存的更改 · 保存后 ${row?.user.name ?? ""} 下次刷新工作台即生效`;
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,230px) minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: 8, borderRadius: 8, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
          <button onClick={() => select("template")} style={{ ...entry(isTpl), padding: 10, border: `1px solid ${isTpl ? "var(--color-accent)" : "var(--color-divider)"}` }}>
            <span style={{ width: 28, height: 28, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent)", color: "var(--color-bg)", flex: "none" }}><Icon name="copy" size={14} /></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}><span style={{ fontSize: 13, fontWeight: 700 }}>默认配置模板</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{featCount(data.template)} · 新用户从这里复制</span></span>
          </button>
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", padding: "12px 8px 4px" }}>用户配置</span>
          {data.users.map(({ user, config }) => {
            const n = configDiff(config, data.template).length;
            return (
              <button key={user.id} onClick={() => select(user.id)} className="hov-tint" style={{ ...entry(sel === user.id), opacity: user.status === "disabled" ? 0.55 : 1 }}>
                <span style={{ width: 26, height: 26, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-800)", fontSize: 11, fontWeight: 700, flex: "none" }}>{user.name.slice(0, 1)}</span>
                <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }}>{user.name}<span className={user.role === "admin" ? "tag tag-accent" : "tag tag-neutral"} style={{ fontSize: 9, padding: "0 5px" }}>{ROLE_LABEL[user.role]}</span></span>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{n ? `已自定义 ${n} 项` : "同模板"}</span>
                </span>
                {n > 0 && <span title="与模板不同" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--color-accent)", flex: "none" }} />}
              </button>
            );
          })}
          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", padding: "12px 8px 4px" }}>平台</span>
          <button onClick={() => select("platform")} className="hov-tint" style={entry(isPlatform)}>
            <span style={{ width: 26, height: 26, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-neutral-200)", color: "var(--color-neutral-700)", flex: "none" }}><Icon name="server" size={14} /></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}><span style={{ fontSize: 13, fontWeight: 600 }}>ComfyUI 服务</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>所有用户共用</span></span>
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          {isPlatform ? (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>平台设置 · 不跟用户走</span><h3 style={{ margin: 0, fontFamily: "var(--font-heading)" }}>ComfyUI 服务</h3></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "16px 18px", borderRadius: 8, background: "var(--color-surface)", boxShadow: "var(--shadow-sm)" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <div className="field" style={{ flex: "1 1 300px" }}><label>服务地址</label><input className="input" value={url ?? data.platform.comfyUrl} onChange={(e) => setUrl(e.target.value)} placeholder="http://100.64.0.16:8288" /></div>
                  <button className="btn btn-secondary" onClick={() => void testComfy()}>测试连接</button>
                </div>
                <div style={{ fontSize: 12, color: "var(--color-neutral-600)", lineHeight: 1.6 }}>所有用户的图片、视频、TTS、超分任务都提交到这个 ComfyUI 服务，按提交顺序排队。</div>
              </div>
            </>
          ) : !c ? (
            <div style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>找不到这个用户。</div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{isTpl ? "模板 · 只影响之后新建的用户" : `${row?.user.email} · ${ROLE_LABEL[row!.user.role]}`}</span>
                  <h3 style={{ margin: 0, fontFamily: "var(--font-heading)" }}>{isTpl ? "默认配置模板" : `${row?.user.name} 的配置`}</h3>
                </div>
                {!isTpl && <button className="btn btn-secondary" onClick={() => { setDraft(structuredClone(data.template)); toast("已载入模板内容，保存后生效"); }} style={{ fontSize: 12, padding: "5px 10px", gap: 6 }}><Icon name="copy" size={14} />重置为模板</button>}
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.6, padding: "9px 12px", borderRadius: 7, background: "var(--color-neutral-100)", color: "var(--color-neutral-800)" }}>
                {isTpl ? "修改模板不会改动已有用户的配置。需要让某个用户跟模板一致时，打开 TA 的配置点「重置为模板」。" : diff.length ? `与模板不同：${diff.map((s) => s.l).join("、")}` : "与默认模板完全一致"}
              </div>
              <div style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--color-divider)", overflowX: "auto" }}>
                {CONFIG_SECTIONS.map((s) => {
                  const on = s.k === sub;
                  return (
                    <button key={s.k} onClick={() => setSub(s.k)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 12px", border: 0, borderBottom: `2px solid ${on ? "var(--color-accent)" : "transparent"}`, marginBottom: -1, background: "none", color: on ? "var(--color-accent-800)" : "var(--color-neutral-700)", font: "inherit", fontSize: 13, fontWeight: on ? 700 : 500, cursor: "pointer", whiteSpace: "nowrap" }}>
                      {s.l}{diff.some((d) => d.k === s.k) && <span title="与模板不同" style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-accent)" }} />}
                    </button>
                  );
                })}
              </div>
              <span style={{ fontSize: 12, color: "var(--color-neutral-600)", marginTop: -4 }}>{section.d}</span>
              <Panel key={`${sel}:${sub}`} c={c} tpl={isTpl ? null : data.template} set={set} toast={toast} />
            </>
          )}
        </div>
      </div>

      <div style={{ position: "sticky", bottom: 0, margin: "0 -28px -32px", borderTop: "1px solid var(--color-divider)", background: "var(--color-bg)", zIndex: 5 }}>
        <div style={{ padding: "12px 28px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, fontSize: 13, color: dirty ? "var(--color-accent-800)" : "var(--color-neutral-600)" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: dirty ? "var(--color-accent)" : "var(--color-neutral-400)" }} />{saveLabel}
          </span>
          {isTpl && <button className="btn btn-ghost" onClick={() => setDraft(structuredClone(data.factory))} style={{ color: "var(--color-neutral-700)" }}>恢复出厂默认</button>}
          <button className="btn btn-secondary" onClick={() => { setDraft(null); setUrl(null); }} disabled={!dirty || busy}>放弃更改</button>
          <button className="btn btn-primary blueprint" onClick={() => void save()} disabled={!dirty || busy}>保存并生效</button>
        </div>
      </div>
    </>
  );
}
