// navet-push: skickar web push när en ny rad hamnar i navet_briefs (pg_net-trigger).
// GET  -> VAPID-publik nyckel till appen.
// POST {brief_id} -> pushar briefen en gång (pushed_at gör anropet idempotent,
//                    så ett obehörigt anrop kan inte göra mer än att trigga en redan planerad push).
// VAPID-nycklarna läses från Supabase-secrets (VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY) och annars från Vault.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type" };

async function secret(env: string, vault: string): Promise<string> {
  const v = Deno.env.get(env);
  if (v) return v;
  const { data, error } = await admin.rpc("get_vault_secret", { secret_name: vault });
  if (error || !data) throw new Error(`saknar ${vault}`);
  return data as string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const publicKey = await secret("VAPID_PUBLIC_KEY", "navet_vapid_public");
    if (req.method === "GET") return json({ publicKey });
    if (req.method !== "POST") return json({ error: "method" }, 405);

    const { brief_id } = await req.json().catch(() => ({}));
    if (typeof brief_id !== "string" || !/^[0-9a-f-]{36}$/.test(brief_id)) return json({ error: "brief_id" }, 400);

    // Ta briefen atomiskt: bara det första anropet får raden.
    const { data: brief } = await admin.from("navet_briefs")
      .update({ pushed_at: new Date().toISOString() })
      .eq("id", brief_id).is("pushed_at", null).not("push_text", "is", null)
      .select("owner, kind, push_text").maybeSingle();
    if (!brief) return json({ sent: 0, skipped: true });

    webpush.setVapidDetails("https://oliverhedman1995-eng.github.io", publicKey,
      await secret("VAPID_PRIVATE_KEY", "navet_vapid_private"));

    const { data: subs } = await admin.from("navet_push_subs").select("id, endpoint, p256dh, auth").eq("owner", brief.owner);
    const payload = JSON.stringify({ title: "Navet", body: brief.push_text, url: "./?vy=idag", tag: `brief-${brief.kind}` });
    let sent = 0;
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, urgency: "high" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from("navet_push_subs").delete().eq("id", s.id); // utgånget abonnemang
        else console.error("push-fel", code, (e as Error).message);
      }
    }
    return json({ sent });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
