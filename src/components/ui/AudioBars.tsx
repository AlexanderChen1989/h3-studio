export function AudioBars({ peaks, progress, height, barWidth, gap = 2 }: { peaks: number[]; progress: number; height: number; barWidth?: number; gap?: number }) {
  const lit = Math.round(progress * peaks.length);
  return (
    <div style={{ display: "flex", alignItems: "center", gap, height, flex: barWidth ? "none" : 1 }}>
      {peaks.map((h, i) => (
        <span key={i} style={{ ...(barWidth ? { width: barWidth } : { flex: 1 }), height: `${Math.max(8, h * 100)}%`, background: i < lit ? "var(--color-accent)" : "var(--color-neutral-500)" }} />
      ))}
    </div>
  );
}
