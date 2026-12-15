// Keep the status with the name so shared drafts and Sheets round-trip together.
const TENTATIVE_PREFIX = "◷ ";
function isTentative(value) { return /^◷\s/.test(clean(value)); }
function assignmentName(value) { return clean(value).replace(/^◷\s+/, ""); }
function hasGuestSuffix(value) { return /\s*\(G\)\s*$/i.test(clean(value)); }
function assignmentPersonName(value) { return assignmentName(value).replace(/\s*\(G\)\s*$/i, "").trim(); }
function guestAssignment(value, guest) {
  const name = assignmentPersonName(value);
  return name ? `${isTentative(value) ? TENTATIVE_PREFIX : ""}${name}${guest ? " (G)" : ""}` : "";
}
function isGuestAssignment(value, model = state.model, meeting = activeMeeting()) {
  if (hasGuestSuffix(value)) return true;
  const name = normalizeName(value).toLocaleLowerCase();
  if (!name || !model || !meeting) return false;
  const person = readAttendees(model.rowsByLabel.get("Attendees")?.row[meeting.col]).find(p => normalizeName(p.name).toLocaleLowerCase() === name);
  if (person?.guest) return true;
  return [...model.rowsByLabel].some(([label, { row }]) => isAssignmentField(label) && normalizeName(row[meeting.col]).toLocaleLowerCase() === name && hasGuestSuffix(row[meeting.col]));
}
function guestRoleIcon(value) {
  if (!isGuestAssignment(value)) return "";
  return '<svg class="role-guest-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" role="img" aria-label="Guest"><title>Guest</title><circle cx="9" cy="7" r="3.5"/><path d="M2.5 21v-3.5a6.5 6.5 0 0 1 13 0V21M19 7v6m-3-3h6"/></svg>';
}
function isAssignmentField(label) { return ROLE_EDIT_FIELDS.includes(label) || /^(Speaker|Evaluator) [1-4]$/.test(label); }
function confirmedAssignment(value) { return Boolean(normalizeName(value)) && !isTentative(value); }
function confirmDueAssignmentRows(rows, now = new Date()) {
  const today = todayKst(now);
  const mapped = rowMap(rows);
  (rows[0] || []).forEach((value, col) => {
    const date = parseDate(value);
    if (!date || date > today || /no meeting/i.test(`${mapped.get('Special Event')?.row[col] || ''} ${mapped.get('Chairperson')?.row[col] || ''}`)) return;
    rows.forEach(row => { if (isAssignmentField(clean(row[0]))) row[col] = assignmentName(row[col]); });
  });
}
function assignmentInputValue(input) {
  const name = assignmentName(guestAssignment(input.value, isGuestAssignment(input.value)));
  const toggle = document.querySelector(`[data-tentative-field="${CSS.escape(input.dataset.editField)}"]`);
  return name && toggle?.getAttribute("aria-pressed") === "true" ? TENTATIVE_PREFIX + name : name;
}
function resetTentativeAssignment(input) {
  if (!isAssignmentField(input?.dataset?.editField || "")) return;
  const toggle = document.querySelector(`[data-tentative-field="${CSS.escape(input.dataset.editField)}"]`);
  toggle?.setAttribute("aria-pressed", "false");
}
function tentativeIcon(label, value) {
  if (!isTentative(value)) return "";
  return `<button type="button" class="tentative-icon" data-assignment-status="${escapeHtml(label)}" title="예정 · 클릭하여 확정 또는 삭제" aria-label="${escapeHtml(label)} 예정 배정 변경" aria-haspopup="dialog">◷</button>`;
}
function displayAssignment(value) {
  return `${isTentative(value) ? TENTATIVE_PREFIX : ""}${normalizeName(value) || "Pending"}`;
}

function savePeopleUpdates(section, updates, expectedVersions = localFieldVersions()) {
  savePeopleUpdateGroups({ [section]: updates }, expectedVersions);
}
function savePeopleUpdateGroups(groups, expectedVersions = localFieldVersions()) {
  const meeting = activeMeeting();
  if (!meeting || meeting.noMeeting || !canEditActiveMeeting() || !WRITE_ENDPOINT) throw new Error("현재 모임은 수정할 수 없습니다.");
  const meetingDate = sheetDateValue(meeting.date);
  enqueueDraftSaves(Object.entries(groups).filter(([, updates]) => Object.keys(updates).length).map(([section, updates]) => ({ action: "saveDraft", meetingDate, section, updates,
    baseValues: Object.fromEntries(Object.keys(updates).map(label => [label, state.sheetBaseValues[meetingDate]?.[label] || ""])),
    fieldVersions: Object.fromEntries(Object.keys(updates).map(label => [label, Number(expectedVersions[`${meetingDate}|${section}|${label}`] || 0)])),
  })));
  dashboardLoadVersion += 1;
  renderDraftSyncState();
  void flushLocalSaves();
}

function readAttendees(value) {
  if (!clean(value)) return [];
  const people = JSON.parse(value);
  if (!Array.isArray(people) || people.some(p => !p || typeof p.name !== "string" || !clean(p.name) || typeof p.guest !== "boolean")) throw new Error("참석자 명단을 읽을 수 없습니다.");
  return people;
}
function meetingAttendees(model, meeting, { includeTentative = false } = {}) {
  if (!meeting || meeting.noMeeting) return [];
  const people = new Map();
  readAttendees(model.rowsByLabel.get("Attendees")?.row[meeting.col]).forEach(person => {
    const name = normalizeName(person.name) || clean(person.name);
    people.set(name.toLocaleLowerCase(), { name, guest: person.guest, manual: true, roles: [] });
  });
  model.rowsByLabel.forEach(({ row }, label) => {
    if (!isRoleRow(label)) return;
    const name = normalizeName(row[meeting.col]);
    if (!name) return;
    const key = name.toLocaleLowerCase();
    if (isTentative(row[meeting.col])) {
      if (!includeTentative) return;
    }
    if (!people.has(key)) people.set(key, { name, guest: false, manual: false, roles: [] });
    if (hasGuestSuffix(row[meeting.col])) people.get(key).guest = true;
    people.get(key).roles.push({ label, tentative: isTentative(row[meeting.col]) });
  });
  for (const rawName of model.tableTopicNames?.get(meeting.col) || []) {
    const name = normalizeName(rawName);
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    if (!people.has(key)) people.set(key, { name, guest: hasGuestSuffix(rawName), manual: false, roles: [] });
    const person = people.get(key);
    if (!person.roles.some(role => role.label === "Table Topics Speaker")) {
      person.roles.push({ label: "Table Topics Speaker", tentative: false });
    }
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}
// Use the same public, date-specific paid-member lookup as the assignment suggestions.
const attendanceRoster = new Map();
function attendanceNameKey(value) {
  return (normalizeName(value) || clean(value)).normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}
function groupAttendance(people, names) {
  const members = new Map(names.map(name => [attendanceNameKey(name), name]).filter(([key]) => key));
  const attending = new Set(people.map(person => attendanceNameKey(person.name)));
  return {
    members: people.filter(person => members.has(attendanceNameKey(person.name))),
    guests: people.filter(person => !members.has(attendanceNameKey(person.name))),
    absent: [...members].filter(([key]) => !attending.has(key)).map(([, name]) => name)
      .sort((left, right) => left.localeCompare(right)),
  };
}
function meetingAttendanceRoster(meeting) {
  const date = sheetDateValue(meeting.date);
  const cached = attendanceRoster.get(date);
  if (cached && cached.expires > Date.now()) return cached;
  const entry = { names: null, expires: Infinity, error: false };
  attendanceRoster.set(date, entry);
  Promise.resolve().then(async () => {
    const url = new URL("./yttm-members", window.YTTM_CONFIG.libraryEndpoint);
    url.searchParams.set("date", date);
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Roster unavailable");
    const { names } = await response.json();
    if (!Array.isArray(names) || names.some(name => typeof name !== "string")) throw new Error("Invalid roster");
    entry.names = names;
    entry.expires = Date.now() + 60_000;
  }).catch(() => {
    entry.error = true;
    entry.expires = Infinity;
  }).finally(() => {
    const selected = activeMeeting();
    if (selected && sheetDateValue(selected.date) === date && attendanceRoster.get(date) === entry &&
        document.getElementById("attendeesDialog").open) renderAttendees();
  });
  return entry;
}
function invalidateAttendanceRoster() {
  attendanceRoster.clear();
  if (document.getElementById("attendeesDialog").open) renderAttendees();
}
function renderAttendees() {
  const meeting = activeMeeting();
  const button = document.getElementById("attendeesButton");
  const dialog = document.getElementById("attendeesDialog");
  const list = document.getElementById("attendeesList");
  const status = document.getElementById("attendanceRosterStatus");
  const form = document.getElementById("attendeeForm");
  const options = document.getElementById("attendeeNames");
  button.disabled = !meeting || meeting.noMeeting;
  let people;
  try { people = state.model ? meetingAttendees(state.model, meeting) : []; }
  catch (error) {
    status.textContent = error.message;
    form.hidden = true;
    list.textContent = "";
    return;
  }
  document.getElementById("attendeesCount").textContent = people.length;
  if (!dialog.open) return;
  state.attendeesVersions = localFieldVersions();
  const editable = canEditActiveMeeting() && !meeting?.noMeeting && Boolean(WRITE_ENDPOINT);
  const roster = meeting && !meeting.noMeeting ? meetingAttendanceRoster(meeting) : null;
  form.hidden = !editable;
  form.querySelector("button").disabled = !roster?.names;
  document.getElementById("attendeesTitle").textContent = `${meeting ? formatMeetingDate(meeting.date) : ""} Attendees · ${people.length}`;
  const row = person => `
    <li class="attendee-row"><strong>${escapeHtml(person.name)}</strong>
      <div class="attendee-roles">${person.roles.map(role => `<span>${escapeHtml(role.label)}</span>`).join("")}</div>
      ${person.manual && !person.roles.length && editable ? `<button type="button" class="people-icon" data-remove-attendee="${escapeHtml(person.name)}" title="명단에서 삭제" aria-label="${escapeHtml(person.name)} 삭제">×</button>` : ""}
    </li>`;
  const section = (label, items, html, css = "") => `
    <section class="attendance-group ${css}">
      <h3>${label} <span>${items.length}</span></h3>
      <ul class="attendees-list">${items.map(html).join("") || '<li class="attendance-empty">없음</li>'}</ul>
    </section>`;
  if (!roster?.names) {
    options.replaceChildren();
    status.textContent = roster?.error ? "멤버 명단을 불러오지 못했습니다. 팝업을 다시 열어 주세요." : "멤버 명단을 불러오는 중…";
    list.innerHTML = section("참석자", people, row);
    return;
  }
  status.textContent = "";
  const grouped = groupAttendance(people, roster.names);
  options.innerHTML = grouped.absent.map(name => `<option value="${escapeHtml(name)}"></option>`).join("");
  list.innerHTML = section("참석 멤버", grouped.members, row) +
    section("참석 게스트", grouped.guests, row) +
    section("미참석 멤버", grouped.absent, name => `<li class="attendee-row"><strong>${escapeHtml(name)}</strong></li>`, "attendance-absent");
}
function updateAttendee(name, action) {
  const meeting = activeMeeting();
  const people = readAttendees(editableValue(meeting, "Attendees"));
  const key = attendanceNameKey(name);
  if (!key || !normalizeName(name)) throw new Error("참석자 이름을 입력해 주세요.");
  const index = people.findIndex(person => attendanceNameKey(person.name) === key);
  if (action === "remove") {
    if (index < 0) return;
    people.splice(index, 1);
  } else {
    const names = meetingAttendanceRoster(meeting).names;
    if (!names) throw new Error("멤버 명단이 확인되면 추가할 수 있습니다.");
    if (index >= 0 || meetingAttendees(state.model, meeting).some(person => attendanceNameKey(person.name) === key)) {
      throw new Error("이미 명단에 있는 이름입니다.");
    }
    const member = names.find(value => attendanceNameKey(value) === key);
    people.push({ name: member || normalizeName(name), guest: !member });
  }
  if (people.length > 80) throw new Error("참석자는 최대 80명까지 추가할 수 있습니다.");
  savePeopleUpdates("attendees", { Attendees: people.length ? JSON.stringify(people) : "" }, state.attendeesVersions);
}
function initializeMeetingPeople() {
  const dialog = document.getElementById("attendeesDialog");
  const attendeesButton = document.getElementById("attendeesButton");
  const popup = createAnchoredDialog(dialog, attendeesButton, { onOpen: () => {
    const meeting = activeMeeting();
    if (meeting && attendanceRoster.get(sheetDateValue(meeting.date))?.error) {
      attendanceRoster.delete(sheetDateValue(meeting.date));
    }
    dialog.scrollTop = 0;
    document.getElementById("attendeesStatus").textContent = "";
    renderAttendees();
  } });
  document.getElementById("closeAttendeesDialog").addEventListener("click", () => { void popup.close(); });
  document.getElementById("attendeeForm").addEventListener("submit", event => {
    event.preventDefault();
    const input = document.getElementById("attendeeName");
    try {
      updateAttendee(clean(input.value), "add"); input.value = "";
      document.getElementById("attendeesStatus").textContent = ""; input.focus();
    } catch (error) { document.getElementById("attendeesStatus").textContent = error.message; }
  });
  document.getElementById("attendeesList").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-attendee]");
    if (!button) return;
    try {
      updateAttendee(button.dataset.removeAttendee, "remove");
      document.getElementById("attendeesStatus").textContent = "";
    } catch (error) { document.getElementById("attendeesStatus").textContent = error.message; }
  });
  const statusDialog = document.getElementById("assignmentStatusDialog");
  document.getElementById("closeAssignmentStatusDialog").addEventListener("click", () => statusDialog.close());
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-assignment-status]");
    if (!button) return;
    event.stopPropagation(); hideTooltip();
    const label = button.dataset.assignmentStatus;
    state.assignmentStatusEdit = { label, value: editableValue(activeMeeting(), label), meetingDate: sheetDateValue(activeMeeting().date), versions: localFieldVersions() };
    document.getElementById("assignmentStatusTitle").textContent = assignmentName(state.assignmentStatusEdit.value);
    document.getElementById("assignmentStatusMessage").textContent = "";
    statusDialog.querySelectorAll("[data-status-action]").forEach(el => { el.disabled = !canEditActiveMeeting() || !WRITE_ENDPOINT; });
    statusDialog.showModal();
  });
  statusDialog.querySelectorAll("[data-status-action]").forEach(button => button.addEventListener("click", () => {
    const edit = state.assignmentStatusEdit;
    try {
      if (sheetDateValue(activeMeeting().date) !== edit.meetingDate) throw new Error("모임이 변경되었습니다. 다시 열어 주세요.");
      const value = button.dataset.statusAction === "confirm" ? assignmentName(edit.value) : "";
      savePeopleUpdates(/^(Speaker|Evaluator) /.test(edit.label) ? "speeches" : "roles", { [edit.label]: value }, edit.versions);
      statusDialog.close();
    } catch (error) { document.getElementById("assignmentStatusMessage").textContent = error.message; }
  }));
}
