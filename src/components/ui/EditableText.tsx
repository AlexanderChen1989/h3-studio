"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { insertToken } from "./insert-token";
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
  /** Filled with a function that inserts a tag at the cursor (end until the box was used) and saves at once (点击插入). */
  insertRef?: React.MutableRefObject<((text: string) => void) | null>;
};

/** Keeps the user's draft while focused / while a save is in flight; commits debounced and on blur. */
export function EditableText({ value, onCommit, multiline, delayMs = 500, emptyFallback, onDraft, insertRef, ...rest }: Props) {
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
  const el = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  /** The cursor only means something once the box has been used; before that, tags go at the end. */
  const used = useRef(false);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current === null || !el.current) return;
    el.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  if (insertRef) {
    insertRef.current = (text: string) => {
      const base = focused ? draft : shown;
      const node = el.current;
      const start = used.current && node ? Math.min(node.selectionStart ?? base.length, base.length) : base.length;
      const end = used.current && node ? Math.min(node.selectionEnd ?? start, base.length) : start;
      const next = insertToken(base, text, start, end);
      used.current = true;
      caret.current = next.caret;
      setDraft(next.value);
      onDraft?.(next.value);
      commit(next.value);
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
    ref: el,
    onFocus: () => { used.current = true; setDraft(shown); setFocused(true); },
    onBlur: () => { setFocused(false); commit(draft); },
  };
  return multiline ? <textarea {...props} /> : <input {...props} />;
}
