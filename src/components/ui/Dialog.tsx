"use client";
import { useEffect } from "react";

type Props = { width: number; onClose: () => void; children: React.ReactNode; style?: React.CSSProperties; z?: number; corners?: boolean };

export function Dialog({ width, onClose, children, style, z = 50, corners = true }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onClick={onClose} style={{ zIndex: z }}>
      <div className="dialog blueprint" onClick={(e) => e.stopPropagation()} style={{ width: `min(${width}px,100%)`, background: "var(--color-bg)", ...style }}>
        {corners && (<><i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" /></>)}
        {children}
      </div>
    </div>
  );
}

export function Corners() {
  return (<><i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" /></>);
}
