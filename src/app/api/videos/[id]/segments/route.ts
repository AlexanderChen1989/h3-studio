import { json, route } from "@/lib/http";
import { addSegmentWithDefaults } from "@/lib/ops";

export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => json({ segment: addSegmentWithDefaults((await ctx.params).id) }));
