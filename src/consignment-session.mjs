import {Frac, frac, fracFromJSON, decimal} from './rational.mjs';
import {guards, pieces} from './mat.mjs';
import {openConsignment, replayConsignment, saveConsignment, openConsignmentFile, verifyOrigin} from './consignment.mjs';
import {closeClaws, inspect} from './claw.mjs';

export {saveConsignment, openConsignmentFile};

// One CSV row per guided square per real push (plus checkpoint markers),
// so every ruler distance has a line of evidence.
export function consignmentJournal(consignment) {
  const rows = ['step,event,grade,piece,stroke,slide,status,guard,note'];
  let step = 0;
  for (const event of consignment.events) {
    if (event.type === 'open') {
      pieces.forEach(piece => rows.push([++step, 'open', '', piece, 0, 0, 'guided',
        decimal(guards[piece], 4), 'zero position in own guide slot'].join(',')));
    } else if (event.type === 'lock') {
      pieces.forEach(piece => rows.push([++step, 'lock', event.grade, piece, '', '', '', '',
        'one grain direction locked for the whole consignment'].join(',')));
    } else if (event.type === 'push') {
      const stroke = decimal(fracFromJSON(event.to), 4);
      pieces.forEach(piece => {
        const record = consignment.pieces[piece];
        rows.push([++step, 'push', consignment.grade, piece, stroke,
          decimal(fracFromJSON(event.slides[piece]), 6), event.statuses[piece],
          decimal(guards[piece], 4), record.status === 'dropped' ? 'in supplementary pickup box' : 'on transfer carrier'].join(','));
      });
    } else if (event.type === 'checkpoint') {
      pieces.forEach(piece => rows.push([++step, 'checkpoint', consignment.grade, piece,
        decimal(fracFromJSON(event.stroke), 4), decimal(fracFromJSON(event.analytic[piece]), 6),
        '', '', 'shift saved; segmented tally ' + decimal(fracFromJSON(event.segmented[piece]), 6)].join(',')));
    } else if (event.type === 'complete') {
      pieces.forEach(piece => {
        const record = consignment.pieces[piece];
        rows.push([++step, 'complete', consignment.grade, piece, 1,
          record.status === 'dropped' ? '' : decimal(fracFromJSON(record.slide), 6),
          record.status, decimal(guards[piece], 4),
          record.crossing ? `crossed lip at p=${record.crossing.stroke}` : 'retained on carrier'].join(','));
      });
    }
  }
  return rows.join('\n') + '\n';
}

// A receiving receipt is a standalone file that can be reopened independently
// and replayed against its named original bench.
export function saveReceipt(receipt) {
  return JSON.stringify({schema: 'vacuum-tray-receipt@1', ...receipt}, null, 2) + '\n';
}

export function reopenReceipt(text, bench) {
  const file = JSON.parse(text);
  if (file?.schema !== 'vacuum-tray-receipt@1') throw new RangeError('Open a transfer receiving receipt.');
  if (!bench?.pass) throw new RangeError('RECEIPT | the original trolley receipt is required for provenance.');
  const origin = file.origin;
  if (origin.stockId !== bench.stockId ||
      JSON.stringify(origin.vacuum) !== JSON.stringify(bench.vacuum) ||
      JSON.stringify([...origin.pickup].sort()) !== JSON.stringify([...bench.pass.pickup].sort()) ||
      JSON.stringify([...origin.original].sort()) !== JSON.stringify([...bench.pass.original].sort())) {
    throw new RangeError('RECEIPT | provenance chain does not match the original carrier.');
  }
  // Replay the physical consignment behind the receipt.
  if (!Array.isArray(file.ledger) || file.ledger[0]?.type !== 'open') {
    throw new RangeError('RECEIPT | the consignment ledger is missing.');
  }
  const replayed = replayConsignment(file.ledger);
  const ruler = Object.fromEntries(pieces.map(id => [id, replayed.pieces[id].slide]));
  pieces.forEach(id => {
    if (replayed.pieces[id].status === 'dropped') {
      throw new RangeError(`RECEIPT | real piece ${id} is in the supplementary box; no deliverable pair.`);
    }
    if (JSON.stringify(ruler[id]) !== JSON.stringify(file.ruler[id])) {
      throw new RangeError(`RECEIPT | the ${id} ruler distance disagrees with the ledger replay.`);
    }
  });
  if (file.grade !== replayed.grade) throw new RangeError('RECEIPT | locked grain disagrees with the ledger.');
  const extension = fracFromJSON(file.extensionC);
  const check = inspect(replayed, extension);
  if (!check.ok) throw new RangeError(`RECEIPT | replay fails the claw check (${check.reason}).`);
  const rod = fracFromJSON(file.rodPosition);
  const closure = closeClaws(replayed, extension, rod);
  if (!closure.closed) throw new RangeError('RECEIPT | the recorded rod position does not close the claws.');
  return {receipt: file, consignment: replayed, closure};
}

// Bundle everything the receiving station needs in one standalone file.
export function bundleReceipt(consignment, closure, siteResult) {
  if (!closure?.closed) throw new RangeError('Only a closed, qualified pair can be delivered.');
  return {
    schema: 'vacuum-tray-receipt@1',
    stockId: consignment.origin.stockId,
    grade: consignment.grade,
    origin: structuredClone(consignment.origin),
    ledger: structuredClone(consignment.events),
    ruler: closure.receipt.ruler,
    extensionC: closure.receipt.extensionC,
    rodPosition: closure.receipt.rodPosition,
    targets: closure.receipt.targets,
    gaps: closure.receipt.gaps,
    siteTrials: siteResult,
    delivered: closure.delivered,
  };
}

export function verifyLiveConsignment(consignment, bench, extensionC) {
  verifyOrigin(consignment, bench);
  const inspection = inspect(consignment, extensionC);
  return {provenance: true, inspection};
}
