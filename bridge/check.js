// Självtest av Huslistans logik i Code.gs mot ett låtsasdokument: node bridge/check.js
const fs = require('fs'), vm = require('vm'), assert = require('assert');

const T = { PARAGRAPH: 'P', LIST_ITEM: 'L' };
function mkEl(body, type, text, strike = false) {
  const el = {
    type, text, strike, body,
    getType: () => el.type,
    asText: () => ({ getText: () => el.text, isStrikethrough: () => el.strike }),
    editAsText: () => ({ setStrikethrough: (v) => { el.strike = v; } }),
    copy: () => mkEl(null, el.type, el.text, el.strike),
    setText: (t) => { el.text = t; },
    removeFromParent: () => { body.kids.splice(body.kids.indexOf(el), 1); },
  };
  return el;
}
function mkDoc(lines) {
  const body = { kids: [] };
  const add = (i, x) => { const el = typeof x === 'string' ? mkEl(body, T.PARAGRAPH, x) : (x.body = body, x); body.kids.splice(i, 0, el); return el; };
  Object.assign(body, {
    getNumChildren: () => body.kids.length, getChild: (i) => body.kids[i], getChildIndex: (el) => body.kids.indexOf(el),
    appendParagraph: (t) => add(body.kids.length, t), insertParagraph: add, insertListItem: add,
  });
  lines.forEach((l) => body.kids.push(mkEl(body, T.PARAGRAPH, l.replace(/^~/, ''), l.startsWith('~'))));
  return { getBody: () => body, saveAndClose() {}, lines: () => body.kids.map((k) => (k.strike ? '~' : '') + k.text) };
}

let doc;
const ctx = {
  DocumentApp: { ElementType: T, openById: () => doc },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'hemlis' }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/Code.gs', 'utf8'), ctx);
const call = (body) => ctx.doPost({ postData: { contents: JSON.stringify({ secret: 'hemlis', ...body }) } });

// Samma form som Huslistan 2026-11-30.
const START = ['Clas Ohlson:', 'Krokar dubbelhäft', 'Barnkniv', '', 'Lekia', '-leksaker ', '', 'Ikea', 'Lådor'];
doc = mkDoc(START);
let r = call({ action: 'house.get' });
assert.deepStrictEqual(r.house.groups.map((g) => [g.heading, g.items.map((i) => i.text)]),
  [['Clas Ohlson:', ['Krokar dubbelhäft', 'Barnkniv']], ['Lekia', ['-leksaker']], ['Ikea', ['Lådor']]]);
assert.strictEqual(r.house.mode, 'remove');

assert.strictEqual(call({ action: 'house.get', secret: 'fel' }).code, 'unauthorized');
assert.strictEqual(call({ action: 'house.check', heading: 'Ikea', text: 'Finns ej' }).code, 'missing');

call({ action: 'house.add', heading: 'Clas Ohlson:', text: 'Batterier' });
call({ action: 'house.check', heading: 'Lekia', text: '-leksaker' });
call({ action: 'house.remove', heading: 'Ikea', text: 'Lådor' }); // sista stycket i dokumentet
call({ action: 'house.add', heading: 'Ikea', text: 'Hyllplan' });
r = call({ action: 'house.add', heading: 'Byggmax', text: 'Skruv' });
assert.ok(r.ok, r.error);
assert.deepStrictEqual(doc.lines(),
  ['Clas Ohlson:', 'Krokar dubbelhäft', 'Barnkniv', 'Batterier', '', 'Lekia', '', 'Ikea', 'Hyllplan', '', 'Byggmax', 'Skruv', '']);

// Överstrykningsläge: dokumentet använder redan överstrykning.
doc = mkDoc(['Ikea', '~Lådor', 'Lampa']);
r = call({ action: 'house.check', heading: 'Ikea', text: 'Lampa' });
assert.strictEqual(r.house.mode, 'strike');
assert.deepStrictEqual(doc.lines(), ['Ikea', '~Lådor', '~Lampa']);
call({ action: 'house.check', heading: 'Ikea', text: 'Lådor', done: false });
assert.deepStrictEqual(doc.lines(), ['Ikea', 'Lådor', '~Lampa']);
r = call({ action: 'house.add', heading: 'Ikea', text: 'Ny' });
assert.deepStrictEqual(doc.lines(), ['Ikea', 'Lådor', '~Lampa', 'Ny']); // kopian ärver inte överstrykningen

console.log('bridge/check.js: OK');
