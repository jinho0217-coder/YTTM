alter table public.yttm_members add column education_history jsonb not null default '{}';

create function public.yttm_capture_education() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  quarter_key text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-"Q"Q');
  snapshot jsonb := jsonb_build_object(
    'current_credential', new.current_credential,
    'highest_achievement', new.highest_achievement,
    'completed_learning', new.completed_learning
  );
  baseline jsonb;
begin
  if tg_op = 'UPDATE' then
    new.education_history := old.education_history;
    baseline := coalesce(old.education_history -> quarter_key -> 'baseline',
      jsonb_build_object('current_credential', old.current_credential,
                         'highest_achievement', old.highest_achievement,
                         'completed_learning', old.completed_learning));
  else
    baseline := snapshot;
  end if;
  new.education_history := new.education_history || jsonb_build_object(
    quarter_key, jsonb_build_object('baseline', baseline, 'latest', snapshot));
  return new;
end;
$$;

create trigger yttm_record_education
before insert or update of current_credential, highest_achievement, completed_learning
on public.yttm_members for each row execute function public.yttm_capture_education();

update public.yttm_members set current_credential = current_credential;
