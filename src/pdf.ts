import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer";
import type { OutputItem } from "./transform";

const PAGE_WIDTH_MM = 76;
const PAGE_HEIGHT_MM = 130;
const PAGE_PADDING_MM = 5;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatTimestampForFilename(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = pad2(d.getMonth() + 1);
  const dd = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mi = pad2(d.getMinutes());
  const ss = pad2(d.getSeconds());
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildHtml(items: OutputItem[]): string {
  const pages = items
    .map((item) => {
      const nickName = escapeHtml(item.nickName || "-");
      const statusText = item.needShip ? "发货" : "不发货";
      const totalText = `${statusText} · 共${item.totalSkuQuantity}件`;
      const timeText = escapeHtml(item.promiseLastShipTimeFormatted || "-");
      const remarksHtml = item.remarks
        .map((r) => `<div class="remark-line">${escapeHtml(r)}</div>`)
        .join("");
      const orderIdsText = escapeHtml(item.orderIds.join(", "));

      return `
      <div class="page">
        <div class="line line1">
          <div class="nick">${nickName}</div>
          <div class="status">${totalText}</div>
        </div>
        <div class="line line2">最早承诺发货：${timeText}</div>
        <div class="section remarks">${remarksHtml}</div>
        <div class="section order-ids">${orderIdsText}</div>
      </div>
      `;
    })
    .join("");

  return `
<!doctype html>
<html lang="zh">
<head>
  <meta charset="utf-8" />
  <style>
    @page {
      size: ${PAGE_WIDTH_MM}mm ${PAGE_HEIGHT_MM}mm;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
    }
    body {
      font-family: "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", "Heiti SC", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif;
      color: #111;
      background: #fff;
    }
    .page {
      width: ${PAGE_WIDTH_MM}mm;
      height: ${PAGE_HEIGHT_MM}mm;
      padding: ${PAGE_PADDING_MM}mm;
      display: flex;
      flex-direction: column;
      gap: 2mm;
      page-break-after: always;
      overflow: hidden;
    }
    .page:last-child { page-break-after: auto; }
    .line1 {
      display: flex;
      align-items: baseline;
      gap: 2mm;
      font-size: 10.5pt;
      font-weight: 600;
    }
    .nick {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .status {
      flex: 0 0 auto;
      white-space: nowrap;
      font-size: 9.5pt;
      font-weight: 600;
      color: #222;
    }
    .line2 {
      font-size: 8.8pt;
      color: #444;
    }
    .section {
      font-size: 8.8pt;
      line-height: 1.35;
      color: #222;
    }
    .remarks {
      display: flex;
      flex-direction: column;
      gap: 1mm;
    }
    .order-ids {
      word-break: break-all;
      color: #333;
    }
  </style>
</head>
<body>
  ${pages}
  <script>
    (function () {
      function isOverflow(page) {
        return page.scrollHeight - page.clientHeight > 0.5;
      }

      function clampText(el, fullText, page, forceEllipsis) {
        const ellipsis = "…";
        if (!fullText) {
          if (forceEllipsis) el.textContent = ellipsis;
          return;
        }

        let lo = 0;
        let hi = fullText.length;
        let best = 0;

        while (lo <= hi) {
          const mid = Math.floor((lo + hi) / 2);
          const candidate = fullText.slice(0, mid) + ellipsis;
          el.textContent = candidate;
          if (!isOverflow(page)) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }

        if (best >= fullText.length && !forceEllipsis) {
          el.textContent = fullText;
          return;
        }

        el.textContent = fullText.slice(0, Math.max(best, 0)) + ellipsis;
      }

      function clampRemarks(remarksEl, page) {
        const lineEls = Array.from(remarksEl.querySelectorAll(".remark-line"));
        const originalLines = lineEls.map((el) => el.textContent || "");

        let removed = false;
        while (isOverflow(page) && lineEls.length > 1) {
          const last = lineEls.pop();
          if (last && last.parentNode) last.parentNode.removeChild(last);
          removed = true;
        }

        if (lineEls.length === 0) return;

        const lastEl = lineEls[lineEls.length - 1];
        const lastOriginal = originalLines[lineEls.length - 1] || "";

        if (isOverflow(page)) {
          clampText(lastEl, lastOriginal, page, removed);
          return;
        }

        if (removed && lastEl) {
          const base = lastEl.textContent || "";
          if (!base.endsWith("…")) lastEl.textContent = base + "…";
          if (isOverflow(page)) clampText(lastEl, lastOriginal, page, true);
        }
      }

      function clampOrderIds(orderEl, page) {
        const fullText = orderEl.textContent || "";
        if (!fullText) return;
        if (isOverflow(page)) clampText(orderEl, fullText, page, false);
      }

      function clampPage(page) {
        const orderEl = page.querySelector(".order-ids");
        const remarksEl = page.querySelector(".remarks");

        if (orderEl) clampOrderIds(orderEl, page);
        if (remarksEl && isOverflow(page)) clampRemarks(remarksEl, page);
        if (orderEl && isOverflow(page)) clampOrderIds(orderEl, page);
      }

      window.__clampPages = function () {
        const pages = document.querySelectorAll(".page");
        pages.forEach((page) => clampPage(page));
      };
    })();
  </script>
</body>
</html>
  `;
}

export async function generatePdf(items: OutputItem[], outputPath?: string): Promise<string> {
  const timestamp = formatTimestampForFilename(new Date());
  const defaultDir = path.resolve(process.cwd(), "output");
  const resolvedOutput = outputPath
    ? path.resolve(outputPath)
    : path.resolve(defaultDir, `output-${timestamp}.pdf`);
  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true });

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--font-render-hinting=none"],
  });

  try {
    const page = await browser.newPage();
    const html = buildHtml(items);
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => (window as any).__clampPages && (window as any).__clampPages());

    await page.pdf({
      path: resolvedOutput,
      width: `${PAGE_WIDTH_MM}mm`,
      height: `${PAGE_HEIGHT_MM}mm`,
      printBackground: true,
      margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" },
    });
  } finally {
    await browser.close();
  }

  return resolvedOutput;
}
