import {hooks, tags} from './stock.mjs';

// An evidence tray stores independently measured real notch values.
// cell value: undefined = untested (pending), true = measured fit, false = measured block.
// A rejected contradicting write is kept separately in `conflicts`; measured cells are never overwritten.
export const evidenceVersion = 'seal-hangers-evidence-v1';
const keyOf = (tag, hook) => `${tag}${hook}`;

export function emptyEvidence() {
  return {version: evidenceVersion, cells: {}, conflicts: []};
}

export function evidenceCell(evidence, tag, hook) {
  if (!tags.includes(tag)) throw new RangeError('Choose an original tag.');
  if (!hooks.includes(hook)) throw new RangeError('Choose hook 1 to 7.');
  const v = evidence.cells[keyOf(tag, hook)];
  return v === undefined ? null : v;
}

function asBool(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

// Record one independent real reading. Returns {evidence, conflict}.
// Pending vs measured stay distinct; a measured value that disagrees is preserved and the clash is logged.
export function recordReading(evidence, tag, hook, fits) {
  if (!tags.includes(tag)) throw new RangeError('Choose an original tag.');
  if (!hooks.includes(hook)) throw new RangeError('Choose hook 1 to 7.');
  const value = asBool(fits);
  if (value === null) throw new RangeError('Record a real fit (true) or block (false).');
  const k = keyOf(tag, hook);
  const prior = evidence.cells[k];
  if (prior !== undefined) {
    if (prior !== value) {
      const conflicts = [...evidence.conflicts, {tag, hook, measured: prior, attempted: value}];
      return {evidence: {...evidence, conflicts}, conflict: {tag, hook, measured: prior, attempted: value}};
    }
    return {evidence, conflict: null};
  }
  return {evidence: {...evidence, cells: {...evidence.cells, [k]: value}}, conflict: null};
}

// Seed an evidence tray from a live board's probe readings without borrowing the rack name.
export function evidenceFromReadings(readings) {
  let evidence = emptyEvidence();
  for (const [k, value] of Object.entries(readings)) {
    const tag = k[0];
    const hook = Number(k.slice(1));
    ({evidence} = recordReading(evidence, tag, hook, value));
  }
  return evidence;
}

export function evidenceCsv(evidence) {
  const rows = [];
  for (const tag of tags) {
    for (const hook of hooks) {
      const v = evidenceCell(evidence, tag, hook);
      rows.push([tag, hook, v === null ? '' : Number(v)].join(','));
    }
  }
  return 'tag,hook,fit\n' + rows.map(r => r + '\n').join('');
}

// Accept an independently produced probe CSV. Blank cells stay pending; measured zeroes stay measured.
export function parseEvidenceCsv(text) {
  const lines = String(text).split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.shift() !== 'tag,hook,fit') throw new RangeError('Use a probe CSV with a tag,hook,fit header.');
  let evidence = emptyEvidence();
  const conflicts = [];
  for (const line of lines) {
    const [tag, rawHook, rawFit] = line.split(',');
    const hook = Number(rawHook);
    if (!tags.includes(tag) || !hooks.includes(hook)) throw new RangeError(`Unknown cell ${line}.`);
    if (rawFit === undefined || rawFit === '') continue; // pending, never written
    const result = recordReading(evidence, tag, hook, asBool(rawFit));
    evidence = result.evidence;
    if (result.conflict) conflicts.push(result.conflict);
  }
  return {evidence, conflicts};
}

export function packEvidence(evidence) {
  return JSON.stringify({version: evidenceVersion, cells: evidence.cells, conflicts: evidence.conflicts}, null, 2) + '\n';
}

export function unpackEvidence(text) {
  const saved = JSON.parse(text);
  if (saved?.version !== evidenceVersion || saved.cells === null || typeof saved.cells !== 'object') {
    throw new RangeError('Use a Seal Hangers evidence file.');
  }
  const evidence = emptyEvidence();
  for (const [k, value] of Object.entries(saved.cells)) {
    const tag = k[0];
    const hook = Number(k.slice(1));
    if (!tags.includes(tag) || !hooks.includes(hook) || typeof value !== 'boolean') {
      throw new RangeError(`Unknown evidence cell ${k}.`);
    }
    evidence.cells[k] = value;
  }
  evidence.conflicts = Array.isArray(saved.conflicts) ? saved.conflicts.map(c => ({...c})) : [];
  if (evidence.conflicts.some(c => !tags.includes(c.tag) || !hooks.includes(c.hook))) {
    throw new RangeError('An evidence conflict names an unknown cell.');
  }
  return evidence;
}
