import fs from "node:fs";
import { generatePdf } from "./pdf";
import { transformOrders } from "./transform";

function printUsage(): void {
  process.stderr.write(
    [
      "Usage:",
      "  npm run dev -- <input.json> [output.json]",
      "  npm run dev -- <input.json> --pdf [--out <output.pdf>]",
      "",
    ].join("\n") + "\n",
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const inputPath = args[0];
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

  const raw = fs.readFileSync(inputPath, "utf8");
  const json = JSON.parse(raw);
  const result = transformOrders(json);

  if (pdfMode) {
    const pdfPath = await generatePdf(result, outputPath);
    process.stdout.write(`PDF generated: ${pdfPath}\n`);
    return;
  }

  const output = JSON.stringify(result, null, 2);
  if (outputPath) {
    fs.writeFileSync(outputPath, output);
  } else {
    process.stdout.write(output);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
