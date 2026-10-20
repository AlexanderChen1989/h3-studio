import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { dataDir } from "../files";
import { runDataMigrations } from "./data-migrations";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;
type Holder = { dir: string; db: Db; sqlite: Database.Database };
const g = globalThis as unknown as { __h3vDb?: Holder };

export function getDb(): Db {
  const dir = path.resolve(dataDir());
  if (g.__h3vDb?.dir === dir) return g.__h3vDb.db;
  closeDb();
  fs.mkdirSync(dir, { recursive: true });
  const sqlite = new Database(path.join(dir, "app.sqlite"));
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  runDataMigrations(db);
  g.__h3vDb = { dir, db, sqlite };
  return db;
}

export function closeDb(): void {
  g.__h3vDb?.sqlite.close();
  g.__h3vDb = undefined;
}
/** Runs `fn` in one SQLite transaction; repo calls inside share it (one connection, synchronous). */
export const atomically = <T>(fn: () => T): T => getDb().transaction(() => fn());
