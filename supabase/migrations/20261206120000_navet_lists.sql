-- Fria listor i appen (presenter, packlista, filmtips …). En rad per punkt, listan är bara ett namn.
-- Samma ägarmodell som övriga navet_*-tabeller: RLS släpper bara in ägaren.
create table public.navet_lists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  list text not null check (char_length(list) between 1 and 40),
  text text not null check (char_length(text) between 1 and 200),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index navet_lists_owner on public.navet_lists (owner, list);
alter table public.navet_lists enable row level security;
revoke all on public.navet_lists from anon;
create policy navet_lists_owner on public.navet_lists for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
