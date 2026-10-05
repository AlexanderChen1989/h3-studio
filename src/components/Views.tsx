"use client";
import { useWb } from "./ctx";

/** Routes the active view; filled in by the packs / videos / voices tasks. */
export function Views() {
  const { view } = useWb();
  return <div style={{ padding: 32, color: "var(--color-neutral-600)" }}>{view.v}</div>;
}
