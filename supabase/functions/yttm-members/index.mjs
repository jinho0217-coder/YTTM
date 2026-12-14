const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-yttm-session",
  "cache-control": "no-store",
};

function reply(data, status = 200) {
  return Response.json(data, { status, headers });
}

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function database(path, method = "GET", body, prefer = "") {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, {
    method,
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    if (response.status === 409) throw new RequestError("This paid period is already recorded.", 409);
    throw new Error(`Member database request failed (${response.status}).`);
  }
  const payload = await response.text();
  return payload ? JSON.parse(payload) : null;
}

function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000") ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new RequestError("Enter a valid date.");
  }
  return value;
}

function text(value, max, required = false) {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) {
    throw new RequestError("Check the member details and field lengths.");
  }
  return value.trim();
}

function pin(value) {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) throw new RequestError("Enter a 4-digit PIN.");
  return value;
}

function memberId(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new RequestError("Select a member.");
  }
  return value;
}

async function hash(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    if (request.method === "GET") {
      if (new URL(request.url).searchParams.get("officers") === "current") {
        const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "Asia/Seoul" }).format(new Date());
        const rows = await database(`yttm_officers?term_year=eq.${year}&select=position,yttm_members!inner(korean_name,english_name)`);
        return reply({ year, officers: rows.map(({ position, yttm_members: person }) => ({
          position, name: person.korean_name.trim() || person.english_name,
        })) });
      }
      const meetingDate = date(new URL(request.url).searchParams.get("date"));
      const rows = await database(`yttm_member_terms?select=yttm_members!inner(english_name,korean_name)&starts_on=lte.${meetingDate}&ends_on=gte.${meetingDate}`);
      const names = [...new Set(rows.map(({ yttm_members: member }) =>
        member.korean_name?.trim() || member.english_name
      ))].sort((left, right) => left.localeCompare(right));
      return reply({ names });
    }
    if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object") throw new RequestError("Invalid request.");

    if (input.action === "login") {
      const result = await database("rpc/yttm_manage_pin", "POST", { p_pin: pin(input.pin), p_action: "approve" });
      if (!result.ok) throw new RequestError(result.error, 401);
      await database(`yttm_member_admin_sessions?expires_at=lte.${new Date().toISOString()}`, "DELETE");
      const token = crypto.randomUUID() + crypto.randomUUID();
      await database("yttm_member_admin_sessions", "POST", { token_hash: await hash(token) });
      return reply({ token });
    }

    const token = request.headers.get("x-yttm-session") ?? "";
    if (!/^[0-9a-f-]{72}$/.test(token)) throw new RequestError("Sign in to Admin to continue.", 401);
    const session = `yttm_member_admin_sessions?token_hash=eq.${await hash(token)}`;
    const sessions = await database(`${session}&expires_at=gt.${new Date().toISOString()}&select=token_hash`);
    if (!sessions.length) throw new RequestError("Your Admin session has expired. Sign in again.", 401);

    switch (input.action) {
      case "termReview":
        return reply(await database("rpc/yttm_term_review", "POST", {}));
      case "logout":
        await database(session, "DELETE");
        return reply({ ok: true });
      case "list": {
        const [members, officers] = await Promise.all([
          database("yttm_members?select=id,english_name,korean_name,education_history,speech_dates:yttm_speech_dates,yttm_member_terms(starts_on,ends_on)&order=english_name.asc"),
          database("yttm_officers?select=term_year,position,member_id,duties"),
        ]);
        return reply({ members, officers });
      }
      case "saveOfficer": {
        const positions = ["President", "VPE", "VPM", "VPPR", "Treasurer", "Secretary", "Sergeant at Arms"];
        if (!positions.includes(input.position) || !Number.isInteger(input.year) || input.year < 1900 || input.year > 9999) {
          throw new RequestError("Select a valid position and year.");
        }
        const officer = {
          term_year: input.year, position: input.position,
          member_id: input.member_id === "" ? null : memberId(input.member_id),
          duties: text(input.duties, 300),
        };
        await database("yttm_officers", "POST", officer, "resolution=merge-duplicates,return=minimal");
        return reply({ officer });
      }
      case "member": {
        const rows = await database(`yttm_members?id=eq.${memberId(input.id)}&select=*,speech_dates:yttm_speech_dates,yttm_member_terms(starts_on,ends_on)`);
        if (!rows.length) throw new RequestError("Member not found.", 404);
        const member = rows[0];
        member.last_speech = member.speech_dates?.[0] ?? null;
        member.joined_on = member.yttm_member_terms.map(term => term.starts_on).sort()[0] ?? null;
        return reply({ member });
      }
      case "deleteMember": {
        const rows = await database(`yttm_members?id=eq.${memberId(input.id)}&select=id`, "DELETE", undefined, "return=representation");
        if (!rows.length) throw new RequestError("Member not found.", 404);
        return reply({ ok: true });
      }
      case "saveMember": {
        if (input.rows || (input.id && input.term)) {
          const rows = input.rows ?? [input];
          if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw new RequestError("Invalid member list.");
          const p_rows = rows.map(input => {
            const { term, year, from, to } = input;
            const positions = ["", "President", "VPE", "VPM", "VPPR", "Treasurer", "Secretary", "Sergeant at Arms"];
            if (!/^\d{4} H[12]$/.test(term) || !Number.isInteger(year) || year < 1900 || year > 9999 ||
                !positions.includes(from) || !positions.includes(to)) {
              throw new RequestError("Check the term and position.");
            }
            const values = { english_name: text(input.english_name, 100, true), korean_name: text(input.korean_name, 100),
              current_credential: text(input.current_credential, 100), highest_achievement: text(input.highest_achievement, 150),
              completed_learning: text(input.completed_learning, 500) };
            for (const [key, limit] of [["phone", 50], ["pathway_stage", 150], ["activity_notes", 10000]]) {
              if (key in input) values[key] = text(input[key], limit);
            }
            return { id: memberId(input.id), term, fields: values, year, from, to, duties: text(input.duties, 300) };
          });
          const ok = await database("rpc/yttm_save_roster", "POST", { p_rows });
          if (!ok) throw new RequestError("Member or position changed. Refresh the list.", 409);
          return reply({ id: input.id, updated: rows.length });
        }
        const fields = {
          english_name: text(input.english_name, 100, true),
          korean_name: text(input.korean_name, 100),
          phone: text(input.phone, 50),
          pathway_stage: text(input.pathway_stage, 150),
          activity_notes: text(input.activity_notes, 10000),
        };
        for (const [key, limit] of [["current_credential", 100], ["highest_achievement", 150], ["completed_learning", 500]]) {
          if (key in input) fields[key] = text(input[key], limit);
        }
        const rows = input.id
          ? await database(`yttm_members?id=eq.${memberId(input.id)}`, "PATCH", fields, "return=representation")
          : await database("yttm_members", "POST", fields, "return=representation");
        if (!rows.length) throw new RequestError("Member not found.", 404);
        return reply({ id: rows[0].id });
      }
      case "addTerms": {
        if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 1000) {
          throw new RequestError("Select between 1 and 1,000 members.");
        }
        const starts_on = date(input.starts_on);
        const ends_on = date(input.ends_on);
        const year = starts_on.slice(0, 4);
        if (!(starts_on === year + "-04-01" && ends_on === year + "-09-30") &&
            !(starts_on === year + "-10-01" && ends_on === (Number(year) + 1) + "-03-31")) {
          throw new RequestError("Select a valid membership term.");
        }
        const ids = new Set(input.ids.map(memberId));
        const rows = [...ids].map(member_id => ({ member_id, starts_on, ends_on }));
        await database("yttm_member_terms", "POST", rows, "resolution=ignore-duplicates,return=minimal");
        return reply({ ok: true });
      }
      case "addTerm":
      case "removeTerm": {
        const member_id = memberId(input.id);
        const starts_on = date(input.starts_on);
        const ends_on = date(input.ends_on);
        if (ends_on < starts_on) throw new RequestError("The end date must be on or after the start date.");
        if (input.action === "addTerm") {
          await database("yttm_member_terms", "POST", { member_id, starts_on, ends_on });
        } else {
          await database(`yttm_member_terms?member_id=eq.${member_id}&starts_on=eq.${starts_on}&ends_on=eq.${ends_on}`, "DELETE");
        }
        return reply({ ok: true });
      }
      case "changePin": {
        if (input.target !== "admin" && input.target !== "master") throw new RequestError("Select a PIN to change.");
        const result = await database("rpc/yttm_manage_pin", "POST", {
          p_pin: pin(input.currentPin),
          p_new_pin: pin(input.newPin),
          p_action: input.target === "master" ? "change_master" : "change_admin",
        });
        if (!result.ok) throw new RequestError(result.error);
        return reply({ ok: true });
      }
      default:
        throw new RequestError("Unsupported action.");
    }
  } catch (error) {
    if (error instanceof RequestError) return reply({ error: error.message }, error.status);
    console.error(error instanceof Error ? error.message : "Member service failed");
    return reply({ error: "The member service is temporarily unavailable." }, 500);
  }
});
