/**
 * The 员工移动端 Web App manifest: added to a phone's home screen it opens /mobile full screen. Plain and public on
 * purpose — browsers fetch manifests without cookies, and /api is outside the sign-in redirect.
 */
export function GET(): Response {
  return Response.json(
    { name: "H3 视频工坊", short_name: "H3 视频", start_url: "/mobile", scope: "/mobile", display: "standalone", background_color: "#f2f6fa", theme_color: "#f2f6fa", icons: [] },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
