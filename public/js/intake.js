import {duplicateOf as matchLead, reviewReasons} from './directory.js';

// Source material stays in records and editable fields. It never becomes markup or instructions.
const directoryFields = [
  ['name', 'Business name'], ['category', 'Category'], ['address', 'Address'],
  ['rating', 'Rating'], ['reviews', 'Reviews'], ['phone', 'Phone'],
  ['call', 'Call link'], ['whatsapp', 'WhatsApp link'], ['meta', 'Meta AI link'],
  ['map', 'Map link'], ['pitched', 'Pitched in directory']
];
const fixtureDigest='b886da46224939d58a6c7459aec5c26bfb63e49049753094e4435a21f8ee16d5';
function fixturePage(source) {
  return source.sourceId===fixtureDigest ? '/data/Business_Directory_Part1.pdf#page='+Math.max(1,Number(source.page)||1) : '';
}
const profileFields = [
  ['name', 'Business name'], ['category', 'Category'], ['address', 'Address or location'],
  ['phone', 'Business phone'], ['email', 'Business email'], ['instagram', 'Instagram handle'], ['bio', 'Profile bio'], ['products', 'Products or services'],
  ['whatsapp', 'WhatsApp link']
];
const esc = (v = '') => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = value => /^(?:n\/?a|null|undefined|—)$/i.test(String(value ?? '').trim()) ? '' : String(value ?? '').trim();
const uid = () => crypto.randomUUID();
function facts(record, fields) {
  return Object.fromEntries(fields.map(([key]) => [key, clean(record?.[key])]).filter(([, value]) => value));
}
function webAddress(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function message(target, text) {
  target.textContent = text;
  target.hidden = !text;
}
function field(key, label, value = '', options = {}) {
  const multiline = options.long || ['address','bio','products'].includes(key);
  const id = options.prefix + '-' + key;
  const attrs = `id="${esc(id)}" name="${esc(key)}" aria-label="${esc(label)}" maxlength="3000" ${options.required ? 'required' : ''}`;
  return `<label class="field intake-field ${options.full ? 'intake-wide' : ''}" for="${esc(id)}"><span>${esc(label)}</span>${multiline ? `<textarea rows="2" ${attrs}>${esc(value)}</textarea>` : `<input type="${key==='email'?'email':'text'}" ${attrs} value="${esc(value)}" autocomplete="off">`}</label>`;
}
function show(ctx, title, inner) {
  ctx.modal(title, `<div class="intake" id="pd-intake">${inner}</div>`);
  return document.getElementById('pd-intake');
}
const sub = (el, sel) => el.querySelector(sel);
const icon = (ctx, name, size = 18) => ctx.icon?.(name,size) || '';
function sourceForPDF(row, original) {
  const extractedFields = facts(original || row, directoryFields);
  return {
    type:'PDF', name: row.sourceFile || 'Directory PDF', sourceId:row.sourceId || '', page:row.page, row:row.row,
    fields:extractedFields, ...(row.documentId ? {documentId:row.documentId} : {}), ...(fixturePage(row)?{url:fixturePage(row)}:{}), addedAt:new Date().toISOString()
  };
}
function sourceSignature(source) {
  // Each file row contributes a single source, even across multiple imports.
  if (source.type === 'PDF') return JSON.stringify([source.type,source.sourceId || source.name,source.page,source.row]);
  return JSON.stringify([source.type,source.name,source.url || '',source.fields || {},source.rawText || '',source.assetId || '']);
}
function addSource(lead, source) {
  lead.sources ||= [];
  const key = sourceSignature(source);
  const index = lead.sources.findIndex(s=>sourceSignature(s)===key || (
    s.type==='PDF' && source.type==='PDF' && (!s.sourceId || !source.sourceId) &&
    s.name===source.name && s.page===source.page && s.row===source.row
  ));
  if (index<0) lead.sources.push(source);
  else if (source.type==='PDF' && !lead.sources[index].fields) {
    lead.sources[index]={...source,...lead.sources[index],fields:source.fields};
  }
}
function initialStatus(values) { return reviewReasons(values).length ? 'Needs Review' : 'Ready'; }
function newLead(values) {
  return { ...values, id:uid(), name:clean(values.name), status:initialStatus(values), draft:'', history:[], sources:[], createdAt:new Date().toISOString() };
}

// Keep an approved or opened draft tied to the facts and contact that the owner reviewed.
function refreshLeadStatus(next, previous) {
  const changed = ['name','category','address','phone','whatsapp','instagram','bio','products','map','reviews','rating']
    .filter(key=>clean(next[key])!==clean(previous[key]));
  if (!changed.length) return;
  if (previous.status === 'Queued') {
    throw Error(`The pitch for ${previous.name || 'this lead'} is queued. You can change its business details after the send is resolved.`);
  }
  if (previous.status === 'Approved' || next.chatOpened) {
    next.approvedText=''; next.approvedAt=null; next.chatOpened=false;
    if (previous.status === 'Approved') next.status=next.draft ? 'Draft' : initialStatus(next);
    next.history=[...(previous.history || []),{
      at:new Date().toISOString(),title:'Lead details updated',
      detail:'Review the draft again after changes to '+changed.join(', ')+'.'
    }];
  } else if (['Ready','Needs Review'].includes(previous.status)) next.status=initialStatus(next);
}

// Staging a new array keeps the original history, consent, and source records intact on failure.
export function mergeImportRows(existing, records, duplicateOf) {
  const leads = existing.map(l => ({...l, sources:[...(l.sources || [])]}));
  let created = 0, merged = 0, first;
  for (const {row, original} of records) {
    let lead = duplicateOf(row, leads);
    if (!lead) {
      lead = newLead(row);
      leads.push(lead);
      created++;
    } else {
      const previous={...lead};
      for (const [key] of directoryFields) {
        const edited = original && clean(original[key]) !== clean(row[key]);
        if (edited || (!clean(lead[key]) && clean(row[key]))) lead[key] = clean(row[key]);
      }
      for (const key of ['sourceId','sourceFile','page','row']) if (!lead[key] && row[key]) lead[key] = row[key];
      refreshLeadStatus(lead,previous);
      merged++;
    }
    first ||= lead.id;
    addSource(lead, sourceForPDF(row, original));
    const corrected = Object.fromEntries(directoryFields.filter(([key]) => original && clean(original[key]) !== clean(row[key]) && clean(row[key])).map(([key]) => [key,clean(row[key])]));
    if (Object.keys(corrected).length) addSource(lead, {type:'Manual',name:'Import preview edits',fields:corrected,addedAt:new Date().toISOString()});
  }
  return {leads,created,merged,first};
}
function commitLeads(ctx, leads) {
  const state = ctx.getState(), prev = state.leads;
  state.leads = leads;
  try { ctx.save(); } catch (error) { state.leads = prev; throw error; }
}
function importLanding(ctx) {
  const root = show(ctx, 'Import directory', `
    <p class="intake-intro">Upload a business directory PDF to review its listings before adding them to your workspace.</p>
    <label class="intake-drop" tabindex="0">
      <span class="intake-drop-icon">${icon(ctx,'upload',24)}</span>
      <strong>Choose a PDF or drop it here</strong><span>Text-based business directory · Up to 25 MB</span>
      <input hidden type="file" accept=".pdf,application/pdf">
    </label>
    <div class="intake-fixture"><span class="intake-file-icon">${icon(ctx,'file',20)}</span><div><strong>Business_Directory_Part1.pdf</strong><small>Attached directory · 200 listings on the cover</small></div><button type="button" class="btn secondary" data-fixture>Preview</button></div>
    <p class="intake-notice" role="status" data-note hidden></p>
  `);
  const zone = sub(root,'.intake-drop'), input = sub(root,'input'), notice = sub(root,'[data-note]');
  let busy = false;
  async function read(file, fixture = false) {
    if (busy) return;
    if (file && (file.size > 25 * 1024 * 1024 || !/\.pdf$/i.test(file.name))) {
      message(notice, 'Choose a PDF file under 25 MB.'); return;
    }
    busy = true;
    input.disabled = true;
    sub(root,'[data-fixture]').disabled = true;
    message(notice, 'Reading the directory…');
    try {
      const api = await import('./directory.js');
      if (fixture) {
        const response = await fetch('/data/Business_Directory_Part1.pdf');
        if (!response.ok) throw Error('The attached directory could not be loaded.');
        file = new File([await response.blob()],'Business_Directory_Part1.pdf',{type:'application/pdf'});
      }
      const result = await api.parsePDF(file);
      if (!result.rows.length) throw Error('No listing rows were detected. Use a text-based directory with a listing table.');
      if (root.isConnected) importPreview(ctx, result, file, api);
    } catch (error) {
      message(notice, error.message || 'Could not read this directory.');
    } finally {
      busy = false;
      input.disabled = false;
      sub(root,'[data-fixture]').disabled = false;
      input.value = '';
    }
  }
  input.onchange = () => { if (input.files[0]) read(input.files[0]); };
  sub(root,'[data-fixture]').onclick = () => read(null, true);
  zone.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); } };
  zone.ondragover = event => { event.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = event => { event.preventDefault(); zone.classList.remove('over'); if (event.dataTransfer.files[0]) read(event.dataTransfer.files[0]); };
}
export function openImport(ctx) { importLanding(ctx); }

function importPreview(ctx, {rows,expected}, file, api) {
  const fileName=file.name;
  const records = rows.map((item, index) => {
    const row = {...item,sourceFile:item.sourceFile || fileName};
    return {row, original:{...row}, index, included:true};
  });
  let filter = 'all', page = 0, edit = -1;
  const pageSize = 8;
  const root = show(ctx, 'Review directory import', '');
  root.classList.add('intake-preview');
  function render() {
    const seen = [...ctx.getState().leads];
    for (const rec of records) {
      rec.duplicate = api.duplicateOf(rec.row,seen);
      rec.reasons = api.reviewReasons(rec.row);
      if (!rec.duplicate && rec.included) seen.push(rec.row);
    }
    const duplicates = records.filter(r=>r.duplicate).length, review = records.filter(r=>r.reasons.length).length;
    const selected = records.filter(r=>r.included), newCount = selected.filter(r=>!r.duplicate).length;
    const filtered = records.filter(r=>filter === 'all' || (filter === 'duplicate' ? r.duplicate : r.reasons.length));
    const pages = Math.max(1,Math.ceil(filtered.length / pageSize));
    page = Math.min(page,pages-1);
    const visible = filtered.slice(page*pageSize,(page+1)*pageSize);
    const metric = (num,label,f) => `<button class="intake-metric ${filter === f ? 'active' : ''}" type="button" data-filter="${f}" aria-pressed="${filter === f}"><strong>${num}</strong><span>${label}</span></button>`;
    root.innerHTML = `
      <p class="intake-file-title">${icon(ctx,'file',16)} <span>${esc(fileName)}</span></p>
      <div class="intake-metrics">${metric(records.length,'Detected','all')}${metric(duplicates,'Duplicates','duplicate')}${metric(review,'Need review','review')}</div>
      <p class="intake-count-note">${expected != null ? (records.length === Number(expected) ? `Detected count matches the ${esc(expected)} listings reported on the cover.` : `Count mismatch. The cover reports ${esc(expected)} listings and ${records.length} were detected.`) : 'Listing count was unavailable on the cover.'}</p>
      <div class="intake-preview-list"><div class="intake-preview-header"><label><input type="checkbox" data-all aria-label="Select all filtered listings" ${filtered.length && filtered.every(r=>r.included) ? 'checked' : ''}> Business</label><span>Import check</span><span></span></div>
      ${visible.length ? visible.map(rec => `<article class="intake-row">
        <div class="intake-row-line"><label><input type="checkbox" data-include="${rec.index}" aria-label="Include ${esc(rec.row.name || 'unnamed listing')}" ${rec.included ? 'checked' : ''}><span><strong>${esc(rec.row.name || 'Unnamed listing')}</strong><small>Page ${esc(rec.row.page)} · Row ${esc(rec.row.row)} · ${esc(rec.row.category || 'Category missing')}</small></span></label>
        <span class="intake-check ${rec.reasons.length ? 'warning' : rec.duplicate ? 'duplicate' : ''}">${rec.reasons.length ? 'Needs review' : rec.duplicate ? 'Duplicate' : 'Ready'}</span>
        <button class="intake-edit" data-edit="${rec.index}" aria-label="${edit === rec.index ? 'Finish editing' : 'Edit'} ${esc(rec.row.name || 'listing')}">${edit === rec.index ? 'Done' : 'Edit'}</button></div>
        ${edit === rec.index ? `<div class="intake-editor" data-row-editor="${rec.index}">${rec.reasons.length ? `<p class="intake-notice">${rec.reasons.map(esc).join(' · ')}</p>` : ''}${rec.duplicate ? '<p class="intake-count-note">A matching branch already exists. The import will keep its pitch history, add missing information and apply your preview edits.</p>' : ''}<div class="intake-grid">${directoryFields.map(([k,l])=>field(k,l,rec.row[k],{prefix:'row-'+rec.index,full:k==='address',long:['name','category','phone'].includes(k)})).join('')}</div></div>` : ''}
        </article>`).join('') : '<p class="intake-empty">No rows match this filter.</p>'}</div>
      <div class="intake-paging"><span>${filtered.length ? `${page*pageSize+1}–${Math.min((page+1)*pageSize,filtered.length)} of ${filtered.length}` : '0 rows'}</span><div><button class="intake-edit" data-prev ${page === 0 ? 'disabled' : ''}>Previous</button><button class="intake-edit" data-next ${page === pages-1 ? 'disabled' : ''}>Next</button></div></div>
      <div class="intake-modal-actions"><button class="btn secondary" data-back>Choose another PDF</button><button class="btn primary" data-commit ${!selected.length ? 'disabled' : ''}>Import ${selected.length} ${selected.length === 1 ? 'listing' : 'listings'}</button></div>
      <p class="intake-footer-note">${newCount} new · ${selected.length-newCount} matching · Existing pitch history is preserved.</p>
      <p class="intake-notice" data-save-error role="alert" hidden></p>`;
    const all = sub(root,'[data-all]');
    all.indeterminate = filtered.some(r=>r.included) && filtered.some(r=>!r.included);
    all.onchange = () => { filtered.forEach(r=>r.included=all.checked); render(); };
    root.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;page=0;edit=-1;render();});
    root.querySelectorAll('[data-include]').forEach(b=>b.onchange=()=>{records[Number(b.dataset.include)].included=b.checked;render();});
    root.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{ const n=Number(b.dataset.edit);edit=edit===n ? -1 : n; render(); if(edit>=0)sub(root,'[data-row-editor] input, [data-row-editor] textarea')?.focus({preventScroll:true}); });
    const editor = sub(root,'[data-row-editor]');
    if (editor) editor.oninput = event => { const key=event.target.name; if(directoryFields.some(([k])=>k===key)) records[Number(editor.dataset.rowEditor)].row[key]=clean(event.target.value); };
    sub(root,'[data-prev]').onclick=()=>{page--;edit=-1;render();};
    sub(root,'[data-next]').onclick=()=>{page++;edit=-1;render();};
    sub(root,'[data-back]').onclick=()=>importLanding(ctx);
    sub(root,'[data-commit]').onclick=async()=>{
      const commit=sub(root,'[data-commit]');
      try {
        const invalid=selected.find(r=>!clean(r.row.name) && !clean(r.row.category));
        if(invalid){ filter='all'; page=Math.floor(invalid.index/pageSize); edit=invalid.index; render();message(sub(root,'[data-save-error]'),'Add a business name or category to this row, or deselect it.'); return; }
        commit.disabled=true;
        commit.textContent='Importing…';
        if(selected.length && selected[0].row.sourceId!==fixtureDigest) {
          const documentId='pdf-'+(selected[0].row.sourceId || uid());
          await mediaAccess('put',documentId,new Blob([file],{type:'application/pdf'}),'documents');
          if(!root.isConnected)return;
          for(const entry of selected)entry.row.documentId=documentId;
        }
        const result = mergeImportRows(ctx.getState().leads,selected,api.duplicateOf);
        commitLeads(ctx,result.leads); ctx.close();ctx.render();
        ctx.toast(`Imported ${result.created} new ${result.created===1?'lead':'leads'} · ${result.merged} matched`);
      } catch(error) {if(root.isConnected){render();message(sub(root,'[data-save-error]'),error.message || 'The import could not be saved.');}}
    };
  }
  render();
}

async function mediaStore() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('pitchdesk-source-media',2);
    request.onupgradeneeded=()=>{
      for(const name of ['screenshots','documents'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error || new Error('Screenshot storage unavailable.'));
  });
}
async function mediaAccess(mode,id,file,storeName='screenshots') {
  const db=await mediaStore();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,mode==='get'?'readonly':'readwrite'), store=tx.objectStore(storeName);
      const request=mode==='get'?store.get(id):mode==='delete'?store.delete(id):store.put(file,id);
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=tx.onerror=()=>reject(tx.error || new Error('Cannot save this screenshot on this device.'));
    });
  } finally {db.close();}
}
export function openSource(ctx, source) {
  const url=source.type==='PDF'?fixturePage(source):webAddress(source.url || source.map || '');
  const fields=Object.entries(source.fields || {}).filter(([,v])=>typeof v==='string' || typeof v==='number');
  const root=show(ctx,'Source evidence',`
    <h3 class="intake-evidence-heading">${esc(source.name || source.type)}</h3><p class="intake-file-title">${esc(source.type || 'Source')}${source.page ? ` · Page ${esc(source.page)}` : ''}${source.row ? ` · Row ${esc(source.row)}` : ''}</p>
    ${url?`<p><a class="intake-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${source.type==='PDF'?'Open source PDF':'Open source link'}</a></p>`:''}
    ${source.documentId?'<p data-source-document class="intake-count-note"></p>':''}
    ${source.assetId?'<div data-source-image></div>':''}
    ${fields.length?`<dl class="intake-evidence-facts">${fields.map(([k,v])=>`<dt>${esc(([...directoryFields,...profileFields].find(([key])=>key===k)||[k,k])[1])}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`:''}
    ${source.notes ? `<p class="intake-count-note">${esc(source.notes)}</p>` : ''}
    ${source.hint ? `<p class="intake-count-note">Unverified link hint · ${esc(source.hint)}</p>` : ''}
    ${source.rawText ? `<details class="intake-raw"><summary>Extracted source text</summary><pre>${esc(source.rawText)}</pre></details>` : ''}
    <div class="intake-modal-actions"><button class="btn secondary" data-close>Close</button></div>`);
  sub(root,'[data-close]').onclick=ctx.close;
  if(source.documentId) mediaAccess('get',source.documentId,null,'documents').then(file=>{
    if(!root.isConnected)return;
    const target=sub(root,'[data-source-document]');
    if(!file){message(target,'The original PDF is stored on the device used to import it.');return;}
    const link=document.createElement('a');link.className='intake-link';link.textContent='Open source PDF';link.target='_blank';link.rel='noopener noreferrer';
    const url=URL.createObjectURL(file);
    link.href=url+'#page='+Math.max(1,Number(source.page)||1);target.append(link);
    const observer=new MutationObserver(()=>{if(!root.isConnected){URL.revokeObjectURL(url);observer.disconnect();}});
    observer.observe(root.ownerDocument.body,{subtree:true,childList:true});
  }).catch(()=>message(sub(root,'[data-source-document]'),'The original PDF is unavailable on this device.'));
  if(source.assetId) mediaAccess('get',source.assetId).then(file=>{
    if(!root.isConnected)return;
    if(!file){message(sub(root,'[data-source-image]'),'The original screenshot is stored on the device used to attach it.');return;}
    const img=new Image(); img.alt='Attached Instagram profile screenshot';img.className='intake-source-img';
    const blobUrl=URL.createObjectURL(file);img.onload=img.onerror=()=>URL.revokeObjectURL(blobUrl);
    img.src=blobUrl; sub(root,'[data-source-image]').append(img);
  }).catch(()=>message(sub(root,'[data-source-image]'),'The screenshot file is unavailable on this device.'));
}

const methodNames={Manual:'Manual entry','Google Maps':'Google Maps',Instagram:'Screenshot'};
function defaultsFor(existing) {
  return Object.fromEntries(profileFields.map(([k])=>[k,clean(existing?.[k])]));
}
function sourceRecords(method, result, values, existing, info) {
  const accepted = facts(values,profileFields), now=new Date().toISOString();
  if(method==='Manual') return [{type:'Manual', name:'Manual entry', fields:accepted, addedAt:now}];
  const source={
    type:method,name:method==='Google Maps'?'Google Maps listing':info.fileName || 'Instagram profile',
    addedAt:now,fields:{},rawText:clean(result.rawText),notes:clean(result.notes)
  };
  if(method==='Google Maps') {source.url=webAddress(result.map)||webAddress(info.link);source.hint=clean(result.hint);}
  else source.assetId=info.assetId;
  const corrected={};
  for(const [key,value] of Object.entries(accepted)) {
    if(value===clean(result[key])) source.fields[key]=value;
    else if(value!==clean(existing?.[key])) corrected[key]=value;
  }
  const list=[source];
  if(Object.keys(corrected).length) list.push({type:'Manual',name:'Details confirmed by you',fields:corrected,addedAt:now});
  return list;
}
export function openAddLead(ctx, existingLead = null) {
  let method='Manual',version=0,busy=false;
  const cache=Object.fromEntries(Object.keys(methodNames).map(m=>[m,{values:defaultsFor(existingLead),result:null,link:'',file:null,error:'',verified:false}]));
  const root=show(ctx,existingLead?'Attach a source':'Add a lead','');
  const render=()=>{
    const model=cache[method];
    root.innerHTML=`
      ${existingLead?`<p class="intake-intro">Add supporting details for <strong>${esc(existingLead.name || existingLead.category)}</strong>.</p>`:''}
      <div class="intake-tabs" role="group" aria-label="Lead source">${Object.entries(methodNames).map(([m,label])=>`<button type="button" data-method="${esc(m)}" class="${m===method?'active':''}" aria-pressed="${m===method}">${icon(ctx,m==='Manual'?'pencil':m==='Google Maps'?'pin':'instagram',16)}${label}</button>`).join('')}</div>
      ${method==='Google Maps'?`<form class="intake-extract" data-maps-form><label class="field intake-field" for="intake-maps"><span>Google Maps business link</span><input id="intake-maps" type="url" placeholder="Paste a Google Maps link" required value="${esc(model.link)}" ${busy?'disabled':''}></label><button class="btn secondary" ${busy?'disabled':''}>${busy?'Checking…':'Check link'}</button></form>`:''}
      ${method==='Instagram'?`<label class="intake-drop compact" tabindex="0" data-picture><span class="intake-drop-icon">${icon(ctx,'instagram',22)}</span><span><strong>${esc(busy?'Reading screenshot…':model.file?.name || 'Choose an Instagram profile screenshot')}</strong><small>PNG, JPEG or WebP · Up to 8 MB</small></span><input hidden type="file" accept="image/png,image/jpeg,image/webp" ${busy?'disabled':''}></label>`:''}
      ${method==='Instagram' && model.file ? '<details class="intake-raw intake-original" data-original><summary>View original screenshot</summary><div></div></details>' : ''}
      ${method==='Google Maps' && model.result && webAddress(model.result.map || model.link) ? `<p class="intake-map-link"><a href="${esc(webAddress(model.result.map || model.link))}" target="_blank" rel="noopener noreferrer">View original Maps link</a></p>` : ''}
      ${model.error?`<p class="intake-notice" role="alert">${esc(model.error)}</p>`:''}
      ${method!=='Manual' && model.result ? `<div class="intake-extracted"><strong>Source review</strong><p>${esc(model.result.notes || 'Check the visible details and make any corrections below.')}</p>${model.result.hint ? `<p>Link hint (unverified) · ${esc(model.result.hint)}</p>` : ''}${model.result.rawText?`<details class="intake-raw"><summary>View extracted text</summary><pre>${esc(model.result.rawText)}</pre></details>`:''}</div>`:''}
      ${method==='Manual' || model.result ? `<form data-details>
        <div class="intake-grid">${profileFields.filter(([key])=>method==='Instagram' || !['email','bio','products'].includes(key) || model.values[key]).map(([k,l])=>field(k,l,model.values[k],{prefix:'profile',full:k==='address'||k==='bio'||k==='products'})).join('')}</div>
        ${method!=='Manual'?`<label class="intake-confirm"><input type="checkbox" data-verify required ${model.verified?'checked':''}><span>I reviewed these details and confirmed the fields used for pitches.</span></label>`:''}
        <p role="alert" class="intake-notice" data-error hidden></p>
        <div class="intake-modal-actions"><button type="button" class="btn secondary" data-cancel>Cancel</button><button class="btn primary" data-save ${busy?'disabled':''}>${existingLead?'Attach source':'Save lead'}</button></div>
      </form>`:''}`;
    root.querySelectorAll('[data-method]').forEach(b=>b.onclick=()=>{if(method!==b.dataset.method){version++;busy=false;method=b.dataset.method;render();}});
    const details=sub(root,'[data-details]');
    if(details){
      details.oninput=e=>{
        if(e.target.matches('[data-verify]'))model.verified=e.target.checked;
        else if(profileFields.some(([key])=>key===e.target.name))model.values[e.target.name]=e.target.value;
      };
      details.onsubmit=e=>{e.preventDefault();save();};
      sub(root,'[data-cancel]').onclick=ctx.close;
    }
    if(method==='Google Maps'){
      const input=sub(root,'#intake-maps');
      input.oninput=()=>{
        model.link=input.value;
        if(model.result) {model.result=null;model.verified=false;model.values=defaultsFor(existingLead);sub(root,'.intake-extracted')?.remove();sub(root,'[data-details]')?.remove();}
      };
      sub(root,'[data-maps-form]').onsubmit=e=>{e.preventDefault();extract();};
    }
    if(method==='Instagram'){
      const original=sub(root,'[data-original]');
      if(original)original.ontoggle=()=>{
        if(!original.open || original.querySelector('img'))return;
        const img=new Image();img.className='intake-source-img';img.alt='Uploaded Instagram profile screenshot';
        const url=URL.createObjectURL(model.file);
        img.onload=img.onerror=()=>URL.revokeObjectURL(url);
        img.src=url;sub(original,'div').append(img);
      };
      const control=sub(root,'[data-picture]'), chooser=sub(control,'input');
      chooser.onchange=()=>choosePicture(chooser.files[0]);
      control.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooser.click();}};
      control.ondragover=e=>e.preventDefault();
      control.ondrop=e=>{e.preventDefault();if(!busy)choosePicture(e.dataTransfer.files[0]);};
    }
  };
  function choosePicture(file){
    if(!file)return;
    const model=cache.Instagram;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024){
      model.error='Choose a PNG, JPEG or WebP screenshot under 8 MB.';render();return;
    }
    model.file=file;model.result=null;model.verified=false;model.values=defaultsFor(existingLead);extract();
  }
  async function extract(){
    if(busy)return;
    const token=++version, model=cache[method], selectedMethod=method;
    busy=true;model.error='';model.verified=false;render();
    try{
      const api=await import('./intelligence.js');
      const result=selectedMethod==='Google Maps'?await api.resolveMaps(model.link):await api.readScreenshot(model.file,update=>{
        if(root.isConnected && token===version && update.status==='recognizing text'){
          const label=sub(root,'[data-picture] strong');
          if(label)label.textContent=`Reading screenshot… ${Math.round(update.progress*100)}%`;
        }
      });
      if(!root.isConnected||version!==token)return;
      model.result=result;
      model.values={...defaultsFor(existingLead),...facts(result,profileFields)};
    }catch(error){
      if(!root.isConnected||version!==token)return;
      model.error=error.message || 'The source could not be read.';
      // Keep a valid source available for manual review even when extraction is unavailable.
      if(selectedMethod==='Instagram')model.result={notes:'Extraction is unavailable. Read the screenshot and enter details you can confirm.'};
    }finally{
      if(root.isConnected&&version===token){busy=false;render();}
    }
  }
  async function save(){
    if(busy)return;
    const model=cache[method], err=sub(root,'[data-error]'), vals=facts(model.values,profileFields);
    if(!vals.name&&!vals.category){message(err,'Enter a business name or a category to save this lead.');return;}
    if(vals.whatsapp){
      try{
        const link=new URL(vals.whatsapp);
        if(link.protocol!=='https:'||link.username||link.password||!['wa.me','api.whatsapp.com','web.whatsapp.com'].includes(link.hostname))throw Error();
      }catch{message(err,'Enter a WhatsApp link from wa.me or whatsapp.com, or leave the field empty.');return;}
    }
    if(method!=='Manual'&&!model.verified){message(err,'Review the details and confirm them before saving.');return;}
    const token=++version,selectedMethod=method;
    busy=true;sub(root,'[data-save]').disabled=true;let assetId;
    try{
      if(selectedMethod==='Instagram'){
        assetId=uid();await mediaAccess('put',assetId,model.file);
      }
      if(!root.isConnected||token!==version){if(assetId)await mediaAccess('delete',assetId);return;}
      const state=ctx.getState(),mapValue=selectedMethod==='Google Maps'?webAddress(model.result?.map)||webAddress(model.link):'';
      const current=existingLead?state.leads.find(l=>l.id===existingLead.id):matchLead({...vals,map:mapValue},state.leads);
      const leads=[...state.leads],lead=current?{...current,sources:[...(current.sources||[])]}:newLead(vals);
      const sourceInfo={assetId,fileName:model.file?.name,link:model.link};
      for(const source of sourceRecords(selectedMethod,model.result||{},model.values,current,sourceInfo))addSource(lead,source);
      if(current && !existingLead) {
        for(const [key,value] of Object.entries(vals))if(!clean(lead[key]))lead[key]=value;
      }else if(current) {
        for(const [key] of profileFields)lead[key]=clean(model.values[key]);
      }else Object.assign(lead,vals);
      if(selectedMethod==='Google Maps'&&!lead.map)lead.map=mapValue;
      if(current){
        refreshLeadStatus(lead,current);
        leads[leads.findIndex(l=>l.id===current.id)]=lead;
      } else leads.unshift(lead);
      commitLeads(ctx,leads);
      ctx.close();ctx.selectLead(lead.id);ctx.render();
      ctx.toast(current?'Source attached to lead':'Lead added');
    }catch(error){
      if(assetId)await mediaAccess('delete',assetId).catch(()=>{});
      if(root.isConnected&&version===token)message(err,error.message || 'Could not save this source.');
    }finally{
      if(root.isConnected&&version===token){busy=false;sub(root,'[data-save]').disabled=false;}
    }
  }
  render();
}
