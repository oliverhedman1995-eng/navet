-- Navet v1: alla tabeller ägs av en användare (owner) och RLS släpper bara in ägaren.
-- Rutinen skriver via Supabase-kopplingen (postgres-rollen) och sätter owner explicit.

create table public.navet_todos (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  note text check (char_length(note) <= 1000),
  source text not null default 'manuell' check (source in ('mail', 'kalender', 'manuell')),
  source_id text,            -- Gmail-meddelande-id eller kalender-event-id: skyddar mot dubbletter
  source_url text check (source_url ~ '^https://'),
  due date,
  important boolean not null default false,
  done boolean not null default false,
  done_at timestamptz,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  unique (owner, source, source_id)
);

create table public.navet_mail (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  gmail_id text not null,
  sender text,
  subject text,
  summary text check (char_length(summary) <= 400),
  url text check (url ~ '^https://'),
  received_at timestamptz,
  handled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (owner, gmail_id)
);

create table public.navet_events (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  gcal_id text not null,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  location text,
  url text check (url ~ '^https://'),
  created_at timestamptz not null default now(),
  unique (owner, gcal_id)
);

create table public.navet_shopping (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  item text not null check (char_length(item) between 1 and 120),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.navet_house_summary (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  summary text not null check (char_length(summary) <= 1500),
  open_items int,
  created_at timestamptz not null default now()
);

create table public.navet_briefs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('morgon', 'kvall')),
  greeting text not null check (char_length(greeting) <= 160),
  push_text text check (char_length(push_text) <= 60),   -- Apple Watch-regeln
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.navet_push_subs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index navet_todos_owner_open on public.navet_todos (owner) where not deleted;
create index navet_mail_owner on public.navet_mail (owner, received_at desc);
create index navet_events_owner_start on public.navet_events (owner, starts_at);
create index navet_shopping_owner on public.navet_shopping (owner);
create index navet_house_owner on public.navet_house_summary (owner, created_at desc);
create index navet_briefs_owner on public.navet_briefs (owner, created_at desc);
create index navet_push_subs_owner on public.navet_push_subs (owner);

do $$
declare t text;
begin
  foreach t in array array['navet_todos','navet_mail','navet_events','navet_shopping',
                           'navet_house_summary','navet_briefs','navet_push_subs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format($p$create policy %I on public.%I for all to authenticated
                     using (owner = (select auth.uid())) with check (owner = (select auth.uid()))$p$,
                   t || '_owner', t);
  end loop;
end $$;

-- Ny brief -> edge-funktionen navet-push. Funktionen gör jobbet bara en gång per brief (pushed_at).
create function public.navet_brief_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.push_text is not null then
    perform net.http_post(
      url := 'https://eiixsjcqcmgcullkjjhp.supabase.co/functions/v1/navet-push',
      body := jsonb_build_object('brief_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end $$;
revoke execute on function public.navet_brief_push() from public, anon, authenticated;

create trigger navet_briefs_push after insert on public.navet_briefs
for each row execute function public.navet_brief_push();
