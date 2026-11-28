// scheduler.test.js — automatic backups follow the setting.
// This one calls the backup code directly (no server), on a throwaway database.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { TEST_ENV, removeDir } from "./support/harness.js";

let dir, db, audit, backup, settings;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-sched-"));
  Object.assign(process.env, TEST_ENV, { DB_PATH: path.join(dir, "auth.db") });
  db = (await import("../db.js")).default;
  audit = await import("../audit.js");
  backup = await import("../backup.js");
  settings = await import("../settings.js");
});
after(() => {
  db.close();
  audit.closeAudit();
  removeDir(dir);
});

describe("scheduled backups", () => {
  it("do nothing while the interval is 0 (off)", () => {
    settings.saveSettings({ backup_interval_minutes: 0 });
    assert.equal(backup.runScheduledBackup(), null);
    assert.equal(backup.listBackups().length, 0);
  });

  it("run when the interval has passed, not before", () => {
    settings.saveSettings({ backup_interval_minutes: 60 });
    const t0 = Date.now();
    const first = backup.runScheduledBackup(t0);
    assert.equal(first.trigger, "scheduled");
    assert.equal(first.createdBy, "system");
    assert.equal(backup.runScheduledBackup(t0 + 30 * 60_000), null); // 30 min later: too soon
    assert.ok(backup.runScheduledBackup(Date.now() + 61 * 60_000)); // 61 min later: due
    assert.equal(backup.listBackups().length, 2);
  });
});
