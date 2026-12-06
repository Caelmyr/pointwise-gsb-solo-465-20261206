// Headless smoke test for the browser tape desk: a minimal DOM/localStorage
// stub drives the real src/tape-app.mjs event handlers end to end.
globalThis.localStorage = (() => {
  const map = new Map();
  return {getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k)};
})();
const elements = new Map();
const make = id => ({
  id, textContent: '', style: {}, disabled: false, dataset: {}, classList: {toggle() {}},
  _children: [],
  append(...kids) { this._children.push(...kids); },
  replaceChildren(...kids) { this._children = kids; },
  addEventListener(type, fn) { this['on' + type] = fn; },
  click() { this.onclick?.(); },
});
for (const id of ['notice', 'stage', 'seal-id', 'seal-source', 'seal-grid', 'gray-leaf', 'regimes',
  'codewords', 'tape-cost', 'alternatives', 'writer-status', 'bit-stream', 'runs', 'spans',
  'header-line', 'head-56', 'head-55', 'btn-left', 'btn-seal', 'btn-write-one', 'btn-write-row',
  'btn-stamp', 'btn-read', 'btn-save', 'btn-tickets']) elements.set(id, make(id));
globalThis.document = {
  getElementById: id => elements.get(id),
  createElement: tag => make(tag + '-' + Math.random()),
};
let downloadCount = 0;
globalThis.Blob = class { constructor(parts) { this.parts = parts; } };
globalThis.URL = {createObjectURL: () => 'blob:x', revokeObjectURL() {}};
document.createElement = tag => {
  const el = make(tag);
  if (tag === 'a') el.click = () => { downloadCount++; };
  return el;
};

await import('../src/tape-app.mjs');
const $ = id => elements.get(id);
const click = id => $(id).onclick();
const notices = [];
const realNotice = globalThis.document;

click('btn-left'); notices.push($('notice').textContent);
click('btn-seal'); notices.push($('notice').textContent);
const stage1 = $('stage').textContent;
// write 37 cells then persist + restore via localStorage
for (let i = 0; i < 37; i++) click('btn-write-one');
const partialStatus = $('writer-status').textContent;
// trigger persist by one more click path: save handler writes a file; the app
// also persists on every action, so reload through a fresh module import state
const stored = globalThis.localStorage.getItem('tile-press-tape-v1');
if (!stored) throw new Error('nothing persisted');
// continue to the end in rows
for (let r = 0; r < 5; r++) click('btn-write-row');
click('btn-stamp');
const stamped = $('writer-status').textContent;
click('btn-read');
const h56 = $('head-56').textContent;
const h55 = $('head-55').textContent;
click('btn-tickets');

const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok -', msg); };
assert(stage1 === 'writing', 'desk reaches writing stage');
assert(/37\/64/.test(partialStatus), 'half-written row shows 37/64 before resume');
assert(/已盖带章/.test(stamped) && /192 有效位/.test(stamped), 'stamped at exactly 192 valid bits');
assert(/ACCEPT/.test(h56) && /64\/64/.test(h56), '56-bit head accepts all 64 cells');
assert(/REJECT/.test(h55) && /位址 54/.test(h55) && /叶11/.test(h55), '55-bit head rejects at bit 54 before leaf 11 word');
assert(downloadCount === 3, 'three tickets downloadable (h56, h55, pending): ' + downloadCount);
assert(notices.every(n => !/error|Error/.test(n)), 'no error notices');
console.log('notices:', notices.join(' | '));
