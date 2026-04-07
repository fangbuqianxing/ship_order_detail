import fs from "node:fs";
import path from "node:path";

export type PersistedUpdateResult = {
  status: "idle" | "running" | "success" | "failed";
  message: string;
  startedAt: string | null;
  finishedAt: string | null;
  orderCount: number | null;
  userCount: number | null;
};

export type PersistedAppState = {
  updatedAt: string | null;
  isUpdating: boolean;
  lastUpdateResult: PersistedUpdateResult;
  lastErrorSummary: string | null;
};

export type UpdateStatus = {
  state: "idle" | "running" | "success" | "error";
  isUpdating: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  capturedOrderCount: number;
  totalOrderCount: number | null;
  logs: string[];
  lastMessage: string;
  lastErrorSummary: string | null;
};

export function createPersistedAppState(updatedAt: string | null, orderCount: number, userCount: number): PersistedAppState {
  return {
    updatedAt,
    isUpdating: false,
    lastUpdateResult: {
      status: "success",
      message: "数据已加载",
      startedAt: null,
      finishedAt: updatedAt,
      orderCount,
      userCount,
    },
    lastErrorSummary: null,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function readPersistedAppState(filePath: string): PersistedAppState | null {
  if (!fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!isObject(parsed)) return null;

    const lastUpdateResultRaw = isObject(parsed.lastUpdateResult) ? parsed.lastUpdateResult : {};
    return {
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      isUpdating: Boolean(parsed.isUpdating),
      lastUpdateResult: {
        status:
          lastUpdateResultRaw.status === "idle" ||
          lastUpdateResultRaw.status === "running" ||
          lastUpdateResultRaw.status === "success" ||
          lastUpdateResultRaw.status === "failed"
            ? lastUpdateResultRaw.status
            : "idle",
        message: typeof lastUpdateResultRaw.message === "string" ? lastUpdateResultRaw.message : "暂无更新记录",
        startedAt: typeof lastUpdateResultRaw.startedAt === "string" ? lastUpdateResultRaw.startedAt : null,
        finishedAt: typeof lastUpdateResultRaw.finishedAt === "string" ? lastUpdateResultRaw.finishedAt : null,
        orderCount: typeof lastUpdateResultRaw.orderCount === "number" ? lastUpdateResultRaw.orderCount : null,
        userCount: typeof lastUpdateResultRaw.userCount === "number" ? lastUpdateResultRaw.userCount : null,
      },
      lastErrorSummary: typeof parsed.lastErrorSummary === "string" ? parsed.lastErrorSummary : null,
    };
  } catch {
    return null;
  }
}

export function writePersistedAppState(filePath: string, state: PersistedAppState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
}

export function createIdleUpdateStatus(lastErrorSummary: string | null = null): UpdateStatus {
  return {
    state: "idle",
    isUpdating: false,
    startedAt: null,
    finishedAt: null,
    capturedOrderCount: 0,
    totalOrderCount: null,
    logs: [],
    lastMessage: "空闲",
    lastErrorSummary,
  };
}

export function appendStatusLog(status: UpdateStatus, message: string): UpdateStatus {
  const logs = status.logs.concat(message).slice(-5);
  return {
    ...status,
    logs,
    lastMessage: message,
  };
}
