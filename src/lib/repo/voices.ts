import { asc, eq, sql } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { voices } from "../db/schema";
import { newId } from "../ids";
import type { Voice } from "../types";
import { visible } from "./access";

export const listVoices = (): Voice[] => getDb().select().from(voices).orderBy(asc(voices.createdAt)).all();
/** The voice, if the signed-in user may open it (design v29). */
export function getVoice(id: string): Voice | undefined {
  const v = getDb().select().from(voices).where(eq(voices.id, id)).get();
  return v && visible(v.ownerId) ? v : undefined;
}
export function createVoice(input: Omit<Voice, "id" | "uses" | "ownerId" | "createdAt"> & { id?: string }): Voice {
  const row: Voice = { uses: 0, ownerId: maybeUser()?.id ?? null, createdAt: Date.now(), ...input, id: input.id ?? newId("vo") };
  getDb().insert(voices).values(row).run();
  return row;
}
export function deleteVoice(id: string): void {
  if (getVoice(id)) getDb().delete(voices).where(eq(voices.id, id)).run();
}
export function addVoiceUses(ids: string[]): void {
  for (const id of ids) getDb().update(voices).set({ uses: sql`${voices.uses} + 1` }).where(eq(voices.id, id)).run();
}
