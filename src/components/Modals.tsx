"use client";
import { useWb } from "./ctx";
import { ImageGenDialog } from "./packs/ImageGenDialog";
import { PreviewDialog } from "./packs/PreviewDialog";
import { TtsDialog } from "./packs/TtsDialog";
import { UploadDialog } from "./packs/UploadDialog";
import { SettingsDialog } from "./settings/SettingsDialog";
import { FaceSwapDialog } from "./tools/FaceSwapDialog";
import { ExportDialog } from "./videos/ExportDialog";
import { HistoryDialog } from "./videos/HistoryDialog";
import { SubjectsDialog } from "./videos/SubjectsDialog";
import { LinkPacksDialog } from "./videos/LinkPacksDialog";
import { OutputDialog } from "./videos/OutputDialog";
import { PostDialog } from "./videos/PostDialog";
import { VoiceUploadDialog } from "./voices/VoiceUploadDialog";

export function Modals() {
  const { modal } = useWb();
  if (!modal) return null;
  switch (modal.kind) {
    case "preview": return <PreviewDialog resId={modal.resId} />;
    case "upload": return <UploadDialog packId={modal.packId} />;
    case "imageGen": return <ImageGenDialog packId={modal.packId} />;
    case "export": return <ExportDialog videoId={modal.videoId} />;
    case "settings": return <SettingsDialog tab={modal.tab} />;
    case "link": return <LinkPacksDialog videoId={modal.videoId} />;
    case "output": return <OutputDialog videoId={modal.videoId} />;
    case "post": return <PostDialog videoId={modal.videoId} />;
    case "voiceUpload": return <VoiceUploadDialog />;
    case "faceswap": return <FaceSwapDialog />;
    case "hist": return <HistoryDialog segId={modal.segId} />;
    case "subj": return <SubjectsDialog videoId={modal.videoId} />;
    case "tts": return <TtsDialog packId={modal.packId} voiceIds={modal.voiceIds} />;
    default: return null;
  }
}
