import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import path from "node:path";
import { URL } from "node:url";
import {
  buildDataSnapshot,
  formatBeijingDateTime,
  getUserDetail,
  searchUsers,
  toBeijingTimestamp,
  type DataSnapshot,
  type SearchUsersRequest,
} from "./app-data";
import {
  appendStatusLog,
  createIdleUpdateStatus,
  createPersistedAppState,
  readPersistedAppState,
  writePersistedAppState,
  type PersistedAppState,
  type UpdateStatus,
} from "./app-state";
import { runPipeline } from "./pipeline";

type StateResponse = {
  meta: {
    updatedAt: string | null;
    isUpdating: boolean;
    totalUserCount: number;
    totalOrderCount: number;
    totalSkuQuantity: number;
    lastUpdateResult: PersistedAppState["lastUpdateResult"];
    lastErrorSummary: string | null;
  };
};

type SearchResponse = ReturnType<typeof searchUsers> & {
  meta: {
    updatedAt: string | null;
    isUpdating: boolean;
  };
};

type DetailResponse = {
  meta: {
    updatedAt: string | null;
    isUpdating: boolean;
  };
  user: {
    userId: string;
    sellerId: string;
    displayNickName: string;
    nickNames: string[];
    needShip: boolean;
    totalOrderCount: number;
    totalSkuQuantity: number;
    totalAmount: number;
    priceSummary: Array<{ price: number; quantity: number }>;
    earliestPromiseLastShipTime: number | null;
    earliestOrderTime: number | null;
    mergedBuyerRemarks: string[];
    mergedSellerRemarks: string[];
  };
  orders: ReturnType<typeof getUserDetail> extends infer T
    ? T extends { orders: infer U }
      ? U
      : never
    : never;
};

function getContentType(filePath: string): string {
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  if (filePath.endsWith(".pdf")) return "application/pdf";
  return "text/html; charset=utf-8";
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function sendText(res: ServerResponse, statusCode: number, message: string): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(message);
}

function sanitizeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeSearchRequest(body: unknown): SearchUsersRequest {
  const payload = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const sortBy =
    payload.sortBy === "earliestPromiseLastShipTime" ||
    payload.sortBy === "earliestOrderTime" ||
    payload.sortBy === "totalSkuQuantity"
      ? payload.sortBy
      : "totalSkuQuantity";
  const sortOrder = payload.sortOrder === "desc" ? "desc" : "asc";
  const promiseQuickRange =
    payload.promiseQuickRange === "today" ||
    payload.promiseQuickRange === "twoDays" ||
    payload.promiseQuickRange === "threeDays"
      ? payload.promiseQuickRange
      : "";

  return {
    keywordNickName: typeof payload.keywordNickName === "string" ? payload.keywordNickName : "",
    orderId: typeof payload.orderId === "string" ? payload.orderId : "",
    skuId: typeof payload.skuId === "string" ? payload.skuId : "",
    needShip: payload.needShip === "true" || payload.needShip === "false" ? payload.needShip : "all",
    orderTimeStart:
      typeof payload.orderTimeStart === "string"
        ? toBeijingTimestamp(payload.orderTimeStart, false)
        : sanitizeNumber(payload.orderTimeStart),
    orderTimeEnd:
      typeof payload.orderTimeEnd === "string"
        ? toBeijingTimestamp(payload.orderTimeEnd, true)
        : sanitizeNumber(payload.orderTimeEnd),
    promiseStart:
      typeof payload.promiseStart === "string"
        ? toBeijingTimestamp(payload.promiseStart, false)
        : sanitizeNumber(payload.promiseStart),
    promiseEnd:
      typeof payload.promiseEnd === "string"
        ? toBeijingTimestamp(payload.promiseEnd, true)
        : sanitizeNumber(payload.promiseEnd),
    promiseQuickRange,
    sortBy,
    sortOrder: sortBy === "totalSkuQuantity" ? "desc" : sortOrder,
  };
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function createSilentStdout(): NodeJS.WriteStream {
  return {
    write() {
      return true;
    },
  } as unknown as NodeJS.WriteStream;
}

class LocalOrderWorkbench {
  private readonly cwd: string;
  private readonly dataFilePath: string;
  private readonly appStateFilePath: string;
  private readonly publicDir: string;
  private readonly outputDir: string;

  private snapshot: DataSnapshot;
  private persistedState: PersistedAppState;
  private updateStatus: UpdateStatus;
  private updateProcess: ChildProcess | null = null;
  private stdoutBuffer = "";
  private stderrBuffer = "";

  constructor(cwd: string) {
    this.cwd = cwd;
    this.dataFilePath = path.resolve(cwd, "data.json");
    this.appStateFilePath = path.resolve(cwd, "output", "app-state.json");
    this.publicDir = path.resolve(cwd, "public");
    this.outputDir = path.resolve(cwd, "output");
    this.snapshot = this.loadSnapshot();
    this.persistedState = this.loadPersistedState();
    this.updateStatus = createIdleUpdateStatus(this.persistedState.lastErrorSummary);
  }

  private loadSnapshot(): DataSnapshot {
    const raw = fs.readFileSync(this.dataFilePath, "utf8");
    return buildDataSnapshot(JSON.parse(raw));
  }

  private loadPersistedState(): PersistedAppState {
    const fileStat = fs.existsSync(this.dataFilePath) ? fs.statSync(this.dataFilePath) : null;
    const fileUpdatedAt = fileStat?.mtime.toISOString() ?? null;
    const existing = readPersistedAppState(this.appStateFilePath);

    if (!existing) {
      const created = createPersistedAppState(fileUpdatedAt, this.snapshot.orders.length, this.snapshot.users.length);
      writePersistedAppState(this.appStateFilePath, created);
      return created;
    }

    const normalized: PersistedAppState = {
      ...existing,
      updatedAt: existing.updatedAt ?? fileUpdatedAt,
      isUpdating: false,
      lastUpdateResult:
        existing.lastUpdateResult.status === "running"
          ? {
              ...existing.lastUpdateResult,
              status: "failed",
              message: "上次更新在服务重启后中断",
              finishedAt: new Date().toISOString(),
            }
          : existing.lastUpdateResult,
    };
    writePersistedAppState(this.appStateFilePath, normalized);
    return normalized;
  }

  private persistState(): void {
    writePersistedAppState(this.appStateFilePath, this.persistedState);
  }

  private getMeta(): StateResponse["meta"] {
    return {
      updatedAt: this.persistedState.updatedAt,
      isUpdating: this.persistedState.isUpdating,
      totalUserCount: this.snapshot.users.length,
      totalOrderCount: this.snapshot.orders.length,
      totalSkuQuantity: this.snapshot.totalSkuQuantity,
      lastUpdateResult: this.persistedState.lastUpdateResult,
      lastErrorSummary: this.persistedState.lastErrorSummary,
    };
  }

  getState(): StateResponse {
    return {
      meta: this.getMeta(),
    };
  }

  getUpdateStatus(): UpdateStatus {
    return {
      ...this.updateStatus,
      logs: this.updateStatus.logs.slice(),
    };
  }

  search(body: unknown): SearchResponse {
    const request = normalizeSearchRequest(body);
    const result = searchUsers(this.snapshot, request);
    return {
      meta: {
        updatedAt: this.persistedState.updatedAt,
        isUpdating: this.persistedState.isUpdating,
      },
      summary: result.summary,
      items: result.items,
    };
  }

  getUser(userId: string): DetailResponse | null {
    const user = getUserDetail(this.snapshot, userId);
    if (!user) return null;

    return {
      meta: {
        updatedAt: this.persistedState.updatedAt,
        isUpdating: this.persistedState.isUpdating,
      },
      user: {
        userId: user.userId,
        sellerId: user.sellerId,
        displayNickName: user.displayNickName,
        nickNames: user.nickNames.slice(),
        needShip: user.needShip,
        totalOrderCount: user.totalOrderCount,
        totalSkuQuantity: user.totalSkuQuantity,
        totalAmount: user.totalAmount,
        priceSummary: user.priceSummary.map((item) => ({ ...item })),
        earliestPromiseLastShipTime: user.earliestPromiseLastShipTime,
        earliestOrderTime: user.earliestOrderTime,
        mergedBuyerRemarks: user.mergedBuyerRemarks.slice(),
        mergedSellerRemarks: user.mergedSellerRemarks.slice(),
      },
      orders: user.orders,
    };
  }

  async exportPdf(): Promise<Buffer> {
    const outputPath = path.resolve(this.outputDir, `web-output-${Date.now()}.pdf`);
    const result = await runPipeline(this.snapshot.rawInput, {
      cwd: this.cwd,
      pdfMode: true,
      outputPath,
      stdout: createSilentStdout(),
    });
    return fs.readFileSync(result.outputPath);
  }

  private setUpdateStatus(status: UpdateStatus): void {
    this.updateStatus = status;
  }

  private pushUpdateLog(message: string): void {
    this.setUpdateStatus(appendStatusLog(this.updateStatus, message));
  }

  private parseProgress(message: string): void {
    const match = message.match(/page\s+\d+\s+captured,\s+(\d+)\/(\d+)/i);
    if (!match) return;

    this.setUpdateStatus({
      ...this.updateStatus,
      capturedOrderCount: Number(match[1]),
      totalOrderCount: Number(match[2]),
    });
  }

  private handleProcessChunk(stream: "stdout" | "stderr", chunk: Buffer | string): void {
    const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk;
    const nextBuffer = `${stream === "stdout" ? this.stdoutBuffer : this.stderrBuffer}${text}`;
    const lines = nextBuffer.split(/\r?\n/);
    const incomplete = lines.pop() ?? "";

    if (stream === "stdout") {
      this.stdoutBuffer = incomplete;
    } else {
      this.stderrBuffer = incomplete;
    }

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      this.parseProgress(trimmed);
      this.pushUpdateLog(trimmed);
    }
  }

  private flushBufferedLogs(): void {
    for (const line of [this.stdoutBuffer, this.stderrBuffer]) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      this.parseProgress(trimmed);
      this.pushUpdateLog(trimmed);
    }
    this.stdoutBuffer = "";
    this.stderrBuffer = "";
  }

  private refreshSnapshotAfterUpdate(): void {
    this.flushBufferedLogs();
    this.snapshot = this.loadSnapshot();
    const nowIso = new Date().toISOString();
    this.persistedState = {
      ...this.persistedState,
      updatedAt: nowIso,
      isUpdating: false,
      lastUpdateResult: {
        status: "success",
        message: "数据更新成功",
        startedAt: this.updateStatus.startedAt,
        finishedAt: nowIso,
        orderCount: this.snapshot.orders.length,
        userCount: this.snapshot.users.length,
      },
      lastErrorSummary: null,
    };
    this.persistState();
    this.setUpdateStatus({
      ...this.updateStatus,
      state: "success",
      isUpdating: false,
      finishedAt: nowIso,
      lastMessage: "数据更新成功",
      lastErrorSummary: null,
    });
    this.pushUpdateLog(
      `更新完成，共 ${this.snapshot.orders.length} 笔订单 / ${this.snapshot.users.length} 个用户，最近更新时间 ${formatBeijingDateTime(
        Date.now(),
      )}`,
    );
  }

  private failUpdate(message: string): void {
    const nowIso = new Date().toISOString();
    this.persistedState = {
      ...this.persistedState,
      isUpdating: false,
      lastUpdateResult: {
        status: "failed",
        message,
        startedAt: this.updateStatus.startedAt,
        finishedAt: nowIso,
        orderCount: this.snapshot.orders.length,
        userCount: this.snapshot.users.length,
      },
      lastErrorSummary: message,
    };
    this.persistState();
    this.setUpdateStatus({
      ...this.updateStatus,
      state: "error",
      isUpdating: false,
      finishedAt: nowIso,
      lastMessage: message,
      lastErrorSummary: message,
    });
    this.pushUpdateLog(message);
  }

  async triggerUpdate(): Promise<{ accepted: boolean; message: string }> {
    if (this.updateProcess) {
      return {
        accepted: false,
        message: "当前已有更新任务在运行",
      };
    }

    const startedAt = new Date().toISOString();
    this.persistedState = {
      ...this.persistedState,
      isUpdating: true,
      lastUpdateResult: {
        status: "running",
        message: "正在执行半自动采集",
        startedAt,
        finishedAt: null,
        orderCount: this.snapshot.orders.length,
        userCount: this.snapshot.users.length,
      },
    };
    this.persistState();
    this.setUpdateStatus({
      state: "running",
      isUpdating: true,
      startedAt,
      finishedAt: null,
      capturedOrderCount: 0,
      totalOrderCount: null,
      logs: [],
      lastMessage: "正在执行半自动采集",
      lastErrorSummary: null,
    });
    this.pushUpdateLog("已启动半自动采集，请在 Chrome 中完成分页操作");

    const command = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(command, ["run", "capture", "--", "--data-out", this.dataFilePath], {
      cwd: this.cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.updateProcess = child;

    child.stdout.on("data", (chunk) => this.handleProcessChunk("stdout", chunk));
    child.stderr.on("data", (chunk) => this.handleProcessChunk("stderr", chunk));

    child.on("error", (error) => {
      this.updateProcess = null;
      this.flushBufferedLogs();
      this.failUpdate(`更新进程启动失败: ${error.message}`);
    });

    child.on("close", (code) => {
      this.updateProcess = null;
      this.flushBufferedLogs();
      if (code === 0) {
        try {
          this.refreshSnapshotAfterUpdate();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.failUpdate(`更新完成后重载数据失败: ${message}`);
        }
        return;
      }

      this.failUpdate(`更新任务异常退出，退出码 ${String(code)}`);
    });

    return {
      accepted: true,
      message: "更新任务已启动",
    };
  }

  async serveStatic(reqPath: string, res: ServerResponse): Promise<boolean> {
    const targetPath = path.resolve(this.publicDir, `.${reqPath}`);
    if (!targetPath.startsWith(this.publicDir)) {
      sendText(res, 403, "Forbidden");
      return true;
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      return false;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", getContentType(targetPath));
    fs.createReadStream(targetPath).pipe(res);
    return true;
  }

  async servePage(fileName: string, res: ServerResponse): Promise<void> {
    const indexPath = path.resolve(this.publicDir, fileName);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    fs.createReadStream(indexPath).pipe(res);
  }
}

async function handleRequest(app: LocalOrderWorkbench, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? "GET";
  const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = requestUrl.pathname;

  try {
    if (method === "GET" && pathname === "/api/state") {
      sendJson(res, 200, app.getState());
      return;
    }

    if (method === "GET" && pathname === "/api/update-status") {
      sendJson(res, 200, app.getUpdateStatus());
      return;
    }

    if (method === "POST" && pathname === "/api/update") {
      const result = await app.triggerUpdate();
      sendJson(res, result.accepted ? 202 : 409, result);
      return;
    }

    if (method === "POST" && pathname === "/api/users/search") {
      const body = await readJsonBody(req);
      sendJson(res, 200, app.search(body));
      return;
    }

    if (method === "GET" && pathname.startsWith("/api/users/")) {
      const userId = decodeURIComponent(pathname.slice("/api/users/".length));
      const detail = app.getUser(userId);
      if (!detail) {
        sendJson(res, 404, { message: "用户不存在" });
        return;
      }
      sendJson(res, 200, detail);
      return;
    }

    if (method === "POST" && pathname === "/api/pdf") {
      const pdfBuffer = await app.exportPdf();
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="ship-order-${Date.now()}.pdf"`);
      res.end(pdfBuffer);
      return;
    }

    if (method === "GET") {
      if (pathname === "/") {
        await app.servePage("index.html", res);
        return;
      }

      if (pathname.startsWith("/users/")) {
        await app.servePage("detail.html", res);
        return;
      }

      const served = await app.serveStatic(pathname, res);
      if (served) return;
    }

    sendJson(res, 404, { message: "Not Found" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, 500, { message });
  }
}

function listenOnce(server: http.Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

async function main(): Promise<void> {
  const preferredPort = Number(process.env.PORT ?? "8888");
  const host = "127.0.0.1";
  const app = new LocalOrderWorkbench(process.cwd());
  const server = http.createServer((req, res) => {
    void handleRequest(app, req, res);
  });

  let selectedPort = preferredPort;

  try {
    await listenOnce(server, preferredPort, host);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== "EADDRINUSE") throw error;

    process.stdout.write(`Port ${preferredPort} is occupied, falling back to an available port.\n`);
    await listenOnce(server, 0, host);
    const address = server.address() as AddressInfo | null;
    selectedPort = address?.port ?? preferredPort;
  }

  if (selectedPort === preferredPort) {
    const address = server.address() as AddressInfo | null;
    selectedPort = address?.port ?? preferredPort;
  }

  process.stdout.write(`Web workbench listening on http://${host}:${selectedPort}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
