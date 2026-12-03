import {icon} from './icons.js';
import {initStore} from './store.js';
import {h,statuses,pill,avatar,metricsMarkup,headerMarkup,pitchMarkup,sourcesMarkup,activityMarkup} from './views.js';
import {openImport,openAddLead,openSource} from './intake.js';
import {generatePitch} from './intelligence.js';
import {openSettings,openGuide,openMode} from './settings.js';
import {openQueue,openConsent,enqueueLead,markManualSend,recipientNumber,syncQueue,openWhatsAppLogin,sendViaWhatsAppWeb,getWhatsAppWebStatus} from './queue.js';
import {openInstaDM,copyAndOpenInstagram} from './insta.js';
import {openBotPage,showWorkspacePage} from './bot.js';

const $=s=>document.querySelector(s),dialog=$('#dialog');
let store,state,page=0,status='All',tab='pitch',search='',generation=null,toastTimer;
const pageSize=7;
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),4200);}
function modal(title,html){$('#dialog-title').textContent=title;$('#dialog-body').innerHTML=html;dialog.setAttribute('aria-labelledby','dialog-title');if(!dialog.open)dialog.showModal();dialog.scrollTop=0;}
function close(){if(dialog.open)dialog.close();}
function current(){return state.leads.find(l=>l.id===state.selectedId)||state.leads[0];}
function log(l,title,detail=''){(l.history||=[]).unshift({at:new Date().toISOString(),title,detail});}
function save(){store.save();}
function filtered(){
 const text=search.trim().toLowerCase();
 return state.leads.filter(l=>(status==='All'||l.status===status)&&(l.name+' '+l.category+' '+l.address+' '+l.phone).toLowerCase().includes(text)).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
}
function selectLead(id){state.selectedId=id;tab='pitch';$('.desk').classList.remove('mobile-list');const i=filtered().findIndex(l=>l.id===id);if(i>=0)page=Math.floor(i/pageSize);render();}
const ctx={getState:()=>state,save,render,modal,close,toast,h,icon,selectLead,storageStatus:()=>store?.storageStatus()||'This browser'};
function renderList(){
 const results=filtered();page=Math.max(0,Math.min(page,Math.ceil(results.length/pageSize)-1));
 $('#lead-count').textContent=state.leads.length;
 $('#lead-list').innerHTML=results.slice(page*pageSize,page*pageSize+pageSize).map(l=>`<button class="lead-row ${current()?.id===l.id?'selected':''}" data-lead="${h(l.id)}" aria-pressed="${current()?.id===l.id}">${avatar(l)}<span class="row-text"><span class="row-name">${h(l.name||l.category||'Unnamed lead')}</span><span class="row-cat">${h(l.category||'Category pending')}</span></span>${pill(l)}</button>`).join('')||`<div class="empty-list"><b>No matching leads</b><p>Try another name, category, or status.</p><button class="text-btn" data-action="clear">Clear filters</button></div>`;
 $('#page-controls').innerHTML=`<span>${results.length?page*pageSize+1:0}–${Math.min(results.length,(page+1)*pageSize)} of ${results.length} leads</span><span class="pagination"><button class="ic-btn" data-page="-1" aria-label="Previous leads" ${page===0?'disabled':''}>${icon('left',14)}</button><button class="ic-btn" data-page="1" aria-label="Next leads" ${(page+1)*pageSize>=results.length?'disabled':''}>${icon('right',14)}</button></span>`;
}
function render(){
 if(!state)return;
 $('#metrics').innerHTML=metricsMarkup(state.leads,status);renderList();
 const l=current();
 $('#lead-detail').innerHTML=l?headerMarkup(l,tab)+'<div class="detail-body">'+(tab==='pitch'?pitchMarkup(l,state.settings):tab==='sources'?sourcesMarkup(l):activityMarkup(l))+'</div>':'<div class="empty-list"><h2>Select a lead</h2><p>Add a business or import a directory to get started.</p></div>';
 $('.demo-badge b').textContent='WhatsApp Web';
 getWhatsAppWebStatus().then(st=>{const el=$('.demo-badge b');if(el)el.textContent=st.connected?'WhatsApp Connected':'Connect WhatsApp';}).catch(()=>{});
 document.title='PitchDesk · Lead workspace';
}
function applyFilter(value){
 status=value;page=0;$('#status-select').value=value;$('#filter-area').hidden=value==='All';$('#filter-button').setAttribute('aria-expanded',String(!$('#filter-area').hidden));$('.desk').classList.add('mobile-list');render();
}
function guard(l){return !l||['Sent','Queued','Opted Out','Failed'].includes(l.status);}
async function createDraft(l){
 if(guard(l)||generation)return;
 if(!state.settings.service.trim()||!state.settings.offer.trim()){openSettings(ctx,()=>createDraft(l),'Complete your service and offer to generate this pitch.');return;}
 generation=l.id;const btn=$('#lead-detail [data-action="generate"]');if(btn){btn.disabled=true;btn.textContent='Drafting…';}
 const revision=l.draft;
 try{
   const result=await generatePitch(l,state.settings,(l.variant??-1)+1);
   const active=state.leads.find(v=>v.id===l.id);
   if(!active||guard(active)||active.draft!==revision){toast('Lead changed. Generate again from the current details.');return;}
   Object.assign(active,{draft:result.text,evidence:result.evidence,engine:result.engine||'AI draft',language:state.settings.language,status:'Draft',sample:false,variant:(active.variant??-1)+1,approvedText:'',approvedAt:null,chatOpened:null});
   log(active,'Draft generated',active.language);save();render();toast(result.notes||'Pitch draft saved.');
 }catch(e){toast(e.message);}finally{generation=null;render();}
}
function approve(l){
 if(guard(l)||!l.draft.trim())return toast('Write a message before approving it.');
 if(!state.settings.service||!state.settings.offer){openSettings(ctx,()=>createDraft(l),'Complete your offer to replace the example with your own pitch.');return;}
 if(l.sample)return createDraft(l);
 l.status='Approved';l.approvedText=l.draft;l.approvedAt=new Date().toISOString();log(l,'Pitch approved',l.draft);save();render();toast('Pitch approved.');
}
function options(l){
 const item=(action,ico,label,detail)=>`<button class="menu-row" data-action="${action}">${icon(ico)}<span><b>${label}</b><small>${detail}</small></span>${icon('right',14)}</button>`;
 modal('Lead options',item('attach','clip','Attach or edit details','Add a manual, Maps, or Instagram source')+item('consent','shield','WhatsApp consent','Record opt-in or opt-out for this number')+item('pin','star',l.pinned?'Unpin lead':'Pin lead','Pinned businesses appear first in the directory')+item('activity','clock','Pitch activity','Review approvals and send records'));
}
function readyToOpen(l){
 if(l.status!=='Approved'||l.draft!==l.approvedText)throw Error('Approve the current draft before opening WhatsApp.');
 const phone=recipientNumber(l);if(!phone)throw Error('Add a WhatsApp link or international phone number first.');
 if(state.queueContacts?.[phone]?.optedOut)throw Error('This contact opted out.');
 return phone;
}
function handoff(l){
 const phone=readyToOpen(l);
 const uri='https://wa.me/'+phone+'?text='+encodeURIComponent(l.draft);
 modal('Open in WhatsApp',`<p class="hint">WhatsApp will open with your approved message. Return here after sending to confirm it.</p><div class="send-preview"><b>${h(l.name)} · +${h(phone)}</b><p>${h(l.draft)}</p></div><div class="modal-actions"><a class="btn primary" href="${h(uri)}" id="launch-chat" target="_blank" rel="noopener noreferrer">${icon('message')}Open chat</a></div>`);
 $('#launch-chat').onclick=e=>{try{if(readyToOpen(l)!==phone)throw Error('The recipient changed. Reopen the chat.');l.chatOpened={at:new Date().toISOString(),text:l.draft,phone,mode:'manual'};log(l,'WhatsApp chat opened');save();close();render();toast('Chat opened. Confirm after sending.');}catch(err){e.preventDefault();toast(err.message);}};
}
function confirmSent(l){
 const phone=readyToOpen(l);if(l.chatOpened?.text!==l.draft||l.chatOpened.phone!==phone)throw Error('Open the approved message first.');
 modal('Confirm WhatsApp send',`<p class="hint">Confirm that you sent this exact message to <b>${h(l.name)}</b> (+${h(phone)}).</p><div class="send-preview"><p>${h(l.draft)}</p></div><div class="modal-actions"><button class="btn secondary" data-action="close">Cancel</button><button class="btn primary" id="record-send">I sent this message</button></div>`);
 $('#record-send').onclick=async e=>{e.currentTarget.disabled=true;try{readyToOpen(l);await markManualSend(ctx,l);l.status='Sent';l.lastSendMode='manual';log(l,'Manually confirmed sent',l.draft);save();close();render();toast('Send confirmed.');}catch(err){toast(err.message);$('#record-send').disabled=false;}};
}
async function act(key){
 const l=current();
 switch(key){
 case 'close':close();break;
 case 'workspace':close();showWorkspacePage();window.scrollTo({top:0,behavior:'smooth'});break;
 case 'list':$('.desk').classList.add('mobile-list');break;
 case 'queue':await openQueue(ctx);break;
 case 'instadm':openInstaDM(ctx);break;
 case 'bot':await openBotPage(ctx);break;
 case 'walogin':openWhatsAppLogin(ctx);break;
 case 'settings':openSettings(ctx);break;
 case 'mode':openMode(ctx);break;
 case 'guide':openGuide(ctx);break;
 case 'import':openImport(ctx);break;
 case 'add':openAddLead(ctx);break;
 case 'attach':openAddLead(ctx,l);break;
 case 'options':options(l);break;
 case 'consent':openConsent(ctx,l);break;
 case 'filter':$('#filter-area').hidden=!$('#filter-area').hidden;$('#filter-button').setAttribute('aria-expanded',String(!$('#filter-area').hidden));if(!$('#filter-area').hidden)$('#status-select').focus();break;
 case 'clear':search='';$('#search').value='';applyFilter('All');break;
 case 'generate':await createDraft(l);break;
 case 'approve':await approve(l);break;
 case 'focus':$('#draft-input')?.focus();break;
 case 'edit':if(l.status==='Approved'){Object.assign(l,{status:'Draft',approvedText:'',approvedAt:null,chatOpened:null});log(l,'Approval withdrawn for editing');save();render();$('#draft-input').focus();}break;
 case 'pin':l.pinned=!l.pinned;save();close();selectLead(l.id);break;
 case 'activity':tab='activity';close();render();break;
 case 'skip':if(!guard(l)){const items=filtered(),idx=items.indexOf(l);l.status='Skipped';l.chatOpened=null;log(l,'Pitch skipped');save();selectLead(items[idx+1]?.id||items[0]?.id||l.id);toast('Lead skipped.');}break;
 case 'autosend':await sendViaWhatsAppWeb(ctx,l);break;
 case 'instacopy':await copyAndOpenInstagram(ctx,l);break;
 case 'handoff':await syncQueue(ctx);handoff(current());break;
 case 'confirm':confirmSent(l);break;
 case 'enqueue':await enqueueLead(ctx,l);break;
 }
}
document.querySelectorAll('i[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
$('#status-select').innerHTML=['All',...statuses].map(s=>`<option value="${h(s)}">${s==='All'?'All statuses':h(s)}</option>`).join('');
$('#status-select').onchange=e=>applyFilter(e.target.value);
$('#search').oninput=e=>{search=e.target.value;page=0;renderList();};
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();});
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-action],[data-lead],[data-source],[data-tab],[data-page],[data-metric]');
 if(!el||!state)return;
 try{
 if(el.hasAttribute('data-action'))await act(el.dataset.action);
 else if(el.hasAttribute('data-lead'))selectLead(el.dataset.lead);
 else if(el.hasAttribute('data-source')&&el.closest('#lead-detail'))openSource(ctx,current().sources[Number(el.dataset.source)]);
 else if(el.dataset.tab){tab=el.dataset.tab;render();}
 else if(el.dataset.page){page+=Number(el.dataset.page);renderList();}
 else if(el.dataset.metric)applyFilter(el.dataset.metric);
 }catch(error){toast(error.message||'The action could not be completed.');}
});
document.addEventListener('input',e=>{
 if(e.target.id!=='draft-input')return;
 const l=current();if(guard(l)||l.status==='Approved')return;
 l.draft=e.target.value;l.chatOpened=null;l.approvedAt=null;l.approvedText='';l.status='Draft';$('#char-count').textContent=l.draft.length+' characters';save();
});
try{
 store=await initStore(toast,()=>render());state=store.state;render();syncQueue(ctx);
}catch(error){$('#lead-detail').innerHTML='<div class="empty-list"><h2>Workspace unavailable</h2><p>'+h(error.message)+'</p><button class="btn secondary" onclick="location.reload()">Reload workspace</button></div>';}
