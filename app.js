'use strict';
// Navet — Olivers vardag på ett ställe. Vanilla JS, inget byggsteg.

const SB_URL = 'https://eiixsjcqcmgcullkjjhp.supabase.co';
const SB_KEY = 'sb_publishable_7SINdhqvs28vFJ799dJ9Kw_EqHEfoVL'; // publik nyckel, RLS skyddar datan
const PUSH_FN = `${SB_URL}/functions/v1/navet-push`;
const BRIDGE_FN = `${SB_URL}/functions/v1/navet-bridge`;
const LOGIN_FN = `${SB_URL}/functions/v1/navet-login`;
const HUSLISTA = 'https://docs.google.com/document/d/1Sb12MB-uS26HlfZicDxwn4135o4CayGztatANpD_HKo/edit';

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const darkMode = matchMedia('(prefers-color-scheme: dark)');
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const $ = (s, el = document) => el.querySelector(s);
const main = $('#vy');

const VYER = { idag: 'Idag', gora: 'Att göra', mail: 'Mail', handla: 'Mat', hus: 'Huset', listor: 'Listor' };
const S = { vy: VYER[params.get('vy')] ? params.get('vy') : 'idag', loading: true, todos: [], mail: [], events: [], shopping: [], menu: [], lists: [], house: null, brief: null, user: null,
  hus: null, bro: null, husFel: '', fresh: [], refreshing: false }; // hus = dokumentet via bron, bro = true/false/null (okänt)
let sb = null;
let lastLoad = 0;

// ---------- Små hjälpare ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : null); // rutinens data är opålitlig: bara https-länkar
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* privat läge */ } },
};
const now = () => {
  const d = new Date();
  if (DEMO && params.has('tid')) d.setHours(+params.get('tid'), 0, 0, 0); // ?demo=1&tid=20 testar dygnsfärgen
  return d;
};
const dayStart = (d, add = 0) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + add); return x; };
const sameDay = (a, b) => dayStart(a).getTime() === dayStart(b).getTime();
const fmtTid = new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' });
const fmtDag = new Intl.DateTimeFormat('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtKort = new Intl.DateTimeFormat('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtVeckodag = new Intl.DateTimeFormat('sv-SE', { weekday: 'long' });
const pad = (n) => String(n).padStart(2, '0');
const isoDag = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mandag = (d) => dayStart(d, -((d.getDay() + 6) % 7));
const ORD = ['Inga', 'En', 'Två', 'Tre', 'Fyra', 'Fem', 'Sex', 'Sju', 'Åtta', 'Nio', 'Tio'];
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// ---------- D2: dygnsfärgen ----------
const DYGN = { natt: '#4A63B0', morgon: '#F2A07B', dag: '#6FB3E8', kvall: '#9B7FD1' };
const period = (h) => (h >= 5 && h < 10 ? 'morgon' : h >= 10 && h < 17 ? 'dag' : h >= 17 && h < 22 ? 'kvall' : 'natt');
function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
function accentNu(d = now()) {
  const c = (k) => (k === 'natt' && darkMode.matches ? '#7D93DD' : DYGN[k]);
  const m = d.getHours() * 60 + d.getMinutes();
  // Mjuk övergång: en timme runt varje gräns blandas färgerna.
  for (const [b, from, to] of [[300, 'natt', 'morgon'], [600, 'morgon', 'dag'], [1020, 'dag', 'kvall'], [1320, 'kvall', 'natt']]) {
    if (Math.abs(m - b) < 30) return mix(c(from), c(to), (m - (b - 30)) / 60);
  }
  return c(period(d.getHours()));
}
function applyAccent() {
  document.documentElement.style.setProperty('--accent', accentNu());
  $('#datum').textContent = fmtDag.format(now());
}

// ---------- D3: Nav ----------
function setNav(el, pose) {
  if (!el) return;
  el.dataset.pose = pose;
  const img = el.querySelector('img');
  const src = `assets/nav/nav-${pose}.png`;
  if (img.getAttribute('src') === src) return;
  const pre = new Image(); // byt först när nya posen laddat, platshållaren syns annars
  pre.onload = () => { if (el.dataset.pose === pose) { img.src = src; el.classList.add('ok'); } };
  pre.src = src;
}
const navHtml = (pose, cls = 'big') => `<div class="nav ${cls}" data-pose="${pose}" aria-hidden="true"><img alt=""></div>`;
function hydrateNavs(root) { root.querySelectorAll('.nav[data-pose]').forEach((n) => setNav(n, n.dataset.pose)); }

function headPose() {
  if (S.loading || S.refreshing) return 'tanker';
  const h = now().getHours();
  switch (S.vy) {
    case 'idag': return h < 5 || h >= 22 ? 'natt' : h < 10 ? 'morgon' : openTodos().length ? 'kalender' : 'klar';
    case 'gora': return openTodos().length ? 'kalender' : 'klar';
    case 'mail': return S.mail.length ? 'mail' : 'tanker';
    case 'handla': return 'handla';
    case 'hus': return 'hus';
    case 'listor': return 'klar';
  }
  return 'tanker';
}

// ---------- Data ----------
const openTodos = () => S.todos.filter((t) => !t.done && !t.deleted).sort((a, b) =>
  (b.important - a.important) || ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0) ||
  (a.created_at < b.created_at ? -1 : 1));
const doneTodos = () => S.todos.filter((t) => t.done && !t.deleted).sort((a, b) => ((a.done_at || '') < (b.done_at || '') ? 1 : -1)).slice(0, 15);

const api = {
  async load() {
    const t0 = dayStart(now()).toISOString(), t2 = dayStart(now(), 2).toISOString();
    const res = await Promise.all([
      sb.from('navet_todos').select('*').eq('deleted', false).order('created_at'),
      sb.from('navet_mail').select('*').eq('handled', false).order('received_at', { ascending: false }).limit(40),
      sb.from('navet_events').select('*').lt('starts_at', t2).or(`ends_at.gt.${t0},and(ends_at.is.null,starts_at.gte.${t0})`).order('starts_at'),
      sb.from('navet_shopping').select('*').order('created_at'),
      sb.from('navet_house_summary').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      sb.from('navet_briefs').select('greeting, kind, created_at').order('created_at', { ascending: false }).limit(1).maybeSingle(),
      sb.from('navet_menu').select('*').gte('week_start', isoDag(mandag(now()))).order('week_start').order('day'),
      sb.from('navet_lists').select('*').order('created_at'),
    ]);
    const fel = res.find((r) => r.error);
    if (fel) throw fel.error;
    [S.todos, S.mail, S.events, S.shopping, S.house, S.brief, S.menu, S.lists] = res.map((r) => r.data);
  },
  async patch(table, id, fields) {
    if (DEMO) return;
    const { error } = await sb.from(table).update(fields).eq('id', id);
    if (error) throw error;
  },
  async insert(table, rows) { // ett objekt -> en rad tillbaka, en lista -> en lista
    const many = Array.isArray(rows);
    if (DEMO) { const f = (r) => ({ done: false, ...r, id: crypto.randomUUID(), created_at: new Date().toISOString() }); return many ? rows.map(f) : f(rows); }
    const q = sb.from(table).insert(rows).select();
    const { data, error } = await (many ? q : q.single());
    if (error) throw error;
    return data;
  },
  async remove(table, ids) {
    if (DEMO) return;
    const { error } = await sb.from(table).delete().in('id', ids);
    if (error) throw error;
  },
};

// Navet-bron (navet-bridge -> Apps Script). Demoläget kör mot en låtsaslista i minnet.
const BRO_SAKNAS = 'Navet-bron är inte installerad än (se bridge/INSTALL.md). Tills dess går det inte att redigera Huslistan eller hämta från Google i appen.';
class BroFel extends Error { constructor(code, msg) { super(msg); this.code = code; } }
async function bro(action, args = {}) {
  if (DEMO) return demoBro(action, args);
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new BroFel('unauthorized', 'Du är utloggad. Ladda om och logga in.');
  let res;
  try {
    res = await fetch(BRIDGE_FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ action, ...args }),
      signal: AbortSignal.timeout(30000), // utan tak hänger spinnern för alltid på dåligt nät
    });
  } catch (e) {
    if (e?.name === 'TimeoutError') throw new BroFel('timeout', 'Navet-bron svarade inte i tid.');
    throw new BroFel('offline', navigator.onLine ? 'Fick ingen kontakt med Navet-bron.' : 'Du är offline.');
  }
  const j = await res.json().catch(() => ({}));
  // 404 = edge-funktionen är inte deployad, 503 not_configured = Apps Script-URL:en saknas i Vault
  if (res.status === 404 || j.code === 'not_configured') throw new BroFel('not_configured', BRO_SAKNAS);
  if (!res.ok || !j.ok) throw new BroFel(j.code || 'error', j.error || `Navet-bron svarade ${res.status}.`);
  return j;
}

function save(p) {
  return p.catch((e) => {
    console.warn('Navet: kunde inte spara', e);
    toast('Kunde inte spara. Hämtar om listan.');
    load();
  });
}

async function load() {
  lastLoad = Date.now();
  if (DEMO) { S.loading = false; render(); if (S.vy === 'hus') loadHus(); return; }
  try {
    await api.load();
  } catch (e) {
    console.warn('Navet: kunde inte hämta', e);
    toast(navigator.onLine ? 'Kunde inte hämta. Försök igen strax.' : 'Du är offline.');
  }
  S.loading = false;
  render();
  if (S.vy === 'hus') loadHus();
}

// ---------- Huslistan via bron ----------
let husPending = 0, husVer = 0, husLaddar = false;
const husBusy = new Set(); // punkter med skrivning på väg ("rubrik\ttext"), skyddar mot dubbeltryck
const husKey = (h, t) => `${h}\t${t}`;
async function loadHus() {
  if (husPending || husLaddar) return;
  husLaddar = true;
  const v = husVer;
  try {
    const { house } = await bro('house.get');
    if (v === husVer) { S.hus = house; S.bro = true; } // en skrivning hann före: dess svar är färskare
  } catch (e) {
    if (e.code === 'not_configured') { S.bro = false; S.husFel = S.husFel || e.message; }
    else S.husFel = S.husFel || `Kunde inte hämta Huslistan. ${e.message}`; // behåll ett tidigare, mer specifikt fel
  }
  husLaddar = false;
  if (S.vy === 'hus') render();
}

// Optimistisk ändring: mutate() ändrar S.hus direkt, bron bekräftar. Vid fel: tillbaka + felruta + omhämtning.
async function husSkriv(action, args, mutate, undo, busyKey) {
  const fore = structuredClone(S.hus);
  try { mutate(S.hus); } catch { /* raden finns inte längre lokalt, låt bron avgöra */ }
  S.husFel = ''; render();
  husPending++; husVer++;
  try {
    const { house } = await bro(action, args);
    husPending--; husVer++;
    if (!husPending) { S.hus = house; render(); }
    if (undo) toast(undo.text, undo.fn);
  } catch (e) {
    husPending--; husVer++;
    console.warn('Navet: huslistan', e);
    if (!husPending) S.hus = fore; // med fler skrivningar på väg får den sista bron-svaret avgöra
    S.husFel = e.code === 'missing' ? `${e.message} Sofie har nog ändrat listan, så den är uppdaterad nu.`
      : e.code === 'not_configured' ? e.message
      : `Det gick inte att ändra Huslistan. ${e.message}`;
    render();
    loadHus();
  } finally {
    husBusy.delete(busyKey);
  }
}

const husItem = (key) => { const [g, i] = key.split(':').map(Number); return { g: S.hus.groups[g], i, it: S.hus.groups[g]?.items[i] }; };

const husGrp = (h, heading) => h.groups.find((x) => x.heading === heading);

function husKlar(key) {
  const { g, it } = husItem(key); if (!it || it.done) return;
  const heading = g.heading, text = it.text, bk = husKey(heading, text);
  if (husBusy.has(bk)) return;
  husBusy.add(bk); pip();
  const strike = S.hus.mode === 'strike';
  const li = rowOf(key);
  if (li) li.classList.add('done');
  setTimeout(() => husSkriv('house.check', { heading, text, done: true },
    (h) => { const grp = husGrp(h, heading); const k = grp ? grp.items.findIndex((x) => x.text === text) : -1; if (k < 0) return; if (strike) grp.items[k].done = true; else grp.items.splice(k, 1); },
    { text: `Avbockad: ${text}`, fn: () => (strike ? husOklar(heading, text) : husLagg(heading, text)) }, bk), li && !reduceMotion.matches ? 420 : 0);
}

function husOklar(heading, text) {
  husSkriv('house.check', { heading, text, done: false },
    (h) => { const it = husGrp(h, heading)?.items.find((x) => x.text === text); if (it) it.done = false; });
}

function husBort(key) {
  const { g, it } = husItem(key); if (!it) return;
  const heading = g.heading, text = it.text, bk = husKey(heading, text);
  if (husBusy.has(bk)) return;
  husBusy.add(bk);
  const run = () => husSkriv('house.remove', { heading, text },
    (h) => { const grp = husGrp(h, heading); const k = grp ? grp.items.findIndex((x) => x.text === text) : -1; if (k >= 0) grp.items.splice(k, 1); },
    { text: 'Borttagen ur Huslistan', fn: () => husLagg(heading, text) }, bk);
  const li = rowOf(key);
  if (li) collapse(li, run); else run();
}

function husLagg(heading, text) {
  const bk = husKey(heading.toLowerCase(), text);
  if (husBusy.has(bk)) return; // dubbelsparning (dubbeltryck på Lägg till)
  husBusy.add(bk);
  husSkriv('house.add', { heading, text }, (h) => {
    let grp = h.groups.find((x) => x.heading.toLowerCase() === heading.toLowerCase());
    if (!grp) h.groups.push(grp = { heading, items: [] });
    grp.items.push({ text, done: false });
  }, null, bk);
}

// ---------- Uppdatera Idag (dra ner eller knappen) ----------
async function refresh() {
  if (S.refreshing) return;
  if (!navigator.onLine && !DEMO) { ptrVisa(false); return toast('Du är offline. Idag uppdateras när nätet är tillbaka.'); }
  S.refreshing = true; render(); ptrVisa(true);
  try {
    if (DEMO) {
      await new Promise((r) => setTimeout(r, 1100));
      S.fresh = demoFresh();
    } else {
      const r = await bro('today').catch((e) => {
        S.bro = e.code === 'not_configured' ? false : S.bro;
        toast(e.code === 'not_configured' ? e.message : `Kunde inte hämta från Google. ${e.message}`);
        return null;
      });
      if (r) {
        S.fresh = r.fresh_mail || [];
        if (r.calendar_error || r.mail_error) toast(r.calendar_error ? 'Kalendern gick inte att hämta just nu.' : 'Mailen gick inte att hämta just nu.');
      }
      await api.load();
    }
  } catch (e) {
    console.warn('Navet: uppdatera', e);
    toast(navigator.onLine ? 'Kunde inte uppdatera. Försök igen strax.' : 'Du är offline.');
  }
  lastLoad = Date.now();
  S.refreshing = false; ptrVisa(false); render();
}

// ---------- Rendering ----------
function render() {
  $('#rubrik').textContent = S.user ? VYER[S.vy] : 'Navet';
  document.querySelectorAll('#tabs button').forEach((b) => {
    const on = b.dataset.vy === S.vy;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const n = openTodos().length, m = S.mail.length;
  $('#badgeGora').hidden = !n; $('#badgeGora').textContent = n;
  $('#badgeMail').hidden = !m; $('#badgeMail').textContent = m;
  setNav($('#navHead'), headPose());
  main.setAttribute('aria-busy', S.refreshing ? 'true' : 'false');
  main.innerHTML = ({ idag: vyIdag, gora: vyGora, mail: vyMail, handla: vyHandla, hus: vyHus, listor: vyListor })[S.vy]();
  hydrateNavs(main);
}

function halsning() {
  const d = now();
  if (S.brief && sameDay(new Date(S.brief.created_at), d)) return S.brief.greeting;
  const h = d.getHours();
  const g = h < 5 ? 'God natt' : h < 10 ? 'God morgon' : h < 17 ? 'Hej Oliver' : h < 22 ? 'God kväll' : 'God natt';
  const n = openTodos().length;
  return `${g}. ${n ? `${ORD[n] ?? n} ${n === 1 ? 'sak' : 'saker'} på listan.` : 'Listan är tom, njut.'}`;
}

function eventRow(e) {
  const s = new Date(e.starts_at), slut = e.ends_at ? new Date(e.ends_at) : null, t = now();
  const past = slut ? slut < t : false, pagar = !e.all_day && s <= t && slut && slut > t;
  const tid = e.all_day ? 'Heldag' : `${fmtTid.format(s)}${slut ? `<small>${fmtTid.format(slut)}</small>` : ''}`;
  const url = safeUrl(e.url);
  const inner = `<span class="t">${tid}</span><span class="w"><b>${esc(e.title)}</b>${e.location ? `<span>${esc(e.location)}</span>` : ''}</span>`;
  const cls = `ev${past ? ' past' : ''}${pagar ? ' now' : ''}`;
  return `<li>${url ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="${cls}">${inner}</div>`}</li>`;
}

function dagLista(add) {
  const d0 = dayStart(now(), add), d1 = dayStart(now(), add + 1);
  const ev = S.events.filter((e) => new Date(e.starts_at) < d1 && (e.ends_at ? new Date(e.ends_at) > d0 : new Date(e.starts_at) >= d0))
    .sort((a, b) => (b.all_day - a.all_day) || (a.starts_at < b.starts_at ? -1 : 1));
  return ev.length ? `<ul class="events">${ev.map(eventRow).join('')}</ul>`
    : `<p class="empty-line">${add ? 'Inget inbokat imorgon.' : 'Inget inbokat idag.'}</p>`;
}

function dueLabel(due) {
  if (!due) return '';
  const d = new Date(`${due}T12:00:00`), t = now();
  if (sameDay(d, t)) return 'idag';
  if (sameDay(d, dayStart(t, 1))) return 'imorgon';
  if (d < dayStart(t)) return 'försenad';
  return fmtKort.format(d);
}

function todoRow(t) {
  const url = safeUrl(t.source_url);
  const src = t.source === 'mail' ? 'Mailet' : t.source === 'kalender' ? 'Händelsen' : '';
  const due = dueLabel(t.due);
  const meta = [
    t.important ? '<i class="prio" title="Viktig"></i>' : '',
    due ? `<span>${esc(due)}</span>` : '',
    src && url ? `<a class="src" href="${esc(url)}" target="_blank" rel="noopener">${src} ↗</a>` : src ? `<span class="src">Från ${src.toLowerCase()}</span>` : '',
    t.note ? `<span>${esc(t.note)}</span>` : '',
  ].join('');
  const done = t.done;
  return `<li class="swipe${done ? ' done' : ''}" data-id="${esc(t.id)}">
    <div class="under" aria-hidden="true"><span class="ja">✓ Klar</span><span class="nej">Ta bort</span></div>
    <div class="face">
      <button class="check" type="button" data-act="${done ? 'oklar' : 'klar'}" aria-label="${done ? 'Ångra klar' : 'Markera klar'}: ${esc(t.title)}">${CHECK}</button>
      <div class="body"><span class="ttl">${esc(t.title)}</span>${meta ? `<div class="meta">${meta}</div>` : ''}</div>
      ${done ? '' : `<button class="x" type="button" data-act="bort" aria-label="Ta bort: ${esc(t.title)}">×</button>`}
    </div></li>`;
}

function pushKort() {
  if (DEMO || !standalone || !('PushManager' in window) || Notification.permission !== 'default') return '';
  return `<section class="card pushkort">${navHtml('morgon', '')}<div style="flex:1"><b>Morgonbriefen som notis</b><p class="muted">Kl 07:00, kort nog för klockan.</p></div><button class="btn" type="button" data-act="push">Slå på</button></section>`;
}

function vyIdag() {
  const open = openTodos(), n = open.length, m = S.mail.length, h = S.shopping.filter((s) => !s.done).length;
  const imorgon = fmtVeckodag.format(dayStart(now(), 1));
  const hus = S.house?.summary;
  const middag = menyPa(now());
  return `
  <section class="card hello">
    <p class="greet">${esc(halsning())}</p>
    <div class="chips">
      <button class="chip" type="button" data-go="gora"><i></i>${n} att göra</button>
      <button class="chip" type="button" data-go="mail"><i></i>${m} mail väntar</button>
      <button class="chip" type="button" data-go="handla"><i></i>${h} att handla</button>
      ${middag ? `<button class="chip" type="button" data-go="handla"><i></i>Middag: ${esc(middag.dish)}</button>` : ''}
    </div>
  </section>
  ${pushKort()}
  ${freshMail()}
  <section class="sec"><h3>Idag <button type="button" data-act="uppdatera" ${S.refreshing ? 'disabled' : ''}>${S.refreshing ? 'Uppdaterar…' : 'Uppdatera'}</button></h3><div class="card">${S.loading ? '<p class="empty-line">Hämtar…</p>' : dagLista(0)}</div></section>
  <section class="sec"><h3>Imorgon · ${esc(imorgon)}</h3><div class="card">${S.loading ? '' : dagLista(1)}</div></section>
  <section class="sec"><h3>Viktigast ${n > 3 ? `<button type="button" data-go="gora">Alla ${n}</button>` : ''}</h3>
    ${n ? `<ul class="list">${open.slice(0, 3).map(todoRow).join('')}</ul>` : `<div class="card"><p class="empty-line">${S.loading ? 'Hämtar…' : 'Inget på listan. Nav är nöjd.'}</p></div>`}
  </section>
  <section class="sec"><h3>Huset</h3>
    <a class="card husmini" href="${HUSLISTA}" target="_blank" rel="noopener">${navHtml('hus', '')}
      <div><b>Huslistan</b><p>${esc(hus || 'Öppna listan i Google Docs.')}</p></div></a>
  </section>`;
}

function freshMail() {
  const nya = S.fresh.filter((f) => !S.mail.some((m) => m.gmail_id === f.id));
  if (!nya.length) return '';
  return `<section class="sec"><h3>Nytt sedan sist</h3><ul class="card fresh">${nya.map((x) => {
    const url = safeUrl(x.url), d = x.received_at ? new Date(x.received_at) : null;
    const nar = d ? (sameDay(d, now()) ? fmtTid.format(d) : 'igår') : '';
    const inner = `<span class="w"><b>${esc(x.sender || 'Okänd avsändare')}</b><span>${esc(x.subject || '')}</span></span><span class="t">${esc(nar)}</span>`;
    return `<li>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : `<div>${inner}</div>`}</li>`;
  }).join('')}</ul><p class="hint">Rutinen bedömer dem 07:00 och 19:00.</p></section>`;
}

function vyGora() {
  const open = openTodos(), klart = doneTodos();
  const lista = open.length
    ? `<ul class="list">${open.map(todoRow).join('')}</ul><p class="hint">Svep höger när det är klart, vänster för att ta bort.</p>`
    : `<div class="card tomt">${navHtml('klar', 'huge')}<p class="big-t">Allt klart.</p><p class="muted">Nav firar. Du kan också göra det.</p></div>`;
  return `
  <section class="sec"><h3>Att göra</h3>${S.loading ? '<div class="card"><p class="empty-line">Hämtar…</p></div>' : lista}</section>
  ${klart.length ? `<details class="klart"><summary>Klart (${klart.length})</summary><ul class="list">${klart.map(todoRow).join('')}</ul></details>` : ''}`;
}

function vyMail() {
  if (!S.mail.length) {
    return `<div class="card tomt">${navHtml(S.loading ? 'tanker' : 'tanker', 'huge')}<p class="big-t">${S.loading ? 'Hämtar…' : 'Inget som väntar på dig.'}</p>
      <p class="muted">${S.loading ? '' : 'Rutinen läser mailen 07:00 och 19:00.'}</p></div>`;
  }
  return `<div class="sec"><h3>Kräver något av dig</h3></div>` + S.mail.map((x) => {
    const url = safeUrl(x.url), d = x.received_at ? new Date(x.received_at) : null;
    const nar = d ? (sameDay(d, now()) ? fmtTid.format(d) : sameDay(d, dayStart(now(), -1)) ? 'igår' : fmtKort.format(d)) : '';
    return `<article class="card mail" data-mail="${esc(x.id)}">
      <div class="from"><b>${esc(x.sender || 'Okänd avsändare')}</b><span>${esc(nar)}</span></div>
      ${x.subject ? `<p class="subj">${esc(x.subject)}</p>` : ''}
      ${x.summary ? `<p class="sum">${esc(x.summary)}</p>` : ''}
      <div class="acts">
        ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Öppna i Gmail ↗</a>` : ''}
        <button class="btn ghost" type="button" data-act="hanterad">Hanterad</button>
      </div></article>`;
  }).join('');
}

function vyHandla() {
  const klara = S.shopping.filter((s) => s.done).length;
  const items = [...S.shopping].sort((a, b) => (a.done - b.done) || (a.created_at < b.created_at ? -1 : 1));
  return `
  <section class="sec"><h3>Handlingslistan ${klara ? `<button type="button" data-act="rensa">Rensa avbockade (${klara})</button>` : ''}</h3>
  ${items.length ? `<ul class="card shop">${items.map((s) => `<li><label>
      <input type="checkbox" data-shop="${esc(s.id)}" ${s.done ? 'checked' : ''}>
      <span class="check" aria-hidden="true">${CHECK}</span><span>${esc(s.item)}</span></label></li>`).join('')}</ul>`
    : `<div class="card tomt">${navHtml('handla', 'huge')}<p class="big-t">Listan är tom.</p><p class="muted">Skriv det du behöver i fältet högst upp.</p></div>`}
  </section>
  ${menyVecka(mandag(now()), 'Veckans meny')}
  ${S.menu.some((m) => m.week_start === isoDag(dayStart(mandag(now()), 7))) ? menyVecka(dayStart(mandag(now()), 7), 'Nästa vecka') : ''}`;
}

function husLas() {
  const h = S.house;
  const nar = h ? `Sammanfattad ${fmtKort.format(new Date(h.created_at))} kl ${fmtTid.format(new Date(h.created_at))}` : '';
  return `
  <section class="card hus">
    ${navHtml('hus', 'huge')}
    <h2>Huslistan</h2>
    <p class="sum">${esc(h?.summary || (S.loading ? 'Hämtar…' : 'Rutinen har inte sammanfattat listan än. Den läser dokumentet 07:00 och 19:00.'))}</p>
    ${h?.open_items != null ? `<p class="muted small">${h.open_items} öppna punkter</p>` : ''}
    <a class="btn wide accent" href="${HUSLISTA}" target="_blank" rel="noopener">Öppna Huslistan ↗</a>
    <p class="muted small" style="text-align:center;margin:12px 0 0">${esc(nar)}${nar ? ' · ' : ''}${S.bro === false ? 'Redigering i appen kräver att Navet-bron installeras.' : S.husFel ? 'Visar rutinens sammanfattning.' : 'Hämtar listan…'}</p>
  </section>`;
}

function husRow(it, key) {
  return `<li class="swipe${it.done ? ' done' : ''}" data-id="${key}" data-hus="1">
    <div class="under" aria-hidden="true"><span class="ja">✓ Klar</span><span class="nej">Ta bort</span></div>
    <div class="face">
      <button class="check" type="button" data-act="${it.done ? 'husoklar' : 'husklar'}" aria-label="${it.done ? 'Ångra' : 'Bocka av'}: ${esc(it.text)}">${CHECK}</button>
      <div class="body"><span class="ttl">${esc(it.text)}</span></div>
      <button class="x" type="button" data-act="husbort" aria-label="Ta bort: ${esc(it.text)}">×</button>
    </div></li>`;
}

function vyHus() {
  const fel = S.husFel ? `<div class="card felruta" role="alert"><b>Något gick fel</b><p>${esc(S.husFel)}</p></div>` : '';
  if (!S.hus) return fel + husLas();
  const rubriker = S.hus.groups.filter((g) => g.heading);
  const vald = store.get('navet-hus-rubrik');
  const grupper = S.hus.groups.map((g, gi) => `<section class="sec"><h3>${esc(g.heading.replace(/:$/, '') || 'Övrigt')}</h3>
    ${g.items.length ? `<ul class="list">${g.items.map((it, ii) => husRow(it, `${gi}:${ii}`)).join('')}</ul>` : '<div class="card"><p class="empty-line">Inget här just nu.</p></div>'}</section>`).join('');
  return `${fel}
  <form class="add hus-add" data-form="hus" autocomplete="off">
    <input name="t" placeholder="Lägg till i Huslistan" aria-label="Ny punkt" maxlength="200" enterkeyhint="done">
    <select name="r" aria-label="Rubrik">${rubriker.map((g) => `<option value="${esc(g.heading)}"${g.heading === vald ? ' selected' : ''}>${esc(g.heading.replace(/:$/, ''))}</option>`).join('')}<option value="">Ny rubrik…</option></select>
    <input name="ny" placeholder="Ny rubrik, t.ex. Byggmax" aria-label="Ny rubrik" maxlength="200"${rubriker.length && vald !== '' ? ' hidden' : ''}>
    <button class="btn" type="submit">Lägg till</button>
  </form>
  ${grupper || '<div class="card tomt"><p class="big-t">Huslistan är tom.</p></div>'}
  <p class="hint">Svep höger för klar, vänster för att ta bort. Ändringarna syns direkt i Google Docs.</p>
  <a class="hint husdoc" href="${HUSLISTA}" target="_blank" rel="noopener">Öppna i Google Docs ↗</a>`;
}

// ---------- D4: mikroglädje ----------
let ac;
function pip() {
  try {
    ac ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = ac.currentTime;
    [[0, 1500, 2300], [0.085, 1900, 2600]].forEach(([dt, f0, f1]) => { // "ti-ti", som en talgoxe
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + dt);
      o.frequency.exponentialRampToValueAtTime(f1, t + dt + 0.05);
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(0.12, t + dt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.07);
      o.connect(g).connect(ac.destination);
      o.start(t + dt); o.stop(t + dt + 0.08);
    });
  } catch { /* ljud är bonus */ }
}

function navLoop() {
  const head = $('#navHead');
  setNav(head, 'klar');
  head.classList.add('hop'); setTimeout(() => head.classList.remove('hop'), 600);
  if (reduceMotion.matches) return;
  const w = innerWidth, h = innerHeight, cx = w / 2, cy = h * 0.42, r = Math.min(72, w * 0.18);
  // In från höger, en loop medsols (Nav tittar åt vänster), ut till vänster.
  const path = `M ${w + 70} ${cy + r + 70} C ${w * 0.8} ${cy + r + 10} ${cx + r} ${cy + r} ${cx} ${cy + r}`
    + ` A ${r} ${r} 0 0 1 ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r}`
    + ` C ${cx - r} ${cy + r} ${w * 0.2} ${cy} -90 ${cy - r * 2}`;
  const fly = $('#flyg'), img = fly.querySelector('img');
  img.src = 'assets/nav/nav-klar.png';
  img.style.offsetPath = `path("${path}")`;
  fly.classList.remove('go'); void fly.offsetWidth;
  fly.classList.add('go'); document.body.classList.add('flyger');
  img.addEventListener('animationend', () => { fly.classList.remove('go'); document.body.classList.remove('flyger'); }, { once: true });
}

function collapse(li, done) {
  li.style.height = `${li.offsetHeight}px`;
  void li.offsetHeight;
  li.style.height = '0px'; li.style.opacity = '0'; li.style.marginTop = '-10px';
  setTimeout(done, reduceMotion.matches ? 0 : 290);
}

let toastT;
function toast(text, undo) {
  const el = $('#toast'), b = el.querySelector('button');
  el.querySelector('span').textContent = text;
  b.hidden = !undo;
  b.onclick = () => { el.hidden = true; undo(); };
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 4500);
}

// ---------- Handlingar ----------
const todo = (id) => S.todos.find((t) => t.id === id);
const rowOf = (id) => main.querySelector(`.swipe[data-id="${CSS.escape(id)}"]`);

function complete(id) {
  const t = todo(id); if (!t || t.done) return;
  t.done = true; t.done_at = new Date().toISOString();
  const sista = openTodos().length === 0;
  pip();
  save(api.patch('navet_todos', id, { done: true, done_at: t.done_at }));
  const li = rowOf(id);
  const after = () => { render(); if (sista) navLoop(); };
  if (li) { li.classList.add('done'); li.classList.remove('r', 'l'); setTimeout(() => collapse(li, after), reduceMotion.matches ? 0 : 520); } else after();
  toast(`Klart: ${t.title}`, () => { t.done = false; t.done_at = null; save(api.patch('navet_todos', id, { done: false, done_at: null })); render(); });
}

function uncomplete(id) {
  const t = todo(id); if (!t) return;
  t.done = false; t.done_at = null;
  save(api.patch('navet_todos', id, { done: false, done_at: null }));
  render();
}

function removeTodo(id) {
  const t = todo(id); if (!t) return;
  t.deleted = true; // mjuk borttagning: rutinen ser raden och lägger inte tillbaka uppgiften
  save(api.patch('navet_todos', id, { deleted: true }));
  const li = rowOf(id);
  if (li) collapse(li, render); else render();
  toast('Borttagen', () => { t.deleted = false; save(api.patch('navet_todos', id, { deleted: false })); render(); });
}

// ---------- Skrivfältet: skriv vad som helst, Navet sorterar (sortera.js) ----------
// Det som skapas visas i ett kvitto med Ångra och Flytta. Osäkert sparas inte förrän Oliver valt.
// Vid fel läggs texten tillbaka i fältet, så inget skrivet försvinner.
const MAL = { gora: 'Att göra', handla: 'Handla', kalender: 'Kalendern', meny: 'Veckomenyn', hus: 'Huslistan', lista: 'Listor' };
const lart = () => { try { return JSON.parse(store.get('navet-lart') || '{}'); } catch { return {}; } };
function lar(orig, r) { // minns valet för exakt samma text, högst 300 st
  const l = lart(), k = sortera.norm(orig);
  delete l[k]; l[k] = { to: r.to, heading: r.heading, list: r.list };
  Object.keys(l).slice(0, -300).forEach((x) => delete l[x]);
  store.set('navet-lart', JSON.stringify(l));
}
const listNamn = () => [...new Set(['Presenter', ...S.lists.map((x) => x.list)])];
const datumText = (d, t) => `${fmtKort.format(new Date(`${d}T12:00:00`))}${t ? ` kl ${t}` : ''}`;
const menyPa = (d) => S.menu.find((m) => m.week_start === isoDag(mandag(d)) && m.day === ((d.getDay() + 6) % 7) + 1);
const husRubrik = (want) => S.hus?.groups.find((g) => g.heading && g.heading.replace(/:$/, '').toLowerCase() === want.replace(/:$/, '').toLowerCase())?.heading || want;

async function nyTodo(title, due, note) {
  const row = await api.insert('navet_todos', { title: title.slice(0, 300), source: 'manuell', due: due || null, note: note || null });
  S.todos.push({ deleted: false, important: false, ...row });
  return { to: 'gora', text: `Att göra: ${title}${due ? `, ${datumText(due)}` : ''}${note ? ` (${note})` : ''}`,
    undo: async () => { await api.remove('navet_todos', [row.id]); S.todos = S.todos.filter((t) => t.id !== row.id); } };
}

async function skapa(r) {
  switch (r.to) {
    case 'gora': return nyTodo(r.title, r.due);
    case 'handla': {
      const rows = await api.insert('navet_shopping', r.items.map((item) => ({ item: item.slice(0, 120) })));
      S.shopping.push(...rows);
      return { text: `Handla: ${r.items.join(', ')}`, undo: async () => { await api.remove('navet_shopping', rows.map((x) => x.id)); S.shopping = S.shopping.filter((x) => !rows.includes(x)); } };
    }
    case 'lista': {
      const row = await api.insert('navet_lists', { list: r.list.slice(0, 40), text: r.title.slice(0, 200) });
      S.lists.push(row);
      return { text: `${r.list}: ${r.title}`, undo: async () => { await api.remove('navet_lists', [row.id]); S.lists = S.lists.filter((x) => x !== row); } };
    }
    case 'meny': {
      let d = r.date ? new Date(`${r.date}T12:00:00`) : null;
      for (let i = 0; !d && i < 14; i++) if (!menyPa(dayStart(now(), i))) d = dayStart(now(), i); // första lediga kväll
      d ||= dayStart(now());
      const week_start = isoDag(mandag(d)), day = ((d.getDay() + 6) % 7) + 1, dish = r.title.slice(0, 200);
      const text = `Veckomenyn, ${fmtVeckodag.format(d)} ${d.getDate()}/${d.getMonth() + 1}: ${dish}`;
      const fore = menyPa(d);
      if (fore) { // en rätt per dag: ersätt, och Ångra lägger tillbaka den gamla
        const gammal = fore.dish;
        await api.patch('navet_menu', fore.id, { dish }); fore.dish = dish;
        return { text: `${text} (ersatte ${gammal})`, undo: async () => { await api.patch('navet_menu', fore.id, { dish: gammal }); fore.dish = gammal; } };
      }
      const row = await api.insert('navet_menu', { week_start, day, dish });
      S.menu.push(row);
      return { text, undo: async () => { await api.remove('navet_menu', [row.id]); S.menu = S.menu.filter((m) => m !== row); } };
    }
    case 'hus': {
      const heading = husRubrik(r.heading || 'Att fixa'), text = r.title.slice(0, 200), namn = heading.replace(/:$/, '');
      try {
        husVer++;
        S.hus = (await bro('house.add', { heading, text })).house; S.bro = true;
      } catch (e) {
        if (e.code !== 'not_configured') throw e;
        S.bro = false;
        return { ...await nyTodo(text, null, `till Huslistan, ${namn}`), text: `Huslistan nås inte än (Navet-bron saknas), så det ligger i Att göra: ${text}` };
      }
      return { text: `Huslistan, ${namn}: ${text}`, undo: async () => { husVer++; S.hus = (await bro('house.remove', { heading, text })).house; } };
    }
    case 'kalender': {
      try {
        const { event } = await bro('calendar.add', { title: r.title.slice(0, 200), date: r.date, time: r.time || '', end: r.end || '' });
        S.events.push(event);
        return { text: `Kalendern: ${r.title}, ${datumText(r.date, r.time)}`, undo: async () => { await bro('calendar.remove', { id: event.gcal_id }); S.events = S.events.filter((x) => x !== event); } };
      } catch (e) {
        if (e.code !== 'not_configured') throw e;
        S.bro = false;
        const t = await nyTodo(r.title, r.date, r.time ? `kl ${r.time}${r.end ? `–${r.end}` : ''}` : null);
        return { ...t, text: `Kalendern nås inte än (Navet-bron saknas), så det ligger i Att göra: ${r.title}, ${datumText(r.date, r.time)}` };
      }
    }
  }
  throw new Error('Okänt mål.');
}

let kv = null; // kvittot: { orig, r, text, undo } | { orig, r, fraga } | { orig, fel } ; busy/listval som tillägg
const kvEl = $('#kvitto');
function renderKvitto() {
  kvEl.hidden = !kv;
  if (!kv) { kvEl.innerHTML = ''; return; }
  const stang = '<button class="x" type="button" data-kv="stang" aria-label="Stäng">×</button>';
  const mal = (skip) => Object.entries(MAL).filter(([k]) => k !== skip).map(([k, v]) => `<button class="chip" type="button" data-till="${k}">${v}</button>`).join('');
  let html;
  if (kv.busy) html = '<p class="muted">Sparar…</p>';
  else if (kv.fel) html = `<div class="rad"><p class="fel">${esc(kv.fel)}</p>${stang}</div>`;
  else if (kv.listval) {
    html = `<div class="rad"><p><b>Vilken lista?</b></p>${stang}</div>
      <div class="chips">${listNamn().map((n) => `<button class="chip" type="button" data-lista="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <form data-kv="nylista"><input name="n" maxlength="40" placeholder="Ny lista, t.ex. Packlista" aria-label="Namn på ny lista"><button class="btn" type="submit">Välj</button></form>`;
  } else if (kv.fraga) {
    const f = kv.r.forslag;
    html = `<div class="rad"><p><b>Var ska ”${esc(kv.orig)}” hamna?</b></p>${stang}</div>
      <div class="chips">${f ? `<button class="chip forslag" type="button" data-lista="${esc(f.list)}" data-text="${esc(f.title)}">Ny lista: ${esc(f.list)}</button>` : ''}${mal()}</div>`;
  } else {
    html = `<div class="rad"><p>✓ ${esc(kv.text)}</p>${stang}</div>
      <div class="chips"><span class="muted small">Fel ställe? Flytta till</span>${mal(kv.r.to)}<button class="chip" type="button" data-kv="angra">Ångra</button></div>`;
  }
  kvEl.innerHTML = html;
}

function aterstall(orig) { const f = $('#snabb'); if (!f.t.value) f.t.value = orig; } // inget skrivet får försvinna

async function spara(orig, r, valt) {
  kv = { orig, r, busy: true }; renderKvitto();
  try {
    const res = await skapa(r);
    kv = { orig, ...res, r: { ...r, to: res.to || r.to } };
    if (valt) lar(orig, r);
  } catch (e) {
    console.warn('Navet: skrivfältet', e);
    aterstall(orig);
    kv = { orig, fel: `Kunde inte spara${e.message ? `: ${e.message}` : ''}. Texten ligger kvar i fältet.` };
  }
  render(); renderKvitto();
}

async function flytta(to, list, text) {
  const { orig, undo } = kv;
  const r = sortera(text || orig, { idag: now(), listor: listNamn(), tvinga: to });
  if (list) r.list = list;
  if (undo) {
    kv.busy = true; renderKvitto();
    try { await undo(); } catch (e) {
      console.warn('Navet: flytta', e);
      kv = { orig, fel: `Kunde inte flytta, det ligger kvar där det var. ${e.message || ''}` };
      render(); return renderKvitto();
    }
  }
  spara(orig, r, true);
}

$('#snabb').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, orig = f.t.value.replace(/\s+/g, ' ').trim();
  if (!orig || kv?.busy) return;
  const r = sortera(orig, { idag: now(), listor: listNamn(), lart: lart() });
  f.t.value = '';
  if (r.sure) return spara(orig, r);
  kv = { orig, r, fraga: true }; renderKvitto();
});
kvEl.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !kv || kv.busy) return;
  if (b.dataset.kv === 'stang') {
    if (kv.fraga || kv.listval && !kv.undo) aterstall(kv.orig); // inte sparat än: tillbaka i fältet
    kv = null; return renderKvitto();
  }
  if (b.dataset.kv === 'angra') {
    const { undo, orig } = kv;
    kv.busy = true; renderKvitto();
    try { await undo(); kv = null; aterstall(orig); toast('Ångrat. Texten ligger kvar i fältet.'); }
    catch (err) { console.warn('Navet: ångra', err); kv = { orig, fel: `Kunde inte ångra. ${err.message || ''}` }; }
    render(); return renderKvitto();
  }
  if (b.dataset.till === 'lista') { kv.listval = true; return renderKvitto(); }
  if (b.dataset.till) return flytta(b.dataset.till);
  if (b.dataset.lista) return flytta('lista', b.dataset.lista, b.dataset.text);
});
kvEl.addEventListener('submit', (e) => {
  e.preventDefault();
  const n = e.target.n.value.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!n) return e.target.n.focus();
  flytta('lista', n.charAt(0).toUpperCase() + n.slice(1));
});

// ---------- Veckomeny och listor ----------
function menyVecka(m0, rubrik) {
  const ws = isoDag(m0);
  const rader = [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const d = dayStart(m0, day - 1), r = S.menu.find((x) => x.week_start === ws && x.day === day);
    return `<li class="${sameDay(d, now()) ? 'idag' : ''}"><span class="t">${esc(fmtVeckodag.format(d).slice(0, 3))}</span>
      <span class="w">${r ? esc(r.dish) : '<span class="muted">–</span>'}</span>
      ${r ? `<button class="x" type="button" data-act="menybort" data-menu="${esc(r.id)}" aria-label="Ta bort ${esc(r.dish)} från menyn">×</button>` : ''}</li>`;
  }).join('');
  return `<section class="sec"><h3>${esc(rubrik)}</h3><ul class="card meny">${rader}</ul></section>`;
}

function vyListor() {
  const namn = listNamn();
  return namn.map((n) => {
    const items = S.lists.filter((x) => x.list === n).sort((a, b) => (a.done - b.done) || (a.created_at < b.created_at ? -1 : 1));
    const klara = items.filter((x) => x.done).length;
    return `<section class="sec"><h3>${esc(n)} ${klara ? `<button type="button" data-act="listrensa" data-list="${esc(n)}">Rensa avbockade (${klara})</button>` : ''}</h3>
      ${items.length ? `<ul class="card shop">${items.map((x) => `<li><label>
        <input type="checkbox" data-li="${esc(x.id)}" ${x.done ? 'checked' : ''}>
        <span class="check" aria-hidden="true">${CHECK}</span><span>${esc(x.text)}</span></label>
        <button class="x" type="button" data-act="listbort" data-li="${esc(x.id)}" aria-label="Ta bort: ${esc(x.text)}">×</button></li>`).join('')}</ul>`
        : `<div class="card"><p class="empty-line">Tom. Skriv t.ex. ”${esc(n)}: …” i fältet högst upp.</p></div>`}</section>`;
  }).join('') + '<p class="hint">Ny lista: skriv ”Packlista: laddare” i fältet högst upp.</p>';
}

function go(vy) {
  if (!VYER[vy]) return;
  S.vy = vy;
  params.set('vy', vy); history.replaceState(null, '', `?${params}`);
  render();
  scrollTo(0, 0);
  if (vy === 'hus' && S.user && !S.loading) { S.husFel = ''; loadHus(); }
}

// Klick, formulär och kryssrutor via delegering.
main.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) return go(g.dataset.go);
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const id = a.closest('[data-id]')?.dataset.id;
  switch (a.dataset.act) {
    case 'klar': return complete(id);
    case 'oklar': return uncomplete(id);
    case 'bort': return removeTodo(id);
    case 'push': return enablePush();
    case 'uppdatera': return refresh();
    case 'husklar': return husKlar(id);
    case 'husoklar': { const { g, it } = husItem(id); return it && husOklar(g.heading, it.text); }
    case 'husbort': return husBort(id);
    case 'menybort': {
      const m = S.menu.find((x) => x.id === a.dataset.menu); if (!m) return;
      S.menu = S.menu.filter((x) => x !== m); render();
      save(api.remove('navet_menu', [m.id]));
      return toast(`Borttagen: ${m.dish}`, () => { S.menu.push(m); render(); save(api.insert('navet_menu', { week_start: m.week_start, day: m.day, dish: m.dish, note: m.note }).then((n) => Object.assign(m, n))); });
    }
    case 'listbort': {
      const x = S.lists.find((y) => y.id === a.dataset.li); if (!x) return;
      S.lists = S.lists.filter((y) => y !== x); render();
      save(api.remove('navet_lists', [x.id]));
      return toast(`Borttagen: ${x.text}`, () => { S.lists.push(x); render(); save(api.insert('navet_lists', { list: x.list, text: x.text, done: x.done }).then((n) => Object.assign(x, n))); });
    }
    case 'listrensa': {
      const bort = S.lists.filter((x) => x.list === a.dataset.list && x.done);
      S.lists = S.lists.filter((x) => !bort.includes(x)); render();
      save(api.remove('navet_lists', bort.map((x) => x.id)));
      return toast(`Rensade ${bort.length}`, () => { S.lists.push(...bort); render(); save(api.insert('navet_lists', bort.map((x) => ({ list: x.list, text: x.text, done: true }))).then((n) => n.forEach((r, i) => Object.assign(bort[i], r)))); });
    }
    case 'rensa': {
      const bort = S.shopping.filter((s) => s.done);
      S.shopping = S.shopping.filter((s) => !s.done); render();
      save(api.remove('navet_shopping', bort.map((s) => s.id)));
      return toast(`Rensade ${bort.length}`, () => { S.shopping.push(...bort); render(); bort.forEach((s) => save(api.insert('navet_shopping', { item: s.item, done: true }).then((n) => Object.assign(s, n)))); });
    }
    case 'hanterad': {
      const card = a.closest('[data-mail]'), mid = card.dataset.mail, mail = S.mail.find((x) => x.id === mid);
      card.classList.add('ut');
      save(api.patch('navet_mail', mid, { handled: true }));
      setTimeout(() => { S.mail = S.mail.filter((x) => x.id !== mid); render(); }, reduceMotion.matches ? 0 : 250);
      return toast('Markerat som hanterat', () => { S.mail.push(mail); S.mail.sort((x, y) => (x.received_at < y.received_at ? 1 : -1)); save(api.patch('navet_mail', mid, { handled: false })); render(); });
    }
  }
});
main.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const v = f.t.value.replace(/\s+/g, ' ').trim(); // samma blankstegsregler som bron, annars matchar inte avbockning
  if (!v) return;
  if (f.dataset.form === 'hus') {
    let rubrik = f.r.value || f.ny.value.replace(/\s+/g, ' ').trim();
    if (!rubrik) return f.ny.focus();
    const norm = (x) => x.replace(/:$/, '').toLowerCase();
    rubrik = S.hus?.groups.find((g) => g.heading && norm(g.heading) === norm(rubrik))?.heading || rubrik; // "Byggmax" hamnar under "Byggmax:"
    store.set('navet-hus-rubrik', rubrik);
    f.t.value = '';
    husLagg(rubrik, v);
    return $('form[data-form="hus"] input')?.focus();
  }
});
main.addEventListener('change', (e) => {
  if (e.target.name === 'r') { const ny = e.target.form.ny; ny.hidden = !!e.target.value; if (!ny.hidden) ny.focus(); return; }
  const li = S.lists.find((x) => x.id === e.target.dataset.li);
  if (li) { li.done = e.target.checked; if (li.done) pip(); save(api.patch('navet_lists', li.id, { done: li.done })); return setTimeout(render, 350); }
  const id = e.target.dataset.shop;
  if (!id) return;
  const s = S.shopping.find((x) => x.id === id);
  s.done = e.target.checked;
  if (s.done) pip();
  save(api.patch('navet_shopping', id, { done: s.done }));
  setTimeout(render, 350);
});

// ---------- D4: svep-för-klar ----------
let drag = null;
const threshold = (li) => Math.min(110, li.offsetWidth * 0.3);
main.addEventListener('pointerdown', (e) => {
  const face = e.target.closest('.swipe:not(.done) .face');
  if (!face || e.button > 0 || e.target.closest('button, a')) return;
  drag = { face, li: face.parentElement, id: face.parentElement.dataset.id, x0: e.clientX, y0: e.clientY, dx: 0, lock: null, pid: e.pointerId };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.lock) {
    if (Math.hypot(dx, dy) < 8) return;
    drag.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    if (drag.lock === 'x') { try { drag.face.setPointerCapture(e.pointerId); } catch { /* pekaren redan släppt */ } drag.face.classList.remove('back'); }
  }
  if (drag.lock !== 'x') return;
  e.preventDefault();
  drag.dx = dx;
  drag.face.style.transform = `translateX(${dx}px)`;
  drag.li.classList.toggle('r', dx > 0);
  drag.li.classList.toggle('l', dx < 0);
}, { passive: false });
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.lock !== 'x') return;
  const th = threshold(d.li);
  d.face.classList.add('back');
  const hus = d.li.dataset.hus;
  if (d.dx > th) { d.face.style.transform = ''; (hus ? husKlar : complete)(d.id); }
  else if (d.dx < -th) { d.face.style.transform = `translateX(${-d.li.offsetWidth}px)`; (hus ? husBort : removeTodo)(d.id); }
  else { d.face.style.transform = ''; setTimeout(() => d.li.classList.remove('r', 'l'), 320); }
}
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);

// ---------- Dra ner för att uppdatera (Idag) ----------
const app = $('#app'), PTR_GO = 64, PTR_MAX = 100;
let ptr = null;
function ptrVisa(on) {
  app.classList.remove('ptr-drar', 'ptr-redo');
  app.classList.toggle('ptr-laddar', on);
  app.style.setProperty('--pull', on && S.vy === 'idag' ? PTR_GO : 0);
}
addEventListener('touchstart', (e) => {
  if (ptr && e.touches.length > 1) { ptr = null; ptrVisa(false); return; } // två fingrar: avbryt draget
  if (S.vy !== 'idag' || !S.user || S.refreshing || scrollY > 0 || e.touches.length !== 1 || document.querySelector('dialog[open]')) return;
  ptr = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, d: 0, lock: null };
}, { passive: true });
addEventListener('touchmove', (e) => {
  if (!ptr) return;
  const dx = e.touches[0].clientX - ptr.x0, dy = e.touches[0].clientY - ptr.y0;
  if (!ptr.lock) {
    if (Math.hypot(dx, dy) < 8) return;
    // Bara ett tydligt drag nedåt högst upp på sidan. Allt annat (scroll, svep i sidled) lämnas i fred.
    ptr.lock = dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.2 && scrollY <= 0 ? 'y' : 'nej';
    if (ptr.lock === 'y') app.classList.add('ptr-drar');
  }
  if (ptr.lock !== 'y') { ptr = null; return; }
  e.preventDefault();
  ptr.d = Math.min(PTR_MAX, Math.max(0, dy - 8) * 0.55); // gummiband: halva fingerrörelsen
  app.style.setProperty('--pull', ptr.d);
  app.classList.toggle('ptr-redo', ptr.d >= PTR_GO);
}, { passive: false });
function ptrSlut() {
  if (!ptr) return;
  const go = ptr.lock === 'y' && ptr.d >= PTR_GO;
  ptr = null;
  if (go) refresh(); else ptrVisa(false);
}
addEventListener('touchend', ptrSlut);
addEventListener('touchcancel', ptrSlut);

// ---------- Push ----------
const b64u = (s) => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pushLage() {
  if (DEMO) return { text: 'Demoläge: push slås på i den riktiga appen.', knapp: false };
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { text: 'Lägg Navet på hemskärmen först (iOS 16.4 eller senare).', knapp: false };
  if (Notification.permission === 'denied') return { text: 'Notiser är avstängda. Slå på dem i Inställningar → Notiser → Navet.', knapp: false };
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  return sub && Notification.permission === 'granted'
    ? { text: 'På. Briefen kommer kl 07:00.', knapp: false }
    : { text: 'Av. Få morgonbriefen kl 07:00 som notis.', knapp: true };
}

async function enablePush() {
  if (DEMO) return toast('Demoläge: push slås på i den riktiga appen.');
  try {
    if (!('PushManager' in window)) { $('#guide').showModal(); return; }
    if (await Notification.requestPermission() !== 'granted') return toast('Notiser är inte tillåtna.');
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await fetch(PUSH_FN).then((r) => r.json());
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(publicKey) });
    const j = sub.toJSON();
    const { error } = await sb.from('navet_push_subs').upsert(
      { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200) },
      { onConflict: 'endpoint' });
    if (error) throw error;
    toast('Klart. Briefen kommer 07:00.');
    render(); refreshMeny();
  } catch (e) {
    console.warn('Navet: push', e);
    toast('Kunde inte slå på push. Försök igen.');
  }
}

async function refreshMeny() {
  const l = await pushLage().catch(() => ({ text: 'Okänt läge.', knapp: false }));
  $('#pushStatus').textContent = l.text;
  $('#pushBtn').hidden = !l.knapp;
  $('#kontoEpost').textContent = DEMO ? 'Demoläge, ingen inloggning' : S.user?.email || '';
  $('#loggaUtBtn').hidden = DEMO;
}

// ---------- Inloggning (kod via Telegram, magisk länk som reserv) ----------
// iOS öppnar länken i mailet redan vid förhandsvisning och förbrukar den, därför är koden förstahandsvalet.
function renderLogin() {
  S.loading = false;
  $('#rubrik').textContent = 'Navet';
  setNav($('#navHead'), now().getHours() < 10 && now().getHours() >= 5 ? 'morgon' : 'tanker');
  main.innerHTML = `<section class="card login">
    ${navHtml('morgon', 'huge')}
    <h2>Välkommen till Navet</h2>
    <p class="muted" id="loginText">Skriv din e-post så skickas en kod till din Telegram.</p>
    <form id="epostForm">
      <input type="email" name="e" autocomplete="email" inputmode="email" required placeholder="din@epost.se" aria-label="E-post" value="${esc(store.get('navet-epost') || '')}">
      <button class="btn wide" type="submit">Skicka kod till Telegram</button>
      <p class="msg" role="status"></p>
      <button class="lank" type="button" id="mailLank">Logga in med mail i stället</button>
    </form></section>`;
  hydrateNavs(main);
  const f = $('#epostForm'), msg = f.querySelector('.msg'), knapp = f.querySelector('.btn');
  const epost = () => f.e.value.trim();
  const fel = (t) => { knapp.disabled = false; msg.className = 'msg fel'; msg.textContent = t; };

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    knapp.disabled = true; msg.className = 'msg'; msg.textContent = 'Skickar…';
    store.set('navet-epost', epost());
    try {
      const r = await fetch(LOGIN_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY }, body: JSON.stringify({ email: epost() }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      console.warn('Navet: navet-login', err);
      return fel(navigator.onLine ? 'Det gick inte att skicka koden. Försök igen.' : 'Du är offline.');
    }
    kodSteg(epost());
  });

  $('#mailLank').addEventListener('click', async () => {
    if (!f.e.reportValidity()) return;
    knapp.disabled = true; msg.className = 'msg'; msg.textContent = 'Skickar mail…';
    const { error } = await sb.auth.signInWithOtp({ email: epost(), options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    if (error) return fel(error.status === 429 ? 'Vänta en minut och försök igen.' : 'Det gick inte. Stämmer adressen?');
    knapp.disabled = false;
    msg.textContent = 'Kolla mailen och tryck på knappen i mailet. Den öppnar Navet i Safari.';
  });
}

function kodSteg(email) {
  $('#loginText').textContent = 'Om adressen stämmer kommer en kod på Telegram inom några sekunder.';
  $('#epostForm').outerHTML = `<form id="kodForm">
    <input class="kod" name="k" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]*" maxlength="10" required placeholder="123456" aria-label="Kod från Telegram" autofocus>
    <button class="btn wide" type="submit">Logga in</button>
    <p class="msg" role="status"></p>
    <button class="lank" type="button" id="nyKod">Skicka en ny kod</button>
  </form>`;
  const f = $('#kodForm'), m = f.querySelector('.msg'), knapp = f.querySelector('.btn');
  const fel = (t) => { knapp.disabled = false; m.className = 'msg fel'; m.textContent = t; };
  f.k.focus();
  f.k.addEventListener('input', () => { f.k.value = f.k.value.replace(/\D/g, ''); if (f.k.value.length === 6) f.requestSubmit(); });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const token = f.k.value.trim();
    if (!/^\d{6,10}$/.test(token)) return fel('Koden är sex siffror.');
    knapp.disabled = true; m.className = 'msg'; m.textContent = 'Loggar in…';
    let { error } = await sb.auth.verifyOtp({ email, token, type: 'magiclink' });
    if (error) ({ error } = await sb.auth.verifyOtp({ email, token, type: 'email' }));
    if (error) return fel(error.status === 429 ? 'För många försök. Vänta en stund.' : 'Fel eller gammal kod. Koden gäller en timme och bara en gång.');
    // onAuthStateChange (SIGNED_IN) startar appen.
  });
  $('#nyKod').addEventListener('click', () => renderLogin());
}

// ---------- Hemskärmsguiden ----------
function maybeGuide() {
  if (standalone || store.get('navet-guide') || navigator.maxTouchPoints < 1) return;
  setTimeout(() => { if (!$('#guide').open) $('#guide').showModal(); }, 700);
}
$('#guide').addEventListener('close', () => store.set('navet-guide', '1'));

// ---------- Demo ----------
function demoData() {
  const d = now(), at = (add, h, m = 0) => { const x = dayStart(d, add); x.setHours(h, m); return x.toISOString(); };
  const iso = (add) => { const x = dayStart(d, add); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const gm = 'https://mail.google.com/mail/u/0/#inbox/', gc = 'https://calendar.google.com/calendar/u/0/r/day';
  S.brief = d.getHours() < 17
    ? { greeting: 'God morgon. Tre saker idag, inga drakar.', kind: 'morgon', created_at: at(0, 7) }
    : { greeting: 'God kväll. Fyra saker kvar, inget som brinner.', kind: 'kvall', created_at: at(0, 19) };
  S.events = [
    { id: 'e1', title: 'Lämna på förskolan', starts_at: at(0, 7, 45), ends_at: at(0, 8, 0), url: gc },
    { id: 'e2', title: 'Tandläkaren', location: 'Folktandvården Centrum', starts_at: at(0, 14, 30), ends_at: at(0, 15, 15), url: gc },
    { id: 'e3', title: 'Middag hos mamma', starts_at: at(0, 18, 0), ends_at: at(0, 20, 0), url: gc },
    { id: 'e4', title: 'Sofie jobbar sent', all_day: true, starts_at: at(1, 0), ends_at: at(2, 0), url: gc },
    { id: 'e5', title: 'Fotbollsträning', location: 'Konstgräset', starts_at: at(1, 18, 0), ends_at: at(1, 19, 30), url: gc },
  ];
  S.todos = [
    { id: 't1', title: 'Svara Anna om middagen på lördag', source: 'mail', source_url: `${gm}demo1`, important: true, due: iso(0), done: false, deleted: false, created_at: at(-1, 19) },
    { id: 't2', title: 'Ta med gympapåsen till förskolan', source: 'kalender', source_url: gc, important: false, due: iso(1), done: false, deleted: false, created_at: at(0, 7) },
    { id: 't3', title: 'Boka däckbyte', source: 'manuell', important: false, done: false, deleted: false, created_at: at(-3, 12) },
    { id: 't4', title: 'Betala tillbaka Erik för biljetterna', source: 'manuell', note: '340 kr', important: false, done: false, deleted: false, created_at: at(-2, 9) },
    { id: 't5', title: 'Fylla i blanketten från skolan', source: 'mail', source_url: `${gm}demo2`, done: true, done_at: at(-1, 20), deleted: false, created_at: at(-2, 7) },
  ];
  S.mail = [
    { id: 'm1', sender: 'Anna Lind', subject: 'Middag lördag?', summary: 'Vill veta om ni kommer på lördag kl 18 och om barnen äter fisk.', url: `${gm}demo1`, received_at: at(0, 6, 52) },
    { id: 'm2', sender: 'Förskolan Solgläntan', subject: 'Fotografering torsdag', summary: 'Fotografering på torsdag. Anmäl syskonfoto senast imorgon.', url: `${gm}demo3`, received_at: at(-1, 15, 10) },
  ];
  S.shopping = [
    { id: 's1', item: 'Mjölk', done: false, created_at: at(-1, 8) },
    { id: 's2', item: 'Havregryn', done: false, created_at: at(-1, 8, 1) },
    { id: 's3', item: 'Kaffe', done: true, created_at: at(-1, 8, 2) },
    { id: 's4', item: 'Bananer', done: false, created_at: at(0, 7, 30) },
  ];
  const ws = isoDag(mandag(d)), idagNr = ((d.getDay() + 6) % 7) + 1;
  S.menu = [{ id: 'mn1', week_start: ws, day: idagNr, dish: 'Tacos' }, { id: 'mn2', week_start: ws, day: Math.min(7, idagNr + 1), dish: 'Laxpasta' }].filter((m, i, a) => a.findIndex((x) => x.day === m.day) === i);
  S.lists = [
    { id: 'l1', list: 'Presenter', text: 'Mamma: halsduk', done: false, created_at: at(-2, 9) },
    { id: 'l2', list: 'Packlista', text: 'Laddare', done: false, created_at: at(-1, 9) },
  ];
  S.house = { summary: 'Sju punkter öppna. Nytt sedan sist: byta packning i köksblandaren. Äldst: måla staketet mot vägen.', open_items: 7, created_at: at(0, 7) };
}

// Låtsasbro i demoläget: samma svar som Apps Script, med lite fördröjning. ?demo=1&brofel=1 testar felrutan.
let demoHus = { mode: 'remove', groups: [
  { heading: 'Clas Ohlson:', items: [{ text: 'Krokar dubbelhäft', done: false }, { text: 'Barnkniv', done: false }] },
  { heading: 'Lekia', items: [{ text: '-leksaker', done: false }] },
  { heading: 'Ikea', items: [{ text: 'Lådor', done: false }] },
] };
async function demoBro(action, a) {
  await new Promise((r) => setTimeout(r, 450));
  if (params.get('bro') === 'nej') throw new BroFel('not_configured', BRO_SAKNAS); // ?demo=1&bro=nej testar reserven
  if (params.has('brofel') && action !== 'house.get') throw new BroFel('error', 'Demo: bron svarade inte.');
  const h = structuredClone(demoHus), g = h.groups.find((x) => x.heading.toLowerCase() === (a.heading || '').toLowerCase());
  const k = g ? g.items.findIndex((x) => x.text === a.text) : -1;
  if (action === 'calendar.add') {
    const start = new Date(`${a.date}T${a.time || '00:00'}:00`), id = `demo${Date.now()}`;
    return { ok: true, event: { id, gcal_id: id, title: a.title, starts_at: start.toISOString(), ends_at: new Date(+start + (a.time ? 3600e3 : 864e5)).toISOString(), all_day: !a.time, url: null } };
  }
  if (action === 'calendar.remove') return { ok: true };
  if ((action === 'house.check' || action === 'house.remove') && k < 0) throw new BroFel('missing', `Punkten "${a.text}" finns inte längre i Huslistan.`);
  if (action === 'house.check' && h.mode === 'strike') g.items[k].done = a.done !== false;
  else if (action === 'house.check' || action === 'house.remove') g.items.splice(k, 1);
  else if (action === 'house.add') (g || (h.groups.push({ heading: a.heading, items: [] }), h.groups.at(-1))).items.push({ text: a.text, done: false });
  demoHus = h;
  return { ok: true, house: structuredClone(h) };
}
function demoFresh() {
  const d = new Date(Date.now() - 25 * 60000).toISOString();
  return [
    { id: 'f1', sender: 'Sofie', subject: 'Kan du hämta idag?', url: 'https://mail.google.com/mail/u/0/#inbox/demo4', received_at: d },
    { id: 'f2', sender: 'Biblioteket', subject: 'Dina lån går ut på fredag', url: 'https://mail.google.com/mail/u/0/#inbox/demo5', received_at: d },
  ];
}

// ---------- Start ----------
function startApp() {
  $('#tabs').hidden = false;
  $('#snabbRad').hidden = false;
  $('#menyBtn').hidden = false;
  render();
  load();
}

$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-vy]'); if (b) go(b.dataset.vy); });
$('#menyBtn').addEventListener('click', () => { refreshMeny(); $('#meny').showModal(); });
$('#guideBtn').addEventListener('click', () => { $('#meny').close(); $('#guide').showModal(); });
$('#pushBtn').addEventListener('click', enablePush);
$('#loggaUtBtn').addEventListener('click', async () => { await sb?.auth.signOut(); location.reload(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  applyAccent();
  if (S.user && Date.now() - lastLoad > 30000) load();
});
darkMode.addEventListener('change', applyAccent);

async function init() {
  applyAccent();
  setInterval(applyAccent, 60000);
  hydrateNavs(document);
  setNav($('#navHead'), 'tanker');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Navet: SW', e));
  maybeGuide();

  if (DEMO) { S.user = { email: 'demo' }; demoData(); S.loading = false; startApp(); return; }
  if (!window.supabase) {
    main.innerHTML = `<div class="card tomt">${navHtml('tanker', 'huge')}<p class="big-t">Ingen kontakt.</p><p class="muted">Navet behöver nätet första gången. Försök igen strax.</p></div>`;
    hydrateNavs(main);
    return;
  }
  sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'SIGNED_IN' && session && !S.user) { S.user = session.user; startApp(); }
    if (ev === 'SIGNED_OUT') location.reload();
  });
  const { data: { session } } = await sb.auth.getSession();
  if (session) { S.user = session.user; startApp(); } else if (!S.user) renderLogin();
}
init();
