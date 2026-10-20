import { redirect } from "next/navigation";

/** /admin opens the first 后台 page. */
export default function AdminIndex() {
  redirect("/admin/configs");
}
