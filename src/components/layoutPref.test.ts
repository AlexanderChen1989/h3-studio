import { beforeEach, describe, expect, it } from "vitest";
import { getLayout, setLayout, subscribeLayout } from "./layoutPref";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
});

describe("编辑器布局 as an appearance setting (2026-10-31)", () => {
  it("is B until chosen; an unknown stored value reads as B", () => {
    expect(getLayout()).toBe("B");
    store.set("h3studio-layout", JSON.stringify("Z"));
    expect(getLayout()).toBe("B");
  });
  it("a choice made in the avatar menu is remembered and reaches the open editor at once", () => {
    const seen: string[] = [];
    const off = subscribeLayout(() => seen.push(getLayout()));
    setLayout("C");
    expect(seen).toEqual(["C"]);
    expect(store.get("h3studio-layout")).toBe(JSON.stringify("C"));
    off();
    setLayout("A");
    expect(seen).toEqual(["C"]);
    expect(getLayout()).toBe("A");
  });
});
