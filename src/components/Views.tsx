"use client";
import { useWb } from "./ctx";
import { PackView } from "./packs/PackView";
import { PacksView } from "./packs/PacksView";

export function Views() {
  const { view } = useWb();
  switch (view.v) {
    case "packs": return <PacksView />;
    case "pack": return <PackView key={view.id} id={view.id} />;
    default: return <div style={{ padding: 32, color: "var(--color-neutral-600)" }}>{view.v}</div>;
  }
}
