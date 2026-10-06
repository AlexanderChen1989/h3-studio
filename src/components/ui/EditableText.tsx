"use client";
import { useEffect, useRef, useState } from "react";
import { syncDraft } from "../vm";

type Props = {
  value: string;
  onCommit: (v: string) => Promise<unknown> | void;
  multiline?: boolean;
  delayMs?: number;
  emptyFallback?: string;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  autoFocus?: boolean;
  title?: string;
  /** Every keystroke, before the debounced commit (e.g. to send what is typed along with an AI request). */
  onDraft?: (v: string) => void;
  /** Filled with a function that appends text to what is typed and saves at once (点击插入, design v18). */
  appendRef?: React.MutableRefObject<((text: string) => void) | null>;
};

/** Keeps the user's draft while focused / while a save is in flight; commits debounced and on blur. */
export function EditableText({ value, onCommit, multiline, delayMs = 500, emptyFallback, onDraft, appendRef, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    if (pending !== null && value === pending) setPending(null);
  }, [value, pending]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const shown = syncDraft({ focused, draft, incoming: value, pending });

  const commit = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    const next = !v.trim() && emptyFallback ? emptyFallback : v;
    if (next === latest.current) return;
    setPending(next);
    Promise.resolve(onCommit(next)).catch(() => setPending(null));
  };
  if (appendRef) {
    appendRef.current = (text: string) => {
      const base = focused ? draft : shown;
      const next = `${base}${base && !/\s$/.test(base) ? " " : ""}${text} `;
      setDraft(next);
      onDraft?.(next);
      commit(next);
    };
  }
  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setDraft(v);
    onDraft?.(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { if (v.trim() || !emptyFallback) commit(v); }, delayMs);
  };
  const props = {
    ...rest,
    value: shown,
    onChange,
    onFocus: () => { setDraft(shown); setFocused(true); },
    onBlur: () => { setFocused(false); commit(draft); },
  };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}
