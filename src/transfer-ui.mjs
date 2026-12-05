import {frac, fracFromJSON, Frac, decimal} from './rational.mjs';
import {guards} from './mat.mjs';
import {
  openConsignment, previewConsignment, lockGrade, pushConsignment,
  saveConsignment, openConsignmentFile, verifyOrigin,
} from './consignment.mjs';
import {inspect, siteTrials, closeClaws, describeRange} from './claw.mjs';
import {bundleReceipt, saveReceipt, reopenReceipt, consignmentJournal} from './consignment-session.mjs';

const $ = id => document.getElementById(id);

function parseRuler(text) {
  const trimmed = String(text).trim();
  if (!trimmed) throw new RangeError('A current ruler measurement is required.');
  const fraction = trimmed.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (fraction) return frac(BigInt(fraction[1]), BigInt(fraction[2]));
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Frac.of(Number(trimmed));
  throw new RangeError(`"${trimmed}" is not a ruler fraction or decimal.`);
}

function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function mountTransfer(getBench, note) {
  let consignment = null;
  let lastTrials = null;

  const stateLabel = () => {
    if (!consignment) return 'not opened';
    if (consignment.completed) return `completed · grade ${consignment.grade}`;
    if (consignment.grade) return `grade ${consignment.grade} locked · p=${decimal(fracFromJSON(consignment.stroke), 4)}`;
    return 'opened · no grain locked';
  };

  function renderBoard() {
    $('consignment-state').textContent = stateLabel();
    const board = $('piece-board');
    if (!consignment) {
      board.replaceChildren();
      return;
    }
    board.replaceChildren(...['B', 'C'].map(id => {
      const record = consignment.pieces[id];
      const cell = document.createElement('div');
      cell.className = 'cup';
      cell.dataset.pad = id;
      cell.dataset.present = 'true';
      const card = document.createElement('span');
      card.className = `pad-piece${record.status === 'dropped' ? ' dropped' : ''}`;
      card.textContent = record.status === 'dropped' ? `${id}▸box` : id;
      const slide = record.status === 'dropped'
        ? `lip ${record.crossing.lip.n}/${record.crossing.lip.d} at p=${record.crossing.stroke}`
        : `ruler ${decimal(fracFromJSON(record.slide), 4)} / lip ${decimal(guards[id], 4)}`;
      const detail = document.createElement('span');
      detail.className = 'reading';
      detail.textContent = `${record.status} · ${slide}`;
      cell.append(card, detail);
      return cell;
    }));
  }

  function requirePass() {
    const bench = getBench();
    if (!bench.pass) throw new RangeError('Push the trolley through first; only tray pieces can be consigned.');
    return bench;
  }

  $('preview-grade').addEventListener('click', () => {
    try {
      const bench = requirePass();
      const base = consignment ?? openConsignment(bench);
      const grade = $('grade').value;
      const preview = previewConsignment(base, grade);
      $('grade-preview').innerHTML = preview.projected.map(row =>
        `<b>${row.piece}</b> · start p=${decimal(fracFromJSON(row.startStroke), 4)} · ` +
        `slide ${decimal(fracFromJSON(row.finalSlide), 4)} / lip ${decimal(fracFromJSON(row.guard), 4)} · ` +
        `${row.status}${row.crossing ? ` (cross p=${row.crossing})` : ` (lip left ${decimal(fracFromJSON(row.remaining), 4)})`}`
      ).join('<br>');
      note(`Previewed grade ${grade}: no square moved, no grain locked.`);
    } catch (error) { note(error.message, true); }
  });

  $('open-consignment').addEventListener('click', () => {
    try {
      consignment = openConsignment(requirePass());
      renderBoard();
      note('Consignment opened on the real B/C pickup pieces. A and D remain on the original carrier.');
    } catch (error) { note(error.message, true); }
  });

  $('lock-grade').addEventListener('click', () => {
    try {
      if (!consignment) consignment = openConsignment(requirePass());
      consignment = lockGrade(consignment, $('grade').value);
      renderBoard();
      note(`Grain ${consignment.grade} locked. This consignment can lock only one direction.`);
    } catch (error) { note(error.message, true); }
  });

  $('push').addEventListener('click', () => {
    try {
      if (!consignment?.grade) throw new RangeError('Open the consignment and lock one grain before a real push.');
      consignment = pushConsignment(consignment, parseRuler($('push-to').value));
      renderBoard();
      const checkpoint = consignment.events.at(-1)?.type === 'checkpoint';
      note(checkpoint
        ? 'Stroke reached 3/4: shift saved evidence is in the consignment file; reopen and resume from these ruler distances.'
        : 'Stroke reached the receiving stop.');
    } catch (error) { note(error.message, true); }
  });

  $('resume').addEventListener('click', () => {
    try {
      if (!consignment) throw new RangeError('No saved consignment is loaded.');
      const at = fracFromJSON(consignment.stroke);
      if (at.compare(frac(3n, 4n)) !== 0) throw new RangeError('Resume applies to a shift saved exactly at 3/4.');
      consignment = pushConsignment(openConsignmentFile(saveConsignment(consignment)), frac(1n));
      renderBoard();
      note('Reopened the 3/4 shift and resumed from the accumulated ruler distances to p = 1.');
    } catch (error) { note(error.message, true); }
  });

  $('consignment-save').addEventListener('click', () => {
    try {
      if (!consignment) throw new RangeError('Open a consignment before saving its shift.');
      download('vacuum-consignment-shift.json', saveConsignment(consignment));
      note('Consignment shift saved; the file reopens independently and replays every ruler distance.');
    } catch (error) { note(error.message, true); }
  });

  $('consignment-csv').addEventListener('click', () => {
    try {
      if (!consignment) throw new RangeError('Open a consignment before exporting its CSV.');
      download('consignment-ledger.csv', consignmentJournal(consignment), 'text/csv');
      note('Consignment CSV exported with one line per guided square per real action.');
    } catch (error) { note(error.message, true); }
  });

  $('consignment-open').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      consignment = openConsignmentFile(await file.text());
      renderBoard();
      note('Consignment shift reopened and verified against its own ledger replay.');
    } catch (error) { note(error.message, true); }
  });

  $('inspect').addEventListener('click', () => {
    try {
      const bench = requirePass();
      if (!consignment?.completed) throw new RangeError('The consignment must reach the receiving stop first.');
      verifyOrigin(consignment, bench);
      const extension = parseRuler($('extension-c').value);
      const check = inspect(consignment, extension);
      if (!check.ok) {
        $('claw-report').innerHTML = `<b>${check.reason}</b> · ${check.detail}`;
        note(`Receiving block recorded: ${check.reason}`, true);
        return;
      }
      $('claw-report').innerHTML =
        `Provenance confirmed. Common rod range <b>${describeRange(check.range)}</b><br>` +
        check.range.windows.map(window =>
          `${window.piece} target ${decimal(fracFromJSON(window.target), 4)}`).join(' · ') +
        `<br>Suggested shared rod position: ${decimal(fracFromJSON(check.range.suggested), 4)}`;
      $('rod-position').value = decimal(fracFromJSON(check.range.suggested), 6);
      note('Claw check passed; move the shared rod inside the common range to close.');
    } catch (error) { note(error.message, true); }
  });

  $('site-trials').addEventListener('click', () => {
    try {
      if (!consignment?.completed) throw new RangeError('Finish the consignment stroke before site trials.');
      lastTrials = siteTrials(consignment);
      if (!lastTrials.ok) {
        $('claw-report').innerHTML = `<b>${lastTrials.reason}</b> · ${lastTrials.detail}`;
        return;
      }
      $('claw-report').innerHTML = lastTrials.sites.map(site =>
        `C extra reach ${decimal(fracFromJSON(site.extensionC), 4)}: ` +
        (site.feasible ? `common rod range ${describeRange(site)}` : '<b>no common rod position</b>')).join('<br>');
      note('Both receiving sites were tested with the same real retained pieces.');
    } catch (error) { note(error.message, true); }
  });

  $('close-claws').addEventListener('click', () => {
    try {
      const bench = requirePass();
      if (!consignment?.completed) throw new RangeError('The consignment must reach the receiving stop first.');
      verifyOrigin(consignment, bench);
      const extension = parseRuler($('extension-c').value);
      const rod = parseRuler($('rod-position').value);
      const closure = closeClaws(consignment, extension, rod);
      if (!closure.closed) {
        $('receiver-audit').dataset.bad = 'true';
        $('receiver-audit').textContent = `${closure.reason}: ${closure.detail}`;
        note(`Closure refused and recorded: ${closure.reason}`, true);
        return;
      }
      $('receiver-audit').dataset.bad = 'false';
      $('receiver-audit').textContent =
        `Qualified pair ${closure.delivered.join(' + ')} delivered at rod ${decimal(fracFromJSON(closure.rodPosition), 4)}.`;
      lastTrials ??= siteTrials(consignment);
      window.__lastReceipt = bundleReceipt(consignment, closure, lastTrials);
      note('Claws closed within 1/8 on both pieces; the paired handover is qualified.');
    } catch (error) { note(error.message, true); }
  });

  $('receipt-save').addEventListener('click', () => {
    try {
      if (!window.__lastReceipt) throw new RangeError('Close the claws successfully before saving a receipt.');
      download('vacuum-receiving-receipt.json', saveReceipt(window.__lastReceipt));
      note('Standalone receiving receipt saved; it reopens and replays against its named original.');
    } catch (error) { note(error.message, true); }
  });

  $('receipt-open').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const reopened = reopenReceipt(await file.text(), requirePass());
      $('receiver-audit').dataset.bad = 'false';
      $('receiver-audit').textContent =
        `Receipt replayed: ${reopened.closure.delivered.join(' + ')} at rod ${decimal(fracFromJSON(reopened.closure.rodPosition), 4)}.`;
      note('Receipt provenance, ruler replay and claw closure all verified.');
    } catch (error) { note(error.message, true); }
  });

  renderBoard();
}
