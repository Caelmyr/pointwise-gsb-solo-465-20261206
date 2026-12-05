import {compatible, hooks, rack, rackIds, tags} from './stock.mjs';
import {evidenceCell} from './evidence.mjs';

// Which original racks can still explain every measured reading.
// The count photo alone leaves every candidate; no rack name or filename is used.
export function candidateRacks(evidence) {
  return rackIds.filter(id => tags.every(tag => hooks.every(hook => {
    const measured = evidenceCell(evidence, tag, hook);
    return measured === null || measured === compatible(id, tag, hook);
  })));
}

// A real full placement: each distinct tag on one hook, every hook used, each fit real.
export function fullAssignment(id) {
  const assignment = {};
  const used = new Set();
  const visit = index => {
    if (index === tags.length) return true;
    const tag = tags[index];
    for (const hook of rack(id).holes[tag]) {
      if (used.has(hook)) continue;
      used.add(hook); assignment[tag] = hook;
      if (visit(index + 1)) return true;
      used.delete(hook); delete assignment[tag];
    }
    return false;
  };
  return visit(0) ? {...assignment} : null;
}

// Hall obstruction certificate: a named tag set whose shared compatible hooks are fewer than the tags.
export function hallObstruction(id) {
  const n = tags.length;
  for (let mask = 1; mask < (1 << n); mask += 1) {
    const set = tags.filter((_, i) => mask & (1 << i));
    const neighborHooks = new Set();
    for (const tag of set) for (const hook of rack(id).holes[tag]) neighborHooks.add(hook);
    if (neighborHooks.size < set.length) {
      return {tags: set, sharedHooks: [...neighborHooks].sort((a, b) => a - b),
        reason: `${set.length} tags ${set.join(', ')} can only use ${neighborHooks.size} hook(s) ${[...neighborHooks].sort((a, b) => a - b).join(', ')}`};
    }
  }
  return null;
}

// Verdict from evidence alone. Partial evidence keeps every rack that still explains the readings.
export function diagnose(evidence) {
  const candidates = candidateRacks(evidence);
  const report = candidates.map(id => {
    const assignment = fullAssignment(id);
    return {
      rack: id,
      completable: assignment !== null,
      assignment,
      obstruction: assignment === null ? hallObstruction(id) : null,
    };
  });
  const unique = candidates.length === 1 ? candidates[0] : null;
  return {
    candidates,
    identified: unique,
    // A finished read of every cell decides the rack; otherwise both explanations can remain open.
    fullyRead: tags.every(tag => hooks.every(hook => evidenceCell(evidence, tag, hook) !== null)),
    reports: report,
    blocked: report.filter(r => r.obstruction).map(r => ({rack: r.rack, obstruction: r.obstruction})),
  };
}
