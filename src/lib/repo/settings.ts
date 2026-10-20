import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { settings } from "../db/schema";

function read<T>(key: string): T | undefined {
  return getDb().select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined;
}
function write(key: string, value: unknown): void {
  getDb().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function getClientId(): string {
  const id = read<string>("clientId");
  if (id) return id;
  const fresh = `h3v-${randomUUID()}`;
  write("clientId", fresh);
  return fresh;
}
