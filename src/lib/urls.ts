export const fileUrl = (rel: string | null | undefined): string | null =>
  rel ? `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}` : null;
export const downloadUrl = (rel: string, name: string): string => `${fileUrl(rel)}?dl=1&name=${encodeURIComponent(name)}`;
/** 工作流 JSON (2026-10-28): the ComfyUI graph that made a take, when it was kept. */
export const takeWorkflowUrl = (t: { id: string; workflowGraph: string | null }): string | null => (t.workflowGraph ? `/api/takes/${t.id}/workflow` : null);
