import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/local-demo.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { localDemoOnly } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

const origin = "http://127.0.0.1:3000";

function request(overrides = {}) {
  const headers = new Headers({ host: "127.0.0.1:3000", origin, "sec-fetch-site": "same-origin" });
  for (const [name, value] of Object.entries(overrides)) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return new Request(origin + "/api/chat", { method: "POST", headers });
}

test("developer-key routes allow only the launched local demo", () => {
  const names = ["NODE_ENV", "OPENUI_LOCAL_DEMO", "VERCEL"];
  const original = names.map((name) => [name, process.env[name]]);
  try {
    process.env.NODE_ENV = "development";
    process.env.OPENUI_LOCAL_DEMO = "1";
    delete process.env.VERCEL;
    assert.equal(localDemoOnly(request()), undefined);
    assert.equal(localDemoOnly(request({ "x-forwarded-host": "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1" })), undefined);
    assert.equal(localDemoOnly(request({ host: "demo.example", origin: "https://demo.example" })).status, 403);
    assert.equal(localDemoOnly(request({ origin: "http://127.0.0.1:9999" })).status, 403);
    assert.equal(localDemoOnly(request({ origin: null })).status, 403);
    assert.equal(localDemoOnly(request({ "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal(localDemoOnly(request({ forwarded: "host=demo.example" })).status, 403);
    assert.equal(localDemoOnly(request({ "x-forwarded-host": "demo.example" })).status, 403);
    assert.equal(localDemoOnly(request({ "x-forwarded-for": "192.0.2.1" })).status, 403);
    process.env.NODE_ENV = "production";
    assert.equal(localDemoOnly(request()).status, 403);
    process.env.NODE_ENV = "development";
    process.env.VERCEL = "1";
    assert.equal(localDemoOnly(request()).status, 403);
    delete process.env.VERCEL;
    delete process.env.OPENUI_LOCAL_DEMO;
    assert.equal(localDemoOnly(request()).status, 403);
  } finally {
    for (const [name, value] of original) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
