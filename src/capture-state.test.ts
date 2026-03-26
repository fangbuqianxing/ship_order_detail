import { deepStrictEqual, equal } from "node:assert/strict";
import test from "node:test";
import { createRequestFingerprint, mergeCapturedPage, type CaptureSession } from "./capture-state";

test("createRequestFingerprint ignores page_no and sorts keys", () => {
  const left = createRequestFingerprint({
    b: 2,
    page_no: 1,
    nested: {
      y: [3, 1],
      x: true,
    },
  });
  const right = createRequestFingerprint({
    nested: {
      x: true,
      y: [3, 1],
    },
    page_no: 99,
    b: 2,
  });

  equal(left, right);
});

test("first page initializes capture session", () => {
  const merged = mergeCapturedPage(null, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 3,
    workOrders: [{ id: "A" }, { id: "B" }],
  });

  equal(merged.resetReason, null);
  equal(merged.total, 3);
  equal(merged.collectedCount, 2);
  equal(merged.isComplete, false);
  deepStrictEqual(merged.workOrders, [{ id: "A" }, { id: "B" }]);
});

test("same page overwrites previous data", () => {
  const first = mergeCapturedPage(null, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 2,
    workOrders: [{ id: "A" }],
  });

  const second = mergeCapturedPage(first.session, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 2,
    workOrders: [{ id: "B" }, { id: "C" }],
  });

  deepStrictEqual(second.workOrders, [{ id: "B" }, { id: "C" }]);
  equal(second.collectedCount, 2);
  equal(second.isComplete, true);
});

test("total change resets previous pages", () => {
  const first = mergeCapturedPage(null, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 4,
    workOrders: [{ id: "A" }, { id: "B" }],
  });
  const session: CaptureSession = first.session;

  const second = mergeCapturedPage(session, {
    fingerprint: "fp-1",
    pageNo: 2,
    total: 3,
    workOrders: [{ id: "C" }],
  });

  equal(second.resetReason, "total");
  equal(second.previousTotal, 4);
  deepStrictEqual(second.workOrders, [{ id: "C" }]);
  equal(second.collectedCount, 1);
});

test("fingerprint change starts a new session", () => {
  const first = mergeCapturedPage(null, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 2,
    workOrders: [{ id: "A" }],
  });

  const second = mergeCapturedPage(first.session, {
    fingerprint: "fp-2",
    pageNo: 1,
    total: 1,
    workOrders: [{ id: "Z" }],
  });

  equal(second.resetReason, "fingerprint");
  equal(second.previousTotal, 2);
  deepStrictEqual(second.workOrders, [{ id: "Z" }]);
  equal(second.isComplete, true);
});

test("pages flatten in page number order and complete on exact total", () => {
  const first = mergeCapturedPage(null, {
    fingerprint: "fp-1",
    pageNo: 2,
    total: 3,
    workOrders: [{ id: "C" }],
  });

  const second = mergeCapturedPage(first.session, {
    fingerprint: "fp-1",
    pageNo: 1,
    total: 3,
    workOrders: [{ id: "A" }, { id: "B" }],
  });

  deepStrictEqual(second.workOrders, [{ id: "A" }, { id: "B" }, { id: "C" }]);
  equal(second.collectedCount, 3);
  equal(second.isComplete, true);
});
