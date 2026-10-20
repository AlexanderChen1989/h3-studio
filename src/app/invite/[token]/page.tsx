import { InviteForm } from "@/components/auth/InviteForm";

/** /invite/<token>: the link an admin copied for an invited account (design v29). */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteForm token={token} />;
}
