import { test } from "node:test";
import assert from "node:assert/strict";
import { normEmail, redact } from "./validate.ts";

test("normEmail godtar och normaliserar riktiga adresser", () => {
  assert.equal(normEmail("  Oliver@Example.SE "), "oliver@example.se");
});
test("normEmail avvisar skräp", () => {
  for (const v of [undefined, null, 5, {}, "", "a@", "@b.se", "a@b", "a b@c.se", "a@b@c.se", "x".repeat(250) + "@b.se"]) assert.equal(normEmail(v), null, String(v));
});
test("redact maskerar token i fetch-fel", () => {
  const t = "123456:ABC-def";
  const msg = `error sending request for url (https://api.telegram.org/bot${t}/sendMessage): timeout`;
  assert.ok(!redact(msg, t).includes(t));
  assert.ok(!redact(msg, "").includes(t));
});
