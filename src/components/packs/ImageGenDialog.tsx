"use client";
import { useEffect, useMemo, useState } from "react";
import { imageSize, type ImageSizeSpec } from "@/lib/image-size";
import { IMAGE_MODELS, imageModelLabel, type ImageModel } from "@/lib/labels";
import { featureOn } from "@/lib/run-mode";
import { api } from "../api";
import { useWb } from "../ctx";
import { readPref, writePref } from "../prefs";
import { Dialog } from "../ui/Dialog";
import { Icon, type IconName } from "../ui/Icon";
import { Seg } from "../ui/Seg";
import { Thumb } from "../ui/Thumb";
import { sizeLabel } from "../vm";
import { DRAFT_KEY, parseDraft, type Wf } from "./image-gen-draft";
import { ImageSizeDialog } from "./ImageSizeDialog";

const WFS: { id: Wf; name: string; icon: IconName; desc: string }[] = [
  { id: "t2i", name: "文生图", icon: "text", desc: "提示词 → 图片" },
  { id: "edit", name: "引用编辑", icon: "image", desc: "参考图 + 指令 → 编辑 / 融合" },
];

export function ImageGenDialog({ packId }: { packId: string }) {
  const { state, close, run, toast } = useWb();
  const pack = state.packs.find((p) => p.id === packId);
  // The last input comes back (this browser only); references that no longer exist are dropped.
  const [draft] = useState(() => parseDraft(readPref(DRAFT_KEY, null)));
  const [wf, setWf] = useState<Wf>(draft.wf);
  const [t2iModel, setT2iModel] = useState<ImageModel>(draft.model);
  const [prompt, setPrompt] = useState(draft.prompt);
  const [refs, setRefs] = useState<string[]>(() => draft.refs.filter((id) => state.resources.some((r) => r.id === id && r.type === "image" && r.status === "ready")));
  const [count, setCount] = useState<1 | 2 | 4>(draft.count);
  const [size, setSize] = useState<Record<Wf, ImageSizeSpec>>(draft.size);
  const [seed, setSeed] = useState(draft.seed);
  useEffect(() => writePref(DRAFT_KEY, { wf, model: t2iModel, prompt, refs, count, size, seed }), [wf, t2iModel, prompt, refs, count, size, seed]);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const isEdit = wf === "edit";
  const visible = IMAGE_MODELS.filter((m) => m.v === "qwen" || featureOn(state.settings, "krea"));
  const model: ImageModel = isEdit || !visible.some((m) => m.v === t2iModel) ? "qwen" : t2iModel;
  const pool = useMemo(() => {
    const imgs = state.resources.filter((r) => r.type === "image" && r.status === "ready");
    return [...imgs.filter((r) => r.packId === packId), ...imgs.filter((r) => r.packId !== packId)];
  }, [state.resources, packId]);
  const first = state.resources.find((r) => r.id === refs[0]);
  const src = first?.width && first?.height ? { width: first.width, height: first.height } : undefined;
  const spec = size[wf];
  let dims = "按参考图 @1";
  try { const d = imageSize(spec, src); dims = `${d.width}×${d.height}`; } catch { /* needs @1 */ }
  const [sa, sb] = spec.mode === "custom" ? [spec.cw, spec.ch] : spec.ratio === "src" ? (src ? [src.width, src.height] : [1, 1]) : spec.ratio.split(":").map(Number);
  const sw = Math.round(sa >= sb ? 16 : (16 * sa) / sb), sh = Math.round(sa >= sb ? (16 * sb) / sa : 16);
  const toggle = (id: string) => {
    if (refs.includes(id)) setRefs(refs.filter((x) => x !== id));
    else if (refs.length >= 3) toast("最多选择 3 张参考图");
    else setRefs([...refs, id]);
  };
  const invalid = !prompt.trim() || (isEdit && !refs.length) || busy;
  const submit = async () => {
    const seedNum = seed.trim() ? Number(seed) : undefined;
    if (seedNum !== undefined && !(Number.isInteger(seedNum) && seedNum >= 1)) return toast("种子须为正整数，留空为随机");
    setBusy(true);
    const out = await run(api.post("/api/generate/image", { packId, workflow: wf, model, refIds: isEdit ? refs : [], prompt, count, size: spec, seed: seedNum }), `已加入队列 · ${count} 张`);
    setBusy(false);
    if (out) close();
  };
  return (
    <Dialog width={720} onClose={close}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        <span className="dialog-title" style={{ flex: 1 }}>AI 生成图片</span>
        <span className="tag tag-accent">{imageModelLabel(model)} · ComfyUI</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)", marginTop: -6 }}>生成结果将存入「{pack?.name}」</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-2)" }}>
        {WFS.map((w) => {
          const on = w.id === wf;
          return (
            <button key={w.id} onClick={() => setWf(w.id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 8, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer", border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "transparent" }}>
              <span style={{ width: 36, height: 36, borderRadius: 6, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--color-accent-100)", color: "var(--color-accent-700)" }}><Icon name={w.icon} size={18} /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>{w.name}</span>
                <span style={{ fontSize: 12, color: "var(--color-neutral-700)" }}>{w.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
      {!isEdit && visible.length > 1 && (
        <div className="field"><label>生图模型</label>
          <Seg<ImageModel> value={t2iModel} onChange={setT2iModel} options={visible.map((m) => ({ value: m.v, label: m.label, title: m.hint }))} />
        </div>
      )}
      {isEdit && (
        <div className="field"><label>参考图片 · 已选 {refs.length}/3（提示词中用 @1 @2 @3 指代）</label>
          {!pool.length && <div style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>还没有可用的图片，先上传或用文生图生成</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(72px,1fr))", gap: 6, maxHeight: 156, overflow: "auto", padding: 2 }}>
            {pool.map((r) => {
              const i = refs.indexOf(r.id);
              return (
                <button key={r.id} onClick={() => toggle(r.id)} title={r.name} style={{ padding: 0, border: 0, background: "none", cursor: "pointer" }}>
                  <Thumb res={r} size="pick" used={i >= 0} bare>
                    {i >= 0 && <span style={{ position: "absolute", left: 4, top: 4, minWidth: 20, height: 20, padding: "0 5px", borderRadius: 5, background: "var(--color-accent)", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>@{i + 1}</span>}
                    <span style={{ position: "absolute", left: 3, right: 3, bottom: 3, fontSize: 9, padding: "1px 4px", borderRadius: 6, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                  </Thumb>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="field"><label>{isEdit ? "编辑指令" : "提示词"}</label>
        <textarea className="input" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={isEdit ? "例如：把 @1 的人物换上 @2 的黑伞，背景改为雨夜霓虹街口" : "例如：雨夜霓虹街口，湿润路面反光，35mm 电影感"} />
      </div>
      <div style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}>
        <div className="field"><label>数量</label>
          <Seg value={count} onChange={setCount} options={[1, 2, 4].map((n) => ({ value: n as 1 | 2 | 4, label: String(n) }))} />
        </div>
        <div className="field"><label>比例与分辨率</label>
          <button className="btn btn-secondary" onClick={() => setSizeOpen(true)} style={{ gap: 8, fontWeight: 500, minHeight: 36 }}>
            <span style={{ width: sw, height: sh, borderRadius: 3, border: "1.5px solid var(--color-accent)" }} />
            <span>{sizeLabel(spec)}</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{dims}</span><Icon name="edit" size={13} />
          </button>
        </div>
        <div className="field" style={{ width: 120 }}><label>种子</label>
          <input className="input" placeholder="随机" value={seed} onChange={(e) => setSeed(e.target.value.replace(/[^\d]/g, ""))} />
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={submit} disabled={invalid}><Icon name="sparkle" />加入队列</button>
      </div>
      {sizeOpen && <ImageSizeDialog value={spec} isEdit={isEdit} src={src} onClose={() => setSizeOpen(false)} onSave={(s) => { setSize({ ...size, [wf]: s }); setSizeOpen(false); }} />}
    </Dialog>
  );
}
