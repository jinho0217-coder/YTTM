create or replace function public.yttm_capture_education() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  term_key text := to_char((now() at time zone 'Asia/Seoul') - interval '3 months', 'YYYY') ||
    case when extract(month from (now() at time zone 'Asia/Seoul') - interval '3 months') <= 6 then ' H1' else ' H2' end;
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

create or replace function public.yttm_term_review()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with period as (
    select date_trunc('year', local_day)::date +
      case when extract(month from local_day) <= 6 then interval '0 months' else interval '6 months' end + interval '3 months' as start_day
    from (select (now() at time zone 'Asia/Seoul') - interval '3 months' as local_day) clock
  ), term as (
    select to_char(start_day, 'YYYY') || case when extract(month from start_day) = 4 then ' H1' else ' H2' end as label,
      daterange(start_day::date, (start_day + interval '6 months')::date, '[)') as span
    from period
  ), coverage as (
    select member_id, range_agg(daterange(starts_on, ends_on, '[]')) as periods
    from public.yttm_member_terms group by member_id
  )
  select jsonb_build_object('term', term.label, 'pending', count(m.id) filter (where not (m.education_history ? term.label)),
    'active', count(m.id))
  from term left join coverage c on c.periods @> term.span
  left join public.yttm_members m on m.id = c.member_id
  group by term.label;
$$;
revoke all on function public.yttm_term_review() from public, anon, authenticated;
grant execute on function public.yttm_term_review() to service_role;
