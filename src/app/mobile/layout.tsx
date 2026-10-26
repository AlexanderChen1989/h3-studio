import type { Metadata, Viewport } from "next";
import { MobileShell } from "@/components/mobile/shell";
import "./mobile.css";

export const metadata: Metadata = {
  title: "H3 视频工坊",
  manifest: "/api/mobile/manifest",
  appleWebApp: { capable: true, title: "H3 视频", statusBarStyle: "default" },
};
/** Phone screens reach under the notch and the home bar; the shell pads by the safe areas. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f2f6fa" };

export default function MobileLayout({ children }: { children: React.ReactNode }) {
  return <MobileShell>{children}</MobileShell>;
}
