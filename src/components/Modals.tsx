"use client";
import { useWb } from "./ctx";
import { PreviewDialog } from "./packs/PreviewDialog";
import { UploadDialog } from "./packs/UploadDialog";

export function Modals() {
  const { modal } = useWb();
  if (!modal) return null;
  switch (modal.kind) {
    case "preview": return <PreviewDialog resId={modal.resId} />;
    case "upload": return <UploadDialog packId={modal.packId} />;
    default: return null;
  }
}
