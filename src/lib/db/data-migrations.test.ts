import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useTempDataDir } from "@/test/env";
import * as repo from "../repo";
import { runDataMigrations } from "./data-migrations";
import { getDb } from "./index";
import { settings } from "./schema";

useTempDataDir();

describe("data migration — Fast moves to ErosMax beta6", () => {
  it("switches a saved Fast choice once; a choice made afterwards stays", () => {
    const db = getDb();
    const s0 = repo.getSettings();
    repo.saveSettings({ ...s0, workflows: { ...s0.workflows, vid_fast: { dev: "fast-fused", prod: "fast-erosmax" } } });
    db.delete(settings).where(eq(settings.key, "migration:fast-erosmax6")).run();
    runDataMigrations(db);
    expect(repo.getSettings().workflows.vid_fast).toEqual({ dev: "fast-erosmax6", prod: "fast-erosmax6" });
    const s1 = repo.getSettings();
    repo.saveSettings({ ...s1, workflows: { ...s1.workflows, vid_fast: { dev: "fast-fused", prod: "fast-fused" } } });
    runDataMigrations(db);
    expect(repo.getSettings().workflows.vid_fast).toEqual({ dev: "fast-fused", prod: "fast-fused" });
  });
});
