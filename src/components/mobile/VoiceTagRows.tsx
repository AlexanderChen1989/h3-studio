import { toggleTag } from "../voices/VoiceTags";

/** The design's 音色描述 tags (VTAGS): one tap adds or removes a word. */
export const VOICE_TAGS: [string, string[]][] = [
  ["人物", ["少女", "青年女性", "青年男性", "中年男性", "中年女性", "老人", "儿童"]],
  ["质感", ["清冷", "温暖", "沙哑", "低沉", "明亮", "气声"]],
  ["语气", ["克制", "紧张", "慵懒", "坚定", "俏皮"]],
  ["语速", ["语速偏慢", "语速适中", "语速偏快"]],
];
/** The line read aloud for a recording, and AI 设计音色's default 试听文本 (design REC_TEXT). */
export const REC_TEXT = "夜色压低了整座城市，雨声把所有脚步都藏了起来。";

/** Tag rows under a 音色描述 field (录制, 上传, AI 设计). */
export function VoiceTagRows({ desc, onChange }: { desc: string; onChange: (d: string) => void }) {
  return (
    <>
      {VOICE_TAGS.map(([g, tags]) => (
        <div key={g} className="m-hscroll" style={{ alignItems: "center" }}>
          <span style={{ flex: "none", width: 30, fontSize: 11, color: "var(--color-neutral-600)" }}>{g}</span>
          {tags.map((t) => <button key={t} className="m-chip" aria-pressed={desc.includes(t)} onClick={() => onChange(toggleTag(desc, t))} style={{ height: 34, padding: "0 12px", fontWeight: 600 }}>{t}</button>)}
        </div>
      ))}
    </>
  );
}
