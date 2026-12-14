const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
const approvalFlow = app.slice(
  app.indexOf("async function waitForApprovedSheetSync("),
  app.indexOf("async function changeAdministratorPin("),
);

function setup({ approve = { requestId: "r1", syncPending: false }, receipt, fail } = {}) {
  const status = {};
  const button = { disabled: false, dataset: {} };
  const dialog = { open: true, close() { this.open = false; } };
  const entries = [{ meetingDate: "2026-12-20", section: "roles", label: "Timer" }];
  const state = { adminApplyEntries: entries, sharedDrafts: { revision: 1 } };
  let now = 0;
  let refreshed = 0;
  const context = {
    state, localSaves: [],
    selectedAdminApplyEntries: () => entries,
    document: { getElementById: id => ({ adminApplyPin: { value: "1234" }, adminApplyStatus: status, confirmApplySheets: button, adminApplyDialog: dialog })[id] },
    Date: { now: () => now },
    setTimeout(resolve) { now += 90001; resolve(); },
    apiRequest: async () => { if (fail) throw fail; return approve; },
    jsonpRequest: async () => { assert.equal(dialog.open, true); return receipt; },
    loadDashboard: async () => { refreshed++; },
  };
  vm.runInNewContext(approvalFlow, context);
  return { dialog, status, button, submit: () => context.applySharedDrafts({ preventDefault() {} }), refreshed: () => refreshed };
}

test("immediately confirmed approval closes the dialog and refreshes the dashboard", async () => {
  const flow = setup();
  await flow.submit();
  assert.equal(flow.dialog.open, false);
  assert.equal(flow.refreshed(), 1);
});

test("pending approval keeps the dialog open until Google sync is verified", async () => {
  const flow = setup({ approve: { requestId: "r1", syncPending: true }, receipt: { ok: true, applied: true, syncPending: false } });
  await flow.submit();
  assert.equal(flow.dialog.open, false);
});

test("an unconfirmed sync leaves the dialog open with a warning and prevents resubmission", async () => {
  const flow = setup({ approve: { requestId: "r1", syncPending: true }, receipt: { ok: true, applied: true, syncPending: true } });
  await flow.submit();
  assert.equal(flow.dialog.open, true);
  assert.match(flow.status.textContent, /taking longer/);
  assert.equal(flow.button.disabled, true);
});

test("rejected or stale approval stays open and reports what happened", async () => {
  const rejected = setup({ fail: new Error("Incorrect PIN") });
  await rejected.submit();
  assert.equal(rejected.dialog.open, true);
  assert.match(rejected.status.textContent, /Incorrect PIN/);
  assert.equal(rejected.button.disabled, false);

  const stale = setup({ fail: Object.assign(new Error("Stale draft"), { result: { code: "DRAFT_CHANGED" } }) });
  await stale.submit();
  assert.equal(stale.dialog.open, true);
  assert.match(stale.status.textContent, /reopen/);
  assert.equal(stale.button.disabled, true);
  assert.equal(stale.refreshed(), 1);
});
