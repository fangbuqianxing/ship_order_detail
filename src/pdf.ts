import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer";
import type { OutputItem, OutputPrice } from "./transform";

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

function formatPrice(item: OutputPrice): string {
  if (!Number.isFinite(item.price)) return "-";
  const value = (item.price / 100).toFixed(2).replace(/\.?0+$/, "");
  return item.quantity > 1 ? `${value} * ${item.quantity}` : `${value}`;
}

function buildChatLink(item: OutputItem): string | null {
  if (!item.userId || !item.sellerId) return null;

  const customerId = encodeURIComponent(item.userId);
  const sellerId = encodeURIComponent(item.sellerId);
  return `eva:?type=createChat&customerId=${customerId}&sellerId=${sellerId}`;
}

function buildHtml(items: OutputItem[]): string {
  const pages = items
    .map((item) => {
      const nickName = escapeHtml(item.nickName || "-");
      const chatLink = buildChatLink(item);
      const nickHtml = chatLink
        ? `<a class="nick-link" href="${escapeHtml(chatLink)}">${nickName}</a>`
        : nickName;
      const statusText = item.needShip ? "发货" : "不发货";
      const statusType = item.needShip ? "ship" : "hold";
      const qtyText = `共${item.totalSkuQuantity}件`;
      const timeText = escapeHtml(item.promiseLastShipTimeFormatted || "-");
      const remarksHtml = item.remarks
        .map((r) => `<div class="remark-line">${escapeHtml(r)}</div>`)
        .join("");
      const orderIdsText = item.orderIds.map((id) => escapeHtml(id)).join(" | ");
      const orderIdsHtml = `<div class="order-line">${orderIdsText}</div>`;
      const priceValues = item.prices;
      const pricesText = priceValues
        .map((price) => escapeHtml(formatPrice(price)).replace(/ /g, "&nbsp;"))
        .join("&nbsp;| ");
      const priceSectionHtml =
        priceValues.length > 0
          ? `
        <div class="section prices">
          <div class="section-label">价格</div>
          <div class="price-lines"><div class="price-line">${pricesText}</div></div>
        </div>
      `
          : "";

      return `
      <div class="page" data-status="${statusType}">
        <div class="header">
          <div class="nick">${nickHtml}</div>
          <div class="meta">
            <span class="badge">${statusText}</span>
            <span class="qty">${qtyText}</span>
          </div>
        </div>
        <div class="time">承诺发货时间：${timeText}</div>
        <div class="section remarks">
          <div class="section-label">备注</div>
          <div class="remark-lines">${remarksHtml}</div>
        </div>
        ${priceSectionHtml}
        <div class="section order-ids">
          <div class="section-label">订单号</div>
          <div class="order-lines">${orderIdsHtml}</div>
        </div>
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
      --paper: #fbf9f6;
      --ink: #141414;
      --muted: #5f5f5f;
      --line: #e0dacd;
      --line-strong: #2f2f2f;
      --accent-ship: #d04a3a;
      --accent-ship-soft: #fde7e4;
      --accent-hold: #5a5a5a;
      --accent-hold-soft: #eef0f2;
      font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", "Heiti SC",
        "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif;
      color: var(--ink);
      background: var(--paper);
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      width: ${PAGE_WIDTH_MM}mm;
      height: ${PAGE_HEIGHT_MM}mm;
      padding: calc(${PAGE_PADDING_MM}mm * 2) ${PAGE_PADDING_MM}mm ${PAGE_PADDING_MM}mm;
      display: flex;
      flex-direction: column;
      gap: 2.2mm;
      page-break-after: always;
      overflow: hidden;
      position: relative;
      background: var(--paper);
      border: 0.25mm solid var(--line);
      border-radius: 2.4mm;
    }
    .page:last-child { page-break-after: auto; }
    .page[data-status="ship"] {
      --accent: var(--accent-ship);
      --accent-soft: var(--accent-ship-soft);
    }
    .page[data-status="hold"] {
      --accent: var(--accent-hold);
      --accent-soft: var(--accent-hold-soft);
    }
    .header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 2mm;
    }
    .nick {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13.6pt;
      font-weight: 700;
      letter-spacing: 0.2px;
    }
    .nick-link {
      color: inherit;
      text-decoration: none;
    }
    .meta {
      display: flex;
      align-items: center;
      gap: 1.4mm;
      flex: 0 0 auto;
      white-space: nowrap;
    }
    .badge {
      font-size: 7.4pt;
      font-weight: 700;
      padding: 0.5mm 1.5mm;
      border-radius: 999px;
      border: 0.2mm solid var(--accent);
      color: var(--accent);
      background: var(--accent-soft);
      letter-spacing: 0.2px;
    }
    .qty {
      font-size: 8.2pt;
      color: var(--muted);
      font-weight: 600;
    }
    .time {
      font-size: 8.6pt;
      color: var(--muted);
      padding: 1mm 1.6mm;
      border-radius: 1.4mm;
      background: #fff;
      box-shadow: inset 0 0 0 0.28mm var(--line-strong);
    }
    .section {
      font-size: 8.6pt;
      line-height: 1.35;
      color: #222;
      position: relative;
      padding: 2.6mm 1.8mm 1.8mm;
      border-radius: 1.8mm;
      background: #fff;
      box-shadow: inset 0 0 0 0.28mm var(--line-strong);
    }
    .section-label {
      position: absolute;
      top: -1.5mm;
      left: 1.6mm;
      font-size: 6.6pt;
      font-weight: 700;
      letter-spacing: 0.6px;
      color: var(--muted);
      background: var(--paper);
      padding: 0 1mm;
    }
    .remark-lines {
      display: flex;
      flex-direction: column;
      gap: 0.9mm;
    }
    .remark-line {
      white-space: pre-wrap;
    }
    .order-ids,
    .prices {
      color: #333;
    }
    .order-lines,
    .price-lines {
      display: flex;
      flex-direction: column;
      gap: 0.8mm;
    }
    .order-line {
      font-size: 7.4pt;
      word-break: normal;
      overflow-wrap: normal;
    }
    .price-line {
      word-break: normal;
      overflow-wrap: normal;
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
        const lineEls = Array.from(orderEl.querySelectorAll(".order-line"));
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

      function clampPage(page) {
        const orderEl = page.querySelector(".order-lines");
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
