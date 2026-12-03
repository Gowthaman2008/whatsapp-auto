import {icon} from './icons.js';
export const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const statuses=['Ready','Needs Review','Draft','Approved','Queued','Sent','Failed','Opted Out','Skipped'];
export const pill=(l)=>`<span class="pill st-${h(l.status.toLowerCase().replaceAll(' ','-'))}">${h(l.status)}</span>`;
export function avatar(lead,large=false){
 const c=(lead.category||'').toLowerCase(),id=lead.row||lead.name.length;
 let item='shop',color=['mint','peach','blue','purple','pink'][id%5];
 if(/baby|cloth|fashion|boutique|apparel|t-shirt/.test(c)){item='shirt';if(lead.name==='Krazy Kiddos')color='peach';}
 else if(/acupuncture|medical|clinic|physio|health/.test(c)){item='med';color=id%2?'mint':'pink';}
 else if(/herb|alternative|plant|florist/.test(c)){item='leaf';color='green';}
 else if(/jewel|bridal/.test(c)){item='bag';color='purple';}
 return `<span class="avatar tone-${color} ${large?'large':''}">${icon(item,large?28:21)}</span>`;
}
const action=(key,label,ico,cls='btn secondary')=>`<button type="button" data-action="${key}" class="${cls}">${ico?icon(ico):''}${label}</button>`;
export function region(lead){
 const address=String(lead.address||'');if(!address)return '';
 if(/coimbatore/i.test(address))return 'Coimbatore';
 const parts=address.split(',').map(t=>t.trim()).filter(Boolean);
 return parts.length<3?parts.join(', '):parts.slice(-3,-1).join(', ').replace(/\s+\d{5,6}/g,'');
}
export function safeURL(v){try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return ''}}
export function metricsMarkup(leads,filter){
 const values=[['All','Total leads',leads.length,'users','green'],['Needs Review','Needs review',leads.filter(l=>l.status==='Needs Review').length,'clock','peach'],['Draft','Drafts',leads.filter(l=>l.status==='Draft').length,'pencil','purple'],['Sent','Sent',leads.filter(l=>l.status==='Sent').length,'plane','blue']];
 return values.map(([s,name,num,ico,color])=>`<button class="metric ${filter===s&&s!=='All'?'on':''}" data-metric="${s}"><span class="metric-icon tone-${color}">${icon(ico,21)}</span><span class="metric-text"><span class="metric-value">${num}</span><span class="metric-label">${name}</span></span></button>`).join('');
}
export function headerMarkup(l,tab){
 const city=region(l),sourceCount=l.sources?.length||0;
 return `<div class="detail-head">${action('list','Lead directory','left','mobile-back text-btn')}
  <div class="business-head">${avatar(l,true)}<div class="business-name"><h2>${h(l.name||l.category||'Unnamed lead')}</h2><p>${h(l.category||'Category pending')}</p></div><div class="business-opts">${pill(l)}<button aria-label="Lead options" title="Lead options" class="ic-btn" data-action="options">${icon('more')}</button></div></div>
  <div class="detail-meta">${city?`<span>${icon('pin')}${h(city)}</span>`:''}${l.phone?`<span>${icon('phone')}${h(l.phone)}</span>`:''}${l.rating?`<span>${icon('star')}${h(l.rating)}${l.reviews?` (${h(l.reviews)} ${Number(l.reviews)===1?'review':'reviews'})`:''}</span>`:''}</div></div>
  <div class="tabs" aria-label="Lead sections">${[['pitch','message','Pitch'],['sources','files','Details & sources'],['activity','clock','Activity']].map(([key,ico,name])=>`<button class="tab ${tab===key?'active':''}" aria-current="${tab===key?'page':'false'}" data-tab="${key}">${icon(ico)}${name}${key==='sources'?`<span class="tiny-count">${sourceCount}</span>`:''}</button>`).join('')}</div>`;
}
export function evidenceMarkup(l){
 const ev=l.evidence||[];
 if(!ev.length)return '';
 const keyFor={'Business name':'name','Products':'products','Category':'category','Location':'address','Bio':'bio'};
 const eachSource=e=>e.source||[...(l.sources||[])].reverse().find(s=>s.fields?.[keyFor[e.label]]===e.value);
 const label=s=>typeof s==='string'?s:[s?.name,s?.page?'page '+s.page:'',s?.row?'row '+s.row:''].filter(Boolean).join(' · ');
 const sources=[...new Set(ev.map(e=>label(eachSource(e))).filter(Boolean))];
 return `<div class="evidence"><div class="evidence-title">${icon('shield',16)}Source details used</div><div class="evidence-chips">${ev.map(e=>`<button class="evidence-chip" data-tab="sources" title="${h(e.label)}">${icon(keyFor[e.label]==='name'?'shop':'file',13)}${h(e.value)}</button>`).join('')}</div>${sources.length?`<p class="evidence-source">${h(sources.join(' · '))}</p>`:''}</div>`;
}
export function pitchMarkup(l,settings){
 const frozen=['Queued','Sent','Opted Out','Failed'].includes(l.status),approved=l.status==='Approved';
 const heading=`<div class="section-head">${icon('sparkle')}<h3>Pitch composer</h3><span class="language">${icon('globe')}${h(l.language||settings.language)}</span></div>`;
 if(!l.draft)return heading+`<div class="empty-pitch"><b>${l.status==='Opted Out'?'This contact opted out':'Create a first message'}</b><p>${l.status==='Opted Out'?'View the consent record in lead options.':settings.offer&&settings.service?'Use your offer and verified lead details to draft a short introduction.':'Add your service and offer to draft a personalized WhatsApp message.'}</p>${l.status==='Opted Out'?'':action('generate',settings.offer&&settings.service?'Generate pitch':'Set up your offer','sparkle','btn primary')}</div>${action('attach','Attach a source','clip','text-btn section-link')}`;
 const topLabel=l.status==='Sent'?'Message record':approved?'Approved message':'WhatsApp message';
 const tools=frozen?'':approved? action('edit','Edit','pencil','text-btn'):action('focus','Edit','pencil','text-btn');
 const confirm=l.chatOpened&&l.chatOpened.text===l.draft;
 return heading+`<div class="message-editor"><div class="editor-top"><span>${icon('message')}${topLabel}</span>${tools}</div>
 <textarea rows="4" class="editor-input" id="draft-input" aria-label="Pitch message" maxlength="4096" ${frozen||approved?'readonly':''}>${h(l.draft)}</textarea>
 <div class="editor-foot"><span>${icon('checkcircle')}${h(l.engine||'Saved draft')}</span><span id="char-count">${l.draft.length} characters</span></div></div>
 <div class="draft-actions">${frozen?(l.status==='Queued'?action('queue','View queue','layers','btn secondary'):''):
 approved? action('autosend','Send via WhatsApp','plane','btn primary')+action('enqueue','Add to queue','layers','btn secondary')+(l.instagram?action('instacopy','Copy & Open IG','instagram','btn secondary'):'')+action('handoff','Open wa.me','message','text-btn'):
 action('approve','Approve pitch','check','btn primary')+action('generate','Regenerate','refresh','btn secondary')+(l.instagram?action('instacopy','Copy & Open IG','instagram','btn secondary'):'')+action('skip','Skip','skip','text-btn skip')}</div>
 ${evidenceMarkup(l)}`;
}
export function sourcesMarkup(l){
 const fields=[['Business name',l.name],['Category',l.category],['Business phone',l.phone],['Instagram',l.instagram?'@'+l.instagram.replace(/^@/,''):''],['Rating',l.rating?l.rating+' / 5'+(l.reviews?' · '+l.reviews+' reviews':''):''],['Address',l.address],['Products',l.products],['Profile bio',l.bio],['Source pitch status',l.pitched]];
 return `<div class="section-head"><h3>Business details</h3>${action('attach','Attach source','plus','text-btn')}</div><dl class="fact-grid">${fields.filter(x=>x[1]).map(([a,b])=>`<div class="fact"><dt>${h(a)}</dt><dd>${h(b)}</dd></div>`).join('')}</dl>
 ${safeURL(l.map)?`<a class="text-btn" href="${h(safeURL(l.map))}" target="_blank" rel="noreferrer">${icon('pin',14)}View on Google Maps</a>`:''}<h3 class="subhead">Attached sources</h3>
 ${(l.sources||[]).map((s,i)=>`<button class="source-row" data-source="${i}">${icon(s.type==='Instagram'?'instagram':s.type==='Google Maps'?'pin':'file')}<span><b>${h(s.name||s.type)}</b><small>${h([s.type,s.page?'Page '+s.page:'',s.row?'Row '+s.row:''].filter(Boolean).join(' · '))}</small></span>${icon('right',15)}</button>`).join('')||'<p class="hint">Attach a source to review the details behind this lead.</p>'}
 <div class="draft-actions">${action('consent','Manage WhatsApp consent','shield')}</div>`;
}
export function activityMarkup(l){
 const ev=[...(l.history||[])].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
 return `<h3>Pitch activity</h3>${ev.map(e=>`<div class="history-row">${icon('clock',16)}<div><b>${h(e.title||e.label||e.action||e.event||'Pitch updated')}</b>${e.detail||e.text?`<small>${h(e.detail||e.text)}</small>`:''}</div><time>${h(e.at?new Date(e.at).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'')}</time></div>`).join('')}<div class="history-row">${icon('file',16)}<div><b>${l.sourceFile?'Directory listing imported':'Lead added'}</b><small>${h(l.sourceFile||l.sources?.[0]?.name||'Workspace')}</small></div></div>`;
}
