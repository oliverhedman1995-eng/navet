// navet-bridge: appens enda väg till Navet-bron (Apps Script-webappen som körs som Oliver).
// Kräver Olivers JWT. Skript-URL och delad hemlighet ligger i Vault (navet_bridge_url, navet_bridge_secret).
// Actions: house.get | house.add | house.check | house.remove (skickas vidare till bron)
//          calendar.add: ny händelse från skrivfältet, sparas också i navet_events så att den syns direkt
//          calendar.remove: ångra, bara för händelser som Navet har lagt in (bron kontrollerar)
//          today: kalendern idag+imorgon skrivs till navet_events (upsert + prune som rutinen),
//                 olästa mail som rutinen inte bedömt än returneras (skrivs inte till navet_mail).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const OWNER = "67303efe-181a-4aab-aafe-ce2a0f8c568c";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = {
  "Access-Control-Allow-Origin": "https://oliverhedman1995-eng.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const HOUSE = new Set(["house.get", "house.add", "house.check", "house.remove"]);

class BridgeError extends Error {
  constructor(public status: number, public code: string, msg: string) { super(msg); }
}

async function vault(name: string): Promise<string> {
  const { data, error } = await admin.rpc("get_vault_secret", { secret_name: name });
  if (error) throw new BridgeError(500, "vault", `Kunde inte läsa ${name} ur Vault.`);
  return String(data ?? "").trim();
}

async function bridge(payload: Record<string, unknown>) {
  const [url, secret] = await Promise.all([vault("navet_bridge_url"), vault("navet_bridge_secret")]);
  if (!url) throw new BridgeError(503, "not_configured", "Navet-bron är inte installerad än (navet_bridge_url är tom).");
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new BridgeError(500, "bad_url", "navet_bridge_url är inte en Apps Script /exec-URL.");
  if (!secret) throw new BridgeError(500, "no_secret", "navet_bridge_secret saknas i Vault.");
  // Apps Script svarar 302 till script.googleusercontent.com. fetch följer den och byter till GET, som Google vill.
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, secret }),
    redirect: "follow",
    signal: AbortSignal.timeout(25000),
  }).catch((e) => { throw new BridgeError(504, "unreachable", `Bron svarar inte: ${(e as Error).message}`); });
  const text = await res.text();
  let out: { ok?: boolean; code?: string; error?: string; [k: string]: unknown };
  try { out = JSON.parse(text); } catch {
    throw new BridgeError(502, "not_json", `Bron svarade inte med JSON (HTTP ${res.status}). Är webbappen distribuerad med "Kör som: jag" och "Åtkomst: Alla"?`);
  }
  if (!out.ok) throw new BridgeError(out.code === "missing" ? 409 : 502, out.code ?? "bridge", out.error ?? "Okänt fel i bron.");
  return out;
}

const https = (u: unknown) => (typeof u === "string" && u.startsWith("https://") ? u : null);
const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : null);

async function today() {
  const [cal, mail] = await Promise.allSettled([bridge({ action: "calendar.get" }), bridge({ action: "mail.recent" })]);
  // Båda misslyckades av samma skäl (t.ex. ej installerad): returnera det felet.
  if (cal.status === "rejected" && mail.status === "rejected") throw cal.reason;
  const result: Record<string, unknown> = { ok: true };

  if (cal.status === "fulfilled") {
    const c = cal.value as { from: string; to: string; events: Record<string, unknown>[] };
    const rows = (c.events ?? []).filter((e) => str(e.id, 1024) && e.starts_at).map((e) => ({
      owner: OWNER, gcal_id: e.id as string, title: str(e.title, 500) || "(utan titel)",
      starts_at: e.starts_at, ends_at: e.ends_at ?? null, all_day: e.all_day === true,
      location: str(e.location, 500), url: https(e.url),
    }));
    if (rows.length) {
      const { error } = await admin.from("navet_events").upsert(rows, { onConflict: "owner,gcal_id" });
      if (error) throw new BridgeError(500, "db", `Kunde inte spara kalendern: ${error.message}`);
    }
    const { error: pErr } = await admin.rpc("navet_prune_events", { p_owner: OWNER, p_from: c.from, p_to: c.to, p_keep: rows.map((r) => r.gcal_id) });
    if (pErr) throw new BridgeError(500, "db", `Kunde inte städa kalendern: ${pErr.message}`);
    result.events = rows.length;
  } else result.calendar_error = (cal.reason as Error).message;

  if (mail.status === "fulfilled") {
    const list = ((mail.value as { mail: Record<string, unknown>[] }).mail ?? []).filter((m) => str(m.id, 200));
    // Rutinen skriver en Hus-sammanfattning varje körning: den raden markerar när mailen senast bedömdes.
    const [{ data: last }, { data: known }] = await Promise.all([
      admin.from("navet_house_summary").select("created_at").eq("owner", OWNER).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("navet_mail").select("gmail_id").eq("owner", OWNER).in("gmail_id", list.map((m) => m.id as string)),
    ]);
    const seen = new Set((known ?? []).map((k) => k.gmail_id));
    const after = last?.created_at ? Date.parse(last.created_at) : 0;
    result.fresh_mail = list
      .filter((m) => !seen.has(m.id as string) && Date.parse(String(m.received_at)) > after)
      .map((m) => ({ id: m.id, sender: str(m.sender), subject: str(m.subject), url: https(m.url), received_at: m.received_at }));
  } else result.mail_error = (mail.reason as Error).message;

  return result;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Bara POST." }, 405);

  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ ok: false, code: "unauthorized", error: "Inloggning krävs." }, 401);
  const { data: u, error: aErr } = await admin.auth.getUser(jwt);
  if (aErr || !u.user) return json({ ok: false, code: "unauthorized", error: "Ogiltig eller utgången inloggning." }, 401);
  if (u.user.id !== OWNER) return json({ ok: false, code: "forbidden", error: "Bara ägaren får använda bron." }, 403);

  const body = await req.json().catch(() => null);
  const action = body?.action;
  try {
    if (action === "today") return json(await today());
    if (action === "calendar.add") {
      const title = str(body.title)?.trim(), date = str(body.date, 10) ?? "", time = str(body.time ?? "", 5) ?? "x", end = str(body.end ?? "", 5) ?? "x";
      if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(\d{2}:\d{2})?$/.test(time) || !/^(\d{2}:\d{2})?$/.test(end)) {
        return json({ ok: false, code: "bad_input", error: "Titel (högst 200 tecken), datum och klockslag behövs." }, 400);
      }
      const e = (await bridge({ action, title, date, time, end })).event as Record<string, unknown>;
      const row = { owner: OWNER, gcal_id: String(e.id), title: str(e.title, 500) || title, starts_at: e.starts_at, ends_at: e.ends_at ?? null,
        all_day: e.all_day === true, location: str(e.location, 500), url: https(e.url) };
      const { data, error } = await admin.from("navet_events").upsert(row, { onConflict: "owner,gcal_id" }).select().single();
      if (error) throw new BridgeError(500, "db", `Händelsen ligger i kalendern men kunde inte sparas i Navet: ${error.message}`);
      return json({ ok: true, event: data });
    }
    if (action === "calendar.remove") {
      const id = str(body.id, 1024);
      if (!id || !/^[\w-]+$/.test(id)) return json({ ok: false, code: "bad_input", error: "Ogiltigt id." }, 400);
      await bridge({ action, id });
      await admin.from("navet_events").delete().eq("owner", OWNER).eq("gcal_id", id);
      return json({ ok: true });
    }
    if (!HOUSE.has(action)) return json({ ok: false, code: "bad_action", error: "Okänd action." }, 400);
    const heading = body.heading ?? "", text = body.text ?? "";
    if (str(heading) === null || str(text) === null) return json({ ok: false, code: "bad_input", error: "Rubrik och text får vara högst 200 tecken." }, 400);
    const out = await bridge({ action, heading, text, done: body.done !== false });
    return json({ ok: true, house: out.house });
  } catch (e) {
    if (e instanceof BridgeError) return json({ ok: false, code: e.code, error: e.message }, e.status);
    console.error("navet-bridge", e);
    return json({ ok: false, code: "error", error: "Något gick fel i navet-bridge." }, 500);
  }
});
