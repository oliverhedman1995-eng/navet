'use strict';
// Sorterar en rad fritext till rätt ställe i Navet: kalender, att göra, handla, veckomeny, Huslistan eller en lista.
// Ren funktion utan beroenden (testas med `node --test`). Regler och ordlistor, ingen AI.
// sortera(text, { idag, listor, lart }) -> { to, title, sure, ... } eller null för tom text.
(function (root) {
  // Ordgräns som klarar å, ä och ö (\b gör inte det). Grupp 1 är tecknet före ordet.
  const W = (alt) => new RegExp(`(^|[^\\p{L}\\d])(${alt})(?![\\p{L}\\d])`, 'iu');
  const DAGAR = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
  const MAN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

  const PREFIX = {
    kalender: 'kalender', kal: 'kalender', 'hus': 'hus', huslista: 'hus', huslistan: 'hus',
    handla: 'handla', 'köp': 'handla', 'inköp': 'handla', mat: 'handla', matlista: 'handla', matlistan: 'handla',
    meny: 'meny', veckomeny: 'meny', middag: 'meny', 'gör': 'gora', 'att göra': 'gora', todo: 'gora', uppgift: 'gora',
  };
  const BUTIKER = ['clas ohlson', 'ikea', 'byggmax', 'bauhaus', 'jula', 'biltema', 'hornbach', 'k-rauta', 'beijer', 'lekia', 'rusta', 'granngården', 'plantagen', 'elgiganten', 'mediamarkt', 'apoteket', 'systembolaget', 'xxl', 'stadium'];
  // Stammar: ett ord matchar om det börjar med stammen (stammar under 4 tecken måste matcha exakt).
  const VAROR = ('mjölk bröd smör ost ägg kaffe te juice yoghurt fil grädde gräddfil crème mjöl socker salt peppar ris pasta makaron spaghetti '
    + 'havregryn flingor müsli banan äpple apelsin päron vindruv citron lime avokado tomat gurka paprika lök vitlök potatis morot morötter '
    + 'broccoli sallad spenat svamp majs ärtor bönor kyckling köttfärs fläsk bacon skinka korv falukorv lax torsk fisk räkor tonfisk ketchup '
    + 'senap majonnäs olja olivolja vinäger buljong krossade tomatpuré kokosmjölk glass choklad chips godis saft läsk öl vin vatten blöjor '
    + 'våtservett toapapper hushållspapper diskmedel tvättmedel tandkräm schampo tvål batteri bakpulver jäst kanel vaniljsocker sylt honung '
    + 'nötter russin tortilla knäckebröd frukt grönsak kaffefilter plastpåsar fryspåsar folie bakplåtspapper hallon blåbär jordgubb mango '
    + 'melon kiwi lingon keso kvarg feta mozzarella parmesan pålägg leverpastej kaviar mellanmjölk havredryck oatly cola').split(' ');
  const RATTER = ('tacos pasta spaghetti lasagne soppa gryta pizza fisk lax torsk kyckling köttbullar korv pannkak gratäng wok curry burgare '
    + 'hamburgare falukorv fiskpinnar risotto chili paj omelett stroganoff pyttipanna kebab sushi tortilla ramen carbonara bolognese '
    + 'köttfärssås raggmunk ärtsoppa kåldolmar schnitzel fajitas nudlar biff fläskfilé kotlett').split(' ');
  const HUS_VERB = W('laga|fixa|reparera|måla|montera|skruva|spackla|tapetsera|olja in|slipa|borra|täta|isolera|sätt upp|sätta upp|häng upp|hänga upp|byt|byta|rensa');
  const HUS_SAK = ('kran lampa lampan glödlamp dörr fönster staket taket altan garage förråd trädgård gräsmatt hängränn element avlopp golv '
    + 'vägg hylla hyllan handtag fasad uteplats ventil tvättmaskin diskmaskin kylskåp frysen spis ugn fläkt brevlåd grind trapp badrum').split(' ');
  const PRESENT = W('present\\p{L}*|julklapp\\p{L}*|presentidé\\p{L}*|födelsedagspresent\\p{L}*');
  const HANDELSE = W('tandläkar\\p{L}*|läkar\\p{L}*|vårdcentral\\p{L}*|bvc|möte|mötet|kalas|födelsedag|frisör\\p{L}*|träning|match|bio|middag hos|'
    + 'lunch med|fika med|besök|utvecklingssamtal|föräldramöte|tid hos|bokad|bokat|konsert|teater|bröllop|dop|begravning|simskola|gympa|'
    + 'kurs|intervju|veterinär\\p{L}*|besiktning|flyg|tåget|resa');
  const GORA = W('ring|boka|svara|betala|maila|mejla|skicka|beställ|säg upp|kolla|fyll i|hämta|lämna|ta med|påminn|skriv|sök|anmäl|avboka|'
    + 'returnera|swisha|deklarera|förnya|ladda|kom ihåg|glöm inte|fråga|planera|bestäm|ordna');

  const tokens = (s) => s.toLowerCase().split(/[^\p{L}\d-]+/u).filter(Boolean);
  const harStam = (s, stammar) => tokens(s).some((t) => stammar.some((x) => (x.length < 4 ? t === x : t.startsWith(x))));
  const stor = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const plus = (d, n) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + n); return x; };
  const hhmm = (h, m) => (+h <= 23 && +(m || 0) <= 59 ? `${String(+h).padStart(2, '0')}:${String(+(m || 0)).padStart(2, '0')}` : null);
  const stada = (s) => s.replace(/\s+/g, ' ').replace(/(^|\s)(på|den|kl\.?|klockan|vid|nu)(?=\s*$)/giu, '').replace(/^[\s,.:–-]+|[\s,.:–-]+$/g, '').trim();
  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

  // Hittar datum och klockslag, returnerar dem och texten utan dem.
  function tid(text, idag) {
    let s = ` ${text} `, date = null, time = null, end = null, veckodag = false;
    const ta = (re, fn) => { const m = s.match(re); if (!m) return false; fn(m); s = s.slice(0, m.index) + (m[1] || ' ') + ' ' + s.slice(m.index + m[0].length); return true; };
    ta(W('i övermorgon|övermorgon'), () => { date = plus(idag, 2); })
      || ta(W('i morgon|imorgon|imorn|i morn'), () => { date = plus(idag, 1); })
      || ta(W('i dag|idag|i kväll|ikväll|i eftermiddag'), () => { date = plus(idag, 0); })
      || ta(W(`(?:på\\s+)?(nästa\\s+)?(${DAGAR.join('|')})(?:en|s)?`), (m) => {
        const mal = DAGAR.indexOf(m[4].toLowerCase());
        date = plus(idag, ((mal - idag.getDay() + 7) % 7) + (m[3] ? 7 : 0));
        veckodag = true;
      })
      || ta(W(`(?:den\\s+)?(\\d{1,2})(?::[ae])?\\s+(${MAN.join('|')})\\p{L}*`), (m) => {
        const d = new Date(idag.getFullYear(), MAN.indexOf(m[4].toLowerCase().slice(0, 3)), +m[3], 12);
        date = d < plus(idag, -1) ? new Date(d.getFullYear() + 1, d.getMonth(), d.getDate(), 12) : d;
      })
      || ta(W('(?:den\\s+)?(\\d{1,2})/(\\d{1,2})'), (m) => {
        const d = new Date(idag.getFullYear(), +m[4] - 1, +m[3], 12);
        if (d.getMonth() !== +m[4] - 1) return; // 31/2 o.d.
        date = d < plus(idag, -1) ? new Date(d.getFullYear() + 1, d.getMonth(), d.getDate(), 12) : d;
      });
    // Klockslag: "kl 14", "klockan 9.30", "14:00", "14.30–15", eller ett ensamt timtal sist ("tandläkare tisdag 14").
    const kl = '(\\d{1,2})(?:[.:](\\d{2}))?';
    ta(W(`(?:kl\\.?|klockan)\\s*${kl}(?:\\s*[-–]\\s*${kl})?`), (m) => { time = hhmm(m[3], m[4]); end = m[5] ? hhmm(m[5], m[6]) : null; })
      || ta(W(`(\\d{1,2})[.:](\\d{2})(?:\\s*[-–]\\s*${kl})?`), (m) => { time = hhmm(m[3], m[4]); end = m[5] ? hhmm(m[5], m[6]) : null; })
      || (date && ta(/(\s)(\d{1,2})\s*$/, (m) => { if (+m[2] >= 7) time = hhmm(m[2]); }))
      || (date && ta(/^(\s*)(\d{1,2})(?=\s+\p{L})/u, (m) => { if (+m[2] >= 7) time = hhmm(m[2]); }));
    if (time && !date) date = plus(idag, 0); // "möte kl 15" = idag
    return { rest: stada(s), date: date && iso(date), time, end: time && end, veckodag };
  }

  function sortera(text, { idag = new Date(), listor = [], lart = {}, tvinga = null } = {}) {
    let t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!t) return null;
    const svar = (o) => ({ title: stor(t), sure: true, ...o });

    // 1. Uttryckligt prefix: "hus: laga kranen", "Presenter: lego", "Ikea: lådor".
    const p = t.match(/^([\p{L}\d][\p{L}\d -]{0,39}?)\s*:\s*(.+)$/u);
    if (p) {
      const k = norm(p[1]), rest = p[2].trim();
      const lista = listor.find((l) => norm(l) === k);
      const butik = BUTIKER.find((b) => b === k);
      if (PREFIX[k] || lista || butik) {
        if (tvinga) return klassa(rest, idag, listor, {}, tvinga);
        if (PREFIX[k] === 'gora' || PREFIX[k] === 'kalender' || PREFIX[k] === 'meny') return klassa(rest, idag, listor, {}, PREFIX[k]);
        t = rest;
        if (lista) return svar({ to: 'lista', list: lista });
        if (butik) return svar({ to: 'hus', heading: stor(p[1].trim()) });
        if (PREFIX[k] === 'hus') return svar({ to: 'hus' });
        return svar({ to: 'handla', items: delar(t) });
      }
    }
    const r = klassa(t, idag, listor, lart, tvinga);
    // Okänt prefix ("Filmtips: Dune") och osäkert: föreslå en ny lista med det namnet.
    if (p && !r.sure && p[1].length <= 40) r.forslag = { to: 'lista', list: stor(p[1].trim()), title: stor(p[2].trim()) };
    return r;
  }

  const delar = (s) => s.replace(/^köp(a)?\s+/i, '').split(/\s*(?:,|\+|&|\soch\s)\s*/i).map((x) => stor(x.trim())).filter(Boolean).slice(0, 20);

  function klassa(t, idag, listor, lart, tvinga) {
    const { rest, date, time, end, veckodag } = tid(t, idag);
    const title = stor(rest || t);
    const svar = (o) => ({ title, sure: true, ...o });

    if (tvinga === 'kalender') return svar({ to: 'kalender', date: date || iso(plus(idag, 0)), time, end, sure: !!date });
    if (tvinga === 'gora') return svar({ to: 'gora', due: date });
    if (tvinga === 'handla') return svar({ to: 'handla', items: delar(t) });
    if (tvinga === 'hus' || tvinga === 'lista') return { to: tvinga, title: stor(t), sure: true };
    if (tvinga === 'meny') return svar({ to: 'meny', date: veckodag || date ? date : null });

    // 2. Det Oliver har flyttat förut hamnar där direkt.
    const l = lart[norm(t)];
    if (l?.to) return { ...svar({ to: l.to, heading: l.heading, list: l.list, items: l.to === 'handla' ? delar(t) : undefined, due: date, date, time, end }), title: l.to === 'hus' || l.to === 'lista' ? stor(t) : title };

    // 3. Butik nämnd: "lådor från ikea" -> Huslistan under Ikea.
    const butik = BUTIKER.find((b) => W(b).test(t));
    if (butik && !time) {
      const text = stor(stada(t.replace(W(`(?:från|på|till|hos|i)?\\s*${butik}`), '$1')) || t);
      return { to: 'hus', heading: stor(butik), title: text, sure: true };
    }
    if (PRESENT.test(t)) return { to: 'lista', list: listor.find((x) => norm(x) === 'presenter') || 'Presenter', title: stor(t), sure: true };
    if (time) return svar({ to: 'kalender', date, time, end });
    const middag = /^(middag|äter|vi äter)\s+/i;
    if (date && (middag.test(rest) || (veckodag && harStam(rest, RATTER)))) return { to: 'meny', date, title: stor(rest.replace(middag, '')), sure: true };
    if (middag.test(t) && harStam(t, RATTER)) return { to: 'meny', date: null, title: stor(t.replace(middag, '')), sure: true };
    if (HUS_VERB.test(t) && !GORA.test(t)) return { to: 'hus', title: stor(t), sure: true };
    if (date && HANDELSE.test(rest)) return svar({ to: 'kalender', date, time: null });
    if (date) return svar({ to: 'gora', due: date });
    if (/^köp(a)?\s/i.test(t) || delar(t).every((x) => x.split(' ').length <= 4 && harStam(x, VAROR))) return svar({ to: 'handla', items: delar(t) });
    if (harStam(t, HUS_SAK)) return { to: 'hus', title: stor(t), sure: true };
    if (GORA.test(t)) return svar({ to: 'gora' });
    if (harStam(t, RATTER) && tokens(t).length <= 3) return svar({ to: 'handla', items: delar(t), sure: false });
    return svar({ to: 'gora', sure: false }); // gissning: appen frågar först
  }

  sortera.norm = norm;
  sortera.delar = delar;
  if (typeof module !== 'undefined') module.exports = sortera; else root.sortera = sortera;
})(typeof globalThis !== 'undefined' ? globalThis : this);
