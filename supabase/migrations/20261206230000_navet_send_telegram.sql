-- Skickar text till Olivers Telegram (token ur Vault). Bara service_role; anropas av morgonbrief-rutinen.
create or replace function public.navet_send_telegram(msg text)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault, net
as $$
declare tok text; rid bigint;
begin
  if msg is null or length(trim(msg)) = 0 or length(msg) > 4000 then
    raise exception 'ogiltigt meddelande';
  end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'navet_telegram_token';
  if tok is null then raise exception 'saknar navet_telegram_token'; end if;
  select net.http_post(
    url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('chat_id', 8290401348, 'text', msg, 'disable_web_page_preview', true)
  ) into rid;
  return rid;
end $$;
revoke all on function public.navet_send_telegram(text) from public, anon, authenticated;
grant execute on function public.navet_send_telegram(text) to service_role;
