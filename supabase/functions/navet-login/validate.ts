// Rena hjälpfunktioner för navet-login (testas med: node --test supabase/functions/navet-login/validate.test.ts).
export function normEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// Telegram-tokenet ligger i URL:en, och fetch-fel (Deno) citerar URL:en. Maska innan något loggas.
export function redact(text: string, token: string): string {
  let out = token ? text.split(token).join("***") : text;
  return out.replace(/\/bot[^/\s)]+\//g, "/bot***/");
}
