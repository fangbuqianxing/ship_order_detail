import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer, { Browser, HTTPResponse, Page } from "puppeteer";
import { createRequestFingerprint, mergeCapturedPage, type CaptureSession, type WorkOrder } from "./capture-state";
import { runPipeline } from "./pipeline";

const DEFAULT_BROWSER_URL = "http://127.0.0.1:9222";
const DEFAULT_DATA_OUTPUT = "data.json";
const DEFAULT_CHROME_USER_DATA_DIR = path.join(os.homedir(), ".ship-order-detail", "chrome-debug-profile");
const TARGET_PAGE_URL = "https://ark.xiaohongshu.com/app-order/dispatch/waybill/wait";
const WORKORDER_API_URL = "https://ark.xiaohongshu.com/api/edith/fulfillment/workorder/list";
const POLL_INTERVAL_MS = 1000;
const BROWSER_BOOT_TIMEOUT_MS = 15000;

type CliOptions = {
  browserURL: string;
  chromePath?: string;
  chromeUserDataDir?: string;
  dataOutputPath: string;
  pdfMode: boolean;
  pdfOutputPath?: string;
};

type ParsedResponse = {
  fingerprint: string;
  pageNo: number;
  total: number;
  workOrders: WorkOrder[];
};

type BrowserEndpointStatus = {
  autoLaunched: boolean;
};

type CaptureResult =
  | {
      data: WorkOrder[];
      status: "completed";
    }
  | {
      status: "interrupted";
    };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function printUsage(): void {
  process.stderr.write(
    [
      "Usage:",
      "  npm run capture -- [--pdf] [--data-out <data.json>] [--pdf-out <output.pdf>] [--browser-url <url>] [--chrome-path <path>] [--user-data-dir <path>]",
      "",
    ].join("\n") + "\n",
  );
}

function parseArgs(args: string[]): CliOptions | null {
  let browserURL = DEFAULT_BROWSER_URL;
  let chromePath: string | undefined;
  let chromeUserDataDir: string | undefined;
  let dataOutputPath = DEFAULT_DATA_OUTPUT;
  let pdfMode = false;
  let pdfOutputPath: string | undefined;
  const takeValue = (flag: string, index: number): string | null => {
    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      process.stderr.write(`Missing value for ${flag}\n`);
      printUsage();
      process.exitCode = 1;
      return null;
    }
    return value;
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--pdf") {
      pdfMode = true;
      continue;
    }

    if (arg === "--data-out") {
      const value = takeValue(arg, i);
      if (!value) return null;
      dataOutputPath = value;
      i += 1;
      continue;
    }

    if (arg === "--pdf-out") {
      const value = takeValue(arg, i);
      if (!value) return null;
      pdfOutputPath = value;
      i += 1;
      continue;
    }

    if (arg === "--browser-url") {
      const value = takeValue(arg, i);
      if (!value) return null;
      browserURL = value;
      i += 1;
      continue;
    }

    if (arg === "--chrome-path") {
      const value = takeValue(arg, i);
      if (!value) return null;
      chromePath = value;
      i += 1;
      continue;
    }

    if (arg === "--user-data-dir") {
      const value = takeValue(arg, i);
      if (!value) return null;
      chromeUserDataDir = value;
      i += 1;
      continue;
    }

    if (arg === "--help" || arg === "-h") {
      printUsage();
      return null;
    }

    process.stderr.write(`Unknown argument: ${arg}\n`);
    printUsage();
    process.exitCode = 1;
    return null;
  }

  return {
    browserURL,
    chromePath,
    chromeUserDataDir,
    dataOutputPath,
    pdfMode,
    pdfOutputPath,
  };
}

function writeWorkOrders(outputPath: string, workOrders: WorkOrder[]): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(workOrders, null, 2));
}

function normalizeBrowserURL(browserURL: string): string {
  return browserURL.endsWith("/") ? browserURL.slice(0, -1) : browserURL;
}

function resolveChromeUserDataDir(explicitPath?: string): string {
  const targetPath = explicitPath ?? DEFAULT_CHROME_USER_DATA_DIR;
  return path.resolve(targetPath);
}

function extractLocalDebugPort(browserURL: string): number | null {
  try {
    const parsed = new URL(normalizeBrowserURL(browserURL));
    if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
      return null;
    }

    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    if (!Number.isInteger(port) || port <= 0) return null;
    return port;
  } catch {
    return null;
  }
}

function resolveChromeExecutable(explicitPath?: string): string | null {
  if (explicitPath) {
    return fs.existsSync(explicitPath) ? explicitPath : null;
  }

  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  return null;
}

async function fetchBrowserVersion(browserURL: string): Promise<{ webSocketDebuggerUrl: string } | null> {
  const versionURL = `${normalizeBrowserURL(browserURL)}/json/version`;

  try {
    const response = await fetch(versionURL);
    if (!response.ok) return null;

    const payload = (await response.json()) as { webSocketDebuggerUrl?: unknown };
    if (typeof payload.webSocketDebuggerUrl !== "string") return null;
    return {
      webSocketDebuggerUrl: payload.webSocketDebuggerUrl,
    };
  } catch {
    return null;
  }
}

async function waitForBrowserVersion(browserURL: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await fetchBrowserVersion(browserURL)) return true;
    await sleep(500);
  }

  return false;
}

async function ensureBrowserEndpoint(
  cliOptions: CliOptions,
  stdout: NodeJS.WriteStream,
): Promise<BrowserEndpointStatus> {
  if (await fetchBrowserVersion(cliOptions.browserURL)) {
    return { autoLaunched: false };
  }

  const port = extractLocalDebugPort(cliOptions.browserURL);
  if (port === null) {
    throw new Error(`调试地址 ${cliOptions.browserURL} 不可用，且不是本机地址，无法自动启动 Chrome`);
  }

  const executable = resolveChromeExecutable(cliOptions.chromePath);
  if (!executable) {
    const explicitHint = cliOptions.chromePath ? `，指定路径不存在: ${cliOptions.chromePath}` : "";
    throw new Error(`未找到 Chrome 可执行文件${explicitHint}，请用 --chrome-path 指定`);
  }

  const chromeUserDataDir = resolveChromeUserDataDir(cliOptions.chromeUserDataDir);
  fs.mkdirSync(chromeUserDataDir, { recursive: true });

  stdout.write(`未检测到 Chrome 调试端口，正在尝试启动 Chrome: ${executable}\n`);
  stdout.write(`自动启动将使用独立调试目录: ${chromeUserDataDir}\n`);
  stdout.write("首次使用这个调试目录时，如需登录，请在新开的 Chrome 窗口完成一次登录，后续运行会复用该登录态\n");
  spawn(
    executable,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${chromeUserDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--new-window",
    ],
    {
      detached: true,
      stdio: "ignore",
    },
  ).unref();

  const isReady = await waitForBrowserVersion(cliOptions.browserURL, BROWSER_BOOT_TIMEOUT_MS);
  if (!isReady) {
    throw new Error(
      `已尝试启动 Chrome，但 ${cliOptions.browserURL} 仍不可用。请确认 Chrome 未被系统策略拦截，并检查 --browser-url / --chrome-path / --user-data-dir 是否正确`,
    );
  }

  stdout.write(`Chrome 调试端口已就绪: ${cliOptions.browserURL}\n`);
  return { autoLaunched: true };
}

async function findTargetPage(browser: Browser): Promise<Page | null> {
  const pages = await browser.pages();
  return pages.find((page) => page.url().startsWith(TARGET_PAGE_URL)) ?? null;
}

function isStartupPage(page: Page): boolean {
  const url = page.url();
  return url === "" || url === "about:blank" || url === "chrome://newtab/" || url === "chrome://new-tab-page/";
}

async function openTargetPage(browser: Browser, stdout: NodeJS.WriteStream): Promise<void> {
  const existingPage = await findTargetPage(browser);
  if (existingPage) return;

  const pages = await browser.pages();
  const reusablePage = pages.find(isStartupPage) ?? pages[0] ?? (await browser.newPage());

  stdout.write(`调试连接已建立，正在打开目标页面: ${TARGET_PAGE_URL}\n`);
  await reusablePage.bringToFront();
  await reusablePage.goto(TARGET_PAGE_URL, {
    waitUntil: "domcontentloaded",
  });
}

async function waitForTargetPage(browser: Browser, stdout: NodeJS.WriteStream): Promise<Page> {
  let hasPrintedWaiting = false;

  for (;;) {
    const page = await findTargetPage(browser);
    if (page) return page;

    if (!hasPrintedWaiting) {
      stdout.write(`未找到目标页面，请在 Chrome 中打开 ${TARGET_PAGE_URL}\n`);
      hasPrintedWaiting = true;
    }

    await sleep(POLL_INTERVAL_MS);
  }
}

function parseRequestBody(postData: string | undefined): Record<string, unknown> | null {
  if (!postData) return null;

  try {
    const parsed = JSON.parse(postData);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildParsedResponse(payload: unknown, requestBody: Record<string, unknown>): ParsedResponse | null {
  if (!payload || typeof payload !== "object") return null;
  if ((payload as { code?: unknown }).code !== 0) return null;
  if ((payload as { success?: unknown }).success !== true) return null;

  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") return null;

  const total = (data as { total?: unknown }).total;
  const workOrders = (data as { work_orders?: unknown }).work_orders;
  const pageNo = requestBody.page_no;

  if (typeof total !== "number" || !Number.isFinite(total)) return null;
  if (typeof pageNo !== "number" || !Number.isFinite(pageNo)) return null;
  if (!Array.isArray(workOrders)) return null;

  return {
    fingerprint: createRequestFingerprint(requestBody),
    pageNo,
    total,
    workOrders: workOrders as WorkOrder[],
  };
}

async function parseResponse(response: HTTPResponse, stdout: NodeJS.WriteStream): Promise<ParsedResponse | null> {
  if (response.url() !== WORKORDER_API_URL) return null;
  if (response.request().method() !== "POST") return null;

  const requestBody = parseRequestBody(response.request().postData());
  if (!requestBody) {
    stdout.write("warning: 跳过无法解析请求体的 workorder/list 响应\n");
    return null;
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    stdout.write(`warning: 读取响应体失败: ${message}\n`);
    return null;
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(text);
  } catch {
    stdout.write("warning: workorder/list 响应不是合法 JSON，已跳过\n");
    return null;
  }

  const parsed = buildParsedResponse(parsedPayload, requestBody);
  if (!parsed) {
    const code = typeof parsedPayload === "object" && parsedPayload ? (parsedPayload as { code?: unknown }).code : undefined;
    stdout.write(`warning: workorder/list 响应不可用，已跳过${code !== undefined ? ` (code=${String(code)})` : ""}\n`);
  }
  return parsed;
}

async function captureWorkOrders(
  browser: Browser,
  browserURL: string,
  dataOutputPath: string,
  stdout: NodeJS.WriteStream,
): Promise<CaptureResult> {
  let finished = false;
  let session: CaptureSession | null = null;
  let responseQueue = Promise.resolve();
  let targetPage: Page | null = null;

  return new Promise<CaptureResult>((resolve) => {
    const cleanup = () => {
      if (finished) return;
      finished = true;
      process.off("SIGINT", onSigint);
      if (targetPage) {
        targetPage.off("response", onResponse);
      }
      browser.disconnect();
    };

    const finish = (result: CaptureResult) => {
      cleanup();
      responseQueue = responseQueue.catch(() => undefined);
      resolve(result);
    };

    const onSigint = () => {
      stdout.write(`采集中断，已保留最近一次写入的 ${dataOutputPath}\n`);
      finish({ status: "interrupted" });
    };

    const onResponse = (response: HTTPResponse) => {
      responseQueue = responseQueue
        .then(async () => {
          if (finished) return;

          const parsed = await parseResponse(response, stdout);
          if (!parsed) return;

          const merged = mergeCapturedPage(session, parsed);
          session = merged.session;

          if (merged.resetReason === "fingerprint") {
            stdout.write("筛选条件变化，已重置采集\n");
          } else if (merged.resetReason === "total") {
            stdout.write(`total ${merged.previousTotal ?? "?"} -> ${merged.total}，已按规则重置\n`);
          }

          writeWorkOrders(dataOutputPath, merged.workOrders);
          stdout.write(`page ${merged.pageNo} captured, ${merged.collectedCount}/${merged.total}\n`);

          if (merged.isComplete) {
            stdout.write(`采集完成，原始数据已写入 ${dataOutputPath}\n`);
            finish({
              data: merged.workOrders,
              status: "completed",
            });
          }
        })
        .catch((error: unknown) => {
          if (finished) return;
          const message = error instanceof Error ? error.message : String(error);
          stdout.write(`warning: 处理响应失败: ${message}\n`);
        });
    };

    process.on("SIGINT", onSigint);

    void (async () => {
      stdout.write(`已连接 Chrome: ${browserURL}\n`);
      stdout.write("等待页面产生第一页响应，请手动点击分页\n");
      targetPage = await waitForTargetPage(browser, stdout);
      stdout.write(`已开始监听页面: ${targetPage.url()}\n`);
      targetPage.on("response", onResponse);
    })().catch((error: unknown) => {
      if (finished) return;
      const message = error instanceof Error ? error.message : String(error);
      stdout.write(`error: 无法开始采集: ${message}\n`);
      finish({ status: "interrupted" });
    });
  });
}

async function main(): Promise<void> {
  const cliOptions = parseArgs(process.argv.slice(2));
  if (!cliOptions) return;

  const dataOutputPath = path.resolve(process.cwd(), cliOptions.dataOutputPath);

  const browserEndpointStatus = await ensureBrowserEndpoint(cliOptions, process.stdout);

  let browser: Browser;
  try {
    browser = await puppeteer.connect({
      browserURL: cliOptions.browserURL,
      defaultViewport: null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法连接到 Chrome 调试端口 ${cliOptions.browserURL}: ${message}`);
  }

  if (browserEndpointStatus.autoLaunched) {
    await openTargetPage(browser, process.stdout);
  }

  const captureResult = await captureWorkOrders(browser, cliOptions.browserURL, dataOutputPath, process.stdout);
  if (captureResult.status !== "completed") {
    return;
  }

  await runPipeline(captureResult.data, {
    cwd: process.cwd(),
    outputPath: cliOptions.pdfMode ? cliOptions.pdfOutputPath : undefined,
    pdfMode: cliOptions.pdfMode,
    stdout: process.stdout,
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
