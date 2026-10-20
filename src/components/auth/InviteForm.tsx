"use client";
import { useEffect, useState } from "react";
import { AuthCard, errStyle, Field, postJson, useSubmit } from "./AuthCard";

/** 接受邀请: set a password for the invited account; it is switched on and signed in. */
export function InviteForm({ token }: { token: string }) {
  const [who, setWho] = useState<{ name: string; email: string } | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, err, run] = useSubmit();
  const path = `/api/auth/invite/${encodeURIComponent(token)}`;
  useEffect(() => {
    fetch(path).then((r) => (r.ok ? r.json() : null)).then(setWho).catch(() => setWho(null));
  }, [path]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (password !== again) throw new Error("两次输入的密码不一致");
      await postJson(path, { password });
      window.location.replace("/");
    });
  };
  if (who === undefined) return <AuthCard title="接受邀请">{null}</AuthCard>;
  if (!who) {
    return (
      <AuthCard title="邀请链接无效" desc="这个链接已经用过、已过期（7 天），或者管理员重新发送了邀请。请联系管理员要一个新的链接。">
        <a className="btn btn-secondary" href="/login" style={{ textDecoration: "none", alignSelf: "flex-start" }}>去登录</a>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={`欢迎，${who.name}`} desc={`为账号 ${who.email} 设置登录密码，设置后即可使用。`}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="密码（至少 8 位）" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
        <Field label="再输入一次密码" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
        {err && <span style={errStyle}>{err}</span>}
        <button className="btn btn-primary blueprint" type="submit" disabled={busy || !password || !again}>{busy ? "设置中…" : "设置密码并进入"}</button>
      </form>
    </AuthCard>
  );
}
