import {localKey,pack,unpack} from './archive.mjs';
import {completion,hang,mount} from './play.mjs';
import {cell,probe} from './probe.mjs';
import {degreePhoto,movesCsv,nativeHeight,nativeWidth,probeCsv} from './records.mjs';
import {hooks,rack,tags} from './stock.mjs';

const $=id=>document.getElementById(id);
const context=$('summary').getContext('2d');
const el=(name,text)=>{
  const node=document.createElement(name);
  if(text!==undefined) node.textContent=text;
  return node;
};
let state=mount();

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
try {const saved=localStorage.getItem(localKey);if(saved)state=unpack(saved);} catch { /* a fresh game is available */ }
rackButtons();probeButtons();render();
