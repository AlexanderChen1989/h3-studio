import { route, UserError } from "@/lib/http";
import { getTake, getWorkflowGraph } from "@/lib/repo";

/** 工作流 JSON (2026-10-28): the ComfyUI API graph that made a take, as a download (ComfyUI opens it as is). */
export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const take = getTake((await ctx.params).id);
  const graph = take?.workflowGraph ? getWorkflowGraph(take.workflowGraph) : undefined;
  if (!take || !graph) throw new UserError("这个版本没有保存工作流", 404);
  const name = `${(take.workflowName ?? "workflow").replace(/[\\/]/g, "-")} ${take.id}.json`;
  return new Response(JSON.stringify(graph, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8", "cache-control": "private, no-cache",
      "content-disposition": `attachment; filename="workflow-${take.id}.json"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});
