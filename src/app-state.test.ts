import { equal, ok } from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  appendStatusLog,
  createIdleUpdateStatus,
  createPersistedAppState,
  readPersistedAppState,
  writePersistedAppState,
} from "./app-state";

test("persisted app state can round-trip to disk", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ship-order-detail-"));
  const filePath = path.join(dir, "app-state.json");
  const initial = createPersistedAppState("2026-04-07T10:00:00.000Z", 12, 5);

  writePersistedAppState(filePath, initial);
  const loaded = readPersistedAppState(filePath);

  ok(loaded);
  equal(loaded.updatedAt, initial.updatedAt);
  equal(loaded.lastUpdateResult.orderCount, 12);
  equal(loaded.lastUpdateResult.userCount, 5);
});

test("appendStatusLog keeps only the last five lines", () => {
  let status = createIdleUpdateStatus();
  for (let index = 1; index <= 7; index += 1) {
    status = appendStatusLog(status, `line-${index}`);
  }

  equal(status.logs.length, 5);
  equal(status.logs[0], "line-3");
  equal(status.logs[4], "line-7");
  equal(status.lastMessage, "line-7");
});
