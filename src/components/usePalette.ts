"use client";
import { useEffect, useState } from "react";
import { normalizePalette, PALETTE_KEY, type PaletteId } from "@/lib/palette";

/** 主题配色: the palette on <html data-palette> (absent for the default), remembered in localStorage (lib/palette). */
export function usePalette(): [PaletteId, (p: PaletteId) => void] {
  const [palette, setPalette] = useState<PaletteId>("blue");
  useEffect(() => { setPalette(normalizePalette(document.documentElement.dataset.palette)); }, []);
  const choose = (p: PaletteId) => {
    const root = document.documentElement;
    if (p === "blue") delete root.dataset.palette;
    else root.dataset.palette = p;
    try { localStorage.setItem(PALETTE_KEY, p); } catch { /* storage unavailable */ }
    setPalette(p);
  };
  return [palette, choose];
}
