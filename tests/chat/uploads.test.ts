import test from "node:test";
import assert from "node:assert/strict";
import { checkUpload, uploadError } from "../../src/lib/upload.ts";

test("parsers accept same-origin production uploads without developer access", () => {
  const post = (origin: string, site = "same-origin") => new Request("https://app.example/upload", {
    method: "POST", headers: { host: "app.example", origin, "sec-fetch-site": site },
  });
  assert.equal(checkUpload(post("https://app.example")), undefined);
  assert.equal(checkUpload(post("https://other.example"))?.status, 403);
  assert.equal(checkUpload(post("https://app.example", "cross-site"))?.status, 403);
  assert.equal(checkUpload(post("null"))?.status, 403);
});

test("composer shows useful errors for nested and non-JSON failures", () => {
  assert.equal(uploadError(403, { message: "Denied" }, "Failed"), "Denied");
  assert.equal(uploadError(400, {}, "Failed"), "Failed");
  assert.match(uploadError(413, null, "Failed"), /too large/);
});
