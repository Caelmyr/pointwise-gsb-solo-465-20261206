import {localKey,pack,unpack} from './archive.mjs';
import {completion,hang,mount} from './play.mjs';
import {cell,probe} from './probe.mjs';
import {degreePhoto,movesCsv,nativeHeight,nativeWidth,probeCsv} from './records.mjs';
import {hooks,rack,tags} from './stock.mjs';
import {evidenceCell,evidenceCsv,evidenceFromReadings,emptyEvidence,
  packEvidence,parseEvidenceCsv,recordReading,unpackEvidence} from './evidence.mjs';
import {diagnose} from './diagnose.mjs';
import {advanceTicket,openTicket,packTicket,planRoutes,simulate,unpackTicket} from './plan.mjs';
import {buildPartialRelay,buildRelay,markInstalled,packRelay,unpackRelay} from './relay.mjs';

const $=id=>document.getElementById(id);
const context=$('summary').getContext('2d');
const el=(name,text)=>{
  const node=document.createElement(name);
  if(text!==undefined) node.textContent=text;
  return node;
};
let state=mount();
let evidence=emptyEvidence();
let ticket=null;
let relay=null;
const evidenceKey='seal-hangers/evidence';
const ticketKey='seal-hangers/ticket';
const relayKey='seal-hangers/relay';

function showError(error){$('message').textContent=error.message;}

function doAction(change){
  try{
    state=change();
    try {localStorage.setItem(localKey,pack(state));} catch { /* portable saving remains available */ }
    $('message').textContent='';
    render();
  }catch(error){showError(error);}
}

function rackButtons(){
  for (const hook of hooks){
    const button=el('button');
    button.dataset.hook=hook;
    const tag=el('strong'); tag.className='tag'; const number=el('span',`Hook ${hook}`);
    button.append(number,tag);
    button.addEventListener('click',()=>doAction(()=>hang(state,hook)));
    $('hooks').append(button);
  }
}

function probeButtons(){
  $('probe-grid').append(el('span',''));
  for (const hook of hooks) $('probe-grid').append(el('span',hook));
  for (const tag of tags){
    const label=el('span',tag);label.dataset.tag=tag;$('probe-grid').append(label);
    for (const hook of hooks){
      const button=el('button');button.dataset.probe=`${tag}${hook}`;
      button.addEventListener('click',()=>doAction(()=>probe(state,tag,hook)));
      $('probe-grid').append(button);
    }
  }
}

function render(){
  $('mounted').textContent=rack(state.id).name;
  $('fixture').value=state.id;
  const done=completion(state);
  $('hand').textContent=state.hand??'Empty';
  $('count-moves').textContent=`${state.moves.length} moves`;
  $('seal').textContent=state.broken.includes(1)?'Hook 1 wax broken':'Hook 1 wax intact';
  $('outcome').textContent=done?'All seven tags hung':'Choose a hook for the tag in hand';
  for (const mark of document.querySelectorAll('[data-hook]')){
    const hook=Number(mark.dataset.hook), tag=state.occupants[hook-1];
    mark.querySelector('strong').textContent=tag??'·';
    mark.dataset.tag=tag??'empty';
    mark.setAttribute('aria-label',`Hook ${hook}, ${tag??'empty'}`);
    mark.disabled=done;
  }
  for (const button of document.querySelectorAll('[data-probe]')){
    const [tag,hook]=button.dataset.probe;
    const sampled=cell(state,tag,Number(hook));
    const status=sampled===null?'unread':sampled?'fits':'blocked';
    button.textContent=sampled===null?'·':sampled?'✓':'×';
    button.dataset.status=status;
    button.setAttribute('aria-label',`Test ${tag} at hook ${hook}: ${status}`);
  }
  $('move-rows').replaceChildren(...state.moves.map((step,index)=>{
    const row=el('tr');
    row.append(...[index+1,step.hook,step.inserted,step.displaced??'Empty',step.breaks?'Opened':''].map(value=>el('td',value)));
    return row;
  }));
  context.putImageData(new ImageData(degreePhoto(state),nativeWidth,nativeHeight),0,0);
}

function download(content,type,suffix){
  const blob=content instanceof Blob?content:new Blob([content],{type});
  const url=URL.createObjectURL(blob);
  const a=el('a');a.href=url;a.download=`seal-hangers-${suffix}`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// ---------- independent evidence tray and diagnosis ----------
function evidenceButtons(){
  $('evidence-grid').append(el('span',''));
  for (const hook of hooks) $('evidence-grid').append(el('span',hook));
  for (const tag of tags){
    $('evidence-grid').append(el('span',tag));
    for (const hook of hooks){
      const button=el('button');button.dataset.evidence=`${tag}${hook}`;
      button.addEventListener('click',()=>{
        const current=evidenceCell(evidence,tag,hook);
        // Each click cycles an independent real entry: pending -> measured fit -> measured block -> pending.
        const next=current===null?true:current===true?false:null;
        if(next===null){ const cells={...evidence.cells}; delete cells[`${tag}${hook}`]; evidence={...evidence,cells}; }
        else { const result=recordReading(evidence,tag,hook,next); evidence=result.evidence; }
        persistEvidence();renderEvidence();
      });
      $('evidence-grid').append(button);
    }
  }
}

function persistEvidence(){
  try{localStorage.setItem(evidenceKey,packEvidence(evidence));}catch{ /* portable save remains */ }
}

function renderEvidence(){
  for (const button of document.querySelectorAll('[data-evidence]')){
    const [tag,hook]=button.dataset.evidence;
    const sampled=evidenceCell(evidence,tag,Number(hook));
    button.textContent=sampled===null?'·':sampled?'✓':'×';
    button.dataset.status=sampled===null?'unread':sampled?'fits':'blocked';
  }
  const verdict=diagnose(evidence);
  const lines=[];
  if(verdict.candidates.length===2) lines.push('Both Linen and Lichen still explain every measured read; the photo alone cannot decide.');
  else lines.push(`Measured reads identify only: ${verdict.candidates.join(', ')}`);
  for (const report of verdict.reports){
    if(report.obstruction) lines.push(`${report.rack}: blocked — ${report.obstruction.reason}`);
    if(report.assignment) lines.push(`${report.rack}: real full placement ${tags.map(t=>`${t}->${report.assignment[t]}`).join(' ')}`);
  }
  $('diagnosis').textContent=lines.join('  |  ');
  $('evidence-conflicts').textContent=evidence.conflicts.length
    ? `Rejected clashing reads: ${evidence.conflicts.map(c=>`${c.tag}${c.hook} measured ${Number(c.measured)} vs attempted ${Number(c.attempted)}`).join('; ')}`
    : '';
}

// ---------- competition tickets ----------
function renderRoutes(){
  const plan=planRoutes(state.id);
  const wrap=$('route-list');wrap.replaceChildren();
  for (const route of plan.front){
    const row=el('div');row.className='line';
    row.append(el('span',`Hooks ${route.route.join(' -> ')} — ${route.moves} moves, ${route.breaks} seal break(s)`));
    const choose=el('button','Open real ticket');
    choose.addEventListener('click',()=>{
      ticket=openTicket(state.id,route.route,`route-${route.route.join('-')}`);
      persistTicket();renderTicket();
    });
    row.append(choose);wrap.append(row);
  }
  if(plan.front.length===0) wrap.append(el('span','This rack has no completing route; no ticket can be opened.'));
}

function persistTicket(){
  try{ if(ticket) localStorage.setItem(ticketKey,packTicket(ticket)); }catch{ /* portable save remains */ }
}

function renderTicket(){
  if(!ticket){ $('ticket-name').textContent='No open ticket'; $('ticket-status').textContent=''; $('ticket-plan').textContent=''; $('ticket-hooks').replaceChildren(); return; }
  $('ticket-name').textContent=`Ticket ${ticket.name} on ${ticket.rack}`;
  $('ticket-status').textContent=`${ticket.actual.length}/${ticket.plan.length} real moves — ${ticket.status}`;
  $('ticket-plan').textContent=`Plan ${ticket.plan.join(' -> ')} | hand: ${ticket.board.hand??'Empty'} | wax: ${ticket.board.broken.length? 'broken at '+ticket.board.broken.join(','):'intact'}`;
  const wrap=$('ticket-hooks');wrap.replaceChildren();
  for (const hook of hooks){
    const button=el('button',`Hook ${hook}`);
    button.disabled=ticket.status==='complete';
    button.addEventListener('click',()=>{
      try{ ticket=advanceTicket(ticket,hook); persistTicket(); renderTicket(); }
      catch(error){ $('message').textContent=error.message; }
    });
    wrap.append(button);
  }
}

// ---------- relay board ----------
function readRightOrder(){
  return $('right-order').value.split(',').map(s=>Number(s.trim()));
}

function renderRelay(){
  const wrap=$('relay-report');wrap.replaceChildren();
  if(!relay){ wrap.append(el('span','No relay built yet.')); return; }
  if(Array.isArray(relay.candidates)){
    wrap.append(el('p',`Partial station read; adjacent pair ${relay.adjacentPair.join('/')} order unresolved: ${relay.unresolved}`));
    for (const candidate of relay.candidates){
      const r=candidate.relay;
      wrap.append(el('p',`If right order is ${r.rightOrder.join(', ')}: ${r.feasible?`layers {${r.layers[0].join(',')}} / {${r.layers[1].join(',')}}`:`blocked — ${r.certificate.reason}`}`));
    }
    return;
  }
  wrap.append(el('p',`Right rows A..G: ${tags.map(t=>relay.rightRows[t]).join(', ')}`));
  wrap.append(el('p',`Crossings: ${relay.crossings.map(c=>`${c.a}x${c.b}`).join(' ')||'none'}`));
  if(relay.feasible){
    relay.layers.forEach((group,index)=>wrap.append(el('p',`Layer ${index+1}: ${group.join(', ')} (no same-layer crossing)`)));
    wrap.append(el('p', relay.installed?'Installed on the real two-layer block.':'Feasible; not yet installed.'));
  } else {
    wrap.append(el('p',`Blocked: ${relay.certificate.reason}`));
  }
}

function persistRelay(){
  try{ if(relay) localStorage.setItem(relayKey,packRelay(relay)); }catch{ /* portable save remains */ }
}

// ---------- wiring ----------
$('mount').addEventListener('click',()=>doAction(()=>mount($('fixture').value)));
$('export-summary').addEventListener('click',()=>$('summary').toBlob(blob=>download(blob,'image/png','counts.png')));
$('export-moves').addEventListener('click',()=>download(movesCsv(state),'text/csv','moves.csv'));
$('export-probes').addEventListener('click',()=>download(probeCsv(state),'text/csv','probes.csv'));
$('save').addEventListener('click',()=>download(pack(state),'application/json','board.json'));
$('open').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(file){
    try {const text=await file.text();doAction(()=>unpack(text));} catch(error){showError(error);}
  }
  event.target.value='';
});

$('evidence-from-board').addEventListener('click',()=>{
  evidence=evidenceFromReadings(state.readings);persistEvidence();renderEvidence();
});
$('export-evidence').addEventListener('click',()=>download(evidenceCsv(evidence),'text/csv','evidence.csv'));
$('save-evidence').addEventListener('click',()=>download(packEvidence(evidence),'application/json','evidence.json'));
$('open-evidence').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(file){try{evidence=unpackEvidence(await file.text());persistEvidence();renderEvidence();}catch(error){showError(error);}}
  event.target.value='';
});
$('import-evidence-csv').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(file){try{const parsed=parseEvidenceCsv(await file.text());evidence=parsed.evidence;persistEvidence();renderEvidence();
    if(parsed.conflicts.length) $('evidence-conflicts').textContent=`Clashing reads kept: ${parsed.conflicts.length}`;
  }catch(error){showError(error);}}
  event.target.value='';
});

$('plan-routes').addEventListener('click',renderRoutes);
$('save-ticket').addEventListener('click',()=>{if(ticket)download(packTicket(ticket),'application/json',`ticket-${ticket.name}.json`);});
$('open-ticket').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(file){try{ticket=unpackTicket(await file.text());persistTicket();renderTicket();}catch(error){showError(error);}}
  event.target.value='';
});

$('build-relay').addEventListener('click',()=>{
  try{
    const source=ticket&&ticket.status==='complete'?ticket.board:simulate('linen',[1,7]).state;
    relay=buildRelay(source,readRightOrder());persistRelay();renderRelay();
  }catch(error){showError(error);}
});
$('build-partial-relay').addEventListener('click',()=>{
  try{
    const source=ticket&&ticket.status==='complete'?ticket.board:simulate('linen',[1,7]).state;
    const order=readRightOrder();
    const unknown=order.filter((_,i)=>i===2||i===3);
    const known=order.map((h,i)=>(i===2||i===3?null:h));
    relay=buildPartialRelay(source,known,unknown);persistRelay();renderRelay();
  }catch(error){showError(error);}
});
$('install-relay').addEventListener('click',()=>{
  try{if(relay&&!Array.isArray(relay.candidates)){relay=markInstalled(relay);persistRelay();renderRelay();}}
  catch(error){showError(error);}
});
$('save-relay').addEventListener('click',()=>{if(relay)download(packRelay(relay),'application/json','relay.json');});
$('open-relay').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(file){try{relay=unpackRelay(await file.text());persistRelay();renderRelay();}catch(error){showError(error);}}
  event.target.value='';
});

try {const saved=localStorage.getItem(localKey);if(saved)state=unpack(saved);} catch { /* a fresh game is available */ }
try {const saved=localStorage.getItem(evidenceKey);if(saved)evidence=unpackEvidence(saved);} catch { /* fresh evidence tray */ }
try {const saved=localStorage.getItem(ticketKey);if(saved)ticket=unpackTicket(saved);} catch { /* no open ticket */ }
try {const saved=localStorage.getItem(relayKey);if(saved)relay=unpackRelay(saved);} catch { /* no relay */ }
rackButtons();probeButtons();evidenceButtons();render();renderEvidence();renderTicket();renderRelay();
