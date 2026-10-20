"use client";
import { useWb, type View } from "./ctx";

/** 所属用户: whose item it is, shown while an admin views everyone's or another user's content (design v29). */
export function OwnerTag({ ownerId }: { ownerId: string | null }) {
  const { state } = useWb();
  if (state.scope === "me") return null;
  const name = ownerId ? state.owners[ownerId] ?? "已删除的用户" : "未归属";
  return <span className="tag tag-outline" title="所属用户" style={{ fontSize: 10, padding: "0 6px", flex: "none" }}>{name}</span>;
}

/** 查看范围 (admins): one's own content, everyone's, or one user's; kept in the h3v_scope cookie. */
export function ScopeSelect() {
  const { state, view, go, refresh } = useWb();
  const others = Object.entries(state.owners).filter(([id]) => id !== state.me?.id);
  const pick = async (scope: string) => {
    document.cookie = `h3v_scope=${encodeURIComponent(scope)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    // A video or pack that is open may not be in the new scope: back to its list.
    const back: Partial<Record<View["v"], View>> = { video: { v: "videos" }, pack: { v: "packs" } };
    const to = back[view.v];
    if (to) go(to);
    await refresh();
  };
  return (
    <select className="input" value={state.scope} onChange={(e) => void pick(e.target.value)} title="查看范围（仅管理员）"
      style={{ minHeight: 30, height: 30, padding: "2px 6px", fontSize: 12, width: "auto", borderColor: state.scope === "me" ? "var(--color-divider)" : "var(--color-accent)" }}>
      <option value="me">查看：我的</option>
      <option value="all">查看：全部</option>
      {others.map(([id, name]) => <option key={id} value={id}>查看：{name}</option>)}
    </select>
  );
}
