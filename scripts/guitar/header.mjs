import tesseract from "tesseract.js";
import { readFileSync } from "node:fs";
const { createWorker, PSM } = tesseract;
import english from "@tesseract.js-data/eng";
async function read() {
  const worker = await createWorker("eng", 1, {
    langPath: english.langPath,
    cacheMethod: "none",
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const result = await worker.recognize(readFileSync(0));
    process.stdout.write(result.data.text);
  } finally {
    await worker.terminate();
  }
}
read().catch(() => process.exit(1));
