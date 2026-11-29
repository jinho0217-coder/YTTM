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
      <nav class="members-actions" aria-label="Admin options">
        <button type="button" class="secondary-button" data-admin-members>Member Management</button>
        <button type="button" class="secondary-button" data-admin-password>Change Password</button>
        <button type="button" class="secondary-button" data-admin-logout>Sign out</button>
      </nav>
      <section data-member-list hidden>
        <h3>Member Management</h3>
        <div class="members-actions">
          <label>Membership active on <input type="date" data-member-date required></label>
          <label>Search members <input type="search" data-member-search></label>
          <button type="button" class="secondary-button" data-member-add>Add Member</button>
        </div>
        <p data-paid-count></p>
        <ul class="members-list" data-member-rows></ul>
      </section>
      <section data-member-detail hidden>
        <button type="button" class="secondary-button" data-admin-members>Back to Members</button>
        <h3 data-member-heading tabindex="-1">Member Details</h3>
        <section data-member-terms hidden>
          <h4>Paid Membership Periods</h4>
          <ul class="members-list" data-member-periods></ul>
          <form class="members-actions" data-term-form>
            <label>Start Date <input name="starts_on" type="date" required></label>
            <label>End Date <input name="ends_on" type="date" required></label>
            <button class="secondary-button">Record Paid Period</button>
          </form>
        </section>
        <form data-member-form>
          <div class="members-fields">
            <label>Name <input name="english_name" maxlength="100" required></label>
            <label>Korean Name <input name="korean_name" maxlength="100"></label>
            <label>Phone Number <input name="phone" type="tel" maxlength="50"></label>
            <label>Member Since <input name="joined_on" type="date"></label>
            <label>Pathway Stage <input name="pathway_stage" maxlength="150" placeholder="Pathway name and level"></label>
          </div>
          <h4>Detailed Activity</h4>
          <ul class="members-list" data-member-history></ul>
          <label>Activity Notes <textarea name="activity_notes" maxlength="10000" rows="4"></textarea></label>
          <button class="primary-button">Save Member</button>
        </form>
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
  const termForm = find("term-form");
  const pinForm = find("admin-pin-form");
  const dateInput = find("member-date");
  const panes = [find("member-list"), find("member-detail"), pinForm];
  const formValues = form => Object.fromEntries(new FormData(form));
  let session = "";
  let members = [];
  let member = null;
  let sessionVersion = 0;
  let working = false;

  function show(pane) {
    for (const panel of panes) panel.hidden = panel !== pane;
  }

  function resetSession() {
    sessionVersion++;
    session = "";
    members = [];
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

  function activeTerms(person, on) {
    return on ? person.yttm_member_terms.filter(term => term.starts_on <= on && term.ends_on >= on) : [];
  }

  function renderList() {
    const query = find("member-search").value.trim().toLocaleLowerCase();
    const on = dateInput.value;
    const roster = members.map(person => ({ person, terms: activeTerms(person, on) }));
    const paidCount = roster.filter(({ terms }) => terms.length).length;
    find("paid-count").textContent = on ? `${paidCount} paid ${paidCount === 1 ? "member" : "members"} on ${on}` : "Choose a date to check paid membership.";
    const results = roster.filter(({ person }) =>
      [person.english_name, person.korean_name].some(name => name.toLocaleLowerCase().includes(query))
    ).sort((left, right) => Number(Boolean(right.terms.length)) - Number(Boolean(left.terms.length)) ||
      left.person.english_name.localeCompare(right.person.english_name));
    find("member-rows").innerHTML = results.length ? results.map(({ person, terms }) => `
      <li><button type="button" class="secondary-button" data-open-member="${escapeHtml(person.id)}">${escapeHtml(person.english_name)}</button>
      <span>${escapeHtml(person.korean_name)}</span><span>${on ? (terms.length ? "Paid" : "No paid period") : ""}</span>
      ${terms.map(term => `<span>${escapeHtml(term.starts_on)} to ${escapeHtml(term.ends_on)}</span>`).join("")}</li>`
    ).join("") : '<li>No members found.</li>';
  }

  async function showMembers() {
    const result = await request("list");
    members = result.members;
    renderList();
    show(find("member-list"));
  }

  function renderActivity() {
    const history = find("member-history");
    const name = normalizeName(member?.english_name || "").toLocaleLowerCase();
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

  async function showMember(id) {
    member = id ? (await request("member", { id })).member : null;
    memberForm.reset();
    termForm.reset();
    if (member) {
      for (const field of memberForm.elements) {
        if (field.name) field.value = member[field.name] ?? "";
      }
    }
    find("member-heading").textContent = member ? member.english_name : "Add Member";
    find("member-terms").hidden = !member;
    const terms = [...(member?.yttm_member_terms || [])].sort((left, right) => right.starts_on.localeCompare(left.starts_on));
    find("member-periods").innerHTML = terms.length ? terms.map(term => `
      <li><span>${escapeHtml(term.starts_on)} to ${escapeHtml(term.ends_on)}</span>
      <button type="button" class="secondary-button" data-remove-term data-start="${escapeHtml(term.starts_on)}" data-end="${escapeHtml(term.ends_on)}">Remove</button></li>`
    ).join("") : "<li>No paid periods recorded.</li>";
    renderActivity();
    show(find("member-detail"));
    if (member) {
      admin.scrollTop = 0;
      find("member-heading").focus({ preventScroll: true });
    } else {
      memberForm.elements.english_name.focus();
    }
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

  dateInput.value = sheetDateValue(new Date());
  document.getElementById("adminSettingsButton").addEventListener("click", openAdmin);
  find("admin-close").addEventListener("click", () => admin.close());
  admin.addEventListener("close", () => {
    if (session) void request("logout").catch(() => {});
    resetSession();
  });
  find("member-search").addEventListener("input", renderList);
  dateInput.addEventListener("change", renderList);
  admin.querySelectorAll("[data-admin-members]").forEach(button => button.addEventListener("click", () => run(button, showMembers)));
  find("admin-password").addEventListener("click", () => { if (!working) showPassword(); });
  find("admin-logout").addEventListener("click", event => run(event.currentTarget, async () => {
    try { await request("logout"); } finally { resetSession(); }
  }));
  find("member-add").addEventListener("click", event => run(event.currentTarget, () => showMember()));
  find("member-rows").addEventListener("click", event => {
    const button = event.target.closest("[data-open-member]");
    if (button) void run(button, () => showMember(button.dataset.openMember));
  });
  find("member-periods").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-term]");
    if (!button || working || !window.confirm("Remove this paid membership period?")) return;
    void run(button, async () => {
      await request("removeTerm", { id: member.id, starts_on: button.dataset.start, ends_on: button.dataset.end });
      clearSuggestions();
      await showMember(member.id);
      status.textContent = "Paid period removed.";
    });
  });
  login.addEventListener("submit", event => {
    event.preventDefault();
    const { pin } = formValues(login);
    login.reset();
    void run(event.submitter, async () => {
      session = (await request("login", { pin })).token;
      login.hidden = true;
      find("admin-menu").hidden = false;
      await showMembers();
    });
  });
  memberForm.addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const { id } = await request("saveMember", { ...formValues(memberForm), id: member?.id });
      clearSuggestions();
      await showMember(id);
      status.textContent = "Member saved.";
    });
  });
  termForm.addEventListener("submit", event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      await request("addTerm", { ...formValues(termForm), id: member.id });
      clearSuggestions();
      await showMember(member.id);
      status.textContent = "Paid period recorded.";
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

