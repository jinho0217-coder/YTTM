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
  let request = 0;
  const context = vm.createContext({
    WRITE_ENDPOINT: "https://example.test/exec", AbortController, AbortSignal, URLSearchParams,
    Date, Math, fetch, window: {}, newSaveRequestId: () => `test_request_${++request}`,
    setTimeout: (callback, delay) => { timers.set(++id, { callback, delay }); return id; },
    clearTimeout: timer => timers.delete(timer),
    document: {
      createElement: () => ({ remove() { scripts.splice(scripts.indexOf(this), 1); } }),
      head: { appendChild: script => scripts.push(script) },
    },
  });
  vm.runInContext(app.slice(app.indexOf("async function apiRequest("), app.indexOf("async function fetchSharedDrafts(")), context);
  return { context, timers, scripts, expire(delay = 30000) {
    [...timers.values()].find(timer => timer.delay === delay).callback();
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

test("a receipt confirms approval even while its POST response is still hanging", async () => {
  const s = service(() => new Promise(() => {}));
  const pending = s.context.apiRequest({ action: "applyDrafts", pin: "1234", selections: [] });
  assert.ok([...s.timers.values()].some(timer => timer.delay === 120000));
  assert.equal(s.scripts.length, 1, "receipt polling starts without waiting for POST");
  const query = new URL(s.scripts[0].src).searchParams;
  s.context.window[query.get("callback")]({ ok: true, applied: true });
  assert.equal((await pending).applied, true);
  assert.equal(s.context.apiRequest.pendingApprovals.size, 0);
  assert.equal(s.timers.size, 0);
});

test("an uncertain approval retries the same operation without caching its PIN", async () => {
  const sent = [];
  const s = service(async (_, options) => { sent.push(JSON.parse(options.body)); });
  const payload = { action: "reconcileSheet", pin: "1234", choices: [{ field: "Title 4" }] };
  const first = s.context.apiRequest(payload);
  s.expire(120000);
  await assert.rejects(first, error => error.code === "REQUEST_UNCONFIRMED" && /may already have completed/.test(error.message));
  assert.ok(![...s.context.apiRequest.pendingApprovals.keys()][0].includes("1234"));
  const retry = s.context.apiRequest(payload);
  assert.equal(sent[0].requestId, sent[1].requestId);
  const query = new URL(s.scripts[0].src).searchParams;
  s.context.window[query.get("callback")]({ ok: true });
  await retry;
  assert.equal(s.context.apiRequest.pendingApprovals.size, 0);
});

test("a temporary receipt failure is retried within the operation deadline", async () => {
  const s = service(async () => ({}));
  const pending = s.context.apiRequest({ action: "applyDrafts" });
  s.scripts[0].onerror();
  await new Promise(setImmediate);
  const delay = [...s.timers.entries()].find(([, timer]) => timer.delay === 500);
  s.timers.delete(delay[0]);
  delay[1].callback();
  await new Promise(setImmediate);
  assert.equal(s.scripts.length, 1);
  const query = new URL(s.scripts[0].src).searchParams;
  s.context.window[query.get("callback")]({ ok: true });
  await pending;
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

test("the JSON transport confirms a durable receipt without creating any Google script tags", async () => {
  const calls = [];
  const s = service(async (url, options) => {
    const data = JSON.parse(options.body);
    calls.push({ url, data, options });
    return { ok: true, json: async () => data.action === "status"
      ? { ok: true, draft: true, drafts: { revision: 812 } }
      : { ok: false, pending: true } };
  });
  s.context.window.YTTM_CONFIG = { syncEndpoint: "https://example.test/relay", publishableKey: "public-key" };
  const result = await s.context.apiRequest({ action: "saveDraft", requestId: "saved_request_123" });
  assert.equal(result.drafts.revision, 812);
  assert.equal(s.scripts.length, 0);
  assert.ok(calls.every(call => call.url === "https://example.test/relay"));
  assert.ok(calls.every(call => call.options.headers.apikey === "public-key"));
  assert.equal(calls[0].options.mode, undefined);
  assert.equal(calls[1].data.requestId, "saved_request_123");
  assert.equal(s.timers.size, 0);
});

test("JSON receipts still work on older in-app browsers without AbortSignal helpers", async () => {
  const c = service(async (_url, options) => ({
    ok: true, json: async () => JSON.parse(options.body).action === "status"
      ? { ok: true, draft: true, drafts: { revision: 25 } } : { ok: false, pending: true },
  }));
  c.context.AbortSignal = {};
  c.context.window.YTTM_CONFIG = { syncEndpoint: "https://example.test/relay", publishableKey: "public-key" };
  const result = await c.context.apiRequest({ action: "saveDraft" });
  assert.equal(result.drafts.revision, 25);
  assert.equal(c.timers.size, 0);
});
