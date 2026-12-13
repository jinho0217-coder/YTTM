create table public.yttm_officers (
  term_year integer not null check (term_year between 1900 and 9999),
  position text not null check (position in ('President','VPE','VPM','VPPR','Treasurer','Secretary','Sergeant at Arms')),
  member_id uuid references public.yttm_members(id) on delete set null,
  duties text not null default '' check (length(duties) <= 300),
  primary key (term_year, position)
);
alter table public.yttm_officers enable row level security;
revoke all on public.yttm_officers from public, anon, authenticated;
grant select, insert, update on public.yttm_officers to service_role;
