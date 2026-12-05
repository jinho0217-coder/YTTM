// Keep unconfirmed edits in the form and durable device queue, never in the
// shared schedule. Only a confirmed Supabase draft is shown on the dashboard.
const LOCAL_SAVE_KEY = `yttm-pending-saves-v1:${window.YTTM_CONFIG?.writeEndpoint || ""}`;
let draftSyncBusy = false;
let localSaveRetryTimer = null;
const LOCAL_SAVE_RETRY_DELAYS = [3000, 10000, 25000];

function retryableDraftFailure(error) {
  return error.code === "REQUEST_UNCONFIRMED" || error.retryable === true ||
    error.name === "TypeError" || error.message === "Shared draft changed. Retry sync.";
}

function scheduleLocalSaveRetry(operation) {
  if (localSaveRetryTimer !== null || !operation.retryable || operation.status !== "error") return;
  const count = Number(operation.retryCount || 0);
  if (count >= LOCAL_SAVE_RETRY_DELAYS.length || window.navigator?.onLine === false) return;
  localSaveRetryTimer = setTimeout(() => {
    localSaveRetryTimer = null;
    if (operation !== localSaves[0] || operation.status !== "error" || window.navigator?.onLine === false) return;
    operation.retryCount = count + 1;
    operation.status = "queued";
    void flushLocalSaves();
  }, LOCAL_SAVE_RETRY_DELAYS[count]);
}

function resumeLocalSavesAfterReconnect() {
  if (draftSyncBusy || !localSaves.length) return;
  const operation = localSaves[0];
  if (operation.status === "error" && operation.retryable) {
    if (localSaveRetryTimer !== null) clearTimeout(localSaveRetryTimer);
    localSaveRetryTimer = null;
    operation.status = "queued";
    operation.retryCount = 0;
  }
  void flushLocalSaves();
}
const localSaves = restoreLocalSaves();

function restoreLocalSaves() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY) || "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(item => item?.payload?.action === "saveDraft")
      .map(item => ({ ...item, status: item.status === "sending" ||
        (item.status === "error" && window.YTTM_CONFIG?.syncEndpoint) ? "queued" : item.status }));
  } catch (error) {
    console.warn("Unable to restore pending edits.", error);
    return [];
  }
}

function persistLocalSaves() {
  localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(localSaves));
}

function newSaveRequestId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function localFieldVersions() {
  const versions = { ...state.sharedDrafts.fieldVersions };
  localSaves.forEach(({ payload }) => {
    Object.keys(payload.updates).forEach(label => {
      const key = `${payload.meetingDate}|${payload.section}|${label}`;
      // A restored request may already be committed on the server. Its saved
      // expected version prevents counting that same write a second time.
      versions[key] = Math.max(Number(versions[key] || 0), Number(payload.fieldVersions?.[label] || 0) + 1);
    });
  });
  return versions;
}

function enqueueDraftSave(payload) {
  return enqueueDraftSaves([payload])[0];
}
function enqueueDraftSaves(payloads) {
  const count = localSaves.length;
  localSaves.push(...payloads.map(payload => ({ status: "queued", payload: { ...payload, requestId: newSaveRequestId() } })));
  try {
    persistLocalSaves();
  } catch (error) {
    localSaves.splice(count);
    throw new Error("Unable to keep this edit on your device. Free browser storage and try again.");
  }
  return localSaves.slice(count);
}

function renderLocalSaveState() {
  const failedHead = ["conflict", "error"].includes(localSaves[0]?.status) ? localSaves[0] : null;
  localSaves.forEach(operation => operation.onStatus?.(failedHead || operation));
  const panel = document.getElementById("localSavePanel");
  panel.hidden = !localSaves.length;
  if (!localSaves.length) return;
  const failed = failedHead;
  const message = document.getElementById("localSaveMessage");
  message.textContent = failed
    ? `Not shared yet · On this device only. ${failed.error}`
    : `Not shared yet · Syncing ${localSaves.length} save${localSaves.length === 1 ? "" : "s"} in the background…`;
  panel.classList.toggle("has-error", Boolean(failed));
  document.getElementById("localSaveActions").hidden = !failed;
  document.getElementById("retryLocalSaves").textContent = failed?.status === "conflict" ? "Review and send my changes" : "Retry sync";
  document.getElementById("localSaveValues").textContent = localSaves.map(({ payload }) =>
    `${payload.meetingDate}\n${Object.entries(payload.updates).map(([label, value]) => `${label}: ${value || "(clear value)"}`).join("\n")}`
  ).join("\n\n");
  const badge = document.getElementById("draftSyncBadge");
  badge.className = "draft-sync-badge pending";
  badge.textContent = failed ? "Saved on device · Sync needs attention" : `Syncing · ${localSaves.length}`;
  const applyButton = document.getElementById("applySheetsButton");
  applyButton.classList.toggle("pending", true);
  applyButton.disabled = true;
  applyButton.textContent = "Waiting for sync";
}

async function flushLocalSaves() {
  if (draftSyncBusy || !state.sheetPayload || !localSaves.length || !WRITE_ENDPOINT) return;
  if (["error", "conflict"].includes(localSaves[0].status)) return;
  draftSyncBusy = true;
  try {
    while (localSaves.length) {
      const operation = localSaves[0];
      try {
        operation.status = "sending";
        persistLocalSaves();
        let result;
        try {
          result = await apiRequest(operation.payload);
        } catch (error) {
          // A lost acknowledgement does not mean that the write failed. Read
          // the authoritative values before stopping the rest of the queue.
          result = await recoverDraftSave(operation.payload).catch(() => null);
          if (!result) throw error;
        }
        localSaves.shift();
        try { persistLocalSaves(); } catch (error) { localSaves.unshift(operation); throw error; }
        dashboardLoadVersion += 1;
        applyConfirmedDraft(result, operation.payload.meetingDate, operation.payload.section, operation.payload.updates);
        operation.onConfirmed?.();
      } catch (error) {
        const conflict = ["SHEET_CHANGED", "DRAFT_CHANGED"].includes(error.result?.code);
        operation.status = conflict ? "conflict" : "error";
        operation.retryable = !conflict && retryableDraftFailure(error);
        operation.error = conflict
          ? "Someone changed these fields first. Review before sending your local edits again."
          : `Sync is not confirmed: ${error.message}`;
        if (conflict) {
          const currentValues = error.result.sheetValues || Object.fromEntries(
            (error.result.conflicts || []).filter(item => typeof item === "object").map(item => [item.label, item.value ?? item.sheetValue ?? ""]));
          operation.error += ` Current shared values: ${Object.entries(currentValues).map(([label, value]) => `${label}: ${value || "(empty)"}`).join("; ")}`;
        }
        try { persistLocalSaves(); } catch (_) {}
        if (conflict) await loadDashboard(true);
        else scheduleLocalSaveRetry(operation);
        break;
      }
    }
  } finally {
    draftSyncBusy = false;
    renderDraftSyncState();
  }
}

async function recoverDraftSave(payload) {
  const drafts = await fetchSharedDrafts();
  const updates = Object.entries(payload.updates);
  const shared = drafts.meetings?.[payload.meetingDate]?.[payload.section] || {};
  if (updates.every(([label, value]) => shared[label] === value &&
      Number(drafts.fieldVersions?.[`${payload.meetingDate}|${payload.section}|${label}`] || 0) >
      Number(payload.fieldVersions?.[label] || 0))) {
    return { ok: true, drafts };
  }
  // Also recover edits applied directly to Sheets while this device was stuck.
  // A differing shared draft must still be reviewed rather than discarded.
  if (payload.section === "tableTopics" || updates.some(([label, value]) =>
      Object.hasOwn(shared, label) && shared[label] !== value)) return null;
  const snapshot = await fetchSupabaseSnapshots();
  const nextYearRoles = snapshot.nextYearRolesCsv ? parseCsv(snapshot.nextYearRolesCsv) : null;
  const rows = appendMeetingYear(parseCsv(snapshot.rolesCsv), nextYearRoles);
  const column = rows[0]?.indexOf(payload.meetingDate);
  const fields = rowMap(rows);
  if (!(column > 0) || !updates.every(([label, value]) =>
      String(fields.get(label)?.row[column] ?? "").trim() === value)) return null;
  captureSheetBaseValues(rows);
  state.sheetPayload = { ...state.sheetPayload, ...snapshot, nextYearRoles: nextYearRoles ?? state.sheetPayload.nextYearRoles };
  return { ok: true, drafts };
}

async function retryLocalSaves() {
  if (draftSyncBusy || !localSaves.length) return;
  if (localSaveRetryTimer !== null) clearTimeout(localSaveRetryTimer);
  localSaveRetryTimer = null;
  const conflict = localSaves[0].status === "conflict";
  if (conflict) {
    if (!window.confirm("Another person changed these fields. Send your local edits again using the latest version? This can replace their current values. Your pending edits are listed below.")) return;
    const hasTableTopicEdits = localSaves.some(({ payload }) => payload.section === "tableTopics");
    if (!await loadDashboard(true, hasTableTopicEdits)) return;
    const versions = { ...state.sharedDrafts.fieldVersions };
    localSaves.forEach(({ payload }) => {
      Object.keys(payload.updates).forEach(label => {
        const key = `${payload.meetingDate}|${payload.section}|${label}`;
        payload.fieldVersions[label] = Number(versions[key] || 0);
        versions[key] = payload.fieldVersions[label] + 1;
        if (payload.section === "tableTopics") {
          const { names } = tableTopicAgendaSource(state.sheetPayload, payload.meetingDate.slice(0, 4));
          const index = Number(label.split(" ").at(-1)) - 1;
          if (names) payload.baseValues[label] = names[index] || "";
        } else {
          payload.baseValues[label] = state.sheetBaseValues[payload.meetingDate]?.[label] || "";
        }
      });
      payload.requestId = newSaveRequestId();
    });
  }
  localSaves.forEach(item => {
    item.status = "queued";
    delete item.error;
    delete item.retryCount;
    delete item.retryable;
  });
  try { persistLocalSaves(); } catch (error) {
    localSaves[0].status = "error";
    localSaves[0].error = error.message;
    renderDraftSyncState();
    return;
  }
  renderDraftSyncState();
  void flushLocalSaves();
}

function discardLocalSaves() {
  if (draftSyncBusy || !localSaves.length) return;
  if (!window.confirm("Discard all edits that have not been confirmed by the shared service?")) return;
  try { localStorage.removeItem(LOCAL_SAVE_KEY); } catch (_) { return; }
  if (localSaveRetryTimer !== null) clearTimeout(localSaveRetryTimer);
  localSaveRetryTimer = null;
  localSaves.length = 0;
  renderSheetPayload(state.sheetPayload);
  void loadDashboard(true);
}
