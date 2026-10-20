"use client";
import { clock } from "@/lib/dims";
import { fileUrl } from "@/lib/urls";
import { api } from "../api";
import { OwnerTag } from "../Owner";
import { useWb } from "../ctx";
import { AudioBars } from "../ui/AudioBars";
import { Icon } from "../ui/Icon";
import { PrimaryButton } from "../ui/PrimaryButton";
import { useAudio } from "../ui/useAudio";
import { downsample } from "../vm";

export function VoicesView() {
  const { state, open, run, toast, lastPackId } = useWb();
  const audio = useAudio();
  const useTts = (voiceId: string) => {
    if (!lastPackId) return toast("请先创建一个资源包，TTS 结果会存入资源包");
    open({ kind: "tts", packId: lastPackId, voiceIds: [voiceId] });
  };
  const remove = (id: string, name: string) => {
    if (!confirm(`删除音色「${name}」？`)) return;
    if (audio.playingId === id) audio.stop();
    void run(api.del(`/api/voices/${id}`), `已删除音色 ${name}`);
  };
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "var(--space-8)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-4)", marginBottom: "var(--space-6)", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h6 style={{ color: "var(--color-accent-700)" }}>Voice Library · 全局</h6>
            <h2 style={{ margin: 0 }}>音色管理</h2>
            <p className="text-muted" style={{ margin: "4px 0 0", fontSize: 14 }}>上传一段对话语音与对应文字作为参考音色，任意资源包都可用它合成 TTS 音频。</p>
          </div>
          <PrimaryButton onClick={() => open({ kind: "voiceUpload" })}><Icon name="upload" />上传音色</PrimaryButton>
        </div>
        {state.voices.length === 0 ? (
          <div style={{ padding: "80px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--space-3)", color: "var(--color-neutral-600)" }}>
            <Icon name="mic" size={28} /><span>还没有音色</span>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table" style={{ minWidth: 820 }}>
              <thead><tr><th style={{ width: "20%" }}>音色</th><th style={{ width: 250 }}>参考音频</th><th>参考文本</th><th style={{ width: 80 }}>已合成</th><th style={{ width: 150 }} /></tr></thead>
              <tbody>
                {state.voices.map((v) => {
                  const playing = audio.playingId === v.id;
                  return (
                    <tr key={v.id}>
                      <td><div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 500 }}>{v.name}<OwnerTag ownerId={v.ownerId} /></div><div style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>{v.lang}</div></td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <button className="btn btn-secondary btn-icon" onClick={() => audio.toggle(v.id, fileUrl(v.refFile))} style={{ width: 30, height: 30 }}><Icon name={playing ? "pause" : "play"} size={14} /></button>
                          <AudioBars peaks={downsample(v.peaks, 24)} progress={playing ? audio.progress : 0} height={22} barWidth={2} />
                          <span style={{ fontSize: 12, color: "var(--color-neutral-600)" }}>{clock(v.durationSec)}</span>
                        </div>
                      </td>
                      <td style={{ fontSize: 13, color: "var(--color-neutral-800)" }}>“{v.refText}”</td>
                      <td style={{ fontSize: 13 }}>{v.uses} 条</td>
                      <td>
                        <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                          <button className="btn btn-ghost" onClick={() => useTts(v.id)}>用于合成</button>
                          <button className="btn btn-ghost btn-icon" onClick={() => remove(v.id, v.name)} style={{ width: 30, height: 30 }}><Icon name="trash" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
