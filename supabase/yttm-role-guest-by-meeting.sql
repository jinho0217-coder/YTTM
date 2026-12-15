-- Match the public club roster for the meeting date, not today's membership.
-- Only a newly saved role is normalized; this migration does not rewrite history.
begin;

create or replace function public.yttm_role_guest_for_meeting(p_date date, p_value text)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  raw_name text := btrim(p_value);
  person_name text;
  name_key text;
  member_match boolean;
begin
  person_name := btrim(regexp_replace(regexp_replace(raw_name, '^◷[[:space:]]+', ''), '[[:space:]]*[(]G[)][[:space:]]*$', '', 'i'));
  if person_name is null or person_name = '' or
     person_name ~* '^(no meeting|education|speech contest|area |division |district |february|[-~])|session$|^(pending|tbd|none|n/a)$' then
    return p_value;
  end if;
  name_key := lower(regexp_replace(btrim(normalize(person_name,NFKC)), '[[:space:]]+', ' ', 'g'));
  select bool_or(lower(regexp_replace(btrim(normalize(coalesce(nullif(btrim(m.korean_name),''),m.english_name),NFKC)), '[[:space:]]+', ' ', 'g')) = name_key)
  into member_match
  from public.yttm_member_terms t
  join public.yttm_members m on m.id = t.member_id
  where p_date between t.starts_on and t.ends_on;
  -- An empty/unconfigured term is unknown, not evidence that everyone is a guest.
  if member_match is null then return p_value; end if;
  return (case when raw_name ~ '^◷[[:space:]]+' then '◷ ' else '' end)
         || person_name || (case when member_match then '' else ' (G)' end);
end;
$$;
revoke all on function public.yttm_role_guest_for_meeting(date,text) from public, anon, authenticated;
grant execute on function public.yttm_role_guest_for_meeting(date,text) to service_role;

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
 -- Preserve the normal approval and Sheets sync path; normalize the actual draft value.
 if (s='roles' and item.key !~ '^Best ') or (s='speeches' and item.key ~ '^(Speaker|Evaluator) [1-4]$') then
  val := public.yttm_role_guest_for_meeting(d::date, val);
  if length(val)>500 then return jsonb_build_object('ok',false,'error','Invalid draft field or value.'); end if;
 end if;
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

commit;
