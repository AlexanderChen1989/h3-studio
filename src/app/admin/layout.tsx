import { AdminFrame } from "@/components/admin/AdminFrame";

export const metadata = { title: "后台管理 · H3 视频工坊" };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminFrame>{children}</AdminFrame>;
}
