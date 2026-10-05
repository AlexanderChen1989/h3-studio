"use client";
import { useState } from "react";
import { DEFAULT_RES, isPresetRes, RATIOS, RES_PRESETS, type Ratio } from "@/lib/dims";
import { MODEL_LABEL, type SegmentMode, type VideoModel } from "@/lib/labels";
import { CAPS, DEFAULT_FEATURES, DEFAULT_WORKFLOWS, FEATS, RECIPES, runModeLabel, type CapKey, type FeatKey, type RunMode } from "@/lib/run-mode";
import type { LlmModel, Settings } from "@/lib/types";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";

type Tab = "defaults" | "mode" | "models" | "comfy";
const PROVIDERS = ["OpenAI 兼容", "阿里云百炼", "DeepSeek", "MiniMax", "Moonshot", "本地 Ollama"];
const EMPTY_MODEL = { name: "", provider: "OpenAI 兼容", endpoint: "", key: "" };

export function SettingsDialog({ tab: initialTab }: { tab?: Tab }) {
  const { state, close, run, toast } = useWb();
  const [tab, setTab] = useState<Tab>(initialTab ?? "defaults");
  const [d, setD] = useState<Settings>(() => structuredClone(state.settings));
  const [nm, setNm] = useState(EMPTY_MODEL);
  const [saving, setSaving] = useState(false);
  const set = (x: Partial<Settings>) => setD((o) => ({ ...o, ...x }));
  const addModel = () => {
    const name = nm.name.trim();
    if (d.models.some((m) => m.name === name)) return toast("模型名称已存在");
    const m: LlmModel = { id: `m_${Date.now().toString(36)}`, ...nm, name };
    set({ models: [...d.models, m], rwModel: d.rwModel || name });
    setNm(EMPTY_MODEL);
  };
  const removeModel = (m: LlmModel) => {
    const rest = d.models.filter((x) => x.id !== m.id);
    set({ models: rest, rwModel: m.name === d.rwModel ? rest[0]?.name ?? "" : d.rwModel });
  };
  const testComfy = async () => {
    const r = await run(api.post<{ ok: boolean; latencyMs?: number; error?: string }>("/api/settings/test-comfy", { url: d.comfyUrl }));
    if (r) toast(r.ok ? `连接成功 · ${d.comfyUrl} · 延迟 ${r.latencyMs}ms` : `连接失败：${r.error}`);
  };
  const reset = () => set({ defRatio: "16:9", defRes: DEFAULT_RES, defMode: "text", defDur: 5, defVideoModel: "turbo", autoUseRw: true, ttsSpeed: 1, comfyUrl: "http://100.64.0.16:8288", runMode: "dev", workflows: DEFAULT_WORKFLOWS, features: DEFAULT_FEATURES });
  const save = async () => {
    setSaving(true);
    const switched = d.runMode !== state.settings.runMode;
    const out = await run(api.put("/api/settings", d), switched ? `设置已保存 · 已切换至 ${runModeLabel(d.runMode)} 模式` : "设置已保存");
    setSaving(false);
    if (out) close();
  };
  const tabs: [Tab, string][] = [["defaults", "默认值"], ["mode", "运行模式"], ["models", "模型管理"], ["comfy", "ComfyUI"]];
  const rm = d.runMode;
  const colBg = (m: RunMode) => (rm === m ? "var(--color-accent-100)" : "transparent");
  const setWf = (cap: CapKey, m: RunMode, v: string) => set({ workflows: { ...d.workflows, [cap]: { ...d.workflows[cap], [m]: v } } });
  const toggleFeat = (f: FeatKey, m: RunMode) => set({ features: { ...d.features, [f]: { ...d.features[f], [m]: !d.features[f][m] } } });
  const H6 = ({ children }: { children: React.ReactNode }) => <h6 style={{ margin: 0 }}>{children}</h6>;
  return (
    <Dialog width={820} onClose={close} corners={false} style={{ height: "min(600px,92vh)", padding: 0, gap: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", padding: "14px 18px", borderBottom: "1px solid var(--color-divider)" }}>
        <span className="dialog-title" style={{ flex: 1 }}>全局设置</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", flex: "1 1 auto", flexShrink: 1, minHeight: 0, overflow: "auto" }}>
        <nav style={{ flex: "0 0 150px", display: "flex", flexDirection: "column", gap: 2, padding: 12, borderRight: "1px solid var(--color-divider)" }}>
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} style={{ textAlign: "left", padding: "8px 10px", borderRadius: 6, border: 0, background: tab === k ? "var(--color-accent-100)" : "transparent", color: tab === k ? "var(--color-accent-800)" : "var(--color-neutral-700)", font: "inherit", fontSize: 13, fontWeight: tab === k ? 700 : 500, cursor: "pointer" }}>{l}</button>
          ))}
        </nav>
        <div style={{ flex: "1 1 400px", minWidth: 0, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 18 }}>
          {tab === "defaults" && (
            <>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>新建视频 · 输出</H6>
                <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}>
                  <div className="field"><label>画幅</label>
                    <select className="input" value={d.defRatio} onChange={(e) => set({ defRatio: e.target.value as Ratio })} style={{ width: 120 }}>{RATIOS.map((r) => <option key={r.r} value={r.r}>{r.r}</option>)}</select>
                  </div>
                  <div className="field"><label>分辨率</label><Seg<string> value={isPresetRes(d.defRes) ? d.defRes : DEFAULT_RES} onChange={(defRes) => set({ defRes })} options={RES_PRESETS.map((o) => ({ value: o.v, label: o.v }))} /></div>
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>新建片段</H6>
                <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}>
                  <div className="field"><label>生成方式</label><Seg<SegmentMode> value={d.defMode} onChange={(defMode) => set({ defMode })} options={[{ value: "text", label: "文字" }, { value: "frames", label: "首尾帧" }, { value: "ref", label: "引用" }]} /></div>
                  <div className="field"><label>时长</label><Seg<number> value={d.defDur} onChange={(defDur) => set({ defDur })} options={[5, 8, 10, 15].map((v) => ({ value: v, label: `${v}s` }))} /></div>
                  <div className="field"><label>视频模型</label>
                    <select className="input" value={d.defVideoModel} onChange={(e) => set({ defVideoModel: e.target.value as VideoModel })} style={{ width: 190 }}>
                      {(["standard", "turbo", "fast"] as const).map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
                    </select>
                  </div>
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>提示词 AI 改写</H6>
                <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap", alignItems: "flex-end" }}>
                  <div className="field"><label>默认改写模型</label>
                    <select className="input" value={d.rwModel} onChange={(e) => set({ rwModel: e.target.value })} style={{ width: 180 }} disabled={!d.models.length}>
                      {d.models.length ? d.models.map((m) => <option key={m.id} value={m.name}>{m.name}</option>) : <option value="">未配置模型</option>}
                    </select>
                  </div>
                  <button onClick={() => set({ autoUseRw: !d.autoUseRw })} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", border: 0, background: "none", font: "inherit", fontSize: 13, color: "inherit", cursor: "pointer" }}>
                    <span style={{ position: "relative", width: 38, height: 22, borderRadius: 11, background: d.autoUseRw ? "var(--color-accent)" : "var(--color-neutral-300)", transition: "background .15s", flex: "none" }}>
                      <span style={{ position: "absolute", top: 2, left: d.autoUseRw ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left .15s" }} />
                    </span>
                    改写完成后自动切换为使用改写提示词
                  </button>
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>TTS</H6>
                <div className="field"><label>默认语速</label><Seg<number> value={d.ttsSpeed} onChange={(ttsSpeed) => set({ ttsSpeed })} options={[0.8, 1, 1.2].map((v) => ({ value: v, label: `${v.toFixed(1)}x` }))} /></div>
              </section>
            </>
          )}
          {tab === "mode" && (
            <>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>当前模式</H6>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 8 }}>
                  {([["dev", "Dev · 开发", "测试用配方（Qwen 12 步、H3 W6A8 省显存权重），显示调试与实验功能"], ["prod", "Prod · 生产", "正式配方（Qwen 25 步、H3 INT8 权重），仅显示稳定功能"]] as const).map(([k, label, desc]) => {
                    const on = rm === k;
                    return (
                      <button key={k} onClick={() => set({ runMode: k })} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", borderRadius: 8, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)" }}>
                        <span style={{ width: 10, height: 10, borderRadius: "50%", marginTop: 5, flex: "none", background: on ? "var(--color-accent)" : "var(--color-neutral-300)" }} />
                        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <span style={{ fontWeight: 700, fontSize: 14 }}>{label}</span>
                          <span style={{ fontSize: 12, color: "var(--color-neutral-700)", lineHeight: 1.5 }}>{desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <H6>生成工作流</H6>
                <div style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>同一生成能力在不同模式下提交到不同的 ComfyUI 工作流配方；选项均为 video-pc 上实际可用的模型与参数。</div>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(150px,1.1fr) minmax(0,1fr) minmax(0,1fr)", gap: "6px 8px", alignItems: "center" }}>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>能力</span>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: colBg("dev") }}>Dev</span>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: colBg("prod") }}>Prod</span>
                  {CAPS.map((c) => (
                    <div key={c.k} style={{ display: "contents" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, minWidth: 0 }}>
                        <span className="tag tag-neutral" style={{ fontSize: 10, padding: "0 6px", flex: "none" }}>{c.g}</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.l}</span>
                      </span>
                      {(["dev", "prod"] as const).map((m) => (
                        <select key={m} className="input" value={d.workflows[c.k][m]} onChange={(e) => setWf(c.k, m, e.target.value)} disabled={RECIPES[c.k].length < 2}
                          style={{ minHeight: 30, padding: "2px 6px", fontSize: 12, borderColor: rm === m ? "var(--color-accent)" : "var(--color-divider)" }}>
                          {RECIPES[c.k].map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                        </select>
                      ))}
                    </div>
                  ))}
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <H6>功能模块可见性</H6>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 56px 56px", gap: "4px 8px", alignItems: "center" }}>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>模块</span>
                  <span style={{ fontSize: 11, fontWeight: 700, textAlign: "center", padding: "2px 0", borderRadius: 4, background: colBg("dev") }}>Dev</span>
                  <span style={{ fontSize: 11, fontWeight: 700, textAlign: "center", padding: "2px 0", borderRadius: 4, background: colBg("prod") }}>Prod</span>
                  {FEATS.map((f) => (
                    <div key={f.k} style={{ display: "contents" }}>
                      <span style={{ display: "flex", flexDirection: "column", gap: 1, padding: "6px 0", borderTop: "1px solid var(--color-divider)" }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{f.l}</span>
                        <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{f.d}</span>
                      </span>
                      {(["dev", "prod"] as const).map((m) => (
                        <label key={m} style={{ display: "flex", justifyContent: "center", padding: "6px 0", borderTop: "1px solid var(--color-divider)", cursor: "pointer" }}>
                          <input type="checkbox" checked={d.features[f.k][m]} onChange={() => toggleFeat(f.k, m)} style={{ width: 16, height: 16, accentColor: "var(--color-accent)" }} />
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
          {tab === "models" && (
            <>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <H6>提示词改写模型（LLM）</H6>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {!d.models.length && <div style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>还没有模型。添加一个 OpenAI 兼容接口（如 DeepSeek / 百炼 / Moonshot）即可使用 AI 改写。</div>}
                  {d.models.map((m) => {
                    const isDef = m.name === d.rwModel;
                    return (
                      <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontWeight: 700, fontSize: 14 }}>{m.name}</span>{isDef && <span className="tag tag-accent" style={{ fontSize: 10, padding: "0 6px" }}>默认</span>}</div>
                          <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.provider} · {m.endpoint || "未填写接口"} · Key {m.key || "未配置"}</span>
                        </div>
                        {!isDef && <button className="btn btn-ghost" onClick={() => set({ rwModel: m.name })} style={{ fontSize: 12, padding: "3px 8px" }}>设为默认</button>}
                        <button className="btn btn-ghost btn-icon" onClick={() => removeModel(m)} style={{ width: 28, height: 28 }}><Icon name="trash" /></button>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8, padding: 12, borderRadius: 8, background: "var(--color-neutral-100)" }}>
                  <div className="field"><label>模型名称</label><input className="input" value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} placeholder="如 deepseek-chat" /></div>
                  <div className="field"><label>服务商</label><select className="input" value={nm.provider} onChange={(e) => setNm({ ...nm, provider: e.target.value })}>{PROVIDERS.map((p) => <option key={p}>{p}</option>)}</select></div>
                  <div className="field"><label>接口地址</label><input className="input" value={nm.endpoint} onChange={(e) => setNm({ ...nm, endpoint: e.target.value })} placeholder="https://…/v1" /></div>
                  <div className="field"><label>API Key</label><input className="input" type="password" value={nm.key} onChange={(e) => setNm({ ...nm, key: e.target.value })} placeholder="sk-…" /></div>
                  <div style={{ gridColumn: "1/-1", display: "flex", justifyContent: "flex-end" }}>
                    <button className="btn btn-secondary" onClick={addModel} disabled={!nm.name.trim() || !nm.endpoint.trim()}><Icon name="plus" size={14} />添加模型</button>
                  </div>
                </div>
              </section>
              <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <H6>生成模型（经 ComfyUI）</H6>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 13 }}>
                  {["视频 · MiniMax H3", "视频 · MiniMax H3 Turbo", "视频 · MiniMax H3 Fast", "图片 · Qwen Image 2.1", "图片 · Krea 2 Turbo", "图片 · Krea 2 Turbo Free", "TTS · FishAudio S2"].map((t) => <span key={t} className="tag tag-neutral">{t}</span>)}
                </div>
              </section>
            </>
          )}
          {tab === "comfy" && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <H6>ComfyUI 服务</H6>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <div className="field" style={{ flex: "1 1 260px" }}><label>服务地址</label><input className="input" value={d.comfyUrl} onChange={(e) => set({ comfyUrl: e.target.value })} placeholder="http://100.64.0.16:8288" /></div>
                <button className="btn btn-secondary" onClick={testComfy}>测试连接</button>
              </div>
              <div style={{ fontSize: 12, color: "var(--color-neutral-600)", lineHeight: 1.6 }}>所有图片、视频、TTS 生成任务均提交到该 ComfyUI 服务执行，任务按提交顺序排队，可在顶部「队列」中终止。</div>
            </section>
          )}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--color-divider)" }}>
        <button className="btn btn-ghost" onClick={reset} style={{ marginRight: "auto", color: "var(--color-neutral-700)" }}>恢复默认</button>
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>保存设置</button>
      </div>
    </Dialog>
  );
}
