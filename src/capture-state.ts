export type WorkOrder = Record<string, unknown>;

export type CaptureSession = {
  fingerprint: string;
  pages: Map<number, WorkOrder[]>;
  total: number;
};

export type CapturedPage = {
  fingerprint: string;
  pageNo: number;
  total: number;
  workOrders: WorkOrder[];
};

export type CaptureMergeResult = {
  collectedCount: number;
  isComplete: boolean;
  pageNo: number;
  previousTotal: number | null;
  resetReason: "fingerprint" | "total" | null;
  session: CaptureSession;
  total: number;
  workOrders: WorkOrder[];
};

function normalizeFingerprintInput(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeFingerprintInput(item));
  }

  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== "page_no")
      .sort(([left], [right]) => left.localeCompare(right));
    for (const [key, item] of entries) {
      out[key] = normalizeFingerprintInput(item);
    }
    return out;
  }

  return value;
}

function flattenPages(pages: Map<number, WorkOrder[]>): WorkOrder[] {
  const out: WorkOrder[] = [];
  const entries = [...pages.entries()].sort((left, right) => left[0] - right[0]);

  for (const [, workOrders] of entries) {
    out.push(...workOrders);
  }

  return out;
}

export function createRequestFingerprint(body: Record<string, unknown>): string {
  return JSON.stringify(normalizeFingerprintInput(body));
}

export function mergeCapturedPage(current: CaptureSession | null, incoming: CapturedPage): CaptureMergeResult {
  let session = current;
  let resetReason: CaptureMergeResult["resetReason"] = null;
  let previousTotal: number | null = null;

  if (!session || session.fingerprint !== incoming.fingerprint) {
    resetReason = session ? "fingerprint" : null;
    previousTotal = session?.total ?? null;
    session = {
      fingerprint: incoming.fingerprint,
      pages: new Map<number, WorkOrder[]>(),
      total: incoming.total,
    };
  } else if (session.total !== incoming.total) {
    resetReason = "total";
    previousTotal = session.total;
    session = {
      fingerprint: incoming.fingerprint,
      pages: new Map<number, WorkOrder[]>(),
      total: incoming.total,
    };
  }

  session.pages.set(incoming.pageNo, incoming.workOrders.slice());
  const workOrders = flattenPages(session.pages);

  return {
    collectedCount: workOrders.length,
    isComplete: workOrders.length === session.total,
    pageNo: incoming.pageNo,
    previousTotal,
    resetReason,
    session,
    total: session.total,
    workOrders,
  };
}
