(() => {
  const endpoint = new URL("./yttm-members", window.YTTM_CONFIG.libraryEndpoint);
  const admin = document.createElement("dialog");
  admin.className = "admin-dialog members-dialog";
  admin.setAttribute("aria-labelledby", "memberAdminTitle");
  admin.innerHTML = `
    <div class="members-heading">
      <h2 id="memberAdminTitle">Admin</h2>
      <button type="button" class="dialog-close" data-admin-close aria-label="Close Admin">&times;</button>
    </div>
    <p role="status" data-admin-status></p>
    <form data-admin-login>
      <label class="admin-pin-field">Administrator PIN
        <input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required>
      </label>
      <button class="primary-button">Sign in</button>
    </form>
    <div data-admin-menu hidden>
      <nav class="members-toolbar" aria-label="Admin options">
        <button type="button" class="secondary-button" data-admin-members><span data-members-label>Member Management</span><span class="compact-label" data-members-short>Members</span></button>
        <button type="submit" form="memberProfileForm" class="primary-button" data-save-member hidden>Save<span class="full-label"> Member</span></button>
        <button type="button" class="secondary-button" data-delete-member hidden>Delete<span class="full-label"> Member</span></button>
        <button type="button" class="secondary-button" data-admin-password aria-label="Change Password"><span class="full-label">Change Password</span><span class="compact-label">PIN</span></button>
        <button type="button" class="secondary-button" data-admin-logout>Sign out</button>
      </nav>
      <section data-member-list hidden>
        <p data-review-message hidden></p>
        <div class="roster-tools">
          <select aria-label="Dues term" data-member-term></select>
          <button type="button" data-toggle-add aria-expanded="false" class="secondary-button">+ Add members</button>
        </div>
        <form data-quick-add hidden>
          <textarea aria-label="Member names" data-names rows="3" required placeholder="Type or paste one name per line"></textarea>
          <button class="primary-button">Add members</button>
        </form>
        <details data-officers>
          <summary data-officer-title>Club officers</summary>
          <label>Officer year<select data-officer-year></select></label>
          <ul data-officer-list></ul>
          <form data-officer-form>
            <div class="members-fields">
              <label>Position<select name="position"></select></label>
              <label>Member<select name="member_id"></select></label>
              <label>Responsibilities<input name="duties" maxlength="300"></label>
            </div>
            <button class="primary-button">Save officer</button>
          </form>
        </details>
        <div class="roster-heading">
          <strong data-roster-title></strong>
          <button type="button" data-edit-roster>Edit</button>
          <button type="button" data-cancel-roster hidden>Cancel</button>
          <button type="button" data-save-roster hidden>Save changes</button>
          <button type="button" data-record-dues></button>
        </div>
        <div class="dues-batch" data-batch>
          <label><input type="checkbox" data-check-visible> Select all</label>
          <button type="button" class="primary-button" data-pay-selected hidden>Mark as Paid</button>
        </div>
        <div data-roster-summary>
          <div class="roster-columns roster-labels">
            <span>Member</span><span data-position-heading></span><span>Current Credential</span><span>Highest Achievement</span>
            <span>Completed Learning</span><span>Last Speech</span><span>Speech Count</span>
          </div>
        </div>
        <ul class="members-list" data-member-rows></ul>
      </section>
      <section data-member-detail hidden>
        <h3 data-member-heading tabindex="-1">Member Details</h3>
        <form id="memberProfileForm" data-member-form>
          <h4>Member Profile</h4>
          <div class="members-fields">
            <label>Name <input name="english_name" maxlength="100" required></label>
            <label>Nick name <input name="korean_name" maxlength="100"></label>
            <label>Phone Number <input name="phone" type="tel" maxlength="50"></label>
            <label>Member Since <input data-member-since readonly></label>
            <label data-profile-position></label>
          </div>
          <h4 data-education-heading>Education</h4>
          <div class="members-fields">
            <label>Current Credential <input name="current_credential" maxlength="100"></label>
            <label>Highest Achievement <input name="highest_achievement" maxlength="150"></label>
            <label>Completed Learning <input name="completed_learning" maxlength="500"></label>
          </div>
          <div class="members-fields">
            <label>Pathway Stage <input name="pathway_stage" maxlength="150"></label>
          </div>
        </form>
        <section data-member-terms hidden>
          <h4>Membership Dues</h4>
          <form class="members-actions" data-term-form>
            <label>Membership term <select name="term" required></select></label>
            <button class="secondary-button">Mark as Paid</button>
          </form>
          <div class="members-fields">
            <label>Last Speech <input data-last-speech readonly></label>
            <label>Speech Count <input data-speech-count readonly></label>
          </div>
          <ul class="members-list" data-member-periods></ul>
          <details data-progress>
            <summary data-progress-title>Membership progress</summary>
            <div data-comparison></div>
          </details>
        </section>
        <section class="member-activity-panel">
          <label>Activity Notes <textarea form="memberProfileForm" name="activity_notes" maxlength="10000" rows="2"></textarea></label>
          <details data-member-activity>
            <summary>Detailed Activity</summary>
            <ul class="members-list" data-member-history></ul>
          </details>
        </section>
      </section>
      <form data-admin-pin-form hidden>
        <h3>Change Password</h3>
        <label>PIN to Change <select name="target"><option value="admin">Administrator PIN</option><option value="master">Master PIN</option></select></label>
        <label>Current PIN <input name="currentPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="current-password" required></label>
        <label>New PIN <input name="newPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" required></label>
        <label>Confirm New PIN <input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" required></label>
        <button class="primary-button">Change PIN</button>
      </form>
    </div>`;
  document.body.append(admin);

  const find = key => admin.querySelector(`[data-${key}]`);
  const status = find("admin-status");
  const login = find("admin-login");
  const memberForm = find("member-form");
  const names = find("names");
  const termForm = find("term-form");
  const pinForm = find("admin-pin-form");
  const termFilter = find("member-term");
  const panes = [find("member-list"), find("member-detail"), pinForm];
  const formValues = form => Object.fromEntries(new FormData(form));
  let session = "";
  let members = [];
  let officers = [];
  const officerForm = find("officer-form");
  const responsibilities = {
    President: "Club operations and leadership",
    VPE: "Meetings, education programs and Pathways progress",
    VPM: "Guest invitations, recruitment and member retention",
    VPPR: "Club promotion, social media, posters and external communications",
    Treasurer: "Dues, expenses and budget",
    Secretary: "Minutes, membership records and club records",
    "Sergeant at Arms": "Venue, equipment, meeting setup and cleanup",
  };
  for (const position of Object.keys(responsibilities)) {
    officerForm.elements.position.add(new Option(position, position));
  }
  document.getElementById("guestGuideButton").addEventListener("click", async () => {
    const title = document.getElementById("clubOfficerTitle");
    const list = document.getElementById("clubOfficerList");
    list.textContent = "Loading…";
    try {
      const url = new URL(endpoint);
      url.searchParams.set("officers", "current");
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const { year, officers } = await response.json();
      title.textContent = `Club officers · ${year}`;
      const names = new Map(officers.map(row => [row.position, row.name]));
      list.innerHTML = Object.keys(responsibilities).filter(role => names.has(role))
        .map(role => `<div><dt>${role}</dt><dd>${escapeHtml(names.get(role))}</dd></div>`).join("") ||
        "No officers announced yet.";
    } catch {
      list.textContent = "Officer list unavailable. Please reopen the guide to retry.";
    }
  });
  const selectedIds = new Set();
  let showPaid = true;
  let member = null;
  let sessionVersion = 0;
  let working = false;

  function show(pane) {
    const editing = pane === find("member-detail");
    find("members-label").textContent = editing ? "Back to Members" : "Member Management";
    find("members-short").textContent = editing ? "Back" : "Members";
    find("save-member").hidden = !editing;
    find("delete-member").hidden = !editing || !member;
    for (const panel of panes) panel.hidden = panel !== pane;
  }

  function resetSession() {
    setEditing(false);
    sessionVersion++;
    session = "";
    refreshReview();
    members = [];
    officers = [];
    find("officer-year").replaceChildren();
    find("officers").open = false;
    find("officer-list").replaceChildren();
    officerForm.reset();
    officerForm.elements.member_id.replaceChildren();
    showPaid = true;
    selectedIds.clear();
    names.value = "";
    toggleAdd(false);
    names.readOnly = false;
    member = null;
    for (const key of ["member-rows", "member-history", "member-periods"]) find(key).replaceChildren();
    memberForm.reset();
    termForm.reset();
    login.reset();
    pinForm.reset();
    find("admin-menu").hidden = true;
    login.hidden = false;
    if (admin.open) login.elements.pin.focus();
  }

  async function request(action, fields = {}) {
    const version = sessionVersion;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "x-yttm-session": session },
      body: JSON.stringify({ action, ...fields }),
    });
    const result = await response.json();
    if (response.ok && ["saveMember", "addTerms", "addTerm", "removeTerm", "deleteMember"].includes(action)) {
      void refreshReview();
    }
    if (version !== sessionVersion) throw new Error("The Admin session ended.");
    if (response.status === 401 && action !== "login") resetSession();
    if (!response.ok) throw new Error(result.error || "The member service is unavailable.");
    return result;
  }

  async function run(control, work) {
    if (working) return;
    working = true;
    const version = sessionVersion;
    control.disabled = true;
    status.textContent = "";
    try {
      await work();
    } catch (error) {
      if (admin.open && (version === sessionVersion || !session)) status.textContent = error.message;
    } finally {
      working = false;
      control.disabled = false;
    }
  }

  function termDates(value) {
    const [year, half] = value.split(" ");
    return half === "H1"
      ? { starts_on: year + "-04-01", ends_on: year + "-09-30" }
      : { starts_on: year + "-10-01", ends_on: (Number(year) + 1) + "-03-31" };
  }

  function periodName(term) {
    const [year, half] = term.split(" ");
    return half === "H1" ? `Apr–Sep ${year}` : `Oct ${year}–Mar ${Number(year) + 1}`;
  }

  function termLabel(term) {
    const year = term.starts_on.slice(0, 4);
    const label = year + (term.starts_on.slice(5, 7) <= "09" ? " H1" : " H2");
    const dates = termDates(label);
    return dates.starts_on === term.starts_on && dates.ends_on === term.ends_on
      ? periodName(label) : `${term.starts_on} to ${term.ends_on}`;
  }

  function seoulDate() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  }

  function currentTerm() {
    const [year, month] = seoulDate().split("-").map(Number);
    if (month < 4) return (year - 1) + " H2";
    return year + (month <= 9 ? " H1" : " H2");
  }

  function populateTerms() {
    const year = Number(currentTerm().slice(0, 4));
    const selected = termFilter.value || currentTerm();
    let first = year - 5;
    let last = year + 5;
    for (const person of members) {
      for (const term of person.yttm_member_terms) {
        first = Math.min(first, Number(term.starts_on.slice(0, 4)));
        last = Math.max(last, Number(term.ends_on.slice(0, 4)));
      }
    }
    termFilter.replaceChildren();
    for (let y = last; y >= first; y--) {
      for (const term of [y + " H2", y + " H1"]) termFilter.add(new Option(periodName(term), term));
    }
    termFilter.value = selected;
    termForm.elements.term.innerHTML = termFilter.innerHTML;
    const yearSelect = find("officer-year");
    const selectedYear = yearSelect.value || seoulDate().slice(0, 4);
    yearSelect.replaceChildren();
    for (let y = last; y >= first; y--) yearSelect.add(new Option(String(y)));
    yearSelect.value = selectedYear;
  }

  function termEducation(person, term) {
    const history = person?.education_history || {};
    if (term > currentTerm() && !history[term]) return null;
    const key = Object.keys(history).sort().filter(item => item <= term).at(-1);
    if (!key) return null;
    const { baseline, latest } = history[key];
    return { baseline: key === term ? baseline : latest, latest };
  }

  function rosterMetrics(person) {
    const education = termEducation(person, termFilter.value)?.latest;
    const dates = termSpeeches(person, termFilter.value);
    const metrics = educationFields.map(([field, label]) => [label, education?.[field] || "—"]);
    metrics.unshift([find("position-heading").textContent, positionsFor(person).join(", ") || "—"]);
    metrics.push(["Last Speech", dates[0] || "—"], ["Speech Count", String(dates.length)]);
    return metrics.map(([label, value]) =>
      `<span class="roster-value" data-label="${label}">${escapeHtml(value)}</span>`).join("");
  }

  function officerYear() {
    return Number(find("officer-year").value);
  }
  function positionsFor(person) {
    return officers.filter(row => row.term_year === officerYear() && row.member_id === person.id).map(row => row.position);
  }

  function positionControl(person) {
    const held = positionsFor(person);
    const options = Object.keys(responsibilities).map(position => new Option(position, position));
    const select = document.createElement("select");
    select.name = "position";
    select.dataset.from = held[0] || "";
    select.add(new Option("No position", ""));
    for (const option of options) {
      const owner = officers.find(row => row.term_year === officerYear() && row.position === option.value)?.member_id;
      option.disabled = !!owner && owner !== person.id;
      select.add(option);
    }
    select.value = held[0] || "";
    if (held.length > 1) {
      select.add(new Option(held.join(", "), "multiple"));
      select.value = "multiple";
      select.disabled = true;
      select.title = "Edit multiple positions under Club officers";
    }
    return ["Position · " + officerYear(), select];
  }

  function rosterValues(form, person, term) {
    const select = form.elements.position;
    const to = select.disabled ? select.dataset.from : select.value;
    return { ...formValues(form), id: person.id, term, year: officerYear(), from: select.dataset.from,
      to, duties: responsibilities[to] || "" };
  }
  find("officer-year").addEventListener("change", renderList);

  function selectOfficer() {
    const position = officerForm.elements.position.value;
    const row = officers.find(item => item.term_year === officerYear() && item.position === position);
    officerForm.elements.member_id.value = row?.member_id || "";
    officerForm.elements.duties.value = row?.duties ?? responsibilities[position];
  }

  function renderOfficers() {
    const year = officerYear();
    find("position-heading").textContent = `Position · ${year}`;
    find("officer-title").textContent = `Club officers · ${year} (Jan–Dec)`;
    const select = officerForm.elements.member_id;
    select.replaceChildren(new Option("Unassigned", ""));
    const namesById = new Map();
    for (const person of members) {
      const display = [person.korean_name, person.english_name].filter(Boolean).join(" · ");
      select.add(new Option(display, person.id));
      namesById.set(person.id, person.korean_name || person.english_name);
    }
    find("officer-list").innerHTML = Object.keys(responsibilities).map(position => {
      const row = officers.find(item => item.term_year === year && item.position === position);
      return `<li><button type="button" data-position="${position}">${position}</button>
        <strong>${escapeHtml(namesById.get(row?.member_id) || "Unassigned")}</strong>
        <span>${escapeHtml(row?.duties ?? responsibilities[position])}</span></li>`;
    }).join("");
    selectOfficer();
  }
  officerForm.elements.position.addEventListener("change", selectOfficer);
  find("officer-list").addEventListener("click", event => {
    if (!event.target.dataset.position || working) return;
    officerForm.elements.position.value = event.target.dataset.position;
    selectOfficer();
    officerForm.elements.member_id.focus();
  });
  officerForm.addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const year = officerYear();
      const fields = formValues(officerForm);
      const { officer } = await request("saveOfficer", { ...fields, year });
      officers = officers.filter(row => row.term_year !== year || row.position !== officer.position);
      officers.push(officer);
      renderList();
      status.textContent = `${year} · ${officer.position} saved.`;
    });
  });

  function renderList() {
    renderOfficers();
    const reviewTerm = currentTerm();
    find("roster-summary").hidden = !showPaid;
    const { starts_on, ends_on } = termDates(termFilter.value);
    const roster = members.map(person => {
      const terms = person.yttm_member_terms.filter(term => term.starts_on <= ends_on && term.ends_on >= starts_on);
      let covered = "";
      for (const term of terms.sort((a, b) => a.starts_on.localeCompare(b.starts_on))) {
        const next = covered ? new Date(Date.parse(covered) + 86400000).toISOString().slice(0, 10) : starts_on;
        if (term.starts_on > next) break;
        if (term.ends_on > covered) covered = term.ends_on;
        if (covered >= ends_on) break;
      }
      return { person, paid: covered >= ends_on, partial: terms.length > 0 };
    });
    const results = roster.filter(row => row.paid === showPaid).sort((left, right) =>
      left.person.english_name.localeCompare(right.person.english_name));
    find("roster-title").textContent = showPaid ? `Active members (${results.length})` : "Record dues";
    find("record-dues").textContent = showPaid ? "Record dues" : "Back to active";
    find("edit-roster").hidden = !showPaid || !results.length;
    find("batch").hidden = showPaid || !results.length;
    find("member-rows").innerHTML = results.length ? results.map(({ person, paid, partial }) => `
      <li><input type="checkbox" data-pay-id="${escapeHtml(person.id)}" aria-label="Select ${escapeHtml(person.english_name)}" ${paid ? "disabled hidden" : selectedIds.has(person.id) ? "checked" : ""}>
      <div class="${paid ? "roster-columns" : ""} roster-entry">
        <div><button type="button" data-open-member="${escapeHtml(person.id)}">
        <span class="roster-name"><strong>${escapeHtml(person.english_name)}</strong> ${escapeHtml(person.korean_name)}
          ${paid && termFilter.value === reviewTerm && !person.education_history?.[reviewTerm] ? '<small class="review-flag">Update</small>' : ""}
        </span></button>
        </div>
        ${paid ? rosterMetrics(person) : ""}
      </div>
      ${!paid && partial ? '<span class="dues-state">Partial</span>' : ""}</li>`
    ).join("") : `<li>${showPaid ? "No active members" : "No additional members to register"} for ${periodName(termFilter.value)}.</li>`;
    updatePaymentSelection();
  }

  function setEditing(active) {
    find("edit-roster").hidden = active;
    find("record-dues").hidden = active;
    find("cancel-roster").hidden = !active;
    find("save-roster").hidden = !active;
    find("member-list").classList.toggle("editing-roster", active);
    for (const node of admin.querySelectorAll(".members-toolbar, .roster-tools, [data-officers], [data-quick-add]")) {
      node.inert = active;
    }
  }

  find("edit-roster").addEventListener("click", () => {
    if (working) return;
    status.textContent = "";
    setEditing(true);
    const byId = new Map(members.map(person => [person.id, person]));
    for (const entry of admin.querySelectorAll(".roster-entry")) {
      const person = byId.get(entry.querySelector("[data-open-member]").dataset.openMember);
      const education = termEducation(person, termFilter.value)?.latest;
      const form = document.createElement("form");
      form.className = "roster-columns roster-editor";
      form.dataset.id = person.id;
      form.addEventListener("submit", event => event.preventDefault());
      const input = (key, label, value) => {
        const field = memberForm.elements[key].cloneNode(false);
        field.value = value || "";
        field.placeholder = label;
        field.setAttribute("aria-label", label);
        return field;
      };
      const names = document.createElement("div");
      names.append(input("english_name", "Name", person.english_name), input("korean_name", "Nick name", person.korean_name));
      const position = document.createElement("label");
      position.append(...positionControl(person));
      form.append(names, position);
      for (const [key, label] of educationFields) {
        const cell = document.createElement("label");
        cell.append(label, input(key, label, education?.[key]));
        form.append(cell);
      }
      form.append(...Array.from(entry.children).slice(-2));
      entry.replaceWith(form);
      form.dataset.initial = JSON.stringify(formValues(form));
    }
  });
  find("cancel-roster").addEventListener("click", () => {
    if (working) return;
    status.textContent = "";
    setEditing(false);
    renderList();
  });
  find("save-roster").addEventListener("click", event => run(event.currentTarget, async () => {
    const rows = [];
    const assigned = new Set();
    for (const form of admin.querySelectorAll(".roster-editor")) {
      if (!form.reportValidity()) return;
      const values = formValues(form);
      if (values.position && assigned.has(values.position)) {
        form.elements.position.focus();
        throw new Error("Select a different position. " + values.position + " is already selected.");
      }
      if (values.position) assigned.add(values.position);
      if (JSON.stringify(values) !== form.dataset.initial) {
        rows.push(rosterValues(form, form.dataset, termFilter.value));
      }
    }
    find("member-rows").inert = true;
    try {
      if (rows.length) {
        await request("saveMember", { rows });
        clearSuggestions();
      }
      await showMembers();
      setEditing(false);
      status.textContent = rows.length ? "Changes saved." : "No changes.";
    } finally {
      find("member-rows").inert = false;
    }
  }));

  function updatePaymentSelection() {
    const visible = admin.querySelectorAll("[data-pay-id]:enabled");
    const count = [...visible].filter(box => box.checked).length;
    const all = find("check-visible");
    all.disabled = !visible.length;
    all.checked = count > 0 && count === visible.length;
    all.indeterminate = count > 0 && count < visible.length;
    const pay = find("pay-selected");
    pay.disabled = !selectedIds.size;
    pay.hidden = !selectedIds.size;
    pay.textContent = `Mark as Paid (${selectedIds.size})`;
  }

  async function showMembers() {
    const result = await request("list");
    members = result.members;
    officers = result.officers || [];
    selectedIds.clear();
    populateTerms();
    renderList();
    show(find("member-list"));
  }

  function renderActivity() {
    const history = find("member-history");
    const name = normalizeName(member?.korean_name?.trim() || member?.english_name || "").toLocaleLowerCase();
    const model = state.model;
    const today = sheetDateValue(new Date());
    const entries = name && model ? model.columns.flatMap(meeting => {
      const on = sheetDateValue(meeting.date);
      if (meeting.noMeeting || on > today) return [];
      const activities = [...model.rowsByLabel].flatMap(([label, { row }]) => {
        const raw = row[meeting.col];
        if (!isAssignmentField(label) || isTentative(raw) || normalizeName(raw).toLocaleLowerCase() !== name) return [];
        const slot = /^Speaker ([1-4])$/.exec(label)?.[1];
        const title = slot && model.rowsByLabel.get(`Title ${slot}`)?.row[meeting.col];
        return [title ? `${label} · ${title}` : label];
      });
      if ((model.tableTopicNames?.get(meeting.col) || []).some(raw => normalizeName(raw).toLocaleLowerCase() === name)) {
        activities.push("Table Topics Speaker");
      }
      return activities.length ? [{ on, activities }] : [];
    }).sort((left, right) => right.on.localeCompare(left.on)) : [];
    history.innerHTML = entries.length ? entries.map(entry =>
      `<li><time datetime="${entry.on}">${entry.on}</time> <span>${escapeHtml(entry.activities.join(", "))}</span></li>`
    ).join("") : "<li>No matching activity in the loaded meetings.</li>";
  }

  const educationFields = [
    ["current_credential", "Current Credential"],
    ["highest_achievement", "Highest Achievement"],
    ["completed_learning", "Completed Learning"],
  ];

  function renderTermProgress() {
    const term = termForm.elements.term.value;
    find("education-heading").textContent = "Education · " + periodName(term);
    find("progress-title").textContent = "Education progress · " + periodName(term);
    const record = termEducation(member, term);
    for (const [key] of educationFields) {
      const input = memberForm.elements[key];
      input.value = record?.latest[key] || "";
      input.defaultValue = input.value;
    }
    if (!record) {
      find("comparison").textContent = "No record";
      return;
    }
    const { latest, baseline: start } = record;
    const changes = educationFields.filter(([field]) => start[field] !== latest[field]).length;
    const rows = educationFields.map(([field, label]) => {
      const before = escapeHtml(start[field] || "—");
      const after = escapeHtml(latest[field] || "—");
      return `<div><dt>${label}</dt><dd>${before === after ? after : before + " → <strong>" + after + "</strong>"}</dd></div>`;
    });
    find("comparison").innerHTML = `<p>${changes} of 3 fields changed</p><dl>${rows.join("")}</dl>`;
  }

  function termSpeeches(person, term) {
    const { starts_on, ends_on } = termDates(term);
    return (person?.speech_dates || []).filter(date =>
      date >= starts_on && date <= ends_on &&
      person.yttm_member_terms.some(period => period.starts_on <= date && date <= period.ends_on));
  }
  function renderTermSpeeches() {
    const dates = termSpeeches(member, termForm.elements.term.value);
    find("last-speech").value = dates[0] || "—";
    find("speech-count").value = String(dates.length);
  }
  termForm.elements.term.addEventListener("change", () => {
    if (educationFields.some(([key]) => {
      const input = memberForm.elements[key];
      return input.value !== input.defaultValue;
    }) && !confirm("Discard unsaved education changes?")) {
      termForm.elements.term.value = termFilter.value;
      return;
    }
    termFilter.value = termForm.elements.term.value;
    renderTermProgress();
    renderTermSpeeches();
  });

  async function showMember(id) {
    member = id ? (await request("member", { id })).member : null;
    memberForm.reset();
    termForm.reset();
    termForm.elements.term.value = termFilter.value;
    find("profile-position").hidden = !member;
    find("profile-position").replaceChildren(...(member ? positionControl(member) : []));
    for (const [key] of educationFields) memberForm.elements[key].disabled = false;
    if (member) {
      for (const field of memberForm.elements) {
        if (field.name && field.name !== "position") field.value = member[field.name] ?? "";
      }
    }
    find("member-heading").textContent = member ? member.english_name : "Add Member";
    find("progress").open = false;
    renderTermProgress();
    find("member-terms").hidden = !member;
    find("member-activity").open = false;
    renderDues();
    renderActivity();
    show(find("member-detail"));
    if (member) {
      admin.scrollTop = 0;
      find("member-heading").focus({ preventScroll: true });
    } else {
      memberForm.elements.english_name.focus();
    }
  }

  function renderDues() {
    renderTermSpeeches();
    const terms = [...(member?.yttm_member_terms || [])].sort((left, right) => right.starts_on.localeCompare(left.starts_on));
    find("member-since").value = terms.at(-1)?.starts_on ?? "—";
    find("member-periods").innerHTML = terms.length ? terms.map(term => `
      <li><strong>${escapeHtml(termLabel(term))}</strong><span>Paid</span>
      <button type="button" class="secondary-button" data-remove-term data-start="${escapeHtml(term.starts_on)}" data-end="${escapeHtml(term.ends_on)}">Remove</button></li>`
    ).join("") : "<li>No dues recorded.</li>";
  }

  function showPassword() {
    pinForm.reset();
    show(pinForm);
    pinForm.elements.currentPin.focus();
  }

  function openAdmin() {
    status.textContent = "";
    if (!admin.open) admin.showModal();
    if (!session) login.elements.pin.focus();
  }

  const adminButton = document.getElementById("adminSettingsButton");
  let reviewRequest = 0;
  async function refreshReview() {
    const version = ++reviewRequest;
    const message = find("review-message");
    if (!session) {
      message.hidden = true;
      message.textContent = "";
      let reviewed = "2026 H2";
      try { reviewed = localStorage.getItem("yttm-reviewed-term") || reviewed; } catch {}
      if (reviewed === "pending" || currentTerm() > reviewed) {
        adminButton.dataset.review = "!";
        adminButton.title = "Membership term · Sign in to review";
        adminButton.setAttribute("aria-label", adminButton.title);
      } else {
        delete adminButton.dataset.review;
        adminButton.removeAttribute("title");
        adminButton.setAttribute("aria-label", "Open administrator settings");
      }
      return;
    }
    try {
      const { term, pending, active } = await request("termReview");
      if (version !== reviewRequest || term !== currentTerm()) return;
      const needsUpdate = pending > 0 || active === 0;
      try { localStorage.setItem("yttm-reviewed-term", needsUpdate ? "pending" : term); } catch {}
      message.hidden = !needsUpdate;
      if (needsUpdate) {
        message.textContent = active === 0
          ? `${periodName(term)} · Record membership dues to update the active roster.`
          : `${periodName(term)} · Review education for ${pending} ${pending === 1 ? "member" : "members"}. Open each marked profile and select Save Member to confirm.`;
        adminButton.dataset.review = pending ? String(pending) : "!";
        adminButton.title = message.textContent;
        adminButton.setAttribute("aria-label", "Admin · " + message.textContent);
      } else {
        delete adminButton.dataset.review;
        adminButton.removeAttribute("title");
        adminButton.setAttribute("aria-label", "Open administrator settings");
      }
    } catch {
      // Keep the last confirmed status while the member service is offline.
    }
  }
  adminButton.addEventListener("click", () => {
    openAdmin();
    void refreshReview();
  });
  void refreshReview();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshReview(); });
  setInterval(() => { if (!document.hidden) void refreshReview(); }, 300000);
  find("admin-close").addEventListener("click", () => admin.close());
  admin.addEventListener("close", () => {
    if (session) void request("logout").catch(() => {});
    resetSession();
  });
  function filterRoster(paid) {
    showPaid = paid;
    status.textContent = "";
    selectedIds.clear();
    renderList();
  }
  termFilter.addEventListener("change", () => filterRoster(true));
  find("record-dues").addEventListener("click", () => filterRoster(!showPaid));
  find("member-rows").addEventListener("change", event => {
    const id = event.target.dataset.payId;
    if (!id) return;
    if (event.target.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    updatePaymentSelection();
  });
  find("check-visible").addEventListener("change", event => {
    for (const box of admin.querySelectorAll("[data-pay-id]:enabled")) {
      box.checked = event.target.checked;
      if (box.checked) selectedIds.add(box.dataset.payId);
      else selectedIds.delete(box.dataset.payId);
    }
    updatePaymentSelection();
  });
  find("pay-selected").addEventListener("click", async event => {
    if (working || !selectedIds.size) return;
    const term = termFilter.value;
    const people = members.filter(person => selectedIds.has(person.id));
    const names = people.map(person => [person.english_name, person.korean_name].filter(Boolean).join(" "));
    if (!window.confirm(`Mark ${people.length} as paid for ${periodName(term)}?\n\n${names.join(", ")}`)) return;
    const panel = find("member-list");
    panel.inert = true;
    await run(event.currentTarget, async () => {
      const dates = termDates(term);
      await request("addTerms", { ids: people.map(person => person.id), ...dates });
      for (const person of people) person.yttm_member_terms.push(dates);
      showPaid = true;
      selectedIds.clear();
      clearSuggestions();
      renderList();
      status.textContent = `${people.length} marked as paid for ${periodName(term)}.`;
    });
    panel.inert = false;
    updatePaymentSelection();
  });
  find("admin-members").addEventListener("click", event => run(event.currentTarget, showMembers));
  find("admin-password").addEventListener("click", () => { if (!working) showPassword(); });
  find("admin-logout").addEventListener("click", event => run(event.currentTarget, async () => {
    try { await request("logout"); } finally { resetSession(); }
  }));
  function toggleAdd(open) {
    find("quick-add").hidden = !open;
    find("toggle-add").setAttribute("aria-expanded", String(open));
    find("toggle-add").textContent = open ? "Close" : "+ Add members";
    if (open) names.focus();
  }
  find("toggle-add").addEventListener("click", () => {
    if (!working) toggleAdd(find("quick-add").hidden);
  });
  find("quick-add").addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const lines = names.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (!lines.length || lines.some(name => name.length > 100)) {
        throw new Error("Enter one name per line, up to 100 characters each.");
      }
      names.readOnly = true;
      let added = 0;
      try {
        await showMembers();
        const known = new Set(members.map(person => person.english_name.trim().toLowerCase()));
        const remaining = lines.filter(name => {
          const key = name.toLowerCase();
          if (known.has(key)) return false;
          known.add(key);
          return true;
        });
        const total = remaining.length;
        names.value = remaining.join("\n");
        renderList();
        while (remaining.length) {
          status.textContent = `Adding ${added + 1} of ${total}…`;
          const english_name = remaining[0];
          const { id } = await request("saveMember", {
            english_name, korean_name: "", phone: "", pathway_stage: "", activity_notes: "",
          });
          members.push({ id, english_name, korean_name: "", yttm_member_terms: [] });
          remaining.shift();
          names.value = remaining.join("\n");
          added++;
        }
        status.textContent = `Added ${added}. Skipped ${lines.length - total} duplicate names.`;
        if (added) showPaid = false;
        toggleAdd(false);
      } catch (error) {
        throw new Error(`Added ${added}. ${error.message}`);
      } finally {
        names.readOnly = false;
        if (session) renderList();
      }
    });
  });
  find("member-rows").addEventListener("click", event => {
    const button = event.target.closest("[data-open-member]");
    if (button) void run(button, () => showMember(button.dataset.openMember));
  });
  find("member-periods").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-term]");
    if (!button || working || !window.confirm("Remove this dues payment?")) return;
    void run(button, async () => {
      await request("removeTerm", { id: member.id, starts_on: button.dataset.start, ends_on: button.dataset.end });
      clearSuggestions();
      member.yttm_member_terms = member.yttm_member_terms.filter(term =>
        term.starts_on !== button.dataset.start || term.ends_on !== button.dataset.end);
      renderDues();
      status.textContent = "Payment removed.";
    });
  });
  login.addEventListener("submit", event => {
    event.preventDefault();
    const { pin } = formValues(login);
    login.reset();
    void run(event.submitter, async () => {
      session = (await request("login", { pin })).token;
      void refreshReview();
      termFilter.selectedIndex = -1;
      showPaid = true;
      login.hidden = true;
      find("admin-menu").hidden = false;
      await showMembers();
    });
  });
  find("delete-member").addEventListener("click", event => {
    if (working || !member) return;
    const { id, english_name, korean_name } = member;
    const name = [english_name, korean_name].filter(Boolean).join(" · ");
    if (!window.confirm(`Delete ${name}? This permanently removes the profile, activity notes and all paid membership periods. This cannot be undone.`)) return;
    void run(event.currentTarget, async () => {
      await request("deleteMember", { id });
      members = members.filter(person => person.id !== id);
      selectedIds.delete(id);
      member = null;
      clearSuggestions();
      renderList();
      show(find("member-list"));
      admin.scrollTop = 0;
      status.textContent = `${name} deleted.`;
    });
  });
  memberForm.addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const { id } = await request("saveMember", member ? rosterValues(memberForm, member, termForm.elements.term.value) : formValues(memberForm));
      clearSuggestions();
      officers = (await request("list")).officers || [];
      await showMember(id);
      status.textContent = "Member saved.";
    });
  });
  termForm.addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const term = termForm.elements.term.value;
      await request("addTerm", { ...termDates(term), id: member.id });
      termFilter.value = term;
      showPaid = true;
      clearSuggestions();
      member.yttm_member_terms.push(termDates(term));
      renderDues();
      status.textContent = periodName(term) + " marked as paid.";
    });
  });
  pinForm.addEventListener("submit", event => {
    event.preventDefault();
    const { target, currentPin, newPin, confirmPin } = formValues(pinForm);
    void run(event.submitter, async () => {
      if (newPin !== confirmPin) throw new Error("The new PIN and confirmation must match.");
      await request("changePin", { target, currentPin, newPin });
      resetSession();
      status.textContent = "PIN changed. Sign in again.";
    });
  });

  const editor = document.getElementById("meetingEditDialog");
  const agenda = document.getElementById("agendaDetailsDialog");
  const editors = [editor, agenda];
  const lists = editors.map(dialog => {
    const list = document.createElement("datalist");
    list.id = dialog.id + "-paid-member-suggestions";
    dialog.append(list);
    return list;
  });
  const namesByDate = new Map();

  function clearSuggestions() {
    namesByDate.clear();
    invalidateAttendanceRoster();
    lists.forEach(list => list.replaceChildren());
  }

  function suggestionDate(input) {
    if (input.matches("input[data-speaker-name]")) return input.dataset.meetingDate;
    if (input.matches("input[data-edit-field]") && isAssignmentField(input.dataset.editField) && state.editMeeting) {
      return sheetDateValue(state.editMeeting.date);
    }
  }

  function suggestNames(event) {
    const input = event.target;
    const on = suggestionDate(input);
    if (!on) return;
    const dialog = event.currentTarget;
    const suggestions = lists[editors.indexOf(dialog)];
    input.setAttribute("list", suggestions.id);
    if (suggestions.dataset.date !== on) {
      suggestions.replaceChildren();
      suggestions.dataset.date = on;
    }
    const show = names => {
      if (!dialog.open || !dialog.contains(input) || document.activeElement !== input || suggestionDate(input) !== on) return;
      if (suggestions.options.length === names.length && names.every((name, index) => suggestions.options[index]?.value === name)) return;
      suggestions.replaceChildren(...names.map(name => new Option(name, name)));
    };
    const cached = namesByDate.get(on);
    if (cached && cached.expires > Date.now()) {
      void cached.promise.then(names => {
        if (namesByDate.get(on) === cached) show(names);
      });
      return;
    }
    const url = new URL(endpoint);
    url.searchParams.set("date", on);
    const entry = { expires: Date.now() + 60_000, promise: null };
    entry.promise = fetch(url).then(async response => {
      if (!response.ok) throw new Error("Member suggestions are unavailable.");
      const { names } = await response.json();
      return Array.isArray(names) ? names : [];
    }).catch(() => {
      if (namesByDate.get(on) === entry) namesByDate.delete(on);
      return [];
    });
    namesByDate.set(on, entry);
    void entry.promise.then(names => {
      if (namesByDate.get(on) === entry) show(names);
    });
  }

  editors.forEach((dialog, index) => {
    dialog.addEventListener("focusin", suggestNames);
    dialog.addEventListener("input", suggestNames);
    dialog.addEventListener("close", () => lists[index].replaceChildren());
  });
})();

