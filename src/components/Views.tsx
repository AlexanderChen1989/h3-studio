"use client";
import { useWb } from "./ctx";
import { PackView } from "./packs/PackView";
import { PacksView } from "./packs/PacksView";
import { VideoEditor } from "./videos/VideoEditor";
import { VideosView } from "./videos/VideosView";
import { VoicesView } from "./voices/VoicesView";

export function Views() {
  const { view } = useWb();
  switch (view.v) {
    case "packs": return <PacksView />;
    case "pack": return <PackView key={view.id} id={view.id} />;
    case "voices": return <VoicesView />;
    case "video": return <VideoEditor key={view.id} id={view.id} segId={view.seg} />;
    default: return <VideosView />;
  }
}
