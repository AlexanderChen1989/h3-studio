"use client";
import { useState } from "react";
import { useWb } from "../ctx";
import { copyText } from "./clipboard";
import { Icon } from "./Icon";

/** Copies a text (a prompt) and shows a check for a moment; a failed copy is reported with a toast. Sits in a relative box's top-right corner. */
export function CopyButton({ text, what }: { text: string; what: string }) {
  const { toast } = useWb();
  const [done, setDone] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) return toast(`复制${what}失败`);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button className="btn btn-ghost btn-icon" onClick={copy} title={done ? "已复制" : `复制${what}`} aria-label={`复制${what}`} style={{ position: "absolute", top: 3, right: 3, width: 28, height: 28, minHeight: 0 }}>
      <Icon name={done ? "check" : "copy"} size={15} />
    </button>
  );
}
