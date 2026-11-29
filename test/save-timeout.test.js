const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");

function service(fetch) {
  const timers = new Map();
  const scripts = [];
  let id = 0;
  const context = vm.createContext({
    WRITE_ENDPOINT: "https://example.test/exec", AbortController, URLSearchParams,
    Date, Math, fetch, window: {}, newSaveRequestId: () => "test_request_123",
    setTimeout: (callback, delay) => { timers.set(++id, { callback, delay }); return id; },
    clearTimeout: timer => timers.delete(timer),
    document: {
      createElement: () => ({ remove() { scripts.splice(scripts.indexOf(this), 1); } }),
      head: { appendChild: script => scripts.push(script) },
    },
  });
  vm.runInContext(app.slice(app.indexOf("async function apiRequest("), app.indexOf("async function fetchSharedDrafts(")), context);
  return { context, timers, scripts, expire() {
    [...timers.values()].find(timer => timer.delay === 30000).callback();
  } };
}

test("an unresponsive POST is aborted, rejects, and releases its deadline timer", async () => {
  const s = service((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  }));
  const pending = s.context.apiRequest({ action: "saveDraft", requestId: "same_request_123" });
  s.expire();
  await assert.rejects(pending, /timed out.*kept on this device/);
  assert.equal(s.timers.size, 0);
});

test("the overall deadline cancels a pending JSONP receipt and removes its callback", async () => {
  const s = service(async () => ({}));
  const pending = s.context.apiRequest({ action: "saveDraft" });
  await new Promise(setImmediate);
  assert.equal(s.scripts.length, 1);
  s.expire();
  await assert.rejects(pending, /timed out/);
  assert.equal(s.scripts.length, 0);
  assert.equal(Object.keys(s.context.window).length, 0);
  assert.equal(s.timers.size, 0);
});

test("a confirmed request preserves its saved ID and clears both timers", async () => {
  let sent;
  const s = service(async (_, options) => { sent = JSON.parse(options.body); });
  const pending = s.context.apiRequest({ action: "saveDraft", requestId: "persisted_request_123" });
  await new Promise(setImmediate);
  const query = new URL(s.scripts[0].src).searchParams;
  assert.equal(sent.requestId, "persisted_request_123");
  assert.equal(query.get("requestId"), sent.requestId);
  s.context.window[query.get("callback")]({ ok: true });
  assert.equal((await pending).ok, true);
  assert.equal(s.timers.size, 0);
  assert.equal(s.scripts.length, 0);
});
