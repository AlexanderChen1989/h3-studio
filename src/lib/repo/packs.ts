import { asc, eq } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { packs } from "../db/schema";
import { newId } from "../ids";
import type { Pack } from "../types";

export const listPacks = (): Pack[] => getDb().select().from(packs).orderBy(asc(packs.createdAt)).all();
export const getPack = (id: string): Pack | undefined => getDb().select().from(packs).where(eq(packs.id, id)).get();
export function createPack(name = "未命名资源包"): Pack {
  const row: Pack = { id: newId("pk"), name, description: "", createdAt: Date.now() };
  getDb().insert(packs).values({ ...row, ownerId: maybeUser()?.id ?? null }).run();
  return row;
}
export function updatePack(id: string, patch: Partial<Pick<Pack, "name" | "description">>): Pack | undefined {
  if (Object.keys(patch).length) getDb().update(packs).set(patch).where(eq(packs.id, id)).run();
  return getPack(id);
}
export function deletePack(id: string): void {
  getDb().delete(packs).where(eq(packs.id, id)).run();
}
