// ActionStatus view model: idle renders nothing; success is never inferred.
import { test } from "node:test";
import assert from "node:assert/strict";
import { actionStatusView } from "../../src/components/kit/action-status.ts";

test("idle, unknown states, and empty labels render nothing", () => {
  assert.equal(actionStatusView("idle", "Ready"), null);
  assert.equal(actionStatusView("done", "Sent"), null);
  assert.equal(actionStatusView(undefined, "Sent"), null);
  assert.equal(actionStatusView("working", "   "), null);
  assert.equal(actionStatusView("success", undefined), null);
});

test("working shows a spinner with a polite status role", () => {
  const v = actionStatusView("working", " Sending… ");
  assert.deepEqual(v && { role: v.role, icon: v.icon, label: v.label }, {
    role: "status",
    icon: "spinner",
    label: "Sending…",
  });
});

test("success and error map to check and alert", () => {
  assert.equal(actionStatusView("success", "Sent")?.icon, "check");
  const err = actionStatusView("error", "Couldn't send");
  assert.equal(err?.role, "alert");
  assert.equal(err?.icon, "cross");
});
