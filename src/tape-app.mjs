import * as archive from './archive.mjs';
import * as master from './master.mjs';
import * as tape from './tape.mjs';
import {encodeHeader, decodeHeader} from './header.mjs';
import * as pager from './pager.mjs';

const by = id => document.getElementById(id);
const write = (id, value) => { by(id).textContent = value; };
const notice = (message, error = false) => {
  write('notice', message);
  by('notice').classList.toggle('error', error);
};
const storageKey = 'tile-press-tape-v1';
const LINES = [
  {name: '192 位整卷 / 12 位半行', capTotal: 192, capPeak: 12},
  {name: '192 位整卷 / 10 位半行', capTotal: 192, capPeak: 10},
  {name: '192 位整卷 / 8 位半行（发带硬线）', capTotal: 192, capPeak: 8},
  {name: '191 位整卷 / 8 位半行（收紧复核）', capTotal: 191, capPeak: 8},
];

let state = restore() ?? boot();
function boot() {
  let desk = archive.boot('maple', 'gsb-490-maple-web');
  desk = archive.apply(desk, ['capture']);
  return {
    desk,
    stage: 'captured', // captured | left | sealed | writing | sealed-tape
    seal: null,
    tables: null,
    table: null,
    writer: null,
    header: null,
    heads: {},
  };
}
function restore() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const desk = archive.unpack(JSON.stringify(saved.desk));
    const state = {...boot(), desk, stage: saved.stage};
    if (saved.seal) {
      state.seal = desk.plate.seal;
      state.tables = tape.evaluate(state.seal);
      state.table = tape.adopt(state.tables, 192, 8);
      if (saved.writer) {
        const writer = tape.restoreWriter(JSON.stringify(saved.writer), state.table);
        writer.attachSeal(state.seal);
        state.writer = writer;
      }
      if (saved.header) state.header = saved.header;
    }
    return state;
  } catch (error) {
    notice(`存档无法重开：${error.message}`, true);
    return null;
  }
}
function persist() {
  localStorage.setItem(storageKey, JSON.stringify({
    desk: JSON.parse(archive.pack(state.desk)),
    stage: state.stage,
    seal: state.seal ? state.seal.id : null,
    writer: state.writer ? JSON.parse(tape.saveWriter(state.writer)) : null,
    header: state.header,
  }));
}
const rows = pixels => Array.from({length: 8}, (_, y) => pixels.slice(y * 8, y * 8 + 8));

function renderSeal() {
  const {seal} = state;
  write('seal-id', seal.id);
  write('seal-source', seal.source);
  by('seal-grid').replaceChildren(...rows(seal.pixels).map(row => {
    const tr = document.createElement('tr');
    tr.append(...row.map(value => {
      const td = document.createElement('td');
      td.textContent = value;
      td.style.background = `rgb(${value},${value},${value})`;
      td.style.color = value > 127 ? '#111' : '#eee';
      return td;
    }));
    return tr;
  }));
  const map = tape.grayLeafMap(seal);
  by('gray-leaf').replaceChildren(...[...map.entries()].map(([gray, leaves]) => {
    const li = document.createElement('li');
    li.textContent = `灰 ${gray} → 叶 ${[...leaves].join('、')}`;
    return li;
  }));
}

function renderRegimes() {
  const {tables} = state;
  by('regimes').replaceChildren(...LINES.map(line => {
    const survivors = tape.compliant(tables, line.capTotal, line.capPeak);
    let adopted = null, error = null;
    try { adopted = tape.adopt(tables, line.capTotal, line.capPeak); }
    catch (e) { error = e; }
    const li = document.createElement('li');
    li.textContent = `${line.name}：幸存 ${survivors.length} 张`
      + (adopted ? `，采用总位 ${adopted.totalBits} / 峰值 ${adopted.rightPeak}`
        : `，${error.code === 'NO_TABLE' ? '无合规码表，按硬线拒件' : '无唯一非支配表，不臆选'}`);
    return li;
  }));
  const t = state.table;
  by('codewords').replaceChildren(...t.grays.map(g => {
    const li = document.createElement('li');
    li.textContent = `灰 ${g}（${t.lens.get(g)} 位）→ ${t.codes.get(g)}`;
    return li;
  }));
  write('tape-cost', `有效数据位 ${t.totalBits}（限 192）· 右四格短行程峰值 ${t.rightPeak}（限 8）`);
  const front = tape.paretoFront(tables);
  by('alternatives').replaceChildren(...front.map(f => {
    const li = document.createElement('li');
    const mark = f.signature === t.signature ? '【采用】' : '【折中留档】';
    li.textContent = `${mark} 总位 ${f.totalBits} / 峰值 ${f.rightPeak}`
      + (f.signature === t.signature ? '' : '，被 8 位半行线拒收');
    return li;
  }));
}

function renderWriter() {
  const {writer, table} = state;
  if (!writer) return;
  write('writer-status', writer.stamped
    ? `已盖带章 ${writer.tapeId}，共 ${writer.bits.length} 有效位`
    : `已实写 ${writer.cursor}/64 格，带尾 ${writer.bits.length} 位（未写完不得盖章）`);
  write('bit-stream', writer.bits || '（尚未写位）');
  try {
    const runs = tape.measureRightRuns(writer);
    by('runs').replaceChildren(...runs.map(r => {
      const li = document.createElement('li');
      li.textContent = `第 ${r.row + 1} 行：第五码字到行末实测推进 ${r.bits} 位（位址 ${r.startBit}–${r.endBit}）`;
      return li;
    }));
  } catch { write('runs', ''); by('runs').replaceChildren(); }
  by('spans').replaceChildren(...writer.spans.slice(-8).map(s => {
    const li = document.createElement('li');
    li.textContent = `(${s.x},${s.y}) 叶${s.leaf} 灰${s.gray} = ${s.bits} @位 ${s.start}–${s.end}`;
    return li;
  }));
  write('header-line', state.header
    ? `固定码表头另存 ${state.header.headerBits} 位（不含在 192 位内）：${state.header.bits}`
    : '固定码表头尚未另存');
}

function renderHeads() {
  for (const [key, box] of [['h56', 'head-56'], ['h55', 'head-55']]) {
    const head = state.heads[key];
    if (!head) { write(box, '未实读'); continue; }
    const stop = head.stopped
      ? `；停在 (${head.stopped.cell.x},${head.stopped.cell.y}) 叶${head.stopped.cell.leaf} 灰${head.stopped.cell.gray}，真实位址 ${head.stopped.bitAddress}，页内余 ${head.stopped.spareBits} 位`
      : '';
    write(box, `${head.verdict.toUpperCase()} · ${head.cells.length}/64 格 · ${head.pages.length} 页${stop}`);
  }
}

function render() {
  write('stage', state.stage);
  if (state.seal) { renderSeal(); renderRegimes(); renderWriter(); renderHeads(); }
  by('btn-left').disabled = state.stage !== 'captured';
  by('btn-seal').disabled = state.stage !== 'left';
  by('btn-write-one').disabled = !['writing'].includes(state.stage);
  by('btn-write-row').disabled = !['writing'].includes(state.stage);
  by('btn-stamp').disabled = !(state.writer && state.cursor === 64 && !state.writer.stamped);
  by('btn-read').disabled = !(state.writer?.stamped);
}

function run(event, message) {
  try { event(); persist(); render(); notice(message); }
  catch (error) { notice(error.message, true); }
}

by('btn-left').addEventListener('click', () => run(() => {
  state.desk = archive.apply(state.desk, ['split', '0']);
  state.stage = 'left';
}, '左上叶已实分成四叶；请存档后在手机重开。'));
by('btn-seal').addEventListener('click', () => run(() => {
  state.desk = archive.apply(archive.apply(state.desk, ['split', '1']), ['seal']);
  state.seal = state.desk.plate.seal;
  tape.assertIntactSeal(state.seal);
  state.tables = tape.evaluate(state.seal);
  state.table = tape.adopt(state.tables, 192, 8);
  state.writer = tape.bindTable(tape.openWriter(state.seal, state.table), state.table);
  state.header = encodeHeader(state.table, state.seal.id, null);
  decodeHeader(state.header);
  state.stage = 'writing';
}, '右上叶已实分并盖原章；唯一合规码表已锁定，码表头另存。'));
by('btn-write-one').addEventListener('click', () => run(() => {
  tape.writeCell(state.writer);
}, '实写一个码字（连续写带，无填位）。'));
by('btn-write-row').addEventListener('click', () => run(() => {
  const target = Math.min(64, Math.ceil((state.writer.cursor + 1) / 8) * 8);
  while (state.writer.cursor < target) tape.writeCell(state.writer);
}, '续写到当前行末。'));
by('btn-stamp').addEventListener('click', () => run(() => {
  tape.stamp(state.writer);
  state.stage = 'sealed-tape';
}, '整卷实写完毕，已盖带章。'));
by('btn-read').addEventListener('click', () => run(() => {
  const meta = state.writer.spans.map(s => ({index: s.index, x: s.x, y: s.y, leaf: s.leaf, gray: s.gray}));
  for (const key of ['h56', 'h55']) {
    state.heads[key] = pager.readAll(key, state.writer.bits, state.table.codes, meta, state.seal.id, state.writer.tapeId);
  }
  const h56 = state.heads.h56;
  if (h56.verdict === 'accept') {
    const check = pager.verifyAgainstSeal(h56, tape.ledger(state.seal));
    if (!check.ok) throw new RangeError('读满但逐格核回封件失败。');
  }
  renderHeads();
}, '两只独立页头已分别实读同一卷，票据可导出。'));
by('btn-save').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({
    desk: JSON.parse(archive.pack(state.desk)),
    stage: state.stage,
    writer: state.writer ? JSON.parse(tape.saveWriter(state.writer)) : null,
    header: state.header,
  }, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'tape-desk.json'; link.click();
  URL.revokeObjectURL(url);
  notice('柜台已存档，可在手机从同一封件、同一码表、同一带尾续写。');
});
by('btn-tickets').addEventListener('click', () => {
  for (const key of ['h56', 'h55']) {
    const head = state.heads[key];
    if (!head) continue;
    const blob = new Blob([JSON.stringify(pager.ticket(head), null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `${key}-ticket.json`; link.click();
    URL.revokeObjectURL(url);
  }
  const pending = pager.pendingTicket('h55', state.seal?.id ?? 'seal-pending', state.writer?.tapeId ?? 'tape-pending');
  const blob = new Blob([JSON.stringify(pending, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'pending-ticket.json'; link.click();
  URL.revokeObjectURL(url);
});
render();
