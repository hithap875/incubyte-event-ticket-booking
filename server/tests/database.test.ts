import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase } from "../src/database.js";

describe("database migrations", () => {
  let directory: string;

  afterEach(() => {
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it("adds the thumbnail column to an existing event table", () => {
    directory = mkdtempSync(join(tmpdir(), "event-booking-migration-"));
    const filePath = join(directory, "events.sqlite");
    const legacy = new Database(filePath);
    legacy.exec(`
      CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_code TEXT NOT NULL COLLATE NOCASE UNIQUE,
        name TEXT NOT NULL,
        venue TEXT NOT NULL,
        category TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        ticket_price REAL NOT NULL,
        seats_available INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    legacy.close();

    const migrated = createDatabase(filePath);
    const columns = migrated.pragma("table_info(events)") as { name: string }[];

    expect(columns.some((column) => column.name === "image_url")).toBe(true);
    migrated.close();
  });
});
