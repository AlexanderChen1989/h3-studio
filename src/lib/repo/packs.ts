import { asc, eq } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { packs } from "../db/schema";
import { newId } from "../ids";
import type { Pack } from "../types";
import { visible } from "./access";

export const listPacks = (): Pack[] => getDb().select().from(packs).orderBy(asc(packs.createdAt)).all();
/** The pack, if the signed-in user may open it (design v29). */
export function getPack(id: string): Pack | undefined {
  const p = getDb().select().from(packs).where(eq(packs.id, id)).get();
  return p && visible(p.ownerId) ? p : undefined;
}
export function createPack(name = "未命名资源包"): Pack {
  const row: Pack = { id: newId("pk"), name, description: "", ownerId: maybeUser()?.id ?? null, createdAt: Date.now() };
  getDb().insert(packs).values(row).run();
  return row;
}
export function updatePack(id: string, patch: Partial<Pick<Pack, "name" | "description">>): Pack | undefined {
  if (!getPack(id)) return undefined;
  if (Object.keys(patch).length) getDb().update(packs).set(patch).where(eq(packs.id, id)).run();
  return getPack(id);
}
export function deletePack(id: string): void {
  if (getPack(id)) getDb().delete(packs).where(eq(packs.id, id)).run();
}
