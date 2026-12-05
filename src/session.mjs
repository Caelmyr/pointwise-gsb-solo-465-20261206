import {pads, seed} from './stock.mjs';
import {slip, verifySlip} from './station.mjs';

export function saveShift(state, archive) {
  return JSON.stringify({schema: 'vacuum-tray-shift@1', current: slip(state), archive}, null, 2) + '\n';
}

export function openShift(text) {
  const file = JSON.parse(text);
  if (file?.schema !== 'vacuum-tray-shift@1' || !Array.isArray(file.archive) || file.archive.length > 200) throw new RangeError('Open a Vacuum Tray shift file.');
  const current = verifySlip(file.current);
  file.archive.forEach(verifySlip);
  return {current, archive: file.archive};
}

export function journal(state) {
  let vacuum = [...seed];
  const csv = ['step,action,nozzle,amount,sleeve,pad,before,after,placement'];
  state.events.forEach((event, index) => {
    const after = event.after || vacuum;
    const placement = pad => event.type !== 'sweep' ? 'carrier' : event.original.includes(pad) ? 'original' : 'pickup';
    pads.forEach((pad, cup) => csv.push([index + 1, event.type, event.port || '', event.amount ?? '', event.edge || '', pad,
      vacuum[cup], after[cup], placement(pad)].join(',')));
    vacuum = after;
  });
  return csv.join('\n') + '\n';
}
