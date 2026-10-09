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

/** Fast moved to ErosMax beta6 (h3director.json): switch a Fast choice saved before that, in both run modes. */
export function switchFastToErosMax6(db: Db): void {
  const row = db.select().from(settings).where(eq(settings.key, "app")).get();
  const app = row?.value as { workflows?: Record<string, unknown> } | undefined;
  if (!app?.workflows) return;
  const workflows = { ...app.workflows, vid_fast: { dev: "fast-erosmax6", prod: "fast-erosmax6" } };
  db.update(settings).set({ value: { ...app, workflows } }).where(eq(settings.key, "app")).run();
}

const MIGRATIONS: { key: string; run: (db: Db) => unknown }[] = [
  { key: "migration:unified-refs", run: unifyRefPrompts },
  { key: "migration:fast-erosmax6", run: switchFastToErosMax6 },
];
/** Data changes that SQL migrations cannot express, each run once per database. */
export function runDataMigrations(db: Db): void {
  for (const m of MIGRATIONS) {
    if (db.select().from(settings).where(eq(settings.key, m.key)).get()) continue;
    db.transaction((tx) => {
      m.run(tx as unknown as Db);
      tx.insert(settings).values({ key: m.key, value: true }).run();
    });
  }
}
