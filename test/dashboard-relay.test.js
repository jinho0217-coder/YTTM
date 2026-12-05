const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = import("../supabase/functions/yttm-dashboard/core.mjs");

test("older tabs keep polling while newer tabs can track an approved job", async () => {
  const { createHandler } = await core;
  let state = "pending";
  const handler = createHandler({
    publishableKey: "public-test-key",
    db: async path => path.startsWith("yttm_sheet_outbox")
      ? [{ state }] : [{ result: { ok: true, applied: true, syncJob: 23 } }],
  });
  const status = async tracks => (await handler(new Request("https://example.test", {
    method: "POST",
    headers: { apikey: "public-test-key", "X-YTTM-Sync-Status": tracks ? "1" : "" },
    body: JSON.stringify({ action: "status", requestId: "approval_test_23" }),
  }))).json();
  assert.deepEqual(await status(false), { ok: false, pending: true });
  assert.equal((await status(true)).syncPending, true);
  state = "done";
  assert.equal((await status(false)).syncPending, false);
  assert.equal((await status(true)).syncPending, false);
});

async function service({ committed = false, google = async () => Response.json({ ok: true }), now = Date.now() } = {}) {
  const { createHandler } = await core;
  const calls = [];
  const drafts = { revision: 812, meetings: { "2026-11-29": { speeches: { "Project 2": "Ice breaker" } } }, fieldVersions: {} };
  const handler = createHandler({
    publishableKey: "public-test-key", upstream: "https://example.test/apps-script",
    db: async path => {
      if (path.startsWith("yttm_primary_state")) return [{ payload: drafts }];
      return committed ? [{ result: { ok: true, applied: false, updated: 1 } }] : [];
    },
    fetchImpl: async (url, options) => { calls.push({ url, options }); return google(url, options); },
  });
  const send = async (data, key = "public-test-key") => {
    const response = await handler(new Request("https://example.test/relay", {
      method: "POST", headers: { apikey: key }, body: JSON.stringify(data),
    }));
    return { status: response.status, data: await response.json() };
  };
  return { send, handler, calls, drafts, requestId: `${now}_persisted_save` };
}

test("the actual lost acknowledgement is recovered from its durable receipt without Google", async () => {
  const s = await service({ committed: true, google: () => assert.fail("must not contact Google") });
  const result = await s.send({ action: "status", requestId: s.requestId });
  assert.equal(result.data.ok, true);
  assert.equal(result.data.draft, true);
  assert.equal(result.data.drafts.meetings["2026-11-29"].speeches["Project 2"], "Ice breaker");
  assert.equal(result.data.revision, 812);
  assert.equal(s.calls.length, 0);
});

test("retrying a committed save returns the receipt without forwarding a duplicate write", async () => {
  const s = await service({ committed: true });
  const result = await s.send({ action: "saveDraft", requestId: s.requestId });
  assert.equal(result.data.ok, true);
  assert.equal(s.calls.length, 0);
});

test("shared drafts use the authoritative database without Google callbacks", async () => {
  const s = await service();
  const result = await s.send({ action: "getDrafts" });
  assert.deepEqual(result.data.drafts, s.drafts);
  assert.equal(s.calls.length, 0);
});

test("new writes preserve their ID and conflict/PIN checks in the existing service", async () => {
  const s = await service({ google: async () => Response.json({ ok: false, code: "DRAFT_CHANGED", error: "Conflict" }) });
  const payload = { action: "saveDraft", requestId: s.requestId, updates: { "Project 2": "Ice breaker" }, fieldVersions: { "Project 2": 3 } };
  const result = await s.send(payload);
  assert.equal(result.data.code, "DRAFT_CHANGED");
  assert.equal(s.calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(s.calls[0].options.body), payload);
});

test("a new pending operation does not fan out more Google requests", async () => {
  const s = await service();
  const result = await s.send({ action: "status", requestId: s.requestId });
  assert.equal(result.data.pending, true);
  assert.equal(s.calls.length, 0);
});

test("server rejections are recovered from Google's cache when no durable receipt exists", async () => {
  const s = await service({ now: Date.now() - 20000, google: async () => Response.json({ ok: false, error: "Incorrect administrator PIN." }) });
  const result = await s.send({ action: "status", requestId: s.requestId });
  assert.match(result.data.error, /Incorrect/);
  assert.equal(s.calls[0].options.method, "GET");
});

test("unsupported actions, invalid IDs and missing API keys never reach Google or privileged mutations", async () => {
  const s = await service();
  assert.equal((await s.send({ action: "saveDraft", requestId: "bad" })).status, 400);
  assert.equal((await s.send({ action: "getDrafts" }, "wrong")).status, 401);
  assert.equal((await s.send({ action: "runSQL" })).status, 400);
  assert.equal(s.calls.length, 0);
  const preflight = await s.handler(new Request("https://example.test/relay", { method: "OPTIONS" }));
  assert.match(preflight.headers.get("access-control-allow-headers"), /apikey/);
});

test("a 2027 save is acknowledged by Supabase without consulting a hanging Google backup", async () => {
  const { createHandler } = await core;
  const drafts = { revision: 20, meetings: { "2027-01-03": { theme: { Theme: "New" } } } };
  const handler = createHandler({
    publishableKey: "test-key",
    saveDraft: async data => {
      assert.equal(data.meetingDate, "2027-01-03");
      return { ok: true, draft: true, drafts };
    },
    db: async () => [],
    fetchImpl: () => assert.fail("Google backup cannot hold the save open"),
  });
  const request = new Request("https://example.test", { method: "POST", headers: { apikey:"test-key" },
    body: JSON.stringify({ action:"saveDraft", requestId:"test_save_123", meetingDate:"2027-01-03" }) });
  const response = await handler(request);
  assert.deepEqual((await response.json()).drafts, drafts);
});

test("an unavailable Supabase meeting and receipt-only polling never send Google writes", async () => {
  const { createHandler } = await core;
  const handler = createHandler({
    publishableKey: "test-key",
    saveDraft: async () => null,
    db: async () => [],
    fetchImpl: () => assert.fail("no Google fallback for a user draft"),
  });
  const send = async data => (await handler(new Request("https://example.test", { method:"POST", headers:{ apikey:"test-key" },
    body:JSON.stringify({ requestId:"old_recovery_5", ...data }) }))).json();
  assert.equal((await send({ action:"saveDraft" })).code, "PRIMARY_MEETING_UNAVAILABLE");
  assert.deepEqual(await send({ action:"status", receiptOnly:true }), { ok:false, pending:true });
});
