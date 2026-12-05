import {start} from './stock.mjs';
import {install} from './pipe.mjs';
import {pump} from './pressure.mjs';
import {sweep} from './transfer.mjs';

export function replay(stockId, actions) {
  if (!Array.isArray(actions) || actions.length > 250) throw new RangeError('The shift ledger is out of range.');
  return actions.reduce((state, action) => {
    if (action?.type === 'pump') return pump(state, action.port, action.amount);
    if (action?.type === 'sleeve') return install(state, action.edge);
    if (action?.type === 'sweep') return sweep(state);
    throw new RangeError('Unknown action in the shift ledger.');
  }, start(stockId));
}

export function slip(state) {
  const last = state.events.at(-1);
  return {family: 'DM-01', source: state.stockId, vacuum: [...state.vacuum],
    actions: structuredClone(state.events), pass: state.pass ? structuredClone(state.pass) : null,
    kind: last?.type === 'sweep' ? 'receipt' : 'standing'};
}

function compare(wanted, actual) {
  if (Array.isArray(wanted)) {
    return Array.isArray(actual) && wanted.length === actual.length && wanted.every((item, index) => compare(item, actual[index]));
  }
  if (wanted && typeof wanted === 'object') {
    return Boolean(actual) && Object.keys(wanted).length === Object.keys(actual).length &&
      Object.keys(wanted).every(key => compare(wanted[key], actual[key]));
  }
  return wanted === actual;
}

export function verifySlip(report) {
  if (!report || report.family !== 'DM-01') throw new RangeError('This slip belongs to another tray family.');
  const state = replay(report.source, report.actions);
  if (!compare(slip(state), report)) throw new RangeError('The cup readings, ledger or pieces disagree with the tray replay.');
  return state;
}
