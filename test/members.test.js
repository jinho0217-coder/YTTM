const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { webcrypto } = require("node:crypto");
const vm = require("node:vm");

const source = readFileSync(require.resolve("../supabase/functions/yttm-members/index.mjs"), "utf8");
const memberId = "a1b2c3d4-aaaa-bbbb-cccc-0123456789ab";

function service(database) {
  let handle;
  vm.runInNewContext(source, {
    Deno: {
      serve: handler => { handle = handler; },
      env: { get: key => key === "SUPABASE_URL" ? "https://database.test" : "service-role-test" },
    },
    fetch: async (url, init) => {
      const result = await database(new URL(url), init);
      return result === undefined ? new Response(null, { status: 201 }) : Response.json(result);
    },
    crypto: webcrypto, console, Response, URL, TextEncoder,
  });
  return (action, body = {}, token = "") => action
    ? handle(new Request("https://members.test", {
      method: "POST",
      headers: { "content-type": "application/json", "x-yttm-session": token },
      body: JSON.stringify({ action, ...body }),
    }))
    : handle(new Request(`https://members.test?date=${body.date}`));
}

test("roster and profile edits share a term and never write speech metrics", async () => {
  const writes = [];
  const handle = service((url, init) => {
    if (url.pathname.endsWith("/yttm_member_admin_sessions")) return [{}];
    assert.equal(url.pathname, "/rest/v1/rpc/yttm_save_roster");
    writes.push(JSON.parse(init.body).p_rows);
    return true;
  });
  const row = { id: memberId, term: "2026 H2", year: 2026, from: "", to: "VPE", duties: "Education",
    english_name: "Sample", korean_name: "Sam", current_credential: "PM1", highest_achievement: "Level 1",
    completed_learning: "", speech_count: 100, last_speech: "2026-12-01" };
  const session = "a".repeat(72);
  assert.equal((await handle("saveMember", { rows: [row] })).status, 401);
  assert.equal((await handle("saveMember", { rows: [row] }, session)).status, 200);
  assert.equal((await handle("saveMember", { ...row, phone: "123" }, session)).status, 200);
  assert.equal((await handle("saveMember", { ...row, to: "Other" }, session)).status, 400);
  assert.equal(writes.length, 2);
  assert.equal(writes[0][0].fields.phone, undefined);
  assert.equal(writes[1][0].fields.phone, "123");
  for (const [item] of writes) {
    assert.equal(item.term, row.term);
    assert.equal(item.to, "VPE");
    assert.equal(item.fields.current_credential, "PM1");
    assert.equal(item.fields.speech_count, undefined);
    assert.equal(item.fields.last_speech, undefined);
  }
});

test("public lookup returns unique active nicknames, falling back to the name", async () => {
  const handle = service(url => {
    assert.equal(url.searchParams.get("starts_on"), "lte.2026-11-29");
    assert.equal(url.searchParams.get("ends_on"), "gte.2026-11-29");
    assert.equal(url.searchParams.get("select"), "yttm_members!inner(english_name,korean_name)");
    return [["Jiwon", " "], ["Jinho Lim", "Jin"], ["Jinho Lim", "Jin"], ["Stella Yang", "Stella"]]
      .map(([english_name, korean_name]) => ({ yttm_members: { english_name, korean_name, phone: "private" } }));
  });
  const result = await handle(null, { date: "2026-11-29" });
  assert.deepEqual(await result.json(), { names: ["Jin", "Jiwon", "Stella"] });
  assert.equal((await handle(null, { date: "2026-02-30" })).status, 400);
});

test("member deletion requires an admin session and targets one validated ID", async () => {
  let deletes = 0;
  const handle = service((url, init) => {
    if (url.pathname.endsWith("/yttm_member_admin_sessions")) return [{}];
    assert.equal(init.method, "DELETE");
    assert.equal(url.pathname, "/rest/v1/yttm_members");
    assert.equal(url.searchParams.get("id"), "eq." + memberId);
    return ++deletes === 1 ? [{ id: memberId }] : [];
  });
  const token = "a".repeat(72);
  assert.equal((await handle("deleteMember", { id: memberId })).status, 401);
  assert.equal((await handle("deleteMember", { id: "*" }, token)).status, 400);
  assert.equal((await handle("deleteMember", { id: memberId }, token)).status, 200);
  assert.equal((await handle("deleteMember", { id: memberId }, token)).status, 404);
  assert.equal(deletes, 2);
});

test("batch dues validate the full selection and ignore duplicate payments in one write", async () => {
  const token = "a".repeat(72);
  const other = "bbbbbbbb-aaaa-bbbb-cccc-0123456789ab";
  const dates = { starts_on: "2026-10-01", ends_on: "2027-03-31" };
  let writes = 0;
  const handle = service((url, init) => {
    if (url.pathname.endsWith("/yttm_member_admin_sessions")) return [{}];
    assert.equal(url.pathname, "/rest/v1/yttm_member_terms");
    assert.equal(init.method, "POST");
    assert.match(init.headers.prefer, /resolution=ignore-duplicates/);
    assert.deepEqual(JSON.parse(init.body), [memberId, other].map(member_id => ({ member_id, ...dates })));
    writes++;
  });
  const batch = { ids: [memberId, other, memberId], ...dates };
  assert.equal((await handle("addTerms", batch)).status, 401);
  assert.equal((await handle("addTerms", { ...batch, ids: [memberId, "bad"] }, token)).status, 400);
  assert.equal((await handle("addTerms", batch, token)).status, 200);
  assert.equal(writes, 1);
});

test("Member Since follows the earliest remaining paid start", async () => {
  const terms = ["2027-01-01", "2025-04-01", "2026-07-01"].map(starts_on => ({ starts_on }));
  const handle = service(url => url.pathname.endsWith("/yttm_member_admin_sessions")
    ? [{}] : [{ joined_on: "2020-01-01", yttm_member_terms: terms }]);
  async function read() {
    const response = await handle("member", { id: memberId }, "a".repeat(72));
    return (await response.json()).member.joined_on;
  }
  assert.equal(await read(), "2025-04-01");
  terms.splice(1, 1);
  assert.equal(await read(), "2026-07-01");
  terms.length = 0;
  assert.equal(await read(), null);
});

test("membership review counts require an active admin session", async () => {
  const handle = service(url => {
    if (url.pathname.endsWith("/yttm_member_admin_sessions")) return [{}];
    assert.ok(url.pathname.endsWith("/rpc/yttm_term_review"));
    return { term: "2027 H1", active: 18, pending: 3 };
  });
  assert.equal((await handle("termReview")).status, 401);
  const review = await handle("termReview", {}, "a".repeat(72));
  assert.equal((await review.json()).pending, 3);
});

test("private member operations require a live session", async () => {
  const handle = service(url => {
    assert.ok(url.pathname.endsWith("/yttm_member_admin_sessions"));
    return [];
  });
  assert.equal((await handle("member", { id: memberId })).status, 401);
  assert.equal((await handle("list", {}, "a".repeat(72))).status, 401);
});

test("existing PIN verification issues a hashed session and permits member and paid period writes", async () => {
  let tokenHash;
  const handle = service((url, init) => {
    const table = url.pathname.split("/").at(-1);
    const body = init.body && JSON.parse(init.body);
    if (table === "yttm_manage_pin") return { ok: body.p_pin === "1234", error: "Incorrect PIN." };
    if (table === "yttm_member_admin_sessions") {
      if (init.method === "POST") {
        tokenHash = body.token_hash;
        assert.match(tokenHash, /^[a-f0-9]{64}$/);
      }
      if (init.method === "GET") return url.searchParams.get("token_hash") === `eq.${tokenHash}` ? [{ token_hash: tokenHash }] : [];
      return;
    }
    if (table === "yttm_members") {
      assert.equal(body.english_name, "Jin");
      assert.equal(Object.hasOwn(body, "joined_on"), false);
      return [{ id: memberId }];
    }
    assert.equal(table, "yttm_member_terms");
    assert.deepEqual(body, { member_id: memberId, starts_on: "2026-10-01", ends_on: "2027-03-31" });
  });
  assert.equal((await handle("login", { pin: "9999" })).status, 401);
  const { token } = await (await handle("login", { pin: "1234" })).json();
  assert.notEqual(token, tokenHash);
  const saved = await handle("saveMember", {
    english_name: " Jin ", korean_name: "", phone: "", joined_on: "2025-10-01", pathway_stage: "", activity_notes: "",
  }, token);
  assert.deepEqual(await saved.json(), { id: memberId });
  assert.equal((await handle("addTerm", { id: memberId, starts_on: "2026-10-01", ends_on: "2027-03-31" }, token)).status, 200);
  assert.equal((await handle("addTerm", { id: memberId, starts_on: "2027-03-31", ends_on: "2026-10-01" }, token)).status, 400);
});
