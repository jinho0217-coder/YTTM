create function public.yttm_speech_dates(person public.yttm_members)
returns date[] language sql stable security invoker set search_path = ''
as $$
  select coalesce(array_agg(m.meeting_date order by m.meeting_date desc), '{}'::date[])
  from public.yttm_meetings m
  cross join generate_series(1, 4) as slot(i)
  where m.meeting_date <= (now() at time zone 'Asia/Seoul')::date
    and concat_ws(' ', m.fields->>'Special Event', m.fields->>'Chairperson') !~* 'no meeting'
    and lower(trim(regexp_replace(trim(m.fields->>('Speaker ' || slot.i)), ' *\(G\)$', '', 'i')))
        in (lower(trim(person.english_name)), nullif(lower(trim(person.korean_name)), ''))
    and trim(m.fields->>('Speaker ' || slot.i)) !~ '^◷';
$$;

revoke all on function public.yttm_speech_dates(public.yttm_members) from public, anon, authenticated;
grant execute on function public.yttm_speech_dates(public.yttm_members) to service_role;
