import { eq } from "drizzle-orm";
import { toUnifiedRefs } from "../prompt-tags";
import type { Db } from "./index";
import { segments, settings, subjects } from "./schema";

/**
 * Design v19 numbers 全局主体 and segment references as one @N sequence. Prompts written before it used `#n` for the
 * n-th ticked subject and `@n` for the n-th reference; rewrite those 引用 prompts once. Returns how many changed.
 */
export function unifyRefPrompts(db: Db): number {
  let changed = 0;
  for (const s of db.select().from(segments).all()) {
    if (s.mode !== "ref" || !s.subj.length) continue;
    const own = new Set(db.select({ id: subjects.id }).from(subjects).where(eq(subjects.videoId, s.videoId)).all().map((j) => j.id));
    const prompt = toUnifiedRefs(s.prompt, s.subj.filter((id) => own.has(id)).length, s.refs.length);
    if (prompt === s.prompt) continue;
    db.update(segments).set({ prompt }).where(eq(segments.id, s.id)).run();
    changed++;
  }
  return changed;
}

const DONE = "migration:unified-refs";
/** Data changes that SQL migrations cannot express, each run once per database. */
export function runDataMigrations(db: Db): void {
  if (db.select().from(settings).where(eq(settings.key, DONE)).get()) return;
  db.transaction((tx) => {
    unifyRefPrompts(tx as unknown as Db);
    tx.insert(settings).values({ key: DONE, value: true }).run();
  });
}
