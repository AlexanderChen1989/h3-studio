import type { CapKey } from "@/lib/run-mode";
import type { Modal } from "../ctx";
import type { IconName } from "../ui/Icon";

/** 功能 page: standalone ComfyUI workflow apps that read from and write to packs. */
export const TOOLS: { id: string; name: string; icon: IconName; cap: CapKey; desc: string; io: string; modal: Modal }[] = [
  { id: "faceswap", name: "FaceSwap", icon: "image", cap: "faceswap", desc: "把一张图的脸部替换到另一张图的人物身上，结果存回 Body 所在资源包", io: "2 张图片 → 1 张图片", modal: { kind: "faceswap" } },
];
