import { spawn } from "node:child_process";
import { join } from "node:path";
import { localDemoOnly } from "@/lib/local-demo";
import { PDF_MAX_BYTES, validatePdfUpload } from "@/lib/documents/pdf";

export async function POST(req: Request) {
  const denied = localDemoOnly(req);
  if (denied) return denied;
  const fail = (error: string, status = 400) =>
    Response.json({ error }, { status });
  if (Number(req.headers.get("content-length")) > PDF_MAX_BYTES + 8192)
    return fail("Use a score under 15 MB.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size || file.size > PDF_MAX_BYTES)
    return fail("Choose a PDF or screenshot up to 15 MB.");
  const input = Buffer.from(await file.arrayBuffer());
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    const check = validatePdfUpload(file, input.subarray(0, 5));
    if (!check.ok) return fail(check.message, check.status);
  }
  return new Promise<Response>((resolve) => {
    const child = spawn(
      process.env.GUITAR_PYTHON || "python",
      [
        "-B",
        join(process.cwd(), "scripts/guitar/reader.py"),
        ...(new URL(req.url).searchParams.has("probe") ? ["--probe"] : []),
      ],
      {
        windowsHide: true,
        timeout: 90000,
        env: {
          NODE_ENV: process.env.NODE_ENV,
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          HOME: process.env.HOME,
          PYTHONPATH: join(process.cwd(), ".data/guitar-deps"),
        },
      },
    );
    const missing = () =>
      resolve(
        fail(
          "The local score reader could not start. Check Python and scripts/guitar/requirements.txt.",
          503,
        ),
      );
    child.once("error", missing);
    child.stdin.on("error", () => {});
    child.stderr.resume();
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (part) => {
      output += part;
      if (output.length > 8000000) child.kill();
    });
    req.signal.addEventListener("abort", () => child.kill(), { once: true });
    child.once("close", (code, signal) => {
      if (signal)
        return resolve(
          fail("Score processing stopped. Try a smaller excerpt.", 422),
        );
      if (code) return missing();
      try {
        const score = JSON.parse(output);
        resolve(score.error ? fail(score.error, 422) : Response.json(score));
      } catch {
        resolve(fail("Unreadable score. Try a clearer export.", 422));
      }
    });
    child.stdin.end(input);
  });
}
