import fs from "node:fs";
import path from "node:path";
import { generatePdf } from "./pdf";
import { transformOrders } from "./transform";

const KEYWORDS = {
  fruitOnly: ["只果", "果冻胶", "只m果"],
  bareNails: ["不要工具包", "裸甲", "什么都不要"],
  box: ["盒子"],
} as const;
const HOUR_MS = 60 * 60 * 1000;

function formatBeijing(tsMs: number): string {
  const d = new Date(tsMs + 8 * HOUR_MS);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function hasKeywordInRemarks(remarks: string[]): string {
  let primaryMatch = "";
  let hasBox = false;

  for (const remark of remarks) {
    if (!primaryMatch || primaryMatch === "裸甲") {
      if (KEYWORDS.fruitOnly.some((keyword) => remark.includes(keyword))) {
        primaryMatch = "只果";
      } else if (KEYWORDS.bareNails.some((keyword) => remark.includes(keyword))) {
        primaryMatch = "裸甲";
      }
    }

    if (!hasBox && KEYWORDS.box.some((keyword) => remark.includes(keyword))) {
      hasBox = true;
    }
  }

  if (primaryMatch && hasBox) return `${primaryMatch}|盒子`;
  if (primaryMatch) return primaryMatch;
  if (hasBox) return "盒子";
  return "";
}

function formatPriceWithQuantity(item: { price: number; quantity: number }): string {
  if (!Number.isFinite(item.price)) return "-";
  const value = (item.price / 100).toFixed(2).replace(/\.?0+$/, "");
  return item.quantity !== 1 ? `¥${value} * ${item.quantity}` : `¥${value}`;
}

function printUsage(): void {
  process.stderr.write(
    [
      "Usage:",
      "  npm run dev -- <input.json> [output.json]",
      "  npm run dev -- <input.json> --pdf [--out <output.pdf>]",
      "  (JSON 默认输出到 output/output.json)",
      "",
    ].join("\n") + "\n",
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let inputPath = args[0];
  if (!inputPath) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  let outputPath: string | undefined;
  let pdfMode = false;
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--pdf") {
      pdfMode = true;
      continue;
    }
    if (arg === "--out") {
      outputPath = args[i + 1];
      i += 1;
      continue;
    }
  }

  if (!fs.existsSync(inputPath)) {
    const baseName = path.basename(inputPath);
    const rootCandidate = path.resolve(process.cwd(), baseName);
    const outputCandidate = path.resolve(process.cwd(), "output", baseName);
    if (fs.existsSync(rootCandidate)) {
      inputPath = rootCandidate;
    } else if (fs.existsSync(outputCandidate)) {
      inputPath = outputCandidate;
    }
  }

  const raw = fs.readFileSync(inputPath, "utf8");
  const json = JSON.parse(raw);
  const result = transformOrders(json);

  const totalCount = result.length;
  const needShipCount = result.filter((item) => item.needShip).length;
  const needShipLargeCount = result.filter((item) => item.needShip && item.totalSkuQuantity > 3).length;
  const needShipOneCount = result.filter((item) => item.needShip && item.totalSkuQuantity === 1).length;
  const needShipMediumCount = result.filter((item) => item.needShip && item.totalSkuQuantity > 1 && item.totalSkuQuantity <= 3).length;

  const needShipLargeSorted = result
    .filter((item) => item.needShip && item.totalSkuQuantity > 3)
    .sort((a, b) => b.totalSkuQuantity - a.totalSkuQuantity)
    .map((item) => {
      const name = item.nickName || "-";
      const qty = item.totalSkuQuantity;
      const flag = hasKeywordInRemarks(item.remarks);
      return `${name}: ${qty}幅${flag ? ` ${flag}` : ""}`;
    });
  const needShipOneOrderIds = result
    .filter((item) => item.needShip && item.totalSkuQuantity === 1)
    .sort((a, b) => (a.prices[0]?.price ?? Number.POSITIVE_INFINITY) - (b.prices[0]?.price ?? Number.POSITIVE_INFINITY))
    .map((item) => {
      const name = item.nickName || "-";
      const qty = item.totalSkuQuantity;
      const flag = hasKeywordInRemarks(item.remarks);
      const prices = item.prices.map(formatPriceWithQuantity).join(", ");

      return `${name}: ${qty}幅${flag ? ` ${flag}` : ""} ${prices}`;
    });

  process.stdout.write(`总数: ${totalCount}\n`);
  process.stdout.write(`发货总数: ${needShipCount}\n`);
  process.stdout.write(`发货且 totalSkuQuantity 大于 3 的数量: ${needShipLargeCount}\n`);
  process.stdout.write(`发货且 totalSkuQuantity 大于 1 且小于等于 3 的数量: ${needShipMediumCount}\n`);
  process.stdout.write(`发货且 totalSkuQuantity 等于 1 的数量: ${needShipOneCount}\n`);
  if (needShipLargeSorted.length > 0) {
    process.stdout.write(`发货且 totalSkuQuantity 大于 3 列表:\n${needShipLargeSorted.join("\n")}\n`);
  }
  if (needShipOneOrderIds.length > 0) {
    process.stdout.write(`发货且 totalSkuQuantity 等于 1 列表:\n${needShipOneOrderIds.join("\n")}\n`);
  }

  if (pdfMode) {
    if (needShipOneOrderIds.length > 0) {
      needShipLargeSorted.push(...needShipOneOrderIds);
    }
    result.unshift({
      nickName: "郭三岁",
      remarks: [
        `发货总数: ${needShipCount}`,
        `大盒数量: ${needShipLargeCount}, 中盒数量: ${needShipMediumCount}, 一幅数量: ${needShipOneCount}`,
      ],
      needShip: true,
      promiseLastShipTimeFormatted: formatBeijing(Date.now()),
      totalSkuQuantity: totalCount,
      orderIds: needShipLargeSorted,
      prices: [],
    });

    const pdfPath = await generatePdf(result, outputPath);
    process.stdout.write(`PDF generated: ${pdfPath}\n`);
    return;
  }

  const output = JSON.stringify(result, null, 2);
  const resolvedOutputPath = outputPath
    ? path.resolve(outputPath)
    : path.resolve(process.cwd(), "output", "output.json");
  fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
  fs.writeFileSync(resolvedOutputPath, output);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
