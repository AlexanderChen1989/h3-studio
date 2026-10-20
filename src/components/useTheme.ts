"use client";
import { useEffect, useState } from "react";

/** The light / dark theme on <html data-theme>, remembered in localStorage. */
export function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState("light");
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const toggle = () => {
    const t = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("h3studio-theme", t); } catch { /* storage unavailable */ }
    setTheme(t);
  };
  return [theme, toggle];
}
