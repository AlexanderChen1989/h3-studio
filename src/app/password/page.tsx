"use client";
import { useEffect, useState } from "react";
import { AuthCard, errStyle, Field, postJson, useSubmit } from "@/components/auth/AuthCard";
import type { User } from "@/lib/types";

/** Change your password; after a temporary password it is required before anything else. */
export default function PasswordPage() {
  const [me, setMe] = useState<User | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, err, run] = useSubmit();
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d: { user: User | null }) => (d.user ? setMe(d.user) : window.location.replace("/login?next=%2Fpassword"))).catch(() => undefined);
  }, []);
  const forced = !!me?.mustChangePassword;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (next !== again) throw new Error("两次输入的新密码不一致");
      await postJson("/api/auth/password", forced ? { next } : { current, next });
      window.location.replace("/");
    });
  };
  return (
    <AuthCard title="修改密码" desc={forced ? "你正在使用临时密码，请先设置自己的密码再继续。" : me ? `${me.name} · ${me.email}` : undefined}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {!forced && <Field label="当前密码" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />}
        <Field label="新密码（至少 8 位）" type="password" value={next} onChange={setNext} autoComplete="new-password" />
        <Field label="再输入一次新密码" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        {err && <span style={errStyle}>{err}</span>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {!forced && <a className="btn btn-secondary" href="/" style={{ textDecoration: "none" }}>取消</a>}
          <button className="btn btn-primary blueprint" type="submit" disabled={busy || (!forced && !current) || !next || !again}>{busy ? "保存中…" : "保存新密码"}</button>
        </div>
      </form>
    </AuthCard>
  );
}
