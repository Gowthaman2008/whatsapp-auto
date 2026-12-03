import {generatePitch} from './intelligence.js';
const numberOK = n => /^[1-9]\d{7,14}$/.test(n);
export function recipientNumber(lead) {
  try {
    const url=new URL(lead.whatsapp);
    if (url.protocol==='https:' && ['wa.me','api.whatsapp.com','web.whatsapp.com'].includes(url.hostname)) {
      const n=url.hostname==='wa.me'?url.pathname.slice(1).replace(/\/$/,''):url.searchParams.get('phone');
      if(n && numberOK(n)) return n;
    }
  } catch {}
  const phone=String(lead.phone || '').trim();
  if(!/^(\+|00)[\d\s().-]+$/.test(phone)) return '';
  const n=phone.replace(/^00/,'').replace(/\D/g,'');
  return numberOK(n)?n:'';
}
const contacts=ctx=>ctx.getState().queueContacts??={};
let latest={running:false,records:[],configured:false,contacts:[]}, timer, liveBusy=false, serial=0;
async function api(action,payload={}) {
  const options=action ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...payload})} : {cache:'no-store'};
  const res=await fetch('/api/queue',options);
  const value=await res.json().catch(()=>({error:'Queue service is unavailable.'}));
  if(!res.ok) throw new Error(value.error || 'Queue request failed.');
  return value;
}
async function waWebApi(endpoint,method='GET',body=null) {
  const options=method==='GET' ? {cache:'no-store'} : {method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):'{}'};
  const res=await fetch('/api/whatsapp-web/'+endpoint,options);
  const value=await res.json().catch(()=>({error:'WhatsApp Web service is unavailable.'}));
  if(!res.ok) throw new Error(value.error || 'WhatsApp Web request failed.');
  return value;
}
export async function getWhatsAppWebStatus() {
  try { return await waWebApi('status'); } catch { return {available:false,connected:false}; }
}
export async function sendViaWhatsAppWeb(ctx,lead) {
  const phone=recipientNumber(lead);
  if(!phone) throw Error('Add a WhatsApp link or international phone number first.');
  if(contacts(ctx)[phone]?.optedOut || lead.status==='Opted Out') throw Error('This contact has opted out.');
  if(lead.status!=='Approved' || !String(lead.draft||'').trim()) throw Error('Approve the current draft before sending.');
  const status=await getWhatsAppWebStatus();
  if(!status.connected) {
    openWhatsAppLogin(ctx, () => sendViaWhatsAppWeb(ctx, lead));
    return false;
  }
  const result=await waWebApi('send','POST',{phone,leadId:lead.id,name:lead.name,draft:lead.draft});
  lead.status='Sent';lead.lastSendMode='wa-web';
  history(lead,'Sent via WhatsApp Web',result.id||('waweb-'+Date.now()),lead.draft);
  changed(ctx);
  ctx.toast('Message sent automatically via WhatsApp Web.');
  return true;
}
export function openWhatsAppLogin(ctx, onConnected = null) {
  let pollTimer=null;
  const renderModal=(st)=>{
    const h=ctx.h;
    let body='';
    if(!st.available) {
      body=`<p class="pdq-note">WhatsApp Web login is available when running the local Node.js server (<code>npm start</code>).</p>`;
    } else if(st.connected) {
      body=`<div class="pdq-summary"><strong>Connected</strong><span>${st.phone?'+'+h(st.phone):'Active session'}${st.name?' · '+h(st.name):''}</span></div>
        <p>Your WhatsApp Web session is active. Approved messages and the live queue will send automatically from this account.</p>
        <div class="pdq-actions">${button('logout','Disconnect WhatsApp')}${button('done','Done',true)}</div>`;
    } else if(st.qr) {
      body=`<p>Open WhatsApp on your phone → <b>Linked Devices</b> → <b>Link a Device</b>, then scan this QR code:</p>
        <div style="display:flex;justify-content:center;padding:12px 0"><img src="${st.qr}" alt="WhatsApp Web QR Code" style="width:240px;height:240px;border-radius:12px;border:1px solid #d7ded9;background:#fff;padding:8px"></div>
        <p class="hint" style="text-align:center">Waiting for QR scan…</p>`;
    } else {
      body=`<p>Link your WhatsApp account once to send approved messages automatically without opening WhatsApp each time.</p>
        ${st.error?`<p class="pdq-note">${h(st.error)}</p>`:''}
        <div class="pdq-actions">${button('connect',st.connecting?'Generating QR code…':'Connect WhatsApp Web',true,!!st.connecting)}</div>`;
    }
    const el=shell(ctx,'WhatsApp Web Login',body,'walogin');
    bind(el,'connect',async()=>{const next=await waWebApi('connect','POST');renderModal(next);});
    bind(el,'logout',async()=>{const next=await waWebApi('logout','POST');ctx.render();renderModal(next);});
    bind(el,'done',()=>{clearTimeout(pollTimer);ctx.close();ctx.render();});
    clearTimeout(pollTimer);
    if(!st.connected && st.available && (st.connecting || st.qr)) {
      pollTimer=setTimeout(async()=>{
        const dlg=document.getElementById('pd-queue');
        if(!dlg?.closest('dialog')?.open || dlg.dataset.screen!=='walogin') return;
        const next=await getWhatsAppWebStatus();
        if(next.connected) {
          ctx.toast('WhatsApp Web connected!');
          ctx.render();
          if(typeof onConnected==='function') { ctx.close(); await onConnected(); return; }
        }
        renderModal(next);
      },2000);
    }
  };
  getWhatsAppWebStatus().then(async st=>{
    if(st.available && !st.connected && !st.connecting && !st.qr) {
      try { st=await waWebApi('connect','POST'); } catch {}
    }
    renderModal(st);
  });
}
function history(lead,event,key,text='') {
  lead.history??=[];
  if(!lead.history.some(h=>h.key===key)) lead.history.unshift({at:new Date().toISOString(),label:event,action:event,event,text,body:text,key});
}
function changed(ctx) {ctx.save();ctx.render();}
function applyServer(ctx,s) {
  latest=s;
  const state=ctx.getState();let dirty=false;
  for(const c of s.contacts) {
    const next={phone:c.phone,live:!!c.allowed&&!c.opted_out,optedOut:!!c.opted_out,source:c.evidence,at:c.recorded_at};
    const old=contacts(ctx)[c.phone]||{};
    if(!old.pendingStop && Object.keys(next).some(k=>old[k]!==next[k])) {contacts(ctx)[c.phone]={...old,...next};dirty=true;}
  }
  for(const lead of state.leads) {
    const phone=recipientNumber(lead);
    const contact=contacts(ctx)[phone];
    if(contact?.optedOut && lead.status!=='Opted Out'){lead.status='Opted Out';dirty=true;}
  }
  for(const row of s.records) {
    const lead=state.leads.find(l=>l.id===row.lead_id && recipientNumber(l)===row.phone);
    if(!lead) continue;
    const status=contacts(ctx)[row.phone]?.optedOut?'Opted Out':row.state==='Processing'?'Queued':row.state;
    if(lead.status!==status || lead.delivery!==row.delivery) {
      lead.status=status;lead.delivery=row.delivery;
      lead.lastSendMode=row.detail==='Manually confirmed'?'manual':'live';
      if(status==='Sent'||status==='Failed') history(lead,status==='Sent'?(row.detail==='Manually confirmed'?'Manually confirmed sent':'Accepted by WhatsApp'):'Send failed',row.id+'-'+status,row.body);
      dirty=true;
    }
  }
  if(dirty) changed(ctx);
}
async function refresh(ctx) {
  // Store any offline opt-outs before permitting queue processing to resume.
  for(const c of Object.values(contacts(ctx)).filter(v=>v.pendingStop)) {
    await api('consent',{phone:c.phone,choice:'optout',evidence:c.source});
    c.pendingStop=false;ctx.save();
  }
  applyServer(ctx,await api());
}
export async function syncQueue(ctx) {
  try {await refresh(ctx);} catch {}
  if(latest.running) schedule(ctx);
}
function eligible(ctx,lead) {
  const phone=recipientNumber(lead),c=contacts(ctx)[phone];
  if(lead.status!=='Approved'||!String(lead.draft||'').trim()) return 'Approve the draft first.';
  if(!phone) return 'Add a WhatsApp link or phone number with its country code.';
  if(c?.optedOut) return 'This contact has opted out.';
  if(!c?.live) return 'Record WhatsApp opt-in for this number.';
  if(latest.records.some(r=>r.phone===phone)) return 'This number already has a send record.';
  return '';
}
function schedule(ctx) {
  clearTimeout(timer);
  if(!latest.running) return;
  timer=setTimeout(async()=>{
    if(latest.running && !liveBusy) {
      liveBusy=true;
      try {await refresh(ctx);if(latest.running && Date.now()>=latest.nextAt) applyServer(ctx,await api('step'));}
      catch(e) {latest.running=false;ctx.toast(e.message);}
      finally {liveBusy=false;}
    }
    const panel=document.getElementById('pd-queue');
    if(panel?.closest('dialog')?.open && panel.dataset.screen==='queue') renderQueue(ctx);
    schedule(ctx);
  },2000);
}
function styles() {
  if(document.getElementById('pd-q-style')) return;
  const el=document.createElement('link');el.id='pd-q-style';el.rel='stylesheet';el.href='/css/queue.css';document.head.append(el);
}
function shell(ctx,title,html,screen) {
  styles();serial++;
  ctx.modal(title,'<section id="pd-queue" class="pdq" data-screen="'+screen+'">'+html+'</section>');
  return document.getElementById('pd-queue');
}
const showError=(el,error)=>{const box=el.querySelector('[data-error]');if(box){box.hidden=false;box.textContent=error.message||String(error);}};
function bind(el,name,fn) {
  el.querySelector('[data-q="'+name+'"]')?.addEventListener('click',async e=>{
    const button=e.currentTarget;if(button.disabled) return;
    button.disabled=true;try{await fn();}catch(err){showError(el,err);}finally{button.disabled=false;}
  });
}
const errBox='<p role="alert" class="pdq-error" data-error hidden></p>';
const button=(id,label,primary=false,disabled=false)=>'<button type="button" class="btn '+(primary?'primary':'secondary')+'" data-q="'+id+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
export function openConsent(ctx,lead) {
  const phone=recipientNumber(lead),c=contacts(ctx)[phone]||{};
  const h=ctx.h;
  const el=shell(ctx,'WhatsApp consent',`<div class="pdq-summary"><strong>${h(lead.name)}</strong><span>${phone?'+'+h(phone):'No verified international WhatsApp number'}</span></div>
    <p>${!phone?'Add an international number or WhatsApp link to this lead before recording permission.':'Record how this contact agreed to WhatsApp messages from your business.'}</p>
    ${c.optedOut?'<p class="pdq-note">This number has opted out. New consent must be recorded before further outreach.</p>':''}
    ${phone?`<label class="pdq-field">Consent source<textarea rows="3" maxlength="800" data-source placeholder="e.g. Signed WhatsApp updates form, 3 December">${h(c.optedOut?'':c.source||'')}</textarea></label>
    <label class="pdq-check"><input type="checkbox" data-confirm><span>I verified this contact agreed to WhatsApp outreach from my business.</span></label>`:''}
    ${errBox}<div class="pdq-actions">${button('consent','Save opt-in',true,!phone)}${button('stop','Record opt-out',false,!phone||c.optedOut)}</div>`,'consent');
  bind(el,'consent',async()=>{
    const source=el.querySelector('[data-source]').value.trim();
    if(!source||!el.querySelector('[data-confirm]').checked)throw Error('Enter the consent source and check the confirmation.');
    await api('consent',{phone,choice:'optin',evidence:source});
    contacts(ctx)[phone]={...c,phone,live:true,optedOut:false,pendingStop:false,source,at:Date.now()};
    lead.consent={phone,mode:'live',source,at:Date.now()};
    if(c.optedOut) for(const same of ctx.getState().leads.filter(l=>recipientNumber(l)===phone && l.status==='Opted Out')) same.status=same.draft?'Draft':'Needs Review';
    changed(ctx);ctx.close();ctx.toast('WhatsApp opt-in recorded.');
  });
  bind(el,'stop',async()=>{
    const source='Opt-out recorded by workspace owner';
    contacts(ctx)[phone]={phone,optedOut:true,pendingStop:true,live:false,source,at:Date.now()};
    for(const same of ctx.getState().leads.filter(l=>recipientNumber(l)===phone)){same.status='Opted Out';same.consent={phone,optedOut:true,source};}
    changed(ctx);
    try {await api('consent',{phone,choice:'optout',evidence:source});contacts(ctx)[phone].pendingStop=false;ctx.save();}
    catch {throw Error('Opt-out saved on this device. Reconnect to sync it with the live queue.');}
    ctx.close();ctx.toast('Contact opted out. Pending messages for this number are blocked.');
  });
}
export async function markManualSend(ctx,lead) {
  const phone=recipientNumber(lead);
  if(!phone||contacts(ctx)[phone]?.optedOut || lead.status==='Opted Out') throw Error('A valid recipient who has not opted out is required.');
  if(lead.status!=='Approved' || !lead.draft) throw Error('Approve this message before confirming a send.');
  const data={phone,leadId:lead.id,name:lead.name,draft:lead.draft};
  await api('manual',data);
  lead.lastSendMode='manual';
  return true;
}
export async function openQueue(ctx) {
  renderQueue(ctx);
  const token=serial;
  try {await refresh(ctx);if(token===serial && document.getElementById('pd-queue')?.closest('dialog')?.open) renderQueue(ctx);} catch {}
  if(latest.running) schedule(ctx);
}
function sendableLeads(ctx) {
  const seen=new Set();
  return ctx.getState().leads.filter(l=>{
    const phone=recipientNumber(l);
    if(!phone || seen.has(phone)) return false;
    if(['Sent','Queued','Skipped','Opted Out'].includes(l.status)) return false;
    if(contacts(ctx)[phone]?.optedOut || latest.records.some(r=>r.phone===phone)) return false;
    seen.add(phone);
    return true;
  });
}
function renderQueue(ctx) {
  const q=latest,h=ctx.h;
  const eligibleRows=ctx.getState().leads.filter(l=>!eligible(ctx,l));
  const sendable=sendableLeads(ctx);
  const pending=q.records.filter(r=>['Queued','Processing'].includes(r.state)).length;
  const completed=q.records.filter(r=>r.state==='Sent').length;
  const el=shell(ctx,'Send queue',`
    <p>Queue approved leads or bulk-select contacts with phone numbers to generate, approve, and send automatically.</p>
    <div class="pdq-stats"><div><b>${eligibleRows.length}</b><span>Eligible</span></div><div><b>${pending}</b><span>Queued</span></div><div><b>${completed}</b><span>Sent</span></div></div>
    ${q.nextAt>Date.now()?`<p class="pdq-note">${q.nextAt-Date.now()>60000?'Daily limit (40/day) or rate limit reached.':'Waiting for next message (15–40s safety delay).'} Next attempt at ${h(new Date(q.nextAt).toLocaleTimeString())}.</p>`:''}
    <div class="pdq-actions">${button('bulk','Bulk select leads',!eligibleRows.length,!sendable.length||!latest.configured)}${eligibleRows.length?button('add','Queue eligible leads',true,!latest.configured):''}${q.running?button('pause','Pause queue'):button('resume','Start live queue',false,!pending||!latest.configured)}</div>
    ${errBox}
    ${q.records.length?`<ul class="pdq-list">${[...q.records].reverse().map(r=>`<li><div><strong>${h(r.name)}</strong><small>${h(r.detail||('+'+r.phone))}${r.delivery?' · '+h(r.delivery):''}</small></div><span>${h(r.state)}</span></li>`).join('')}</ul>`:
      '<div class="pdq-empty"><strong>Your queue is empty</strong><p>Click <b>Bulk select leads</b> above to select leads, generate pitches, and queue them all at once.</p></div>'}
    ${!latest.configured?'<p class="pdq-foot">Connect WhatsApp Web (top-right button) or configure WhatsApp Business Platform to enable bulk sending.</p>':''}`,'queue');
  bind(el,'bulk',()=>openBulkSelect(ctx,sendable));
  bind(el,'add',()=>prepareQueue(ctx,eligibleRows));
  bind(el,'pause',async()=>{await api('pause');q.running=false;changed(ctx);renderQueue(ctx);});
  bind(el,'resume',async()=>{await api('resume');q.running=true;changed(ctx);renderQueue(ctx);schedule(ctx);});
}
async function openBulkSelect(ctx,leads) {
  const h=ctx.h, settings=ctx.getState().settings;
  const el=shell(ctx,'Bulk select leads',`<p>Select leads to automatically generate personalized pitches, approve them, and add them to the live send queue.</p>
    <label class="pdq-check"><input type="checkbox" data-all checked><span><b>Select all (${leads.length} leads with WhatsApp numbers)</b></span></label>
    <div class="pdq-previews" style="max-height:260px;overflow:auto">
      ${leads.map((l,i)=>`<label class="pdq-preview"><span><input type="checkbox" value="${i}" checked> <b>${h(l.name||l.category||'Lead')}</b> · +${h(recipientNumber(l))}</span><small>${h(l.draft?'Draft ready':'Will generate pitch')} · ${h(l.category||'General')}</small></label>`).join('')}
    </div>
    <label class="pdq-check"><input type="checkbox" data-consent><span>I confirm these contacts have consented to receive WhatsApp messages.</span></label>
    ${errBox}<div class="pdq-actions">${button('run','Generate, approve & queue',true)}${button('back','Back')}</div>`,'bulk');
  const allBox=el.querySelector('[data-all]');
  const boxes=[...el.querySelectorAll('.pdq-previews input[type=checkbox]')];
  allBox.onchange=()=>{boxes.forEach(b=>b.checked=allBox.checked);};
  bind(el,'back',()=>renderQueue(ctx));
  bind(el,'run',async()=>{
    const picked=boxes.filter(b=>b.checked).map(b=>leads[Number(b.value)]);
    if(!picked.length) throw Error('Select at least one lead.');
    if(!el.querySelector('[data-consent]').checked) throw Error('Check the consent confirmation box.');
    const btn=el.querySelector('[data-q="run"]');
    const spec=await api('template');
    const entries=[];
    for(let i=0;i<picked.length;i++) {
      const lead=picked[i], phone=recipientNumber(lead);
      btn.textContent=`Preparing ${i+1} of ${picked.length}…`;
      if(!String(lead.draft||'').trim()) {
        const res=await generatePitch(lead,settings,0);
        Object.assign(lead,{draft:res.text,evidence:res.evidence,engine:res.engine||'AI draft',language:settings.language,status:'Draft',variant:0});
      }
      if(lead.status!=='Approved') {
        lead.status='Approved';lead.approvedText=lead.draft;lead.approvedAt=new Date().toISOString();
      }
      if(!contacts(ctx)[phone]?.live) {
        await api('consent',{phone,choice:'optin',evidence:'Bulk queue consent'});
        contacts(ctx)[phone]={...(contacts(ctx)[phone]||{}),phone,live:true,optedOut:false,pendingStop:false,source:'Bulk queue consent',at:Date.now()};
      }
      const cleanName=String(lead.name||lead.category||'Business').trim().slice(0,150).replace(/\s+/g,' ');
      entries.push({
        leadId:lead.id,phone,name:cleanName,draft:lead.draft,template:spec.name,language:spec.language,approved:true,
        ...(spec.mode==='wa-web'?{}:{preview:spec.body.replaceAll('{{1}}',()=>cleanName)+(spec.footer?'\n\n'+spec.footer:'')})
      });
    }
    const result=await api('enqueue',{entries});
    changed(ctx);await refresh(ctx);renderQueue(ctx);
    ctx.toast(result.count+' leads queued! Click Start live queue to send.');
  });
}
export async function enqueueLead(ctx,lead) {
  try{await refresh(ctx);}catch(e){ctx.toast(e.message);return;}
  const reason=eligible(ctx,lead);
  if(reason.includes('Record WhatsApp opt-in')) {openConsent(ctx,lead);return;}
  if(reason) {ctx.toast(reason);return;}
  try {await prepareQueue(ctx,[lead]);} catch(e){ctx.toast(e.message);}
}
async function prepareQueue(ctx,leads) {
  const spec=await api('template'),h=ctx.h;
  const entries=leads.filter(l=>!eligible(ctx,l)).map(lead=>({
    leadId:lead.id,phone:recipientNumber(lead),name:String(lead.name).trim().slice(0,150).replace(/\s+/g,' '),draft:lead.draft,template:spec.name,language:spec.language
  }));
  for(const e of entries) e.preview=spec.body.replaceAll('{{1}}',()=>e.name)+(spec.footer?'\n\n'+spec.footer:'');
  const el=shell(ctx,'Approve live send',`<p>Review each approved message before adding it to the automatic send queue.</p>
    <p class="pdq-note">${h(spec.mode==='wa-web'?'WhatsApp Web (auto-send)':spec.name+' · '+spec.language)}</p><div class="pdq-previews">
    ${entries.map((e,i)=>`<label class="pdq-preview"><span><input type="checkbox" value="${i}" checked> ${h(e.name)} · +${h(e.phone)}</span><p>${h(spec.mode==='wa-web'?e.draft:e.preview)}</p></label>`).join('')}</div>
    ${errBox}<div class="pdq-actions">${button('confirm','Approve and queue',true)}${button('back','Back')}</div>`,'template');
  bind(el,'confirm',async()=>{
    const checked=[...el.querySelectorAll('input:checked')].map(c=>({...entries[Number(c.value)],approved:true}));
    if(!checked.length) throw Error('Select at least one message you have reviewed.');
    const result=await api('enqueue',{entries:checked});await refresh(ctx);renderQueue(ctx);
    ctx.toast(result.count+' queued'+(result.skipped?' · '+result.skipped+' duplicate or ineligible':'')+'.');
  });
  bind(el,'back',()=>renderQueue(ctx));
}
