export type Link = [string, number];
export type GraphNode = { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } };
export type Workflow = Record<string, GraphNode>;
export type Graph = { workflow: Workflow; samplerNode: string };
