"use client";
import { Icon } from "../ui/Icon";
import { voiceDescThin } from "../vm";

/** Design 2026-10-24: tags that add to (or take out of) a 音色 description. */
const TAGS: [string, string[]][] = [
  ["人物", ["少女", "青年女性", "青年男性", "中年男性", "中年女性", "老人"]],
  ["质感", ["清冷", "温暖", "沙哑", "低沉", "明亮", "气声"]],
  ["语气", ["克制", "紧张", "慵懒", "坚定", "俏皮"]],
  ["语速", ["语速偏慢", "语速适中", "语速偏快"]],
];

export function toggleTag(desc: string, tag: string): string {
  if (desc.includes(tag)) return desc.replace(tag, "").replace(/，{2,}/g, "，").replace(/^，|，$/g, "");
  const d = desc.trim().replace(/[，,]$/, "");
  return d ? `${d}，${tag}` : tag;
}

/** The tag rows under a 音色描述 box (AI 设计音色, 上传音色). */
export function VoiceTags({ desc, onChange }: { desc: string; onChange: (desc: string) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
      {TAGS.map(([group, tags]) => (
        <div key={group} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ width: 30, flex: "none", fontSize: 11, color: "var(--color-neutral-600)" }}>{group}</span>
          {tags.map((t) => {
            const on = desc.includes(t);
            return (
              <button key={t} onClick={() => onChange(toggleTag(desc, t))}
                style={{ padding: "2px 10px", borderRadius: 12, border: `1px solid ${on ? "var(--color-accent)" : "var(--color-divider)"}`, background: on ? "var(--color-accent-100)" : "var(--color-surface)", color: on ? "var(--color-accent-800)" : "var(--color-neutral-800)", font: "inherit", fontSize: 12, cursor: "pointer" }}>
                {t}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Under a 音色描述 box: says when the description is too thin for H3 to keep the voice (voiceDescThin). */
export function VoiceDescHint({ desc, style }: { desc: string; style?: React.CSSProperties }) {
  const thin = voiceDescThin(desc);
  if (!thin) return null;
  return (
    <span style={{ display: "flex", alignItems: "flex-start", gap: 4, fontSize: 11, lineHeight: 1.45, color: "var(--color-danger,#b4443c)", ...style }}>
      <span style={{ flex: "none", marginTop: 1 }}><Icon name="warn" size={12} /></span>{thin}。写清性别、年龄、音高和质感，例如：二十出头的女性，中高音，音色清亮，略带鼻音。
    </span>
  );
}
