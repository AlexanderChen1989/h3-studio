import { asc, eq, sql } from "drizzle-orm";
import { maybeUser } from "../auth/context";
import { getDb } from "../db";
import { voices } from "../db/schema";
import { newId } from "../ids";
import type { Voice } from "../types";

export const listVoices = (): Voice[] => getDb().select().from(voices).orderBy(asc(voices.createdAt)).all();
export const getVoice = (id: string): Voice | undefined => getDb().select().from(voices).where(eq(voices.id, id)).get();
export function createVoice(input: Omit<Voice, "id" | "uses" | "createdAt"> & { id?: string }): Voice {
  const row: Voice = { uses: 0, createdAt: Date.now(), ...input, id: input.id ?? newId("vo") };
  getDb().insert(voices).values({ ...row, ownerId: maybeUser()?.id ?? null }).run();
  return row;
}
export function deleteVoice(id: string): void {
  getDb().delete(voices).where(eq(voices.id, id)).run();
}
export function addVoiceUses(ids: string[]): void {
  for (const id of ids) getDb().update(voices).set({ uses: sql`${voices.uses} + 1` }).where(eq(voices.id, id)).run();
}
