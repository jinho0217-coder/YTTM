create function public.yttm_term_review()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with period as (
    select date_trunc('year', local_day)::date +
      case when extract(month from local_day) <= 6 then interval '0 months' else interval '6 months' end as start_day
    from (select now() at time zone 'Asia/Seoul' as local_day) clock
  ), term as (
    select to_char(start_day, 'YYYY') || case when extract(month from start_day) = 1 then ' H1' else ' H2' end as label,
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
