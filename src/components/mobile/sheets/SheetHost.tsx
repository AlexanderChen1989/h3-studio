"use client";
import { useM } from "../shell";
import { AdminSheet } from "./AdminSheet";
import { AiImageSheet } from "./AiImageSheet";
import { DefaultsSheet } from "./DefaultsSheet";
import { FaceSwapSheet } from "./FaceSwapSheet";
import { HistSheet } from "./HistSheet";
import { NewPackSheet, PackMoreSheet, PreviewSheet, UploadSheet } from "./PackSheets";
import { PickSheet } from "./PickSheet";
import { PostSheet } from "./PostSheet";
import { QuotaSheet } from "./QuotaSheet";
import { RecordSheet } from "./RecordSheet";
import { RwOptSheet } from "./RwOptSheet";
import { SpecSheet } from "./SpecSheet";
import { MemorySheet, SegMoreSheet, StaleSheet } from "./SegSheets";
import { ExportSheet, LinkSheet, VideoMoreSheet } from "./VideoSheets";
import { VoiceDesignSheet } from "./VoiceDesignSheet";
import { VoiceSheet } from "./VoiceSheet";
import { VoiceUploadSheet } from "./VoiceUploadSheet";

/** The bottom sheet frame (design sheetOn): dimmed backdrop, grabber, at most 90 % high; tapping outside closes it. */
export function SheetHost() {
  const { sheet, closeSheet } = useM();
  if (!sheet) return null;
  return (
    <div onClick={closeSheet} style={{ position: "absolute", inset: 0, zIndex: 80, background: "color-mix(in srgb,#0b1118 42%,transparent)", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div role="dialog" onClick={(e) => e.stopPropagation()} style={{ maxHeight: "90%", display: "flex", flexDirection: "column", background: "var(--color-bg)", borderRadius: "18px 18px 0 0", boxShadow: "var(--shadow-lg)", paddingBottom: "max(env(safe-area-inset-bottom), 8px)", overflow: "hidden" }}>
        <div style={{ flex: "none", display: "flex", justifyContent: "center", padding: "8px 0 4px" }}><span style={{ width: 38, height: 5, borderRadius: 3, background: "var(--color-neutral-300)" }} /></div>
        {sheet.k === "videoMore" && <VideoMoreSheet videoId={sheet.videoId} />}
        {sheet.k === "link" && <LinkSheet videoId={sheet.videoId} />}
        {sheet.k === "export" && <ExportSheet videoId={sheet.videoId} />}
        {sheet.k === "spec" && <SpecSheet videoId={sheet.videoId} />}
        {sheet.k === "post" && <PostSheet videoId={sheet.videoId} />}
        {sheet.k === "segMore" && <SegMoreSheet segId={sheet.segId} />}
        {sheet.k === "stale" && <StaleSheet segId={sheet.segId} />}
        {sheet.k === "hist" && <HistSheet segId={sheet.segId} />}
        {sheet.k === "rwopt" && <RwOptSheet segId={sheet.segId} />}
        {sheet.k === "memory" && <MemorySheet segId={sheet.segId} risk={sheet.risk} orig={sheet.orig} />}
        {sheet.k === "pick" && <PickSheet segId={sheet.segId} slot={sheet.slot} />}
        {sheet.k === "voice" && <VoiceSheet segId={sheet.segId} resId={sheet.resId} />}
        {sheet.k === "record" && <RecordSheet key={`${sheet.packId}:${sheet.bind?.resId ?? ""}`} packId={sheet.packId} bind={sheet.bind} back={sheet.back} />}
        {sheet.k === "vdesign" && <VoiceDesignSheet key={`${sheet.packId}:${sheet.bind?.resId ?? ""}`} packId={sheet.packId} bind={sheet.bind} />}
        {sheet.k === "vupload" && <VoiceUploadSheet key={`${sheet.packId}:${sheet.bind?.resId ?? ""}`} packId={sheet.packId} bind={sheet.bind} />}
        {sheet.k === "upload" && <UploadSheet packId={sheet.packId} />}
        {sheet.k === "newPack" && <NewPackSheet />}
        {sheet.k === "ai" && <AiImageSheet packId={sheet.packId} />}
        {sheet.k === "faceswap" && <FaceSwapSheet />}
        {sheet.k === "packMore" && <PackMoreSheet packId={sheet.packId} />}
        {sheet.k === "preview" && <PreviewSheet key={sheet.resId} resId={sheet.resId} back={sheet.back} />}
        {sheet.k === "quota" && <QuotaSheet />}
        {sheet.k === "defaults" && <DefaultsSheet />}
        {sheet.k === "admin" && <AdminSheet />}
      </div>
    </div>
  );
}
