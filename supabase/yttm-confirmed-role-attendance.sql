-- A confirmed dashboard assignment replaces only that person's manual attendance.
-- Preserve tentative/other attendance, and enqueue both changes in the normal Sheet sync.
begin;

create or replace function public.yttm_attendance_name_key(p_name text)
returns text language sql immutable strict set search_path = '' as $$
  select lower(btrim(regexp_replace(
    regexp_replace(normalize(btrim(p_name),NFKC), '[[:space:]]*[(]G[)][[:space:]]*$', '', 'i'),
    '[[:space:]]+', ' ', 'g')));
$$;

create or replace function public.yttm_drop_role_attendees(p_list text,p_keys text[])
returns text language plpgsql immutable set search_path = '' as $$
declare people jsonb; filtered jsonb;
begin
  if btrim(coalesce(p_list,''))='' or coalesce(cardinality(p_keys),0)=0 then return p_list; end if;
  people := p_list::jsonb;
  if jsonb_typeof(people) <> 'array' then
    raise exception 'Invalid manual attendance list';
  end if;
  select coalesce(jsonb_agg(person order by ord),'[]'::jsonb) into filtered
  from jsonb_array_elements(people) with ordinality as a(person,ord)
  where (public.yttm_attendance_name_key(person->>'name') = any(p_keys)) is not true;
  if filtered=people then return p_list; end if;
  return case when filtered='[]'::jsonb then '' else filtered::text end;
end;
$$;

revoke all on function public.yttm_attendance_name_key(text),public.yttm_drop_role_attendees(text,text[]) from public,anon,authenticated;
grant execute on function public.yttm_attendance_name_key(text),public.yttm_drop_role_attendees(text,text[]) to service_role;

CREATE OR REPLACE FUNCTION public.yttm_commit_primary(p_expected bigint, p_payload jsonb, p_request_id text, p_fingerprint text, p_result jsonb, p_writes jsonb DEFAULT NULL::jsonb, p_pin text DEFAULT NULL::text, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.yttm_primary_state%rowtype; receipt public.yttm_save_receipts%rowtype; secret uuid; job bigint; d record;
 derived jsonb := '[]'::jsonb; old_attendees text; accepted_list text; next_attendees text;
 pending_list text; next_pending text; path text[]; version_key text; write_index integer;
begin
 perform pg_advisory_xact_lock(2026,619);
 select * into receipt from public.yttm_save_receipts where request_id=p_request_id;
 if found then
  if receipt.fingerprint<>p_fingerprint then raise exception 'Request ID reused with different input';end if;
  return receipt.result;
 end if;
 select * into s from public.yttm_primary_state where id for update;
 if coalesce(s.revision,-1)<>p_expected then return jsonb_build_object('retry',true);end if;

 -- Derive the companion write only from approved, non-tentative assignment changes.
 for d in
   select m.meeting_date::text as day, m.fields, m.source_column,
     array_agg(distinct public.yttm_attendance_name_key(w.value)) as keys
   from jsonb_to_recordset(coalesce(p_writes,'[]'::jsonb)) as w("meetingDate" text,section text,label text,value text)
   join public.yttm_meetings m on m.meeting_date=w."meetingDate"::date
   where ((w.section='roles' and w.label in ('Chairperson','Toastmaster','General Evaluator','Table Topic Master','Timer','Ah Counter','Grammarian','Word & Quote Master','Quiz Master','Table Topic Evaluator'))
       or (w.section='speeches' and w.label ~ '^(Speaker|Evaluator) [1-4]$'))
     and btrim(w.value) <> '' and btrim(w.value) !~ '^◷'
     and public.yttm_attendance_name_key(w.value) !~* '^(no meeting|education|speech contest|area |division |district |february|[-~])|session$|^(pending|tbd|none|n/a)?$'
     and (btrim(coalesce(m.fields->>w.label,'')) ~ '^◷'
          or public.yttm_attendance_name_key(w.value) is distinct from public.yttm_attendance_name_key(coalesce(m.fields->>w.label,'')))
   group by m.meeting_date,m.fields,m.source_column
 loop
   old_attendees := btrim(coalesce(d.fields->>'Attendees',''));
   select (ord-1)::integer into write_index
   from jsonb_array_elements(p_writes) with ordinality as x(item,ord)
   where item->>'meetingDate'=d.day and item->>'label'='Attendees';
   accepted_list := case when write_index is null then old_attendees
                         else btrim(coalesce(p_writes->write_index->>'value','')) end;
   next_attendees := public.yttm_drop_role_attendees(accepted_list,d.keys);
   if next_attendees is distinct from accepted_list then
     if write_index is not null then
       p_writes := jsonb_set(p_writes,array[write_index::text,'value'],to_jsonb(next_attendees));
     else
       derived := derived || jsonb_build_array(jsonb_build_object(
         'meetingDate',d.day,'section','attendees','label','Attendees','column',d.source_column,
         'previousValue',old_attendees,'value',next_attendees));
     end if;
   end if;

   -- Do not reintroduce converted names from an unselected attendance draft.
   -- Keep other people and preserve any already-stale base for normal conflict handling.
   path := array[d.day,'attendees','Attendees'];
   pending_list := p_payload #>> (array['meetings'] || path);
   next_pending := public.yttm_drop_role_attendees(pending_list,d.keys);
   if pending_list is not null then
     if next_pending=next_attendees then
       p_payload := p_payload #- (array['meetings'] || path) #- (array['bases'] || path);
       if p_payload #> array['meetings',d.day,'attendees']='{}'::jsonb then
         p_payload := p_payload #- array['meetings',d.day,'attendees'];
       end if;
       if p_payload #> array['meetings',d.day]='{}'::jsonb then
         p_payload := p_payload #- array['meetings',d.day];
       end if;
     elsif next_pending is distinct from pending_list then
       p_payload := jsonb_set(p_payload,array['meetings'] || path,to_jsonb(next_pending));
     end if;
     if next_pending<>next_attendees and next_attendees<>old_attendees
        and p_payload #>> (array['bases'] || path)=old_attendees then
       p_payload := jsonb_set(p_payload,array['bases'] || path,to_jsonb(next_attendees));
     end if;
   end if;
   if next_attendees is distinct from accepted_list or next_pending is distinct from pending_list
      or (pending_list is not null and next_pending=next_attendees) then
     version_key := d.day || '|attendees|Attendees';
     p_payload := jsonb_set(p_payload,array['fieldVersions'],
       coalesce(p_payload->'fieldVersions','{}'::jsonb) ||
       jsonb_build_object(version_key,coalesce((p_payload #>> array['fieldVersions',version_key])::bigint,0)+1));
   end if;
 end loop;
 -- A forced approval of a selected role must not force-overwrite an independently edited manual list.
 if not p_force then p_writes := case when jsonb_array_length(derived)>0 then coalesce(p_writes,'[]'::jsonb)||derived else p_writes end; end if;

 if s.id is null then
  insert into public.yttm_primary_state(id,revision,payload) values(true,0,p_payload);
 else
  update public.yttm_primary_state set revision=revision+1,payload=p_payload,updated_at=now() where id;
 end if;
 if p_writes is not null and jsonb_array_length(p_writes)>0 then
  insert into public.yttm_sheet_outbox(writes,secret_id,force) values(p_writes,secret,p_force) returning id into job;
  p_result=p_result||jsonb_build_object('syncJob',job,'syncPending',true);
 end if;
 if p_force and jsonb_array_length(derived)>0 then
   insert into public.yttm_sheet_outbox(writes,secret_id,force) values(derived,secret,false);
   p_writes := p_writes || derived;
 end if;
 -- Only approved values are projected into the main meeting records.
 for d in select * from jsonb_to_recordset(coalesce(p_writes,'[]'::jsonb)) as x("meetingDate" text,label text,value text) loop
  update public.yttm_meetings set fields=jsonb_set(fields,array[d.label],to_jsonb(d.value),true),synced_at=now()
  where meeting_date=d."meetingDate"::date;
 end loop;
 if p_writes is not null and jsonb_array_length(p_writes) > 0 then
  with rebuilt as (
    select t.sheet_name,snapshot.snapshot_rows, snapshot.snapshot_csv
    from public.yttm_sheet_snapshots t
    cross join lateral public.yttm_approved_roles_snapshot(t.rows) as snapshot
    where t.sheet_name in ('26_Roles','27_Roles')
  )
  update public.yttm_sheet_snapshots t
  set rows = rebuilt.snapshot_rows, csv = rebuilt.snapshot_csv
  from rebuilt where t.sheet_name = rebuilt.sheet_name;
 end if;
 insert into public.yttm_save_receipts(request_id,fingerprint,result) values(p_request_id,p_fingerprint,p_result);
 return p_result;
end;$function$;


commit;
