"use client";
import { useEffect, useRef, useState } from "react";
import { CAPS, FEATS, recipeFor, RECIPES, type CapKey, type FeatKey } from "@/lib/recipes";
import type { LlmModel, User, UserConfig } from "@/lib/types";
import { api } from "../../api";
import { MIcon, Spin } from "../MIcon";
import { Rows, SelectRow, SwitchRow, TextRow } from "../rows";
import { useM } from "../shell";
import { chipStyle, DANGER, MSeg, SheetHead } from "../ui";

type Data = { template: UserConfig; users: { user: User; config: UserConfig }[] };
type Tab = "svc" | "wf" | "feat" | "model";
const PROVIDERS = ["OpenAI 兼容", "阿里云百炼", "DeepSeek", "MiniMax", "Moonshot", "本地 Ollama"];
const EMPTY = { name: "", provider: "OpenAI 兼容", endpoint: "", key: "" };
const recipeLabel = (cap: CapKey, id: string) => RECIPES[cap].find((r) => r.id === id)?.label ?? id;

/**
 * 管理员配置 (design 28, ad; spec round 3): pick 模板 or a person, then 服务 (ComfyUI 地址, 测试连接), 工作流 (the recipe
 * per capability), 功能 (switches) and 模型 (LLM keys, default, add / delete). Every change is saved at once — text
 * fields when they lose focus; a person's values that differ from the template are marked.
 */
export function AdminSheet() {
  const m = useM();
  const [data, setData] = useState<Data | null>(null);
  const [owner, setOwner] = useState<string>("template");
  const [tab, setTab] = useState<Tab>("svc");
  const [nm, setNm] = useState(EMPTY);
  const [testing, setTesting] = useState(false);
  const urlDraft = useRef<string | null>(null);
  const load = () => api.get<Data>("/api/admin/configs").then(setData, (e: Error) => m.toast(e.message));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const head = <SheetHead title="管理员配置" sub="模板用于新成员；每位成员的配置只对本人生效" onClose={m.closeSheet} done />;
  if (!data) return <>{head}<div style={{ padding: 24, display: "flex", justifyContent: "center", color: "var(--color-neutral-600)" }}><Spin size={20} /></div></>;
  const row = data.users.find((u) => u.user.id === owner);
  const c = row ? row.config : data.template;
  const tpl = row ? data.template : null;
  const set = async (patch: Partial<UserConfig>) => {
    const next = { ...c, ...patch };
    setData((d) => d && (owner === "template" ? { ...d, template: next } : { ...d, users: d.users.map((u) => (u.user.id === owner ? { ...u, config: next } : u)) }));
    try {
      const { config } = await api.put<{ config: UserConfig }>(`/api/admin/configs/${owner}`, next);
      setData((d) => d && (owner === "template" ? { ...d, template: config } : { ...d, users: d.users.map((u) => (u.user.id === owner ? { ...u, config } : u)) }));
      if (owner === m.state.me?.id) await m.refresh();
    } catch (e) {
      m.toast((e as Error).message);
      void load();
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const url = (urlDraft.current ?? c.comfyUrl).trim();
      const r = await api.post<{ ok: true; latencyMs: number } | { ok: false; error: string }>("/api/admin/test-comfy", { url });
      m.toast(r.ok ? `连接成功 · ${url.replace(/^https?:\/\//, "")} · 延迟 ${r.latencyMs}ms` : `连接失败：${r.error}`);
    } catch (e) {
      m.toast((e as Error).message);
    }
    setTesting(false);
  };
  const addModel = () => {
    const name = nm.name.trim();
    if (c.models.some((x) => x.name === name)) return m.toast("模型名称已存在");
    const x: LlmModel = { id: `m_${Date.now().toString(36)}`, ...nm, name, endpoint: nm.endpoint.trim(), key: nm.key.trim() };
    void set({ models: [...c.models, x], rwModel: c.rwModel || name });
    setNm(EMPTY);
    m.toast(`已添加模型「${name}」`);
  };
  const removeModel = (x: LlmModel) => m.armOr(`rmm:${x.id}`, () => {
    if (c.models.length <= 1) return m.toast("至少保留一个模型");
    const rest = c.models.filter((y) => y.id !== x.id);
    void set({ models: rest, rwModel: x.name === c.rwModel ? rest[0].name : c.rwModel });
    m.toast(`已删除模型「${x.name}」`);
  });
  const differs = (v: unknown, t: unknown) => !!tpl && JSON.stringify(v) !== JSON.stringify(t);
  return (
    <>
      {head}
      <div className="m-hscroll" style={{ flex: "none", margin: 0, paddingBottom: 8 }}>
        <button className="m-chip" aria-pressed={owner === "template"} onClick={() => { urlDraft.current = null; setOwner("template"); }}>模板</button>
        {data.users.map(({ user }) => <button key={user.id} className="m-chip" aria-pressed={owner === user.id} onClick={() => { urlDraft.current = null; setOwner(user.id); }}>{user.name}</button>)}
      </div>
      <div style={{ flex: "none", padding: "0 16px 10px" }}>
        <MSeg value={tab} onChange={setTab} options={[{ value: "svc", label: "服务" }, { value: "wf", label: "工作流" }, { value: "feat", label: "功能" }, { value: "model", label: "模型" }]} />
      </div>
      <div key={owner} className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
        {tab === "svc" && (
          <>
            <Rows><TextRow label="ComfyUI 地址" sub={differs(c.comfyUrl, tpl?.comfyUrl) ? `模板：${tpl!.comfyUrl}` : undefined} value={c.comfyUrl} inputMode="url" onDraft={(v) => { urlDraft.current = v; }} onSave={(comfyUrl) => void set({ comfyUrl: comfyUrl.trim() })} /></Rows>
            <button className="btn btn-secondary" onClick={() => void test()} disabled={testing} style={{ minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}>{testing && <Spin size={16} />}测试连接</button>
          </>
        )}
        {tab === "wf" && CAPS.map((cap) => {
          const r = recipeFor(c, cap.k);
          return (
            <div key={cap.k} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={chipStyle("var(--color-accent-100)", "var(--color-accent-800)")}>{cap.g}</span><span style={{ fontSize: 14, fontWeight: 800 }}>{cap.l}</span></div>
              <Rows>
                <SelectRow label="方案" disabled={RECIPES[cap.k].length < 2}
                  sub={[differs(c.workflows[cap.k], tpl?.workflows[cap.k]) ? `模板：${recipeLabel(cap.k, tpl!.workflows[cap.k])}` : "", r.minMp ? `768p 模型：分辨率需不低于 ${r.minMp}MP` : ""].filter(Boolean).join(" · ") || undefined}
                  value={c.workflows[cap.k]} options={RECIPES[cap.k].map((x) => ({ v: x.id, l: x.label }))} onChange={(id) => void set({ workflows: { ...c.workflows, [cap.k]: id } })} />
              </Rows>
            </div>
          );
        })}
        {tab === "feat" && (
          <Rows>
            {FEATS.map((f) => (
              <SwitchRow key={f.k} label={f.l} sub={`${f.d}${differs(c.features[f.k as FeatKey], tpl?.features[f.k as FeatKey]) ? " · 与模板不同" : ""}`} on={c.features[f.k as FeatKey]} onChange={(on) => void set({ features: { ...c.features, [f.k]: on } })} />
            ))}
          </Rows>
        )}
        {tab === "model" && (
          <>
            {c.models.map((x) => {
              const isDef = x.name === c.rwModel;
              const armed = m.arm === `rmm:${x.id}`;
              return (
                <div key={x.id} className="m-rows">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 10px 8px 14px" }}>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontSize: 15, fontWeight: 800 }}>{x.name}</span>{isDef && <span style={chipStyle("var(--color-accent)", "var(--color-surface)")}>默认</span>}</div>
                      <span style={{ fontSize: 12, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.provider} · {x.endpoint.replace(/^https?:\/\//, "") || "未填写接口"}</span>
                    </div>
                    {!isDef && <button className="m-link" onClick={() => (x.key ? void set({ rwModel: x.name }).then(() => m.toast(`默认改写模型 → ${x.name}`)) : m.toast("先填写 API Key"))} style={{ flex: "none", height: 36, padding: "0 6px", fontSize: 13, fontWeight: 800 }}>设为默认</button>}
                    <button onClick={() => removeModel(x)} style={{ flex: "none", height: 36, padding: "0 6px", border: 0, background: "none", font: "inherit", fontSize: 13, fontWeight: 700, color: armed ? DANGER : "var(--color-neutral-700)", cursor: "pointer" }}>{armed ? "确认删除" : "删除"}</button>
                  </div>
                  <TextRow label="API Key" sub={x.key ? undefined : "未配置，成员无法选用"} value={x.key} placeholder="sk-…" onSave={(key) => void set({ models: c.models.map((y) => (y.id === x.id ? { ...y, key: key.trim() } : y)) })} />
                </div>
              );
            })}
            <span style={{ fontSize: 13, fontWeight: 800, color: "var(--color-neutral-700)" }}>添加模型</span>
            <Rows>
              <TextRow label="名称" value={nm.name} placeholder="例如 GLM-4.6" live onSave={(name) => setNm({ ...nm, name })} />
              <SelectRow label="服务商" value={nm.provider} options={PROVIDERS.map((p) => ({ v: p, l: p }))} onChange={(provider) => setNm({ ...nm, provider })} />
              <TextRow label="接口地址" value={nm.endpoint} placeholder="https://…/v1" inputMode="url" live onSave={(endpoint) => setNm({ ...nm, endpoint })} />
              <TextRow label="API Key" value={nm.key} placeholder="sk-…" live onSave={(key) => setNm({ ...nm, key })} />
            </Rows>
            <button className="btn btn-secondary" onClick={addModel} disabled={!nm.name.trim() || !nm.endpoint.trim()} style={{ minHeight: 46, justifyContent: "center", fontSize: 15, gap: 6 }}><MIcon name="plus" size={16} />添加</button>
          </>
        )}
      </div>
    </>
  );
}
