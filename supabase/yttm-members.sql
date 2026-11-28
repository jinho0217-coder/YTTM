create table public.yttm_members (
  id uuid primary key default gen_random_uuid(),
  english_name text not null check (length(trim(english_name)) between 1 and 100),
  korean_name text not null default '',
  phone text not null default '',
  joined_on date,
  pathway_stage text not null default '',
  activity_notes text not null default ''
);

create table public.yttm_member_terms (
  member_id uuid not null references public.yttm_members(id) on delete cascade,
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  primary key (member_id, starts_on, ends_on)
);

create table public.yttm_member_admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null default now() + interval '30 minutes'
);

alter table public.yttm_members enable row level security;
alter table public.yttm_member_terms enable row level security;
alter table public.yttm_member_admin_sessions enable row level security;

revoke all on public.yttm_members, public.yttm_member_terms, public.yttm_member_admin_sessions
  from public, anon, authenticated;
grant select, insert, update on public.yttm_members to service_role;
grant select, insert, delete on public.yttm_member_terms, public.yttm_member_admin_sessions to service_role;

create function public.yttm_clear_member_admin_sessions()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.yttm_member_admin_sessions;
  return new;
end;
$$;

revoke all on function public.yttm_clear_member_admin_sessions() from public, anon, authenticated;
grant execute on function public.yttm_clear_member_admin_sessions() to service_role;

create trigger yttm_clear_member_admin_sessions
after update of admin_hash, master_hash on public.yttm_pin_credentials
for each row when (old.admin_hash is distinct from new.admin_hash or old.master_hash is distinct from new.master_hash)
execute function public.yttm_clear_member_admin_sessions();
