import { useState } from "react";
import { DEFAULT_RES, isPresetRes, RATIOS, RES_PRESETS, type Ratio } from "@/lib/dims";
import { MODEL_LABEL, type SegmentMode, type VideoModel } from "@/lib/labels";
import { CAPS, FEATS, RECIPES } from "@/lib/recipes";
import type { LlmModel, UserConfig } from "@/lib/types";
import { api } from "../api";
import { Icon } from "../ui/Icon";
import { Seg } from "../ui/Seg";

/** One sub-page of 配置管理: the config being edited, the template it is compared with (none for the template itself). */
type Panel = { c: UserConfig; tpl: UserConfig | null; set: (patch: Partial<UserConfig>) => void; toast: (msg: string) => void };

const card: React.CSSProperties = { background: "var(--color-surface)", borderRadius: 8, boxShadow: "var(--shadow-sm)" };
const H6 = ({ children }: { children: React.ReactNode }) => <h6 style={{ margin: 0 }}>{children}</h6>;
const label = (cap: (typeof CAPS)[number]["k"], id: string) => RECIPES[cap].find((r) => r.id === id)?.label ?? id;

export function Switch({ on }: { on: boolean }) {
  return (
    <span style={{ position: "relative", width: 38, height: 22, borderRadius: 11, background: on ? "var(--color-accent)" : "var(--color-neutral-300)", transition: "background .15s", flex: "none" }}>
      <span style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left .15s" }} />
    </span>
  );
}

/** 工作流: the recipe each capability submits; video-pc's real models only (spec §3). */
export function WorkflowsPanel({ c, tpl, set }: Panel) {
  return (
    <div style={{ ...card, padding: "6px 16px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(170px,0.9fr) minmax(0,1.4fr)", gap: "0 12px", alignItems: "center" }}>
        {CAPS.map((cap) => {
          const differs = !!tpl && tpl.workflows[cap.k] !== c.workflows[cap.k];
          return (
            <div key={cap.k} style={{ display: "contents" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, minWidth: 0, padding: "9px 0", borderBottom: "1px solid var(--color-divider)", alignSelf: "stretch" }}>
                <span className="tag tag-neutral" style={{ fontSize: 10, padding: "0 6px", flex: "none" }}>{cap.g}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cap.l}</span>
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "6px 0", borderBottom: "1px solid var(--color-divider)", minWidth: 0 }}>
                <select className="input" value={c.workflows[cap.k]} disabled={RECIPES[cap.k].length < 2} onChange={(e) => set({ workflows: { ...c.workflows, [cap.k]: e.target.value } })}
                  style={{ minHeight: 30, padding: "2px 6px", fontSize: 12, borderColor: differs ? "var(--color-accent)" : "var(--color-divider)" }}>
                  {RECIPES[cap.k].map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
                {differs && <span style={{ fontSize: 10, color: "var(--color-neutral-600)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>模板：{label(cap.k, tpl.workflows[cap.k])}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 功能开关: which workbench modules this person sees. */
export function FeaturesPanel({ c, tpl, set }: Panel) {
  return (
    <div style={{ ...card, padding: "2px 16px" }}>
      {FEATS.map((f) => {
        const on = c.features[f.k];
        return (
          <button key={f.k} onClick={() => set({ features: { ...c.features, [f.k]: !on } })} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "11px 0", border: 0, borderBottom: "1px solid var(--color-divider)", background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer" }}>
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }}>{f.l}{tpl && tpl.features[f.k] !== on && <span className="tag tag-outline" style={{ fontSize: 9, padding: "0 5px" }}>与模板不同</span>}</span>
              <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{f.d}</span>
            </span>
            <span style={{ fontSize: 12, color: "var(--color-neutral-700)", width: 28, textAlign: "right" }}>{on ? "开" : "关"}</span>
            <Switch on={on} />
          </button>
        );
      })}
    </div>
  );
}

const PROVIDERS = ["OpenAI 兼容", "阿里云百炼", "DeepSeek", "MiniMax", "Moonshot", "本地 Ollama"];
const EMPTY_MODEL = { name: "", provider: "OpenAI 兼容", endpoint: "", key: "" };

/** 模型管理: the LLMs AI 改写 and 识图 may use, and the default one. */
export function ModelsPanel({ c, set, toast }: Panel) {
  const [nm, setNm] = useState(EMPTY_MODEL);
  const add = () => {
    const name = nm.name.trim();
    if (c.models.some((m) => m.name === name)) return toast("模型名称已存在");
    const m: LlmModel = { id: `m_${Date.now().toString(36)}`, ...nm, name };
    set({ models: [...c.models, m], rwModel: c.rwModel || name });
    setNm(EMPTY_MODEL);
  };
  const remove = (m: LlmModel) => {
    const rest = c.models.filter((x) => x.id !== m.id);
    set({ models: rest, rwModel: m.name === c.rwModel ? rest[0]?.name ?? "" : c.rwModel });
  };
  return (
    <>
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <H6>提示词改写模型（LLM）</H6>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {!c.models.length && <div style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>还没有模型。添加一个 OpenAI 兼容接口（如 DeepSeek / 百炼 / Moonshot）即可使用 AI 改写。</div>}
          {c.models.map((m) => {
            const isDef = m.name === c.rwModel;
            return (
              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--color-divider)", background: "var(--color-surface)" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontWeight: 700, fontSize: 14 }}>{m.name}</span>{isDef && <span className="tag tag-accent" style={{ fontSize: 10, padding: "0 6px" }}>默认</span>}</div>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.provider} · {m.endpoint || "未填写接口"} · Key {m.key || "未配置"}</span>
                </div>
                {!isDef && <button className="btn btn-ghost" onClick={() => set({ rwModel: m.name })} style={{ fontSize: 12, padding: "3px 8px" }}>设为默认</button>}
                <button className="btn btn-ghost btn-icon" onClick={() => remove(m)} title="删除" style={{ width: 28, height: 28 }}><Icon name="trash" /></button>
              </div>
            );
          })}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 8, padding: 12, borderRadius: 8, background: "var(--color-neutral-100)" }}>
          <div className="field"><label>模型名称</label><input className="input" value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} placeholder="如 deepseek-chat" /></div>
          <div className="field"><label>服务商</label><select className="input" value={nm.provider} onChange={(e) => setNm({ ...nm, provider: e.target.value })}>{PROVIDERS.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div className="field"><label>接口地址</label><input className="input" value={nm.endpoint} onChange={(e) => setNm({ ...nm, endpoint: e.target.value })} placeholder="https://…/v1" /></div>
          <div className="field"><label>API Key</label><input className="input" type="password" value={nm.key} onChange={(e) => setNm({ ...nm, key: e.target.value })} placeholder="sk-…" /></div>
          <div style={{ gridColumn: "1/-1", display: "flex", justifyContent: "flex-end" }}>
            <button className="btn btn-secondary" onClick={add} disabled={!nm.name.trim() || !nm.endpoint.trim()}><Icon name="plus" size={14} />添加模型</button>
          </div>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <H6>生成模型（经 ComfyUI）</H6>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 13 }}>
          {["视频 · MiniMax H3", "视频 · MiniMax H3 Turbo", "视频 · MiniMax H3 Fast", "图片 · Qwen Image 2.1", "图片 · Krea 2 Turbo", "图片 · MOSS Image", "超分 · SeedVR2", "TTS · FishAudio S2"].map((t) => <span key={t} className="tag tag-neutral">{t}</span>)}
        </div>
      </section>
    </>
  );
}

/** ComfyUI: the server this person's (or new users') image, video, TTS and upscale jobs are sent to. */
export function ComfyPanel({ c, tpl, set, toast }: Panel) {
  const test = async () => {
    try {
      const r = await api.post<{ ok: boolean; latencyMs?: number; error?: string }>("/api/admin/test-comfy", { url: c.comfyUrl });
      toast(r.ok ? `连接成功 · ${c.comfyUrl} · 延迟 ${r.latencyMs}ms` : `连接失败：${r.error}`);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 10, padding: "16px 18px" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div className="field" style={{ flex: "1 1 300px" }}><label>服务地址</label>
          <input className="input" value={c.comfyUrl} onChange={(e) => set({ comfyUrl: e.target.value.trim() })} placeholder="http://100.64.0.16:8188" style={{ borderColor: tpl && tpl.comfyUrl !== c.comfyUrl ? "var(--color-accent)" : undefined }} />
        </div>
        <button className="btn btn-secondary" onClick={() => void test()}>测试连接</button>
      </div>
      {tpl && tpl.comfyUrl !== c.comfyUrl && <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>模板：{tpl.comfyUrl}</span>}
      <div style={{ fontSize: 12, color: "var(--color-neutral-600)", lineHeight: 1.6 }}>
        {tpl ? "该用户的图片、视频、TTS、超分任务都提交到这个 ComfyUI 服务，按提交顺序排队。" : "新用户的任务提交到这个 ComfyUI 服务。"}改地址后，已经在排队或运行的任务仍在原来的服务上完成。
      </div>
    </div>
  );
}

/** 默认值: what new videos and segments start with, AI 改写 and TTS defaults. */
export function DefaultsPanel({ c, set }: Panel) {
  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 18, padding: "16px 18px" }}>
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <H6>新建视频 · 输出</H6>
        <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}>
          <div className="field"><label>画幅</label>
            <select className="input" value={c.defRatio} onChange={(e) => set({ defRatio: e.target.value as Ratio })} style={{ width: 120 }}>{RATIOS.map((r) => <option key={r.r} value={r.r}>{r.r}</option>)}</select>
          </div>
          <div className="field"><label>分辨率</label><Seg<string> value={isPresetRes(c.defRes) ? c.defRes : DEFAULT_RES} onChange={(defRes) => set({ defRes })} options={RES_PRESETS.map((o) => ({ value: o.v, label: o.v }))} /></div>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <H6>新建片段</H6>
        <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}>
          <div className="field"><label>生成方式</label><Seg<SegmentMode> value={c.defMode} onChange={(defMode) => set({ defMode })} options={[{ value: "text", label: "文字" }, { value: "frames", label: "首尾帧" }, { value: "ref", label: "引用" }]} /></div>
          <div className="field"><label>时长</label><Seg<number> value={c.defDur} onChange={(defDur) => set({ defDur })} options={[5, 8, 10, 15].map((v) => ({ value: v, label: `${v}s` }))} /></div>
          <div className="field"><label>视频模型</label>
            <select className="input" value={c.defVideoModel} onChange={(e) => set({ defVideoModel: e.target.value as VideoModel })} style={{ width: 190 }}>
              {(["standard", "turbo", "fast"] as const).map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
            </select>
          </div>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <H6>提示词 AI 改写</H6>
        <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field"><label>默认改写模型</label>
            <select className="input" value={c.rwModel} onChange={(e) => set({ rwModel: e.target.value })} style={{ width: 180 }} disabled={!c.models.length}>
              {c.models.length ? c.models.map((m) => <option key={m.id} value={m.name}>{m.name}</option>) : <option value="">未配置模型</option>}
            </select>
          </div>
          <button onClick={() => set({ autoUseRw: !c.autoUseRw })} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", border: 0, background: "none", font: "inherit", fontSize: 13, color: "inherit", cursor: "pointer" }}>
            <Switch on={c.autoUseRw} />改写完成后自动切换为使用改写提示词
          </button>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <H6>TTS</H6>
        <div className="field"><label>默认语速</label><Seg<number> value={c.ttsSpeed} onChange={(ttsSpeed) => set({ ttsSpeed })} options={[0.8, 1, 1.2].map((v) => ({ value: v, label: `${v.toFixed(1)}x` }))} /></div>
      </section>
    </div>
  );
}
