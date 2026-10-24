"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { api } from "../api";
import { useWb } from "../ctx";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { pastedFiles } from "./paste";

const ACCEPT = ".png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.wav,.mp3,.m4a,.flac";

export function UploadDialog({ packId }: { packId: string }) {
  const { state, close, toast, refresh, open } = useWb();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const pack = state.packs.find((p) => p.id === packId);
  const send = async (files: FileList | File[]) => {
    const list = [...files];
    if (!list.length || status) return;
    try {
      const uploads = [];
      for (const [i, f] of list.entries()) {
        setStatus(`上传中 ${i + 1}/${list.length} · ${f.name}`);
        uploads.push(await api.upload(f));
      }
      setStatus("正在处理…");
      await api.post(`/api/packs/${packId}/resources`, { uploads });
      await refresh();
      toast(`已上传 ${list.length} 个文件`);
      close();
    } catch (e) {
      toast((e as Error).message);
      setStatus(null);
    }
  };
  const pick = () => input.current?.click();
  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    void send(pastedFiles(files, new Date()));
  });
  useEffect(() => {
    const handle = (e: ClipboardEvent) => onPaste(e);
    document.addEventListener("paste", handle);
    return () => document.removeEventListener("paste", handle);
  }, []);
  return (
    <Dialog width={520} onClose={close}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span className="dialog-title" style={{ flex: 1 }}>上传到「{pack?.name}」</span>
        <button className="btn btn-ghost btn-icon" onClick={close}><Icon name="x" /></button>
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => e.target.files && send(e.target.files)} />
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files); }}
        style={{ border: `1.5px dashed ${over ? "var(--color-accent)" : "var(--color-neutral-400)"}`, borderRadius: 8, background: over ? "var(--color-accent-100)" : "var(--color-neutral-100)", padding: "var(--space-8) var(--space-4)", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, color: "var(--color-neutral-700)", fontSize: 13, textAlign: "center" }}
      >
        <Icon name="upload" />
        {status ? <span>{status}</span> : <span>拖拽或粘贴文件到此处，或 <a href="#" onClick={(e) => { e.preventDefault(); pick(); }}>选择文件</a></span>}
        <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>图片 PNG/JPG · 视频 MP4/MOV · 音频 WAV/MP3，单个不超过 500MB</span>
      </div>
      <div style={{ fontSize: 13, color: "var(--color-neutral-700)" }}>要添加角色参考音色？<a href="#" onClick={(e) => { e.preventDefault(); open({ kind: "voiceUpload", packId }); }}>上传音色</a>（参考语音 + 逐字文本）</div>
      <div className="dialog-actions">
        <button className="btn btn-secondary" onClick={close}>取消</button>
        <button className="btn btn-primary" onClick={pick} disabled={!!status}>上传</button>
      </div>
    </Dialog>
  );
}
