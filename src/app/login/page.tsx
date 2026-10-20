"use client";
import { useEffect, useState } from "react";
import { AuthCard, errStyle, Field, nextPath, postJson, useSubmit } from "@/components/auth/AuthCard";
import type { User } from "@/lib/types";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, err, run] = useSubmit();
  useEffect(() => {
    // No accounts yet: the first admin is created on /setup. Already signed in: straight back.
    fetch("/api/auth/me").then((r) => r.json()).then((d: { needsSetup: boolean; user: User | null }) => {
      if (d.needsSetup) window.location.replace("/setup");
      else if (d.user) window.location.replace(d.user.mustChangePassword ? "/password" : nextPath());
    }).catch(() => undefined);
  }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { user } = await postJson<{ user: User }>("/api/auth/login", { email, password });
      window.location.replace(user.mustChangePassword ? "/password" : nextPath());
    });
  };
  return (
    <AuthCard title="登录" desc="使用管理员为你开通的邮箱和密码登录。">
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="邮箱" type="email" value={email} onChange={setEmail} autoComplete="username" placeholder="name@example.com" />
        <Field label="密码" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        {err && <span style={errStyle}>{err}</span>}
        <button className="btn btn-primary blueprint" type="submit" disabled={busy || !email || !password}>{busy ? "登录中…" : "登录"}</button>
      </form>
    </AuthCard>
  );
}
