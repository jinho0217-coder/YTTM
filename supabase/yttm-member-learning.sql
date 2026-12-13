alter table public.yttm_members
  add column current_credential text not null default '',
  add column highest_achievement text not null default '',
  add column completed_learning text not null default '';

create function public.yttm_last_speech(person public.yttm_members)
returns date language sql stable security invoker set search_path = ''
as $$
  select max(m.meeting_date)
  from public.yttm_meetings m
  cross join generate_series(1, 4) as slot(i)
  where m.meeting_date <= (now() at time zone 'Asia/Seoul')::date
    and concat_ws(' ', m.fields->>'Special Event', m.fields->>'Chairperson') !~* 'no meeting'
    and lower(trim(regexp_replace(trim(m.fields->>('Speaker ' || slot.i)), ' *\(G\)$', '', 'i')))
        in (lower(trim(person.english_name)), nullif(lower(trim(person.korean_name)), ''))
    and trim(m.fields->>('Speaker ' || slot.i)) !~ '^◷';
$$;

revoke all on function public.yttm_last_speech(public.yttm_members) from public, anon, authenticated;
grant execute on function public.yttm_last_speech(public.yttm_members) to service_role;
