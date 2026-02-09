import fs from "node:fs";
import path from "node:path";
import { generatePdf } from "./pdf";
import { transformOrders } from "./transform";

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

  if (pdfMode) {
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
