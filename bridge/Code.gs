// Navet-bron: Google Apps Script-webapp som körs som Oliver.
// Anropas bara av Supabase-edge-funktionen navet-bridge, med en delad hemlighet i bodyn.
// Hemligheten ligger i Skriptegenskaper (NAVET_SECRET), aldrig i koden.
// Kräver tjänsten "Google Calendar API" (Tjänster +), se INSTALL.md.

var DOC_ID = '1Sb12MB-uS26HlfZicDxwn4135o4CayGztatANpD_HKo';
var TZ = 'Europe/Stockholm';
var MAX_TEXT = 200;

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || ''); } catch (err) { return out_({ ok: false, error: 'Ogiltig JSON.' }); }
  var secret = (PropertiesService.getScriptProperties().getProperty('NAVET_SECRET') || '').trim();
  if (!secret) return out_({ ok: false, code: 'no_secret', error: 'Skriptegenskapen NAVET_SECRET saknas.' });
  if (!safeEqual_(req && req.secret, secret)) return out_({ ok: false, code: 'unauthorized', error: 'Fel hemlighet.' });

  try {
    switch (req.action) {
      case 'house.get': return out_({ ok: true, house: readHouse_(DocumentApp.openById(DOC_ID)) });
      case 'house.add': return out_(houseWrite_(function (doc) { return houseAdd_(doc, text_(req.heading, true), text_(req.text)); }));
      case 'house.check': return out_(houseWrite_(function (doc) { return houseCheck_(doc, text_(req.heading, true), text_(req.text), req.done !== false); }));
      case 'house.remove': return out_(houseWrite_(function (doc) { return houseRemove_(doc, text_(req.heading, true), text_(req.text)); }));
      case 'calendar.get': return out_(calendarGet_());
      case 'calendar.add': return out_(calendarAdd_(req));
      case 'calendar.remove': return out_(calendarRemove_(req));
      case 'mail.recent': return out_(mailRecent_());
      default: return out_({ ok: false, code: 'bad_action', error: 'Okänd action: ' + String(req.action).slice(0, 40) });
    }
  } catch (err) {
    return out_({ ok: false, code: err.code || 'error', error: String(err.message || err) });
  }
}

// Ingen doGet: en webbläsare som öppnar URL:en får bara Googles standardfel.

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Jämför i konstant tid (för hemlighetens längd), så att svarstiden inte läcker hur mycket som stämde.
function safeEqual_(a, b) {
  if (typeof a !== 'string') return false;
  var diff = a.length ^ b.length;
  for (var i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

function fail_(code, msg) { var e = new Error(msg); e.code = code; throw e; }

function text_(v, allowEmpty) {
  var s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s && !allowEmpty) fail_('bad_input', 'Texten saknas.');
  if (s.length > MAX_TEXT) fail_('bad_input', 'Texten är för lång (högst ' + MAX_TEXT + ' tecken).');
  return s;
}

// ---------- Huslistan ----------
// Dokumentet är block åtskilda av tomma rader. Första raden i ett block är butiksrubriken
// ("Clas Ohlson:", "Ikea"), resten är punkter. En punktlista-rad är alltid en punkt.
// Använder dokumentet överstrykning någonstans bockas punkter av med överstrykning, annars tas de bort.

function houseWrite_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('busy', 'Huslistan är upptagen. Försök igen.');
  try {
    var doc = DocumentApp.openById(DOC_ID); // alltid färskt, Sofie kan ha ändrat
    fn(doc);
    doc.saveAndClose();
    return { ok: true, house: readHouse_(DocumentApp.openById(DOC_ID)) };
  } finally {
    lock.releaseLock();
  }
}

function parse_(body) {
  var groups = [], cur = null, strike = false;
  for (var i = 0; i < body.getNumChildren(); i++) {
    var el = body.getChild(i), type = el.getType();
    if (type !== DocumentApp.ElementType.PARAGRAPH && type !== DocumentApp.ElementType.LIST_ITEM) { cur = null; continue; }
    var t = el.asText().getText().replace(/\s+/g, ' ').trim();
    if (!t) { cur = null; continue; }
    var isList = type === DocumentApp.ElementType.LIST_ITEM;
    if (!cur && !isList) { cur = { heading: t, index: i, items: [] }; groups.push(cur); continue; }
    if (!cur) { cur = { heading: '', index: -1, items: [] }; groups.push(cur); }
    var struck = el.asText().isStrikethrough() === true; // null = blandat, räknas som öppen
    if (struck) strike = true;
    cur.items.push({ text: t, done: struck, index: i });
  }
  return { groups: groups, mode: strike ? 'strike' : 'remove' };
}

function readHouse_(doc) {
  var p = parse_(doc.getBody());
  return {
    mode: p.mode,
    groups: p.groups.map(function (g) { return { heading: g.heading, items: g.items.map(function (it) { return { text: it.text, done: it.done }; }) }; }),
  };
}

function findItem_(body, heading, text) {
  var p = parse_(body);
  for (var g = 0; g < p.groups.length; g++) {
    if (p.groups[g].heading !== heading) continue;
    for (var k = 0; k < p.groups[g].items.length; k++) {
      if (p.groups[g].items[k].text === text) return { el: body.getChild(p.groups[g].items[k].index), mode: p.mode };
    }
  }
  fail_('missing', 'Punkten "' + text + '" finns inte längre i Huslistan.');
}

function houseCheck_(doc, heading, text, done) {
  var body = doc.getBody(), hit = findItem_(body, heading, text);
  if (hit.mode === 'strike' || !done) { hit.el.editAsText().setStrikethrough(done); return; }
  removeEl_(body, hit.el);
}

function houseRemove_(doc, heading, text) {
  var body = doc.getBody();
  removeEl_(body, findItem_(body, heading, text).el);
}

function removeEl_(body, el) {
  // Docs vägrar ta bort sista stycket i dokumentet: lägg till en tom rad först.
  if (body.getChildIndex(el) === body.getNumChildren() - 1) body.appendParagraph('');
  el.removeFromParent();
}

// Ny punkt sist under rubriken (formatet kopieras från en befintlig punkt), eller ett nytt block sist i dokumentet.
function houseAdd_(doc, heading, text) {
  var body = doc.getBody(), p = parse_(body), g = null;
  for (var i = 0; i < p.groups.length; i++) if (p.groups[i].heading.toLowerCase() === heading.toLowerCase()) { g = p.groups[i]; break; }

  var itemTmpl = null, headTmpl = null;
  for (var j = 0; j < p.groups.length; j++) {
    if (!headTmpl && p.groups[j].index >= 0) headTmpl = body.getChild(p.groups[j].index);
    if (!itemTmpl && p.groups[j].items.length) itemTmpl = body.getChild(p.groups[j].items[0].index);
  }
  if (g) {
    var last = g.items.length ? g.items[g.items.length - 1].index : g.index;
    insertLike_(body, last + 1, g.items.length ? body.getChild(last) : itemTmpl, text);
    return;
  }
  if (!heading) fail_('bad_input', 'Välj en rubrik.');
  var at = body.getNumChildren();
  if (blank_(body.getChild(at - 1))) at--; // lägg blocket före den avslutande tomma raden
  if (at > 0 && !blank_(body.getChild(at - 1))) body.insertParagraph(at++, ''); // tom rad mellan blocken, som i resten av dokumentet
  insertLike_(body, at, headTmpl, heading);
  insertLike_(body, at + 1, itemTmpl, text);
}

function blank_(el) {
  return el.getType() === DocumentApp.ElementType.PARAGRAPH && !el.asText().getText().trim();
}

function insertLike_(body, index, tmpl, text) {
  if (!tmpl) return body.insertParagraph(index, text);
  var el = tmpl.copy();
  el.setText(text);
  el.editAsText().setStrikethrough(false);
  return el.getType() === DocumentApp.ElementType.LIST_ITEM ? body.insertListItem(index, el) : body.insertParagraph(index, el);
}

// ---------- Kalendern ----------
// Idag 00:00 till i övermorgon 00:00, Stockholmstid. Samma id och länk som Calendar-API:t ger rutinen.
function calendarGet_() {
  if (typeof Calendar === 'undefined') fail_('no_calendar_api', 'Lägg till tjänsten Google Calendar API i skriptet (Tjänster +).');
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var from = Utilities.parseDate(today, TZ, 'yyyy-MM-dd');
  var to = Utilities.parseDate(Utilities.formatDate(new Date(from.getTime() + 50 * 3600 * 1000), TZ, 'yyyy-MM-dd'), TZ, 'yyyy-MM-dd');
  var events = [], pageToken;
  do {
    var res = Calendar.Events.list('primary', {
      timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken: pageToken,
    });
    (res.items || []).forEach(function (ev) {
      var me = (ev.attendees || []).filter(function (a) { return a.self; })[0];
      if (ev.status === 'cancelled' || (me && me.responseStatus === 'declined')) return;
      events.push(event_(ev));
    });
    pageToken = res.nextPageToken;
  } while (pageToken);
  return { ok: true, from: from.toISOString(), to: to.toISOString(), events: events };
}

function event_(ev) {
  var allDay = !!(ev.start && ev.start.date);
  return {
    id: ev.id,
    title: ev.summary || '(utan titel)',
    starts_at: allDay ? Utilities.parseDate(ev.start.date, TZ, 'yyyy-MM-dd').toISOString() : ev.start.dateTime,
    ends_at: allDay ? Utilities.parseDate(ev.end.date, TZ, 'yyyy-MM-dd').toISOString() : (ev.end && ev.end.dateTime) || null,
    all_day: allDay,
    location: ev.location || null,
    url: ev.htmlLink || null,
  };
}

// Ny händelse i primärkalendern från appens skrivfält. date 'yyyy-MM-dd', time/end 'HH:mm' eller tomma (heldag).
// Utan sluttid blir det en timme. Märks med navet=1 så att calendarRemove_ bara kan ta bort Navets egna händelser.
function calendarAdd_(req) {
  if (typeof Calendar === 'undefined') fail_('no_calendar_api', 'Lägg till tjänsten Google Calendar API i skriptet (Tjänster +).');
  var title = text_(req.title), date = String(req.date || ''), time = String(req.time || ''), end = String(req.end || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(\d{2}:\d{2})?$/.test(time) || !/^(\d{2}:\d{2})?$/.test(end)) fail_('bad_input', 'Ogiltigt datum eller klockslag.');
  var res = { summary: title, extendedProperties: { private: { navet: '1' } } };
  if (time) {
    var start = Utilities.parseDate(date + ' ' + time, TZ, 'yyyy-MM-dd HH:mm');
    var slut = end ? Utilities.parseDate(date + ' ' + end, TZ, 'yyyy-MM-dd HH:mm') : null;
    if (!slut || slut <= start) slut = new Date(start.getTime() + 3600 * 1000);
    res.start = { dateTime: start.toISOString() }; res.end = { dateTime: slut.toISOString() };
  } else {
    var nasta = new Date(Utilities.parseDate(date, TZ, 'yyyy-MM-dd').getTime() + 36 * 3600 * 1000);
    res.start = { date: date }; res.end = { date: Utilities.formatDate(nasta, TZ, 'yyyy-MM-dd') };
  }
  return { ok: true, event: event_(Calendar.Events.insert(res, 'primary')) };
}

function calendarRemove_(req) {
  if (typeof Calendar === 'undefined') fail_('no_calendar_api', 'Lägg till tjänsten Google Calendar API i skriptet (Tjänster +).');
  var id = String(req.id || '');
  if (!/^[\w-]{1,1024}$/.test(id)) fail_('bad_input', 'Ogiltigt id.');
  var ev;
  try { ev = Calendar.Events.get('primary', id); } catch (err) { fail_('missing', 'Händelsen finns inte längre i kalendern.'); }
  var p = ev.extendedProperties && ev.extendedProperties.private;
  if (!p || p.navet !== '1') fail_('forbidden', 'Navet tar bara bort händelser som Navet själv har lagt in.');
  if (ev.status !== 'cancelled') Calendar.Events.remove('primary', id);
  return { ok: true };
}

// ---------- Mail ----------
// Olästa mail i inkorgens primära flik, senaste två dygnen. Bara avsändare, ämne och länk.
function mailRecent_() {
  var since = Date.now() - 2 * 24 * 3600 * 1000, mail = [];
  GmailApp.search('in:inbox is:unread category:primary newer_than:2d', 0, 30).forEach(function (th) {
    var msgs = th.getMessages();
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (!m.isUnread() || m.getDate().getTime() < since) continue;
      var from = m.getFrom(), name = from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '').trim();
      mail.push({
        id: m.getId(),
        sender: (name || from).slice(0, 120),
        subject: (m.getSubject() || '(inget ämne)').slice(0, 200),
        url: 'https://mail.google.com/mail/u/0/#all/' + th.getId(),
        received_at: m.getDate().toISOString(),
      });
      break; // en rad per tråd, den senaste olästa
    }
  });
  return { ok: true, mail: mail };
}

// ---------- Installationskontroll ----------
// Kör en gång i editorn (välj kontrollera i listan, tryck Kör). Då ber Google om behörigheterna,
// och loggen visar om allt är på plats innan du distribuerar.
function kontrollera() {
  var ok = true;
  function rad(namn, fn) { try { Logger.log('OK    ' + namn + (fn() || '')); } catch (e) { ok = false; Logger.log('FEL   ' + namn + ': ' + e.message); } }
  rad('Hemlighet (NAVET_SECRET)', function () { if (!PropertiesService.getScriptProperties().getProperty('NAVET_SECRET')) throw new Error('saknas, lägg till den under Skriptegenskaper'); });
  rad('Huslistan', function () { return ' (' + readHouse_(DocumentApp.openById(DOC_ID)).groups.length + ' rubriker)'; });
  rad('Kalender', function () { return ' (' + calendarGet_().events.length + ' händelser idag och imorgon)'; });
  rad('Mail', function () { return ' (' + mailRecent_().mail.length + ' olästa)'; });
  Logger.log(ok ? 'Allt klart. Gå vidare och distribuera.' : 'Något saknas, se FEL ovan.');
}
