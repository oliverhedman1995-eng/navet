-- Inloggningskoder via Telegram: en rad per skickad kod, för rate limit i navet-login (1/min, 5/h).
-- Bara service_role (edge-funktionen) når tabellen. RLS är på, anon/authenticated saknar rättigheter och spärras av en policy.
create table public.navet_login_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now()
);
create index navet_login_log_created on public.navet_login_log (created_at desc);
alter table public.navet_login_log enable row level security;
revoke all on public.navet_login_log from anon, authenticated;
-- Uttrycklig spärr, så att "ingen åtkomst" syns i schemat (och linterns rls_enabled_no_policy tystnar).
create policy navet_login_log_deny on public.navet_login_log as restrictive for all to anon, authenticated using (false) with check (false);
