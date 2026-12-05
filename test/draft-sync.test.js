const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
const sync = fs.readFileSync(path.join(__dirname, "../public/draft-sync.js"), "utf8");
const key = "2099-01-01|theme|Theme";
const tick = () => new Promise(setImmediate);

function client(storage = new Map(), config = {}) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, { open: id === "meetingEditDialog", classList: { toggle() {} } });
    return elements.get(id);
  }
  const state = {
    editMeeting: {}, editFieldVersions: {}, sheetPayload: {},
    sheetBaseValues: { "2099-01-01": { Theme: "Original" } },
    sharedDrafts: { revision: 0, meetings: {}, fieldVersions: {} },
  };
  const requests = [];
  const timers = new Map();
  let timerId = 0;
  const context = vm.createContext({
    setTimeout: (run, delay) => { timers.set(++timerId, { run, delay }); return timerId; },
    clearTimeout: timer => timers.delete(timer),
    state, Date, Math, console, WRITE_ENDPOINT: "test-service", dashboardLoadVersion: 0,
    window: { YTTM_CONFIG: { writeEndpoint: "test-service", ...config }, confirm: () => false },
    localStorage: {
      getItem: name => storage.get(name),
      setItem: (name, value) => storage.set(name, value),
      removeItem: name => storage.delete(name),
    },
    document: {
      getElementById: element,
      querySelectorAll: () => [{ value: context.input, dataset: { editField: "Theme", initialValue: context.initial || "Original" } }],
    },
    canEditActiveMeeting: () => true,
    isAssignmentField: () => false,
    activeEditApiSection: () => "theme",
    sheetDateValue: () => "2099-01-01",
    closeMeetingEditor: () => { state.waitingMeetingSave = null; element("meetingEditDialog").open = false; },
    apiRequest: payload => new Promise((resolve, reject) => requests.push({ payload, resolve, reject })),
    loadDashboard: async () => true,
  });
  vm.runInContext(sync, context);
  vm.runInContext(app.slice(app.indexOf("function applyConfirmedDraft("), app.indexOf("async function loadDashboard(")), context);
  vm.runInContext(app.slice(app.indexOf("function setMeetingEditorControls("), app.indexOf("function openAdminApplyDialog(")), context);
  vm.runInContext(`
    function renderDraftSyncState() { renderLocalSaveState(); }
    function renderSheetPayload() {
      state.displayed = state.sharedDrafts.meetings["2099-01-01"]?.theme?.Theme || "Original";
      renderDraftSyncState();
    }
    globalThis.queue = localSaves;
  `, context);
  return {
    state, context, requests, storage, element, timers,
    enqueueAnother(value) {
      context.enqueueDraftSave({
        action:"saveDraft", meetingDate:"2099-01-01", section:"theme",
        updates:{Theme:value}, baseValues:{Theme:"Original"},
        fieldVersions:{Theme:context.localFieldVersions()[key] || 0},
      });
      context.renderSheetPayload();
    },
    async save(value) {
      context.input = value;
      context.initial = state.displayed || "Original";
      state.editFieldVersions = context.localFieldVersions();
      element("meetingEditDialog").open = true;
      await context.saveMeetingEditor({ preventDefault() {} });
    },
  };
}

function confirmation(value, version) {
  return { ok: true, updated: 1, fieldVersions: { [key]: version }, drafts: {
    revision: version, fieldVersions: { [key]: version }, meetings: { "2099-01-01": { theme: { Theme: value } } },
  } };
}

test("the editor stays open until Supabase confirms the shared draft", async () => {
  const c = client();
  await c.save("Instant");
  assert.equal(c.element("meetingEditDialog").open, true);
  assert.equal(c.element("saveMeetingEdit").disabled, true);
  assert.equal(c.state.displayed ?? "Original", "Original");
  assert.equal(c.requests.length, 1);
  assert.equal(c.state.sharedDrafts.revision, 0, "server snapshot remains unconfirmed");
  assert.equal(c.context.queue.length, 1);
  assert.equal(c.element("applySheetsButton").disabled, true);
  assert.match(c.element("localSaveMessage").textContent, /Not shared yet.*background/);
  assert.ok([...c.storage.values()][0].includes("Instant"), "edit is durable before returning");
  c.requests[0].resolve(confirmation("Instant", 1));
  await tick();
  assert.equal(c.element("meetingEditDialog").open, false);
  assert.equal(c.state.displayed, "Instant");
});

test("rapid re-edits publish only confirmed values and reach the server in order", async () => {
  const c = client();
  await c.save("First");
  c.enqueueAnother("Second");
  assert.equal(c.state.displayed, "Original");
  assert.equal(c.requests.length, 1, "only one server write at a time");
  assert.equal(c.context.queue[1].payload.fieldVersions.Theme, 1);
  c.requests[0].resolve(confirmation("First", 1));
  await tick();
  assert.equal(c.requests.length, 2);
  assert.equal(c.state.displayed, "First", "the second update is not shared yet");
  c.requests[1].resolve(confirmation("Second", 2));
  await tick();
  assert.equal(c.context.queue.length, 0);
  assert.equal(c.state.sharedDrafts.fieldVersions[key], 2);
  assert.equal(c.element("localSavePanel").hidden, true);
});

test("refresh restores the queue and reuses the same request ID", async () => {
  const c = client();
  await c.save("Recover me");
  const restored = client(c.storage);
  assert.equal(restored.context.queue.length, 1);
  assert.equal(restored.context.queue[0].status, "queued");
  assert.equal(restored.context.queue[0].payload.requestId, c.requests[0].payload.requestId);
  restored.state.sharedDrafts.fieldVersions[key] = 1;
  assert.equal(restored.context.localFieldVersions()[key], 1, "already committed restored jobs are not counted twice");
  void restored.context.flushLocalSaves();
  assert.equal(restored.requests[0].payload.requestId, c.requests[0].payload.requestId);
  restored.requests[0].resolve(confirmation("Recover me", 1));
  await tick();
  assert.equal(restored.context.queue.length, 0);
});

test("network failure keeps the local edit, shows an error, and supports retry", async () => {
  const c = client();
  await c.save("Keep me");
  c.requests[0].reject(new Error("Offline"));
  await tick();
  assert.equal(c.state.displayed ?? "Original", "Original");
  assert.equal(c.context.queue[0].status, "error");
  assert.equal(c.element("localSaveActions").hidden, false);
  assert.match(c.element("localSaveMessage").textContent, /Offline/);
  assert.equal(c.element("meetingEditDialog").open, true);
  assert.equal(c.element("saveMeetingEdit").textContent, "Retry sync");
  await c.context.retryLocalSaves();
  assert.equal(c.requests[1].payload.requestId, c.requests[0].payload.requestId);
  c.requests[1].resolve(confirmation("Keep me", 1));
  await tick();
  assert.equal(c.context.queue.length, 0);
});

test("the JSON endpoint automatically retries restored errors with the original persisted ID", async () => {
  const c = client();
  await c.save("Ice breaker");
  c.requests[0].reject(new Error("Confirmation timed out"));
  await tick();
  const restored = client(c.storage, { syncEndpoint: "json-service" });
  assert.equal(restored.context.queue[0].status, "queued");
  void restored.context.flushLocalSaves();
  assert.equal(restored.requests[0].payload.requestId, c.requests[0].payload.requestId);
  restored.requests[0].resolve(confirmation("Ice breaker", 1));
  await tick();
  assert.equal(restored.context.queue.length, 0);
});

test("conflicts retain all local edits and cannot silently overwrite someone else's work", async () => {
  const c = client();
  await c.save("First");
  c.enqueueAnother("Second");
  const error = new Error("Conflict");
  error.result = { code: "DRAFT_CHANGED" };
  c.requests[0].reject(error);
  await tick();
  assert.equal(c.context.queue.length, 2);
  assert.equal(c.state.displayed, "Original");
  assert.equal(c.context.queue[0].status, "conflict");
  await c.context.retryLocalSaves();
  assert.equal(c.requests.length, 1, "retry requires explicit conflict review");
});

test("unavailable local storage leaves the editor open and does not send or lose input", async () => {
  const c = client();
  c.context.localStorage.setItem = () => { throw new Error("Quota exceeded"); };
  await c.save("Do not lose this");
  assert.equal(c.element("meetingEditDialog").open, true);
  assert.equal(c.context.queue.length, 0);
  assert.equal(c.requests.length, 0);
  assert.match(c.element("meetingEditStatus").textContent, /Unable to save on this device/);
});

test("a pending local clear does not change the shared dashboard", () => {
  const c = client();
  c.context.enqueueDraftSave({ action: "saveDraft", meetingDate: "2099-01-01", section: "theme", updates: { Theme: "" } });
  c.context.renderSheetPayload();
  assert.equal(c.state.displayed, "Original");
  assert.equal(c.context.queue[0].payload.updates.Theme, "");
});

test("grouped guest changes are durable together or leave no partial local save", () => {
  const c = client();
  const payloads = [
    {action:'saveDraft',meetingDate:'2099-01-01',section:'attendees',updates:{Attendees:'[]'}},
    {action:'saveDraft',meetingDate:'2099-01-01',section:'roles',updates:{Timer:'Anne (G)'}}
  ];
  c.context.enqueueDraftSaves(payloads);
  assert.equal(c.context.queue.length, 2);
  assert.equal(JSON.parse([...c.storage.values()][0]).length, 2);
  c.context.localStorage.setItem = () => { throw new Error('Quota'); };
  assert.throws(() => c.context.enqueueDraftSaves(payloads), /Unable to keep/);
  assert.equal(c.context.queue.length, 2);
});

test("a lost receipt recovers the committed draft and drains later saves in order", async () => {
  const c = client();
  c.context.fetchSharedDrafts = async () => confirmation("First", 1).drafts;
  await c.save("First");
  c.enqueueAnother("Second");
  c.requests[0].reject(new Error("Confirmation timed out"));
  await tick();
  assert.equal(c.requests.length, 2);
  assert.equal(c.state.displayed, "First");
  assert.equal(c.context.queue.length, 1);
  c.requests[1].resolve(confirmation("Second", 2));
  await tick();
  assert.equal(c.context.queue.length, 0);
});

test("recovery cannot confirm an old identical value without a newer field version", async () => {
  const c = client();
  c.context.fetchSharedDrafts = async () => confirmation("Wanted", 0).drafts;
  c.context.fetchPublicSheets = async () => { throw new Error("Sheet unavailable"); };
  await c.save("Wanted");
  c.requests[0].reject(new Error("Offline"));
  await tick();
  assert.equal(c.context.queue[0].status, "error");
  assert.equal(c.element("localSaveActions").hidden, false);
});

test("a newer conflicting draft stays blocked even if the sheet matches the local value", async () => {
  const c = client();
  c.context.fetchSharedDrafts = async () => confirmation("Someone else's edit", 2).drafts;
  c.context.fetchPublicSheets = () => assert.fail("must not use the sheet to hide a conflicting shared draft");
  await c.save("Wanted");
  const error = new Error("Conflict");
  error.result = { code: "DRAFT_CHANGED" };
  c.requests[0].reject(error);
  await tick();
  assert.equal(c.context.queue[0].status, "conflict");
  assert.equal(c.context.queue.length, 1);
});

test("edits already applied to a Supabase snapshot recover without querying Google", async () => {
  const c = client();
  c.context.fetchSharedDrafts = async () => ({ revision: 4, meetings: {}, fieldVersions: {} });
  c.context.fetchPublicSheets = () => assert.fail("Google is not a save dependency");
  c.context.fetchSupabaseSnapshots = async () => ({ rolesCsv: "snapshot", agendaCsv: "agenda" });
  c.context.sheetDateValue = () => "2026-12-06";
  c.context.parseCsv = () => [["Date", "2026-12-06"], ["Theme", "Applied"]];
  c.context.appendMeetingYear = rows => rows;
  c.context.rowMap = rows => new Map(rows.map(row => [row[0], { row }]));
  c.context.captureSheetBaseValues = () => {};
  await c.save("Applied");
  c.requests[0].reject(new Error("Old receipt expired"));
  await tick();
  assert.equal(c.context.queue.length, 0);
  assert.equal(c.state.sheetPayload.rolesCsv, "snapshot");
  assert.equal(c.state.sharedDrafts.revision, 4);
});

test("a temporary failure retries in place with the same request ID and shares the saved value", async () => {
  const c = client();
  await c.save("Solace");
  const initial = c.requests[0].payload;
  c.requests[0].reject(Object.assign(new Error("confirmation timed out"), { code: "REQUEST_UNCONFIRMED" }));
  await tick();
  assert.equal(c.context.queue[0].status, "error");
  assert.match(c.element("localSaveMessage").textContent, /Not shared yet/);
  assert.equal(c.state.sharedDrafts.revision, 0);
  const [timerId, timer] = [...c.timers.entries()][0];
  assert.equal(timer.delay, 3000);
  c.timers.delete(timerId);
  timer.run();
  assert.equal(c.requests[1].payload.requestId, initial.requestId);
  c.requests[1].resolve(confirmation("Solace", 1));
  await tick();
  assert.equal(c.context.queue.length, 0);
  assert.equal(c.state.sharedDrafts.meetings["2099-01-01"].theme.Theme, "Solace");
});

test("reconnection immediately retries a network error but never a shared edit conflict", async () => {
  const c = client();
  c.context.window.navigator = { onLine: false };
  await c.save("Keep this");
  c.requests[0].reject(new TypeError("Failed to fetch"));
  await tick();
  assert.equal(c.timers.size, 0, "do not retry while explicitly offline");
  c.context.window.navigator.onLine = true;
  c.context.resumeLocalSavesAfterReconnect();
  assert.equal(c.requests[1].payload.requestId, c.requests[0].payload.requestId);
  c.requests[1].reject(Object.assign(new Error("Conflict"), { result: { code: "DRAFT_CHANGED" } }));
  await tick();
  c.context.resumeLocalSavesAfterReconnect();
  assert.equal(c.requests.length, 2);
  assert.equal(c.context.queue[0].status, "conflict");
});
