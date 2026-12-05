// navet-login: POST {email} -> inloggningskod till Olivers Telegram.
// iOS öppnar magic-länkar redan vid förhandsvisning och förbrukar dem, så koden går via Telegram i stället.
// Svaret är alltid detsamma och kommer innan något slås upp, så varken innehåll eller svarstid avslöjar
// vilka adresser som finns. Inget mail skickas (admin.generateLink skapar bara länken och koden).
// Rate limit: 1 kod per minut, 5 per timme (navet_login_log).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { normEmail, redact } from "./validate.ts";

const OWNER = "67303efe-181a-4aab-aafe-ce2a0f8c568c";
const CHAT_ID = 8290401348;
const ORIGINS = ["https://oliverhedman1995-eng.github.io", "http://localhost:8766"];
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GENERIC = { ok: true, message: "Om adressen stämmer kommer en kod på Telegram." };
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

async function sendCode(norm: string) {
  try {
    const { data: owner, error: uErr } = await admin.auth.admin.getUserById(OWNER);
    if (uErr || !owner.user?.email) throw new Error(`ägaren saknas: ${uErr?.message}`);
    if (norm !== owner.user.email.trim().toLowerCase()) return console.log("okänd adress, inget skickas");

    // ponytail: räkna-sen-skriv har en liten kapplöpning, ofarligt för en enda användare.
    const since = (s: number) => new Date(Date.now() - s * 1000).toISOString();
    const [min, hour] = await Promise.all([
      admin.from("navet_login_log").select("id", { count: "exact", head: true }).gte("created_at", since(60)),
      admin.from("navet_login_log").select("id", { count: "exact", head: true }).gte("created_at", since(3600)),
    ]);
    if (min.error || hour.error) throw min.error ?? hour.error;
    if ((min.count ?? 0) >= 1 || (hour.count ?? 0) >= 5) return console.log("rate limit", min.count, hour.count);
    const { error: logErr } = await admin.from("navet_login_log").insert({});
    if (logErr) throw logErr;

    const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: "magiclink", email: owner.user.email });
    const otp = link?.properties?.email_otp;
    if (lErr || !otp) throw new Error(`generateLink: ${lErr?.message ?? "ingen kod"}`);

    const { data: token, error: vErr } = await admin.rpc("get_vault_secret", { secret_name: "navet_telegram_token" });
    if (vErr || !token) throw new Error("saknar navet_telegram_token");
    const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text: `🔑 Navet-kod: ${otp} (gäller 1 h)` }),
      signal: AbortSignal.timeout(10000),
    }).then((r) => r.json()).catch((e) => ({ ok: false, description: redact(String(e), String(token)) }));
    console.log(`telegram ok:${tg.ok}`, tg.ok ? "" : tg.description);
  } catch (e) {
    console.error("navet-login", redact((e as Error).message, ""));
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Bara POST." }, 405);

  if (Number(req.headers.get("content-length") ?? 0) > 1024) return json({ ok: false, error: "För stor begäran." }, 413);
  const { email } = await req.json().catch(() => ({}));
  const norm = normEmail(email);
  if (!norm) return json({ ok: false, error: "Ange en e-postadress." }, 400);

  EdgeRuntime.waitUntil(sendCode(norm));
  return json(GENERIC);
});
