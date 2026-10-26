import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Workbench } from "@/components/Workbench";
import { UI_COOKIE, wantsMobile } from "@/lib/ui-mode";

/** The desktop workbench; a phone goes to /mobile unless this device chose 电脑版 (h3v-ui=desktop). */
export default async function Page() {
  const [h, c] = await Promise.all([headers(), cookies()]);
  if (wantsMobile(h.get("user-agent") ?? "", c.get(UI_COOKIE)?.value)) redirect("/mobile");
  return <Workbench />;
}
