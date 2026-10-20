"use client";
import { useState } from "react";
import { Icon } from "../ui/Icon";

/** The sign-in pages' shell: the studio mark and a centred card (design v29 style). */
export function AuthCard({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 16px", boxSizing: "border-box", background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div style={{ width: "min(400px, 100%)", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
          <div className="blueprint" style={{ width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-bg)", background: "var(--color-accent)", border: 0, borderRadius: 6 }}><Icon name="film" /></div>
          <span style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: 19 }}>H3 视频工坊</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "26px 24px", borderRadius: 10, background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h3 style={{ margin: 0, fontFamily: "var(--font-heading)" }}>{title}</h3>
            {desc && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--color-neutral-700)" }}>{desc}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Field({ label, type = "text", value, onChange, autoComplete, placeholder }: { label: string; type?: string; value: string; onChange: (v: string) => void; autoComplete?: string; placeholder?: string }) {
  return (
    <div className="field">
      <label>{label}</label>
      <input className="input" type={type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder} />
    </div>
  );
}

/** Posts a form as JSON; resolves the response body, or throws its error message. */
export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `请求失败（${res.status}）`);
  return data as T;
}

/**
 * Where to go after signing in: the page the visitor was sent away from, as a path on this site. Anything the browser
 * would resolve elsewhere (`//x`, `/\x`, `https:`…) becomes "/".
 */
export function safeNext(next: string | null, origin: string): string {
  try {
    const u = new URL(next ?? "/", origin);
    const to = u.pathname + u.search + u.hash;
    // Dot segments can normalise to "//host" (e.g. "/.//evil.com"), which the browser would read as another site.
    return u.origin === origin && !/^\/[\/\\]/.test(to) && new URL(to, origin).origin === origin ? to : "/";
  } catch {
    return "/";
  }
}
export const nextPath = (): string => safeNext(new URLSearchParams(window.location.search).get("next"), window.location.origin);

export function useSubmit(): [boolean, string, (fn: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return [busy, err, run];
}

export const errStyle: React.CSSProperties = { fontSize: 12, color: "var(--color-danger,#b4443c)" };
