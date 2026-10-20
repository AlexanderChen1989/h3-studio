"use client";
import { useEffect, useState } from "react";
import { AuthCard, errStyle, Field, postJson, useSubmit } from "@/components/auth/AuthCard";

/** Only while there are no accounts: the first admin, who also takes over everything made before accounts. */
export default function SetupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, err, run] = useSubmit();
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d: { needsSetup: boolean }) => { if (!d.needsSetup) window.location.replace("/login"); }).catch(() => undefined);
  }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (password !== again) throw new Error("两次输入的密码不一致");
      await postJson("/api/auth/setup", { name, email, password });
      window.location.replace("/");
    });
  };
  return (
    <AuthCard title="创建管理员账号" desc="这是第一个账号，拥有后台管理权限。现有的资源包、视频、音色都会归到这个账号下。">
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="姓名" value={name} onChange={setName} autoComplete="name" />
        <Field label="邮箱（登录账号）" type="email" value={email} onChange={setEmail} autoComplete="username" />
        <Field label="密码（至少 8 位）" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
        <Field label="再输入一次密码" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        {err && <span style={errStyle}>{err}</span>}
        <button className="btn btn-primary blueprint" type="submit" disabled={busy || !name || !email || !password || !again}>{busy ? "创建中…" : "创建并登录"}</button>
      </form>
    </AuthCard>
  );
}
