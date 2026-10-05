"use client";
import { useState } from "react";
import { imageSize, type ImageSizeSpec } from "@/lib/image-size";
import { recipeFor } from "@/lib/run-mode";
import type { Resource } from "@/lib/types";
import { api } from "../api";
import { useWb } from "../ctx";
import { ImageSizeDialog, type SrcText } from "../packs/ImageSizeDialog";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Thumb } from "../ui/Thumb";
import { fsPick, sizeLabel, type FsPicks, type FsSlot } from "../vm";

const BODY_SRC: SrcText = { label: "跟随 Body", hint: "按 Body 比例", missing: "输出尺寸与 Body 图片一致" };
const SLOTS: { k: FsSlot; label: string; pick: string; desc: string }[] = [
  { k: "face", label: "Face · 脸部", pick: "点击下方图片设为脸部", desc: "提供五官与身份特征" },
  { k: "body", label: "Body · 身体", pick: "点击下方图片设为身体", desc: "保留姿态、服装与场景" },
];

export function FaceSwapDialog() {
  const { state, close, run } = useWb();
  const [picks, setPicks] = useState<FsPicks>({ face: null, body: null, slot: "face" });
  const [packF, setPackF] = useState("all");
  const [outPack, setOutPack] = useState<string | null>(null);
  const [size, setSize] = useState<ImageSizeSpec>({ mode: "preset", ratio: "src", mp: 2 });
  const [sizeOpen, setSizeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = state.resources.filter((r) => r.type === "image" && r.status === "ready");
  const pool = all.filter((r) => packF === "all" || r.packId === packF);
  const packName = (id: string) => state.packs.find((p) => p.id === id)?.name ?? "";
  const chosen: Record<FsSlot, Resource | undefined> = { face: all.find((r) => r.id === picks.face), body: all.find((r) => r.id === picks.body) };
  const body = chosen.body;
  const src = body?.width && body?.height ? { width: body.width, height: body.height } : undefined;
  let dims = "与 Body 一致";
  try { const d = imageSize(size, src); dims = `${d.width}×${d.height}`; } catch { /* needs a Body */ }
  const [sa, sb] = size.mode === "custom" ? [size.cw, size.ch] : size.ratio === "src" ? (src ? [src.width, src.height] : [1, 1]) : size.ratio.split(":").map(Number);
  const sw = Math.round(sa >= sb ? 16 : (16 * sa) / sb), sh = Math.round(sa >= sb ? (16 * sb) / sa : 16);
  // A chosen pack that has since been deleted falls back to Body's pack.
  const outId = outPack && state.packs.some((p) => p.id === outPack) ? outPack : body?.packId;
  const submit = async () => {
    if (!chosen.face || !body || !outId) return;
    setBusy(true);
    const out = await run(api.post("/api/tools/faceswap", { faceId: chosen.face.id, bodyId: body.id, packId: outId, size }), `FaceSwap 已加入队列 · 存入「${packName(outId)}」`);
    setBusy(false);
    if (out) close();
  };
  return (
    <Dialog width={1040} onClose={close} corners={false} style={{ height: "min(680px,92vh)", padding: 0, gap: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "14px 18px", borderBottom: "1px solid var(--color-divider)" }}>
        <span className="dialog-title" style={{ flex: 1 }}>FaceSwap</span>
        <span className="tag tag-neutral" style={{ fontFamily: "var(--font-mono,monospace)", fontSize: 11 }}>{recipeFor(state.settings, "faceswap").label}</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1 1 auto", minHeight: 0, overflow: "auto" }}>
        <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10, padding: "16px 18px", borderRight: "1px solid var(--color-divider)", minHeight: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{picks.slot === "body" ? "正在选择 Body" : "正在选择 Face"}</span>
            <select className="input" value={packF} onChange={(e) => setPackF(e.target.value)} style={{ width: "auto", minHeight: 30, fontSize: 12 }}>
              <option value="all">全部资源包</option>
              {state.packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 8, overflow: "auto", padding: 2, alignContent: "start", flex: 1, minHeight: 200 }}>
            {pool.map((r) => {
              const tag = r.id === picks.face ? "Face" : r.id === picks.body ? "Body" : "";
              return (
                <button key={r.id} onClick={() => setPicks(fsPick(picks, r.id))} title={`${packName(r.packId)} · ${r.name}`} style={{ padding: 0, border: 0, borderRadius: 8, background: "none", cursor: "pointer", outline: tag ? "2px solid var(--color-accent)" : "none", outlineOffset: 2 }}>
                  <Thumb res={r} size="pick" bare style={{ borderRadius: 8 }}>
                    {tag && <span style={{ position: "absolute", left: 5, top: 5, padding: "1px 7px", borderRadius: 5, background: "var(--color-accent)", color: "#fff", fontSize: 11, fontWeight: 700 }}>{tag}</span>}
                    <span style={{ position: "absolute", left: 4, right: 4, bottom: 4, fontSize: 10, padding: "2px 5px", borderRadius: 6, background: "color-mix(in srgb,var(--color-neutral-900) 70%,transparent)", color: "var(--color-bg)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</span>
                  </Thumb>
                </button>
              );
            })}
          </div>
          {!pool.length && <div style={{ fontSize: 13, color: "var(--color-neutral-600)" }}>该资源包暂无可用图片</div>}
        </div>
        <div style={{ flex: "1 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14, padding: "16px 18px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)", gap: 10, alignItems: "center" }}>
            {SLOTS.map((x, i) => {
              const r = chosen[x.k];
              const on = picks.slot === x.k;
              return (
                <div key={x.k} onClick={() => setPicks({ ...picks, slot: x.k })} style={{ display: "flex", flexDirection: "column", gap: 6, cursor: "pointer", gridRow: 1, gridColumn: i ? 3 : 1, minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{x.label}</span>
                  <div style={{ position: "relative", aspectRatio: "3/4", borderRadius: 10, border: `1.5px ${r ? "solid" : "dashed"} ${on ? "var(--color-accent)" : "var(--color-divider)"}`, boxShadow: on ? "0 0 0 3px color-mix(in srgb,var(--color-accent) 22%,transparent)" : "none", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", background: "var(--color-surface)" }}>
                    {r ? (
                      <>
                        <div style={{ position: "absolute", inset: 0 }}><Thumb res={r} size="preview" aspect="auto" bare style={{ height: "100%" }} /></div>
                        <button onClick={(e) => { e.stopPropagation(); setPicks({ ...picks, [x.k]: null, slot: x.k }); }} title="移除" style={{ position: "absolute", right: 6, top: 6, width: 24, height: 24, borderRadius: 6, border: 0, background: "color-mix(in srgb,var(--color-neutral-900) 60%,transparent)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><Icon name="x" size={14} /></button>
                      </>
                    ) : <span style={{ fontSize: 12, color: "var(--color-neutral-600)", padding: 8, textAlign: "center" }}>未选择</span>}
                  </div>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minHeight: 16 }}>{r?.name}</span>
                  <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{on && !r ? x.pick : x.desc}</span>
                </div>
              );
            })}
            <button className="btn btn-ghost btn-icon" onClick={() => setPicks({ ...picks, face: picks.body, body: picks.face })} title="交换 Face / Body" style={{ gridRow: 1, gridColumn: 2, width: 32, height: 32 }}><Icon name="fwd" /></button>
          </div>
          <div className="field"><label>比例与分辨率</label>
            <button className="btn btn-secondary" onClick={() => setSizeOpen(true)} style={{ gap: 8, fontWeight: 500, minHeight: 36, alignSelf: "flex-start" }}>
              <span style={{ width: sw, height: sh, borderRadius: 3, border: "1.5px solid var(--color-accent)" }} />
              <span>{sizeLabel(size, BODY_SRC.label)}</span><span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{dims}</span><Icon name="edit" size={13} />
            </button>
          </div>
          <div className="field"><label>存入资源包</label>
            <select className="input" value={outPack ?? body?.packId ?? ""} onChange={(e) => setOutPack(e.target.value || null)}>
              {!body && <option value="">默认 · Body 所在资源包</option>}
              {state.packs.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === body?.packId ? "（Body 所在）" : ""}</option>)}
            </select>
          </div>
          <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--color-neutral-100)", fontSize: 12, lineHeight: 1.6, color: "var(--color-neutral-800)" }}>
            {body ? "结果将存入所选资源包" : "未选 Body 时默认存入 Body 所在资源包"}，作为一张新图片。
          </div>
          <div style={{ marginTop: "auto", display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button className="btn btn-secondary" onClick={close}>取消</button>
            <button className="btn btn-primary" onClick={submit} disabled={!chosen.face || !body || busy}><Icon name="sparkle" />FaceSwap</button>
          </div>
        </div>
      </div>
      {sizeOpen && <ImageSizeDialog value={size} isEdit src={src} srcText={BODY_SRC} onClose={() => setSizeOpen(false)} onSave={(s) => { setSize(s); setSizeOpen(false); }} />}
    </Dialog>
  );
}
