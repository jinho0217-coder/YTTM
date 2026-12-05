-- YTTM Supabase-first 2027 schema and year-isolated projections.
-- Seed 27_Roles and 27_Agenda from the authorized workbook in the same migration, before public deployment. Personal sheet data is intentionally not committed.
begin;
select pg_advisory_xact_lock(2026,618);
select pg_advisory_xact_lock(2026,619);
alter table public.yttm_meetings drop constraint yttm_meetings_meeting_date_check, add constraint yttm_meetings_meeting_date_check check (extract(year from meeting_date) in (2026,2027));
alter table public.yttm_sheet_snapshots drop constraint yttm_sheet_snapshots_sheet_name_check, add constraint yttm_sheet_snapshots_sheet_name_check check (sheet_name in ('26_Roles','26_Agenda','27_Roles','27_Agenda'));
CREATE OR REPLACE FUNCTION public.yttm_approved_roles_snapshot(p_rows jsonb)
 RETURNS TABLE(snapshot_rows jsonb, snapshot_csv text)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with base as (
    select p_rows as rows
  ), cells as (
    select r.position as row_no, c.position as col_no,
      case when r.position > 2 and m.meeting_date is not null and (r.data->>0) ~ '^(Attendees|Theme|Theme Question|Word of the day|Quote of the day|Special Event|Chairperson|Toastmaster|General Evaluator|Table Topic Master|Timer|Ah Counter|Grammarian|Word & Quote Master|Quiz Master|Table Topic Evaluator|Best Speaker|Best evaluator|Best table topic speaker|(Speaker|Project|Title|Time|Evaluator) [1-4])$'
        then coalesce(m.fields->>(r.data->>0), '')
        else coalesce(r.data->>(c.position - 1), '')
      end as value
    from base
    cross join lateral jsonb_array_elements(base.rows) with ordinality as r(data, position)
    cross join lateral generate_series(1, greatest(jsonb_array_length(r.data),
      (select max(source_column) from public.yttm_meetings where extract(year from meeting_date)::text = left(base.rows#>>'{0,1}',4)))) as c(position)
    left join public.yttm_meetings m on m.source_column = c.position and extract(year from m.meeting_date)::text = left(base.rows#>>'{0,1}',4)
  ), rebuilt as (
    select row_no, jsonb_agg(value order by col_no) as row_data,
      string_agg('"' || replace(value, '"', '""') || '"', ',' order by col_no) as csv_line
    from cells group by row_no
  )
  select jsonb_agg(row_data order by row_no), string_agg(csv_line, E'\r\n' order by row_no)
  from rebuilt;
$function$;
CREATE OR REPLACE FUNCTION public.yttm_commit_primary(p_expected bigint, p_payload jsonb, p_request_id text, p_fingerprint text, p_result jsonb, p_writes jsonb DEFAULT NULL::jsonb, p_pin text DEFAULT NULL::text, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.yttm_primary_state%rowtype; receipt public.yttm_save_receipts%rowtype; secret uuid; job bigint; d record;
begin
 perform pg_advisory_xact_lock(2026,619);
 select * into receipt from public.yttm_save_receipts where request_id=p_request_id;
 if found then
  if receipt.fingerprint<>p_fingerprint then raise exception 'Request ID reused with different input';end if;
  return receipt.result;
 end if;
 select * into s from public.yttm_primary_state where id for update;
 if not found then
  if p_expected<>-1 then return jsonb_build_object('retry',true);end if;
  insert into public.yttm_primary_state(id,revision,payload) values(true,0,p_payload);
 else
  if s.revision<>p_expected then return jsonb_build_object('retry',true);end if;
  update public.yttm_primary_state set revision=revision+1,payload=p_payload,updated_at=now() where id;
 end if;
 if p_writes is not null and jsonb_array_length(p_writes)>0 then
  insert into public.yttm_sheet_outbox(writes,secret_id,force) values(p_writes,secret,p_force) returning id into job;
  p_result=p_result||jsonb_build_object('syncJob',job,'syncPending',true);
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
CREATE OR REPLACE FUNCTION public.yttm_save_dashboard_draft(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 d text := p->>'meetingDate'; s text := p->>'section'; rid text := p->>'requestId';
 today date := (now() at time zone 'Asia/Seoul')::date;
 cutoff date := today + case when extract(dow from now() at time zone 'Asia/Seoul')=0 and extract(hour from now() at time zone 'Asia/Seoul')>=13 then 1 else 0 end;
 st public.yttm_primary_state%rowtype; doc jsonb; fields jsonb; item record;
 k text; ver bigint; base text; approved text; people jsonb; pattern text; val text; result jsonb;
 edits jsonb; bases jsonb; sections jsonb; base_sections jsonb;
begin
 pattern := case s
 when 'speeches' then '^(Speaker|Project|Title|Time|Evaluator) [1-4]$'
 when 'roles' then '^(Chairperson|Toastmaster|General Evaluator|Table Topic Master|Timer|Ah Counter|Grammarian|Word & Quote Master|Quiz Master|Table Topic Evaluator|Best Speaker|Best evaluator|Best table topic speaker)$'
 when 'awards' then '^(Best Speaker|Best evaluator|Best table topic speaker)$'
 when 'theme' then '^(Theme|Theme Question|Word of the day|Quote of the day)$'
 when 'special' then '^Special Event$'
 when 'attendees' then '^Attendees$'
 when 'tableTopics' then '^Table Topics Speaker [1-8]$' end;
 if pattern is null or d !~ '^(2026|2027)-[0-9]{2}-[0-9]{2}$' then return null; end if;
 if rid is null or rid !~ '^[A-Za-z0-9_-]{8,80}$' or jsonb_typeof(p->'updates') is distinct from 'object' or p->'updates'='{}'::jsonb then
 return jsonb_build_object('ok',false,'error','Invalid draft request.'); end if;
 perform pg_advisory_xact_lock(2026,619);
 select payload,revision,id,updated_at into st.payload,st.revision,st.id,st.updated_at from public.yttm_primary_state where id;
 if st.payload is null then return null; end if;
 doc := st.payload;
 select r.result into result from public.yttm_save_receipts r where request_id=rid;
 if found then
 if result->>'applied' <> 'false' then return jsonb_build_object('ok',false,'error','Invalid draft request ID.'); end if;
 return result || jsonb_build_object('drafts',doc,'draft',true); end if;
 select m.fields into fields from public.yttm_meetings m where m.meeting_date::text=d
 and (m.meeting_date>=cutoff or m.meeting_date=(select max(n.meeting_date) from public.yttm_meetings n where n.meeting_date<cutoff and concat(n.fields->>'Special Event',' ',n.fields->>'Chairperson') not ilike '%no meeting%'));
 if fields is null then return null; end if;
 sections := coalesce(doc#>array['meetings',d],'{}');
 base_sections := coalesce(doc#>array['bases',d],'{}');
 edits := coalesce(sections->s,'{}');
 bases := coalesce(base_sections->s,'{}');
 for item in select * from jsonb_each(p->'updates') loop
 if item.key !~ pattern or jsonb_typeof(item.value) <> 'string' or length(item.value#>>'{}') > (case s when 'attendees' then 6000 when 'tableTopics' then 100 else 500 end) then return jsonb_build_object('ok',false,'error','Invalid draft field or value.'); end if;
 if s not in ('attendees','tableTopics') and not fields ? item.key then return null; end if;
 if s='tableTopics' and (item.value#>>'{}') ~ E'[\\r\\n]' then
  return jsonb_build_object('ok',false,'error','Enter a single speaker name.');
 end if;
 if s='attendees' and btrim(item.value#>>'{}')<>'' then
  begin people := (item.value#>>'{}')::jsonb;
  exception when invalid_text_representation then return jsonb_build_object('ok',false,'error','Invalid attendee list.'); end;
  if jsonb_typeof(people) is distinct from 'array' then return jsonb_build_object('ok',false,'error','Invalid attendee list.'); end if;
  if jsonb_array_length(people)>80 or exists (
    select 1 from jsonb_array_elements(people) as person(x)
    where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'name') is distinct from 'string'
     or length(btrim(x->>'name')) not between 1 and 80 or jsonb_typeof(x->'guest') is distinct from 'boolean'
     or case when jsonb_typeof(x)='object' then (x-'name'-'guest')<>'{}'::jsonb else true end
   ) or exists (
    select 1 from jsonb_array_elements(people) as person(x) group by lower(btrim(x->>'name')) having count(*)>1
   ) then return jsonb_build_object('ok',false,'error','Invalid attendee list.'); end if;
 end if;
 k := d||'|'||s||'|'||item.key;
 ver := coalesce((doc->'fieldVersions'->>k)::bigint,0);
 if coalesce(p->'fieldVersions'->>item.key,'0') <> ver::text then
 return jsonb_build_object('ok',false,'code','DRAFT_CHANGED','conflicts',jsonb_build_array(jsonb_build_object('label',item.key,'version',ver,'value',coalesce(edits->>item.key,'')))); end if;
 base := btrim(coalesce(fields->>item.key,''));
 if s='tableTopics' then base := btrim(coalesce(doc#>>array['tableTopicSpeakers',d,item.key],p#>>array['baseValues',item.key],'')); end if;
 approved := case when s='tableTopics' then doc#>>array['tableTopicSpeakers',d,item.key] else base end;
 if (p->'baseValues') ? item.key and btrim(coalesce(p->'baseValues'->>item.key,'')) <> base then return jsonb_build_object('ok',false,'code','SHEET_CHANGED','sheetValues',jsonb_build_object(item.key,base)); end if;
 val := btrim(item.value#>>'{}');
 if d<=today::text and (item.key ~ '^(Speaker|Evaluator) [1-4]$' or (s='roles' and item.key !~ '^Best ')) then val:=regexp_replace(val,'^◷[[:space:]]+',''); end if;
 if val=approved then edits:=edits-item.key; bases:=bases-item.key;
 else edits:=edits||jsonb_build_object(item.key,val); if not bases ? item.key then bases:=bases||jsonb_build_object(item.key,base); end if; end if;
 doc:=jsonb_set(doc,array['fieldVersions',k],to_jsonb(ver+1));
 end loop;
 if edits='{}'::jsonb then sections:=sections-s; else sections:=jsonb_set(sections,array[s],edits); end if;
 if sections='{}'::jsonb then doc:=doc #- array['meetings',d]; else doc:=jsonb_set(doc,array['meetings',d],sections); end if;
 doc:=jsonb_set(doc,array['bases',d],jsonb_set(base_sections,array[s],bases));
 doc:=doc||jsonb_build_object('revision',(doc->>'revision')::bigint+1,'updatedAt',clock_timestamp());
 result:=jsonb_build_object('ok',true,'applied',false,'revision',(doc->>'revision')::bigint);
 result:=public.yttm_commit_primary(st.revision,doc,rid,md5(p::text),result);
 if result->>'ok'='true' then return result||jsonb_build_object('drafts',doc,'draft',true); end if;
 return jsonb_build_object('ok',false,'error','Shared draft changed. Retry sync.');
end;
$function$;

create policy yttm_public_2027_dashboard_snapshots on public.yttm_sheet_snapshots for select to anon using (spreadsheet_id='1arhgy3QSwHxyM9gBy6nXdw76N-94R53kf0ogV4Nq2lA' and sheet_name in ('27_Roles','27_Agenda'));
commit;
