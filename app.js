'use strict';
// Navet — Olivers vardag på ett ställe. Vanilla JS, inget byggsteg.

const SB_URL = 'https://eiixsjcqcmgcullkjjhp.supabase.co';
const SB_KEY = 'sb_publishable_7SINdhqvs28vFJ799dJ9Kw_EqHEfoVL'; // publik nyckel, RLS skyddar datan
const PUSH_FN = `${SB_URL}/functions/v1/navet-push`;
const HUSLISTA = 'https://docs.google.com/document/d/1Sb12MB-uS26HlfZicDxwn4135o4CayGztatANpD_HKo/edit';

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const darkMode = matchMedia('(prefers-color-scheme: dark)');
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const $ = (s, el = document) => el.querySelector(s);
const main = $('#vy');

const VYER = { idag: 'Idag', gora: 'Att göra', mail: 'Mail', handla: 'Handla', hus: 'Huset' };
const S = { vy: VYER[params.get('vy')] ? params.get('vy') : 'idag', loading: true, todos: [], mail: [], events: [], shopping: [], house: null, brief: null, user: null };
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
  if (S.loading) return 'tanker';
  const h = now().getHours();
  switch (S.vy) {
    case 'idag': return h < 5 || h >= 22 ? 'natt' : h < 10 ? 'morgon' : openTodos().length ? 'kalender' : 'klar';
    case 'gora': return openTodos().length ? 'kalender' : 'klar';
    case 'mail': return S.mail.length ? 'mail' : 'tanker';
    case 'handla': return 'handla';
    case 'hus': return 'hus';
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
    ]);
    const fel = res.find((r) => r.error);
    if (fel) throw fel.error;
    [S.todos, S.mail, S.events, S.shopping, S.house, S.brief] = res.map((r) => r.data);
  },
  async patch(table, id, fields) {
    if (DEMO) return;
    const { error } = await sb.from(table).update(fields).eq('id', id);
    if (error) throw error;
  },
  async insert(table, row) {
    if (DEMO) return { ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() };
    const { data, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    return data;
  },
  async remove(table, ids) {
    if (DEMO) return;
    const { error } = await sb.from(table).delete().in('id', ids);
    if (error) throw error;
  },
};

function save(p) {
  return p.catch((e) => {
    console.warn('Navet: kunde inte spara', e);
    toast('Kunde inte spara. Hämtar om listan.');
    load();
  });
}

async function load() {
  lastLoad = Date.now();
  if (DEMO) { S.loading = false; render(); return; }
  try {
    await api.load();
  } catch (e) {
    console.warn('Navet: kunde inte hämta', e);
    toast(navigator.onLine ? 'Kunde inte hämta. Försök igen strax.' : 'Du är offline.');
  }
  S.loading = false;
  render();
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
  main.innerHTML = ({ idag: vyIdag, gora: vyGora, mail: vyMail, handla: vyHandla, hus: vyHus })[S.vy]();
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
  return `
  <section class="card hello">
    <p class="greet">${esc(halsning())}</p>
    <div class="chips">
      <button class="chip" type="button" data-go="gora"><i></i>${n} att göra</button>
      <button class="chip" type="button" data-go="mail"><i></i>${m} mail väntar</button>
      <button class="chip" type="button" data-go="handla"><i></i>${h} att handla</button>
    </div>
  </section>
  ${pushKort()}
  <section class="sec"><h3>Idag</h3><div class="card">${S.loading ? '<p class="empty-line">Hämtar…</p>' : dagLista(0)}</div></section>
  <section class="sec"><h3>Imorgon · ${esc(imorgon)}</h3><div class="card">${S.loading ? '' : dagLista(1)}</div></section>
  <section class="sec"><h3>Viktigast ${n > 3 ? `<button type="button" data-go="gora">Alla ${n}</button>` : ''}</h3>
    ${n ? `<ul class="list">${open.slice(0, 3).map(todoRow).join('')}</ul>` : `<div class="card"><p class="empty-line">${S.loading ? 'Hämtar…' : 'Inget på listan. Nav är nöjd.'}</p></div>`}
  </section>
  <section class="sec"><h3>Huset</h3>
    <a class="card husmini" href="${HUSLISTA}" target="_blank" rel="noopener">${navHtml('hus', '')}
      <div><b>Huslistan</b><p>${esc(hus || 'Öppna listan i Google Docs.')}</p></div></a>
  </section>`;
}

function vyGora() {
  const open = openTodos(), klart = doneTodos();
  const lista = open.length
    ? `<ul class="list">${open.map(todoRow).join('')}</ul><p class="hint">Svep höger när det är klart, vänster för att ta bort.</p>`
    : `<div class="card tomt">${navHtml('klar', 'huge')}<p class="big-t">Allt klart.</p><p class="muted">Nav firar. Du kan också göra det.</p></div>`;
  return `
  <form class="add" data-form="todo" autocomplete="off">
    <input name="t" placeholder="Lägg till en uppgift" aria-label="Ny uppgift" maxlength="300" enterkeyhint="done">
    <button class="btn" type="submit">Lägg till</button>
  </form>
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
  <form class="add" data-form="shop" autocomplete="off">
    <input name="t" placeholder="Mjölk, kaffe, batterier…" aria-label="Ny vara" maxlength="120" enterkeyhint="done">
    <button class="btn" type="submit">Lägg till</button>
  </form>
  <section class="sec"><h3>Handlingslistan ${klara ? `<button type="button" data-act="rensa">Rensa avbockade (${klara})</button>` : ''}</h3>
  ${items.length ? `<ul class="card shop">${items.map((s) => `<li><label>
      <input type="checkbox" data-shop="${esc(s.id)}" ${s.done ? 'checked' : ''}>
      <span class="check" aria-hidden="true">${CHECK}</span><span>${esc(s.item)}</span></label></li>`).join('')}</ul>`
    : `<div class="card tomt">${navHtml('handla', 'huge')}<p class="big-t">Listan är tom.</p><p class="muted">Skriv det du behöver ovanför.</p></div>`}
  </section>`;
}

function vyHus() {
  const h = S.house;
  const nar = h ? `Sammanfattad ${fmtKort.format(new Date(h.created_at))} kl ${fmtTid.format(new Date(h.created_at))}` : '';
  return `
  <section class="card hus">
    ${navHtml('hus', 'huge')}
    <h2>Huslistan</h2>
    <p class="sum">${esc(h?.summary || (S.loading ? 'Hämtar…' : 'Rutinen har inte sammanfattat listan än. Den läser dokumentet 07:00 och 19:00.'))}</p>
    ${h?.open_items != null ? `<p class="muted small">${h.open_items} öppna punkter</p>` : ''}
    <a class="btn wide accent" href="${HUSLISTA}" target="_blank" rel="noopener">Öppna Huslistan ↗</a>
    <p class="muted small" style="text-align:center;margin:12px 0 0">${esc(nar)}${nar ? ' · ' : ''}Navet läser bara. Listan är Sofies.</p>
  </section>`;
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

async function addTodo(title) {
  const tmp = { id: `tmp-${Date.now()}`, title, source: 'manuell', done: false, deleted: false, important: false, created_at: new Date().toISOString() };
  S.todos.push(tmp); render(); $('form[data-form="todo"] input')?.focus();
  try { Object.assign(tmp, await api.insert('navet_todos', { title, source: 'manuell' })); render(); $('form[data-form="todo"] input')?.focus(); }
  catch (e) { S.todos = S.todos.filter((t) => t !== tmp); save(Promise.reject(e)); }
}

async function addShop(item) {
  const tmp = { id: `tmp-${Date.now()}`, item, done: false, created_at: new Date().toISOString() };
  S.shopping.push(tmp); render(); $('form[data-form="shop"] input')?.focus();
  try { Object.assign(tmp, await api.insert('navet_shopping', { item })); render(); $('form[data-form="shop"] input')?.focus(); }
  catch (e) { S.shopping = S.shopping.filter((s) => s !== tmp); save(Promise.reject(e)); }
}

function go(vy) {
  if (!VYER[vy]) return;
  S.vy = vy;
  params.set('vy', vy); history.replaceState(null, '', `?${params}`);
  render();
  scrollTo(0, 0);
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
  const v = f.t.value.trim();
  if (!v) return;
  f.t.value = '';
  (f.dataset.form === 'todo' ? addTodo : addShop)(v);
});
main.addEventListener('change', (e) => {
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
  if (d.dx > th) { d.face.style.transform = ''; complete(d.id); }
  else if (d.dx < -th) { d.face.style.transform = `translateX(${-d.li.offsetWidth}px)`; removeTodo(d.id); }
  else { d.face.style.transform = ''; setTimeout(() => d.li.classList.remove('r', 'l'), 320); }
}
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);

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

// ---------- Inloggning (magisk länk + kod, koden behövs i hemskärmsappen) ----------
function renderLogin() {
  S.loading = false;
  $('#rubrik').textContent = 'Navet';
  setNav($('#navHead'), now().getHours() < 10 && now().getHours() >= 5 ? 'morgon' : 'tanker');
  main.innerHTML = `<section class="card login">
    ${navHtml('morgon', 'huge')}
    <h2>Välkommen till Navet</h2>
    <p class="muted">Logga in med din e-post. Du får ett mail med en inloggningslänk.</p>
    <form id="epostForm">
      <input type="email" name="e" autocomplete="email" inputmode="email" required placeholder="din@epost.se" aria-label="E-post">
      <button class="btn wide" type="submit">Skicka inloggning</button>
      <p class="msg" role="status"></p>
    </form></section>`;
  hydrateNavs(main);
  $('#epostForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, email = f.e.value.trim(), msg = f.querySelector('.msg');
    f.querySelector('button').disabled = true; msg.className = 'msg'; msg.textContent = 'Skickar…';
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    if (error) { f.querySelector('button').disabled = false; msg.className = 'msg fel'; msg.textContent = error.status === 429 ? 'Vänta en minut och försök igen.' : 'Det gick inte. Stämmer adressen?'; return; }
    f.outerHTML = `<form id="kodForm">
      <p class="muted" style="margin:0">Kolla mailen. Tryck på knappen i mailet.</p>
      <p class="muted" style="margin:0"><b>Från hemskärmen:</b> håll in knappen i mailet → Kopiera länk → klistra in här.</p>
      <input name="k" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" required placeholder="Länk eller kod från mailet" aria-label="Länk eller kod från mailet">
      <button class="btn wide" type="submit">Logga in</button>
      <p class="msg" role="status"></p></form>`;
    $('#kodForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const v = ev.target.k.value.trim(), m2 = ev.target.querySelector('.msg'), knapp = ev.target.querySelector('button');
      const fel = (t) => { knapp.disabled = false; m2.className = 'msg fel'; m2.textContent = t; };
      // Kod (om mallen får {{ .Token }}) eller inklistrad länk (…/verify?token=<hash>&type=magiclink).
      if (/^\d{6,10}$/.test(v)) {
        knapp.disabled = true;
        const { error: err } = await sb.auth.verifyOtp({ email, token: v, type: 'email' });
        if (err) fel('Fel eller gammal kod. Försök igen.');
        return;
      }
      let u = null; try { u = new URL(v); } catch {}
      const token = u?.searchParams.get('token');
      if (!token) return fel('Det där är ingen inloggningslänk. Kopiera länken i mailet och försök igen.');
      knapp.disabled = true; m2.className = 'msg'; m2.textContent = 'Loggar in…';
      const { error: err } = await sb.auth.verifyOtp({ token_hash: token, type: u.searchParams.get('type') || 'magiclink' });
      if (err) fel('Länken fungerar inte längre. Den gäller en timme och bara en gång. Ladda om och skicka en ny.');
    });
  });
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
  S.house = { summary: 'Sju punkter öppna. Nytt sedan sist: byta packning i köksblandaren. Äldst: måla staketet mot vägen.', open_items: 7, created_at: at(0, 7) };
}

// ---------- Start ----------
function startApp() {
  $('#tabs').hidden = false;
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
