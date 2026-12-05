import {pads, pieces, start, trayPixels} from './stock.mjs';
import {install} from './pipe.mjs';
import {pump} from './pressure.mjs';
import {sweep} from './transfer.mjs';
import {slip, verifySlip} from './station.mjs';
import {journal, openShift, saveShift} from './session.mjs';
import {mountTransfer} from './transfer-ui.mjs';

const $ = id => document.getElementById(id);
let current = start('DM-01L');
let archive = [];

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function drawPads(destination, present, vacuum) {
  destination.replaceChildren(...pieces.map(({id, name, rgb}, index) => {
    const active = present.includes(id);
    const cell = element('div', 'cup', '');
    cell.dataset.pad = id;
    cell.dataset.present = String(active);
    const card = element('span', `pad-piece${active ? '' : ' empty'}`, active ? id : '–');
    card.style.setProperty('--piece', `rgb(${rgb.join(' ')})`);
    card.title = active ? name : `Position ${id} empty`;
    cell.append(card);
    if (vacuum) {
      cell.dataset.vacuum = vacuum[index];
      cell.append(element('span', 'reading', String(vacuum[index])));
    }
    cell.append(element('span', '', active ? `Piece ${id}` : `Slot ${id}`));
    return cell;
  }));
}

function summary(event) {
  if (event.type === 'sleeve') return `Locked the ${event.edge} sleeve.`;
  if (event.type === 'sweep') return `Trolley pass · original ${event.original.join('') || 'empty'} · pickup ${event.pickup.join('') || 'empty'}.`;
  return `${event.amount > 0 ? 'Drew' : 'Vented'} 2 at ${event.port} · ${event.before.join(' / ')} → ${event.after.join(' / ')}.`;
}

function render() {
  drawPads($('cups'), current.pass?.original ?? pads, current.vacuum);
  drawPads($('pickup'), current.pass?.pickup ?? [], null);
  $('mounted').textContent = current.stockId;
  $('stock').value = current.stockId;
  $('partition').textContent = current.pass ? 'Trolley at receiver · original and pickup trays separated' : 'Trolley at bench · all four pieces on the original carrier';
  $('history').replaceChildren(...current.events.map(event => element('li', '', summary(event))));
  if (!current.events.length) $('history').append(element('li', '', 'Original carrier fitted.'));
  const choice = $('view').value;
  $('view').replaceChildren(new Option('Current tray', 'current'), ...archive.map((entry, index) =>
    new Option(`${index + 1} · ${entry.source} · ${entry.kind}`, String(index))));
  if ([...$('view').options].some(option => option.value === choice)) $('view').value = choice;
  for (const id of ['draw', 'vent', 'pass']) $(id).disabled = Boolean(current.pass);
  $('sleeve').disabled = Boolean(current.pass || current.sleeve);
}

function note(id, text, bad = false) {
  $(id).textContent = text;
  $(id).dataset.bad = String(bad);
}

function operation(action, label) {
  try {
    current = action();
    note('status', label);
    render();
  } catch (error) { note('status', error.message, true); }
}

function save(name, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = element('a', '', '');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

const file = (name, text, type) => save(name, new Blob([text], {type}));
const printable = () => $('view').value === 'current' ? current : verifySlip(archive[Number($('view').value)]);
const filename = (work, end) => `${work.stockId.toLowerCase()}-${work.events.length}-${end}`;
function png(which) {
  const work = printable();
  const selected = which === 'pickup' ? work.pass?.pickup ?? [] : work.pass?.original ?? pads;
  const canvas = element('canvas', '', '');
  canvas.width = 2; canvas.height = 2;
  const context = canvas.getContext('2d');
  context.putImageData(new ImageData(new Uint8ClampedArray(trayPixels(selected)), 2, 2), 0, 0);
  canvas.toBlob(blob => save(filename(work, `${which}.png`), blob), 'image/png');
}

function upload(id, accept) {
  $(id).addEventListener('change', async event => {
    const entry = event.target.files[0];
    event.target.value = '';
    if (!entry) return;
    try { accept(await entry.text()); }
    catch (error) { note('audit', error.message, true); }
  });
}

$('fit').addEventListener('click', () => operation(() => { const tray = start($('stock').value); $('view').value = 'current'; return tray; }, 'New original fitted.'));
$('draw').addEventListener('click', () => operation(() => pump(current, $('port').value, 2), 'Two-unit draw applied at the selected nozzle.'));
$('vent').addEventListener('click', () => operation(() => pump(current, $('port').value, -2), 'Two-unit vent applied at the selected nozzle.'));
$('sleeve').addEventListener('click', () => operation(() => install(current, $('seat').value), 'Sleeve locked with the readings held.'));
$('pass').addEventListener('click', () => operation(() => sweep(current), 'Trolley crossed. Both physical trays can now be inspected.'));
$('sign').addEventListener('click', () => { archive.push(slip(current)); render(); note('audit', `Slip ${archive.length} archived.`); });
$('paper').addEventListener('click', () => { const work = printable(); file(filename(work, 'slip.json'), JSON.stringify(slip(work), null, 2) + '\n', 'application/json'); });
$('csv').addEventListener('click', () => { const work = printable(); file(filename(work, 'ledger.csv'), journal(work), 'text/csv'); });
$('original-png').addEventListener('click', () => png('original'));
$('pickup-png').addEventListener('click', () => png('pickup'));
$('save').addEventListener('click', () => file('vacuum-tray-shift.json', saveShift(current, archive), 'application/json'));
upload('open', text => { const result = openShift(text); current = result.current; archive = result.archive; $('view').value = 'current'; render(); note('audit', 'Original Vacuum Tray shift reopened.'); });
upload('verify', text => { const result = verifySlip(JSON.parse(text)); note('audit', result.pass ? 'Verified original cup readings and both physical trays.' : 'Verified standing slip. Trolley still awaits a pass.'); });
mountTransfer(() => current, (text, bad = false) => note('status', text, bad));
render();
