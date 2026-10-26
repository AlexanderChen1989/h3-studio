"use client";
import { useState } from "react";
import type { Resource } from "@/lib/types";
import { api } from "../../api";
import { MIcon } from "../MIcon";
import { Rows, SelectRow, SheetFoot } from "../rows";
import { useM } from "../shell";
import { fsNext, imageLeft, type FsPicks } from "../tools-vm";
import { ResThumb, SheetHead, useOnce } from "../ui";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

/**
 * FaceSwap (design 25, fs): tap the Face or Body slot, then an image below (the other slot comes next while empty);
 * ⇄ swaps them. The result goes into Body's pack unless another is picked, sized as Body, for one image of quota.
 */
export function FaceSwapSheet() {
  const m = useM();
  const { state } = m;
  const [picks, setPicks] = useState<FsPicks>({ face: null, body: null, slot: "face" });
  const [packF, setPackF] = useState<string>("all");
  const [outPack, setOutPack] = useState<string>("");
  const submitting = useOnce();
  const packs = state.packs.filter((p) => !m.hidden.has(p.id));
  const res = (id: string | null) => (id ? state.resources.find((r) => r.id === id && r.status === "ready") : undefined);
  const face = res(picks.face), body = res(picks.body);
  const pool = state.resources.filter((r) => r.type === "image" && r.status === "ready" && !m.hidden.has(r.id) && (packF === "all" || r.packId === packF));
  const out = packs.find((p) => p.id === outPack)?.id ?? body?.packId ?? "";
  const outName = packs.find((p) => p.id === out)?.name ?? "";
  const left = state.me ? imageLeft(state.me, state.usage.images, state.jobs) : 0;
  const issue = !face ? "选择 Face 图片" : !body ? "选择 Body 图片" : left < 1 ? "本月图片额度不足" : null;
  const submit = async () => {
    if (!face || !body) return;
    const r = await m.run(api.post<{ resource: Resource }>("/api/tools/faceswap", { faceId: face.id, bodyId: body.id, ...(out ? { packId: out } : {}) }));
    if (!r) return;
    m.closeSheet();
    m.toast(`FaceSwap 已加入队列 · 存入「${outName}」`, { label: "查看", fn: () => m.go("/mobile/tasks") });
  };
  const slot = (k: "face" | "body", r: Resource | undefined, label: string, role: string) => {
    const on = picks.slot === k;
    return (
      <button onClick={() => setPicks({ ...picks, slot: k })} aria-pressed={on} style={{ display: "flex", flexDirection: "column", gap: 5, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", minWidth: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: "var(--color-neutral-700)" }}>{label} · {role}</span>
        {r ? (
          <ResThumb r={r} icon={28} style={{ width: "100%", aspectRatio: "1", boxSizing: "border-box", borderRadius: 12, border: `2px solid ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}` }} />
        ) : (
          <span style={{ width: "100%", aspectRatio: "1", boxSizing: "border-box", borderRadius: 12, border: `2px ${on ? "solid" : "dashed"} ${on ? "var(--color-accent)" : "var(--color-neutral-400)"}`, background: "var(--color-surface)", color: "var(--color-neutral-600)", display: "flex", alignItems: "center", justifyContent: "center" }}><MIcon name="plus" size={22} /></span>
        )}
        <span style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r ? baseName(r.name) : `选择 ${label}`}</span>
      </button>
    );
  };
  return (
    <>
      <SheetHead title="FaceSwap" sub="把 Face 图的脸替换到 Body 图的人物身上" onClose={m.closeSheet} />
      <div className="m-scroll" style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 44px minmax(0,1fr)", gap: 6, alignItems: "center" }}>
          {slot("face", face, "Face", "提供脸部")}
          <button onClick={() => setPicks({ ...picks, face: picks.body, body: picks.face })} aria-label="交换" style={{ width: 44, height: 44, padding: 0, borderRadius: 22, border: "1px solid var(--color-divider)", background: "var(--color-surface)", color: "var(--color-accent-700)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><MIcon name="swap" size={20} /></button>
          {slot("body", body, "Body", "被换脸")}
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-accent-700)" }}>{picks.slot === "body" ? "点选下方图片作为 Body（被换脸的人物）" : "点选下方图片作为 Face（提供脸部）"}</span>
        <div className="m-hscroll">
          {[{ id: "all", name: "全部" }, ...packs].map((p) => <button key={p.id} className="m-chip" aria-pressed={packF === p.id} onClick={() => setPackF(p.id)}>{p.name}</button>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          {pool.map((r) => {
            const tag = r.id === picks.face ? "Face" : r.id === picks.body ? "Body" : null;
            return (
              <button key={r.id} onClick={() => setPicks(fsNext(picks, r.id))} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 0, border: 0, background: "none", font: "inherit", color: "inherit", textAlign: "left", minWidth: 0, cursor: "pointer" }}>
                <ResThumb r={r} icon={22} style={{ width: "100%", aspectRatio: "1", borderRadius: 10, outline: tag ? "2.5px solid var(--color-accent)" : "none", outlineOffset: 2 }}>
                  {tag && <span style={{ position: "absolute", left: 5, top: 5, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 6, background: "var(--color-accent)", color: "var(--color-surface)", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center" }}>{tag}</span>}
                </ResThumb>
                <span style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{baseName(r.name)}</span>
              </button>
            );
          })}
        </div>
        {!pool.length && <div style={{ padding: "18px 0", textAlign: "center", fontSize: 14, color: "var(--color-neutral-600)" }}>没有可用的图片</div>}
        <Rows>
          <SelectRow label="存入资源包" sub={body ? "默认存入 Body 所在资源包" : undefined} value={out} options={[...(out ? [] : [{ v: "", l: "跟随 Body" }]), ...packs.map((p) => ({ v: p.id, l: p.name }))]} onChange={setOutPack} />
        </Rows>
      </div>
      <SheetFoot line={issue ?? `输出尺寸跟随 Body · 消耗 1 张图片额度 · 剩余 ${left} 张`} lineTone={issue ? "strong" : "muted"}>
        <button className="btn btn-primary" onClick={() => void submitting.once(submit)} disabled={!!issue || submitting.busy} style={{ minHeight: 50, justifyContent: "center", fontSize: 16, gap: 6 }}><MIcon name="swap" size={18} />开始 FaceSwap</button>
      </SheetFoot>
    </>
  );
}

