import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const server = spawn(process.execPath, [
  require.resolve("next/dist/bin/next"),
  "dev",
  ...process.argv.slice(2),
  "--hostname",
  "127.0.0.1",
], {
  env: { ...process.env, OPENUI_LOCAL_DEMO: "1" },
  stdio: "inherit",
});

server.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.on("exit", (code) => { process.exitCode = code ?? 1; });
