create function public.yttm_edit_roster(p_id uuid, p_term text, p_fields jsonb,
  p_year integer, p_from text, p_to text, p_duties text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  person public.yttm_members;
  current_key text := to_char((now() at time zone 'Asia/Seoul') - interval '3 months','YYYY') ||
    case when extract(month from (now() at time zone 'Asia/Seoul') - interval '3 months') <= 6 then ' H1' else ' H2' end;
  snapshot jsonb;
  baseline jsonb;
begin
  select * into person from public.yttm_members where id=p_id for update;
  if not found then return false; end if;
  if p_from is distinct from p_to then
    if p_to <> '' then
      insert into public.yttm_officers as o(term_year,position,member_id,duties)
      values(p_year,p_to,p_id,p_duties)
      on conflict(term_year,position) do update set member_id=p_id where o.member_id is null;
      if not found then return false; end if;
    end if;
    if p_from <> '' then
      update public.yttm_officers set member_id=null where term_year=p_year and position=p_from and member_id=p_id;
      if not found then raise exception 'Officer changed'; end if;
    end if;
  end if;
  update public.yttm_members set english_name=p_fields->>'english_name', korean_name=p_fields->>'korean_name',
    phone=coalesce(p_fields->>'phone',phone), pathway_stage=coalesce(p_fields->>'pathway_stage',pathway_stage),
    activity_notes=coalesce(p_fields->>'activity_notes',activity_notes)
    where id=p_id returning * into person;
  snapshot := jsonb_build_object('current_credential',p_fields->>'current_credential',
    'highest_achievement',p_fields->>'highest_achievement','completed_learning',p_fields->>'completed_learning');
  if p_term=current_key then
    update public.yttm_members set current_credential=snapshot->>'current_credential',
      highest_achievement=snapshot->>'highest_achievement', completed_learning=snapshot->>'completed_learning'
      where id=p_id;
  else
    select value->'latest' into baseline from jsonb_each(person.education_history)
      where key < p_term order by key desc limit 1;
    update public.yttm_members set education_history=jsonb_set(education_history,array[p_term],
      jsonb_build_object('baseline',coalesce(education_history->p_term->'baseline',baseline,snapshot),'latest',snapshot))
      where id=p_id;
  end if;
  return true;
end $$;
revoke all on function public.yttm_edit_roster(uuid,text,jsonb,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.yttm_edit_roster(uuid,text,jsonb,integer,text,text,text) to service_role;

create function public.yttm_save_roster(p_rows jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare item jsonb;
begin
  for item in select value from jsonb_array_elements(p_rows) order by value->>'id' loop
    if not public.yttm_edit_roster((item->>'id')::uuid,item->>'term',item->'fields',
      (item->>'year')::integer,item->>'from',item->>'to',item->>'duties') then
      raise exception 'Roster changed' using errcode='P0002';
    end if;
  end loop;
  return true;
exception when no_data_found then return false;
end $$;
revoke all on function public.yttm_save_roster(jsonb) from public,anon,authenticated;
grant execute on function public.yttm_save_roster(jsonb) to service_role;
