import { count, eq } from "drizzle-orm";
import { getDb } from "../db";
import { users } from "../db/schema";
import { newId } from "../ids";
import type { Role, User, UserStatus } from "../types";

type Row = typeof users.$inferSelect;
const pub = ({ passwordHash: _hash, ...u }: Row): User => u;

export type NewUser = {
  name: string; email: string; role: Role; status: UserStatus; passwordHash?: string | null; mustChangePassword?: boolean;
  quotaVideoSec?: number; quotaImages?: number;
};
/** Emails are stored lower-case; a second account with the same email throws. */
export function createUser(input: NewUser): User {
  const row: Row = {
    id: newId("us"), name: input.name.trim(), email: input.email.trim().toLowerCase(), role: input.role, status: input.status,
    passwordHash: input.passwordHash ?? null, mustChangePassword: input.mustChangePassword ?? false,
    quotaVideoSec: input.quotaVideoSec ?? 300, quotaImages: input.quotaImages ?? 200, createdAt: Date.now(), lastLoginAt: null,
  };
  getDb().insert(users).values(row).run();
  return pub(row);
}
export function getUser(id: string): User | undefined {
  const r = getDb().select().from(users).where(eq(users.id, id)).get();
  return r && pub(r);
}
export function getUserByEmail(email: string): User | undefined {
  const r = getDb().select().from(users).where(eq(users.email, email.trim().toLowerCase())).get();
  return r && pub(r);
}
export const listUsers = (): User[] => getDb().select().from(users).all().map(pub);
export const countUsers = (): number => getDb().select({ n: count() }).from(users).get()!.n;
export const userPasswordHash = (id: string): string | null => getDb().select({ h: users.passwordHash }).from(users).where(eq(users.id, id)).get()?.h ?? null;
/** Removes the account; its sessions and invites go with it (FK cascade). Move its content away first. */
export function deleteUser(id: string): void {
  getDb().delete(users).where(eq(users.id, id)).run();
}
export function updateUser(id: string, patch: Partial<Omit<Row, "id" | "createdAt">>): User | undefined {
  if (Object.keys(patch).length) getDb().update(users).set(patch).where(eq(users.id, id)).run();
  return getUser(id);
}
