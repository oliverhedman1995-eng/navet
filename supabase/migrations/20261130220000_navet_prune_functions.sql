-- Städfunktioner för Navet-rutinen. Rutinen kör bara `select navet_prune_...(...)`, så Supabase-MCP:ns
-- bekräftelse för DELETE triggas aldrig i den obevakade molnkörningen. Returnerar antal borttagna rader.

create function public.navet_prune_events(p_owner uuid, p_from timestamptz, p_to timestamptz, p_keep text[])
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.navet_events
  where owner = p_owner
    and ((starts_at >= p_from and starts_at < p_to and not (gcal_id = any(coalesce(p_keep, '{}'))))
         or ends_at < now() - interval '2 days');
  get diagnostics n = row_count;
  return n;
end $$;

create function public.navet_prune_house(p_owner uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.navet_house_summary
  where owner = p_owner and created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.navet_prune_events(uuid, timestamptz, timestamptz, text[]) from public, anon, authenticated;
revoke execute on function public.navet_prune_house(uuid) from public, anon, authenticated;
grant execute on function public.navet_prune_events(uuid, timestamptz, timestamptz, text[]) to service_role;
grant execute on function public.navet_prune_house(uuid) to service_role;
