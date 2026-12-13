create or replace function public.yttm_capture_education() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  term_key text := to_char(now() at time zone 'Asia/Seoul', 'YYYY') ||
    case when extract(month from now() at time zone 'Asia/Seoul') <= 6 then ' H1' else ' H2' end;
  snapshot jsonb := jsonb_build_object(
    'current_credential', new.current_credential,
    'highest_achievement', new.highest_achievement,
    'completed_learning', new.completed_learning
  );
  baseline jsonb;
begin
  if tg_op = 'UPDATE' then
    new.education_history := old.education_history;
    baseline := coalesce(old.education_history -> term_key -> 'baseline',
      jsonb_build_object('current_credential', old.current_credential,
                         'highest_achievement', old.highest_achievement,
                         'completed_learning', old.completed_learning));
  else
    baseline := snapshot;
  end if;
  new.education_history := new.education_history || jsonb_build_object(
    term_key, jsonb_build_object('baseline', baseline, 'latest', snapshot));
  return new;
end;
$$;

update public.yttm_members m
set education_history = (
  select jsonb_object_agg(term, jsonb_build_object('baseline', initial, 'latest', final))
  from (
    select left(key, 4) || case when right(key, 1) in ('1','2') then ' H1' else ' H2' end as term,
      (array_agg(value->'baseline' order by key))[1] as initial,
      (array_agg(value->'latest' order by key desc))[1] as final
    from jsonb_each(m.education_history)
    group by 1
  ) grouped
)
where exists (select 1 from jsonb_object_keys(m.education_history) k where k ~ '^[0-9]{4}-Q[1-4]$');
