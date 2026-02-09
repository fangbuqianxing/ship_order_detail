import fs from "node:fs";
import { transformOrders } from "./transform";

function main(): void {
  const [, , inputPath, outputPath] = process.argv;
  if (!inputPath) {
    process.stderr.write("Usage: npm run dev -- <input.json> [output.json]\n");
    process.exitCode = 1;
    return;
  }

  const raw = fs.readFileSync(inputPath, "utf8");
  const json = JSON.parse(raw);
  const result = transformOrders(json);
  const output = JSON.stringify(result, null, 2);

  if (outputPath) {
    fs.writeFileSync(outputPath, output);
  } else {
    process.stdout.write(output);
  }
}

main();
