// node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const sortera = require('../sortera.js');

const idag = new Date(2026, 11, 7, 10); // måndag 7 december 2026
const s = (t, o = {}) => sortera(t, { idag, listor: ['Presenter', 'Packlista'], ...o });

test('tom text ger null', () => { assert.equal(s('   '), null); });

test('varor till handla, delas på komma och "och"', () => {
  const r = s('mjölk och bröd, ägg');
  assert.equal(r.to, 'handla'); assert.deepEqual(r.items, ['Mjölk', 'Bröd', 'Ägg']); assert.ok(r.sure);
  assert.deepEqual(s('köp batterier').items, ['Batterier']);
  assert.equal(s('laktosfri mjölk').to, 'handla');
});

test('kalender med veckodag och timtal', () => {
  const r = s('tandläkare tisdag 14');
  assert.equal(r.to, 'kalender'); assert.equal(r.date, '2026-12-08'); assert.equal(r.time, '14:00'); assert.equal(r.title, 'Tandläkare');
});

test('kalender med kl och intervall', () => {
  const r = s('Möte med banken imorgon kl 9.30-10.15');
  assert.equal(r.to, 'kalender'); assert.equal(r.date, '2026-12-08'); assert.equal(r.time, '09:30'); assert.equal(r.end, '10:15');
  assert.equal(r.title, 'Möte med banken');
});

test('datum med månadsnamn och snedstreck, passerat datum blir nästa år', () => {
  assert.equal(s('kalas den 12 december kl 15').date, '2026-12-12');
  assert.equal(s('frisör 3/1 13:00').date, '2027-01-03');
});

test('händelse utan klockslag blir heldag', () => {
  const r = s('kalas hos Ella lördag');
  assert.equal(r.to, 'kalender'); assert.equal(r.time, null); assert.equal(r.date, '2026-12-12');
});

test('datum utan händelse blir att göra med datum', () => {
  const r = s('ring försäkringskassan imorgon');
  assert.equal(r.to, 'gora'); assert.equal(r.due, '2026-12-08'); assert.equal(r.title, 'Ring försäkringskassan');
});

test('veckomeny', () => {
  const r = s('tacos fredag');
  assert.equal(r.to, 'meny'); assert.equal(r.date, '2026-12-11'); assert.equal(r.title, 'Tacos');
  assert.equal(s('middag: lasagne').to, 'meny');
  assert.equal(s('middag: lasagne').date, null);
});

test('Huslistan: reparationer och butiker', () => {
  assert.equal(s('laga kranen').to, 'hus');
  assert.equal(s('byta packning i köksblandaren').to, 'hus');
  const r = s('lådor från ikea');
  assert.equal(r.to, 'hus'); assert.equal(r.heading, 'Ikea'); assert.equal(r.title, 'Lådor');
  const p = s('Clas Ohlson: krokar');
  assert.equal(p.heading, 'Clas Ohlson'); assert.equal(p.title, 'Krokar');
});

test('presenter och egna listor', () => {
  assert.deepEqual([s('julklapp till mamma: halsduk').to, s('julklapp till mamma: halsduk').list], ['lista', 'Presenter']);
  const r = s('packlista: laddare');
  assert.equal(r.to, 'lista'); assert.equal(r.list, 'Packlista'); assert.equal(r.title, 'Laddare');
});

test('prefix tvingar', () => {
  assert.equal(s('hus: mjölk').to, 'hus');
  assert.equal(s('gör: mjölk').to, 'gora');
  const k = s('kalender: Sofie bortrest fredag');
  assert.equal(k.to, 'kalender'); assert.equal(k.date, '2026-12-11');
});

test('att göra-verb är säkra, okänt är osäkert', () => {
  assert.ok(s('boka däckbyte').sure);
  assert.equal(s('boka däckbyte').to, 'gora');
  const r = s('blablabla');
  assert.equal(r.to, 'gora'); assert.equal(r.sure, false);
});

test('det inlärda vinner', () => {
  const r = s('blablabla', { lart: { blablabla: { to: 'lista', list: 'Packlista' } } });
  assert.equal(r.to, 'lista'); assert.equal(r.list, 'Packlista'); assert.ok(r.sure);
});

test('ogiltiga klockslag ignoreras', () => {
  assert.equal(s('möte imorgon kl 25').time, null);
});

test('timtal direkt efter datum', () => {
  const r = s('imorgon 14 frisör');
  assert.equal(r.to, 'kalender'); assert.equal(r.time, '14:00'); assert.equal(r.title, 'Frisör');
});

test('okänt prefix föreslår ny lista', () => {
  const r = s('Filmtips: Dune');
  assert.equal(r.sure, false); assert.deepEqual(r.forslag, { to: 'lista', list: 'Filmtips', title: 'Dune' });
});

test('flytt tvingar mål och tar bort prefix', () => {
  assert.deepEqual(s('mjölk och bröd', { tvinga: 'gora' }).to, 'gora');
  assert.deepEqual(s('hus: mjölk och bröd', { tvinga: 'handla' }).items, ['Mjölk', 'Bröd']);
  const k = s('tandläkare tisdag 14', { tvinga: 'gora' });
  assert.equal(k.to, 'gora'); assert.equal(k.due, '2026-12-08');
  assert.equal(s('laga kranen', { tvinga: 'lista' }).title, 'Laga kranen');
});
