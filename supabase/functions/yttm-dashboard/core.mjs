const actions = new Set(["getDrafts", "status", "getSheets", "getTableTopicSpeakers", "saveDraft", "applyDrafts", "reconcileSheet", "changePin"]);
const mutations = new Set(["saveDraft", "applyDrafts", "reconcileSheet", "changePin"]);
const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(value);
const headers = {
  "Content-Type": "application/json", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, x-yttm-sync-status",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function createHandler({ db, saveDraft, upstream, publishableKey, fetchImpl = fetch }) {
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
  async function drafts() {
    const [state] = await db("yttm_primary_state?id=eq.true&select=payload");
    if (!state?.payload?.meetings) throw new Error("Shared state is unavailable.");
    return state.payload;
  }
  async function receipt(requestId) {
    const [row] = await db("yttm_save_receipts?request_id=eq." + encodeURIComponent(requestId) + "&select=result");
    if (!row) return null;
    const result = { ...row.result };
    if (result.ok && result.applied === false) {
      result.draft = true;
      result.drafts = await drafts();
      result.revision = result.drafts.revision;
      result.fieldVersions = result.drafts.fieldVersions;
    }
    if (result.ok && Number.isSafeInteger(result.syncJob)) {
      const [job] = await db("yttm_sheet_outbox?id=eq." + result.syncJob + "&select=state");
      result.syncPending = job?.state !== "done";
    }
    return result;
  }
  async function google(data, timeout) {
    const write = mutations.has(data.action);
    const url = new URL(upstream);
    if (!write) {
      for (const key of ["action", "requestId", "year"]) {
        if (data[key] !== undefined) url.searchParams.set(key, String(data[key]));
      }
      url.searchParams.set("_", String(Date.now()));
    }
    const response = await fetchImpl(url, {
      method: write ? "POST" : "GET",
      headers: write ? { "Content-Type": "text/plain;charset=utf-8" } : {},
      body: write ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(timeout), redirect: "follow",
    });
    if (!response.ok) throw new Error("Meeting service returned " + response.status);
    const result = await response.json();
    if (typeof result.ok !== "boolean") throw new Error("Meeting service returned an invalid response.");
    return result;
  }
  return async request => {
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (request.method !== "POST") return reply({ ok: false, error: "Method not allowed." }, 405);
    // The dashboard is public. Keep its public API-key gate here; privileged
    // writes still go through the existing server's PIN and conflict checks.
    if (request.headers.get("apikey") !== publishableKey) return reply({ ok: false, error: "Invalid API key." }, 401);
    let data;
    const tracksSheetSync = request.headers.get("x-yttm-sync-status") === "1";
    const operationReply = result => reply(!tracksSheetSync && result.ok && result.applied && result.syncPending
      ? { ok: false, pending: true }
      : result);
    try {
      const body = await request.text();
      if (body.length > 65536) return reply({ ok: false, error: "Request too large." }, 413);
      data = JSON.parse(body);
      if (!actions.has(data?.action)) return reply({ ok: false, error: "Unsupported action." }, 400);
      if ((mutations.has(data.action) || data.action === "status") && !validId(data.requestId)) {
        return reply({ ok: false, error: "A valid request ID is required." }, 400);
      }
      if (data.action === "getDrafts") return reply({ ok: true, drafts: await drafts() });
      if (data.action === "saveDraft" && saveDraft) {
        const saved = await saveDraft(data);
        if (saved) return operationReply(saved);
        const alreadySaved = await receipt(data.requestId);
        if (alreadySaved) return operationReply(alreadySaved);
        return reply({ ok: false, code: "PRIMARY_MEETING_UNAVAILABLE", error: "The meeting is not available for shared editing. Your input is kept on this device." });
      }
      if (data.action === "status" || data.action === "saveDraft") {
        const saved = await receipt(data.requestId);
        if (saved) return operationReply(saved);
      }
      if (data.action === "status") {
        if (data.receiptOnly === true) return reply({ ok: false, pending: true });
        // Give a new operation time to commit before consulting Google's
        // short-lived cache (needed for rejections and PIN-change receipts).
        const started = Number(data.requestId.split("_")[0]);
        if (Number.isFinite(started) && Date.now() - started < 8000) return reply({ ok: false, pending: true });
        try { return operationReply(await google(data, 5000)); }
        catch { return reply({ ok: false, pending: true }); }
      }
      try {
        const result = await google(data, mutations.has(data.action) ? 45000 : 20000);
        if (result.ok && result.applied && data.requestId) {
          return operationReply(await receipt(data.requestId) || result);
        }
        return operationReply(result);
      } catch (error) {
        if (mutations.has(data.action)) {
          const saved = await receipt(data.requestId);
          if (saved) return operationReply(saved);
          return reply({ ok: false, pending: true });
        }
        throw error;
      }
    } catch (error) {
      // Never log a request body: it may contain an administrator PIN.
      console.error("Dashboard request failed", data?.action || "parse", error.name);
      return reply({ ok: false, error: "The meeting service is temporarily unavailable. Your pending edits are kept." }, 503);
    }
  };
}
