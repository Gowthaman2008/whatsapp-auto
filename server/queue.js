// The outer router authenticates the workspace owner and enforces same-origin writes.
// The public webhook has its own HMAC verification and matching phone-number ID.
import { readLimitedBody } from './workspace.js';

const DAY = 86400000;
const json = (data, status = 200) => Response.json(data, {status, headers: {'Cache-Control':'no-store'}});
const query = (db, sql, ...args) => db.prepare(sql).bind(...args);
const clean = (value, max = 500) => String(value ?? '').trim().slice(0,max);
const phoneOK = n => /^[1-9]\d{7,14}$/.test(n);
const changed = r => Number(r.meta?.changes ?? r.changes ?? 0);
const all = async statement => (await statement.all()).results || [];
class Problem extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
function ready(env) {
  return !!(env.DB && env.WA_ACCESS_TOKEN && /^\d+$/.test(env.WA_PHONE_NUMBER_ID || '') &&
    /^\d+$/.test(env.WA_BUSINESS_ACCOUNT_ID || '') && /^[a-z0-9_]+$/.test(env.WA_TEMPLATE_NAME || '') &&
    /^[a-z]{2,3}(_[A-Z]{2})?$/.test(env.WA_TEMPLATE_LANGUAGE || '') &&
    /^v\d+\.\d+$/.test(env.WA_GRAPH_VERSION || '') && Number.isInteger(Number(env.WA_DAILY_LIMIT)) &&
    Number(env.WA_DAILY_LIMIT) > 0 && env.WA_APP_SECRET && env.WA_VERIFY_TOKEN);
}
const waWebReady = env => !!(env.DB && env.waWeb?.status().connected);
const transport = (env, url, init={}) => (env.fetchMeta || fetch)(url, {
  ...init, redirect:'error', signal:AbortSignal.timeout(18000),
  headers:{Authorization:'Bearer '+env.WA_ACCESS_TOKEN, ...init.headers}
});
function graph(env,path) {return 'https://graph.facebook.com/'+env.WA_GRAPH_VERSION+'/'+path;}
async function templateSpec(env) {
  const url=new URL(graph(env,env.WA_BUSINESS_ACCOUNT_ID+'/message_templates'));
  url.search=new URLSearchParams({name:env.WA_TEMPLATE_NAME,fields:'name,status,language,components',limit:'100'});
  const result=await transport(env,url);
  if(!result.ok) {
    const issue=new Problem('Meta could not verify the approved template. Check your token and template settings.',502);
    issue.response=result;
    issue.metaError=(await result.json().catch(()=>({}))).error;
    throw issue;
  }
  const data=await result.json();
  const template=data.data?.find(t=>t.name===env.WA_TEMPLATE_NAME && t.language===env.WA_TEMPLATE_LANGUAGE && t.status==='APPROVED');
  if(!template) throw new Problem('The configured template and language must be approved in WhatsApp Manager.',409);
  const comps=template.components || [];
  const body=comps.find(c=>c.type==='BODY')?.text;
  if(!body || comps.some(c=>!['BODY','FOOTER'].includes(c.type)) || /{{|}}/.test(body.replaceAll('{{1}}','')))
    throw new Problem('Choose an approved text template with a body, an optional footer and at most one business-name placeholder {{1}}.',409);
  const footer=comps.find(c=>c.type==='FOOTER')?.text || '';
  return {name:template.name,language:template.language,body,footer};
}
function renderTemplate(spec,name) {
  return spec.body.replaceAll('{{1}}',()=>name)+(spec.footer?'\n\n'+spec.footer:'');
}
async function recordConsent(db,phone,action,evidence) {
  if(!phoneOK(phone) || !evidence || !['optin','optout'].includes(action))
    throw new Problem('Enter a full international WhatsApp number and the source of consent.');
  const at=Date.now(), stop=action==='optout';
  const saves=[
    query(db,'INSERT INTO wa_contacts(phone,allowed,evidence,recorded_at,opted_out) VALUES(?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET allowed=excluded.allowed,evidence=excluded.evidence,recorded_at=excluded.recorded_at,opted_out=excluded.opted_out',phone,stop?0:1,evidence,at,stop?1:0),
    query(db,'INSERT INTO wa_consent_events(phone,action,evidence,recorded_at) VALUES(?,?,?,?)',phone,action,evidence,at)
  ];
  if(stop) saves.push(query(db,"UPDATE wa_sends SET state='Opted Out',detail='Contact opted out',updated_at=? WHERE phone=? AND state='Queued'",at,phone));
  await db.batch(saves);
}
async function state(env) {
  const waWeb = env.waWeb ? env.waWeb.status() : {available:false,connected:false};
  if(!env.DB) return {configured:false,running:false,records:[],contacts:[],waWeb};
  const [control,records,contacts]=await Promise.all([
    env.DB.prepare('SELECT running,next_at FROM wa_queue_control WHERE id=1').first(),
    all(env.DB.prepare('SELECT id,lead_id,phone,name,state,detail,delivery,updated_at,provider_id,body FROM wa_sends ORDER BY created_at,id')),
    all(env.DB.prepare('SELECT * FROM wa_contacts'))
  ]);
  return {configured:ready(env)||waWebReady(env),running:!!control?.running,nextAt:control?.next_at||0,records,contacts,waWeb};
}
async function enqueue(env,entries) {
  if(!Array.isArray(entries)||!entries.length||entries.length>200) throw new Problem('Choose between 1 and 200 approved pitches.');
  const useWeb = !ready(env) && waWebReady(env);
  const spec = useWeb ? {name:'wa-web',language:'auto',body:''} : await templateSpec(env);
  let count=0;
  const now=Date.now();
  // Validate every approved preview before recording any of them.
  const checked=entries.map((item,index)=>{
    const phone=clean(item.phone,20),name=clean(item.name,150).replace(/\s+/g,' '),leadId=clean(item.leadId,180),draft=clean(item.draft,4096);
    if(!name||!leadId||!phoneOK(phone)||item.approved!==true||!draft) {
      throw new Problem('Review and approve the current message for each recipient.',409);
    }
    if(!useWeb && (renderTemplate(spec,name)!==item.preview || spec.name!==item.template || spec.language!==item.language)) {
      throw new Problem('Review and approve the current template for each recipient.',409);
    }
    return {phone,name,leadId,body:useWeb?draft:item.preview,id:crypto.randomUUID(),at:now+index};
  });
  // UNIQUE(phone) prevents a second first-touch message after retries, edits or branch duplicates.
  const results=await env.DB.batch(checked.map(item=>query(env.DB,`INSERT OR IGNORE INTO wa_sends(id,phone,lead_id,name,body,template_name,language,params,state,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,'Queued',?,? WHERE EXISTS(SELECT 1 FROM wa_contacts WHERE phone=? AND allowed=1 AND opted_out=0)`,
    item.id,item.phone,item.leadId,item.name,item.body,spec.name,spec.language,JSON.stringify(!useWeb && spec.body.includes('{{1}}')?[item.name]:[]),item.at,now,item.phone)));
  results.forEach(r=>{count+=changed(r)});
  return {count,skipped:checked.length-count};
}
function backoff(res,error,attempts,now) {
  const raw=res.headers.get('Retry-After');
  const metaWait=Number(error?.error_data?.retry_after)||0;
  const wait=raw && /^\d+$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:0;
  return now+Math.max(60000,Number.isFinite(wait)?wait:0,metaWait*1000,Math.min(DAY,60000*2**Math.min(10,attempts-1)));
}
function isRateError(error) {
  return [4,17,32,613,80007,130429,131048,131056].includes(Number(error?.code));
}
async function deferRateLimit(db,row,response,error) {
  const next=backoff(response,error,row.attempts,Date.now());
  await db.batch([query(db,'UPDATE wa_queue_control SET next_at=MAX(next_at,?) WHERE id=1',next),
    query(db,`UPDATE wa_sends SET state=CASE WHEN EXISTS(SELECT 1 FROM wa_contacts WHERE phone=? AND opted_out=1) THEN 'Opted Out' ELSE 'Queued' END,
    dispatched_at=0,detail='Meta rate limit. Waiting to retry.',updated_at=? WHERE id=? AND state='Processing'`,row.phone,Date.now(),row.id)]);
}
export async function stepQueue(env) {
  const db=env.DB,now=Date.now(),useWeb=!ready(env)&&waWebReady(env),limit=useWeb?40:Number(env.WA_DAILY_LIMIT);
  // An expired in-flight send is never automatically replayed; its webhook may still reconcile it.
  await query(db,"UPDATE wa_sends SET state='Failed',detail='Outcome unknown. Check WhatsApp before contacting this number.',updated_at=? WHERE state='Processing' AND updated_at<?",now,now-120000).run();
  const row=await query(db,`UPDATE wa_sends SET state='Processing',attempts=attempts+1,updated_at=?
    WHERE id=(SELECT s.id FROM wa_sends s JOIN wa_contacts c ON c.phone=s.phone WHERE s.state='Queued' AND c.allowed=1 AND c.opted_out=0 ORDER BY created_at,id LIMIT 1)
    AND EXISTS(SELECT 1 FROM wa_queue_control WHERE id=1 AND running=1 AND next_at<=?)
    AND NOT EXISTS(SELECT 1 FROM wa_sends WHERE state='Processing')
    AND (SELECT COUNT(*) FROM wa_sends WHERE dispatched_at>=?) < ?
    RETURNING *`,now,now,now-DAY,limit).first();
  if(!row) {
    const budget=await query(db,'SELECT COUNT(*) AS used,MIN(dispatched_at) AS oldest FROM wa_sends WHERE dispatched_at>=?',now-DAY).first();
    if(budget?.used>=limit && budget.oldest) await query(db,'UPDATE wa_queue_control SET next_at=MAX(next_at,?) WHERE id=1',Number(budget.oldest)+DAY+1).run();
    await db.prepare("UPDATE wa_queue_control SET running=0 WHERE NOT EXISTS(SELECT 1 FROM wa_sends WHERE state IN ('Queued','Processing'))").run();
    return;
  }
  const mark=(status,detail)=>query(db,"UPDATE wa_sends SET state=?,detail=?,updated_at=? WHERE id=? AND state='Processing'",status,detail,Date.now(),row.id);
  const consent=await query(db,'SELECT allowed,opted_out FROM wa_contacts WHERE phone=?',row.phone).first();
  if(!consent?.allowed || consent.opted_out) {await mark('Opted Out','Contact opted out').run();return;}
  if(useWeb) {
    await query(db,"UPDATE wa_sends SET dispatched_at=? WHERE id=? AND state='Processing'",Date.now(),row.id).run();
    try {
      const sent=await env.waWeb.sendText(row.phone,row.body);
      const waitMs=15000+Math.floor(Math.random()*25001);
      await db.batch([
        query(db,"UPDATE wa_sends SET state='Sent',provider_id=?,detail='Sent via WhatsApp Web',updated_at=? WHERE id=?",sent.id,Date.now(),row.id),
        query(db,'UPDATE wa_queue_control SET next_at=MAX(next_at,?) WHERE id=1',Date.now()+waitMs)
      ]);
    } catch(err) {
      await mark('Failed',clean(err?.message,200)||'WhatsApp Web could not send this message.').run();
    }
    return;
  }
  // An operator may have edited the approved Meta template since the queue was assembled.
  try {
    const spec=await templateSpec(env);
    if(spec.name!==row.template_name || spec.language!==row.language || renderTemplate(spec,row.name)!==row.body) {
      await mark('Failed','The approved template changed. Review the updated template in WhatsApp Manager.').run();return;
    }
  } catch(e) {
    if(e.response?.status===429 || isRateError(e.metaError)) {
      await deferRateLimit(db,row,e.response,e.metaError);
    } else {
      await mark('Failed','Could not reverify the template with Meta. No message was submitted.').run();
    }
    return;
  }
  const params=JSON.parse(row.params);
  const template={name:row.template_name,language:{code:row.language}};
  if(params.length) template.components=[{type:'body',parameters:params.map(text=>({type:'text',text}))}];
  // Reserve the rolling allowance before an external POST, including if the response is lost.
  await query(db,"UPDATE wa_sends SET dispatched_at=? WHERE id=? AND state='Processing'",Date.now(),row.id).run();
  let response,payload;
  try {
    response=await transport(env,graph(env,env.WA_PHONE_NUMBER_ID+'/messages'),{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',to:row.phone,type:'template',template,biz_opaque_callback_data:row.id})});
    payload=await response.json().catch(()=>({}));
  } catch {await mark('Failed','Outcome unknown. Check WhatsApp Manager before contacting this number.').run();return;}
  const providerId=payload.messages?.[0]?.id;
  if(response.ok && providerId) {
    await query(db,"UPDATE wa_sends SET state=CASE WHEN delivery='failed' THEN 'Failed' ELSE 'Sent' END,provider_id=?,detail=CASE WHEN delivery='failed' THEN detail ELSE '' END,updated_at=? WHERE id=?",providerId,Date.now(),row.id).run();
  } else if(response.status===429 || isRateError(payload.error)) {
    await deferRateLimit(db,row,response,payload.error);
  } else {
    const detail=response.status>=500 || response.ok ? 'Outcome unknown. Check WhatsApp Manager before contacting this number.' :
      'Meta rejected this message (code '+clean(payload.error?.code||response.status,20)+'). Review WhatsApp Manager.';
    await mark('Failed',detail).run();
  }
}
async function verifySignature(request,raw,secret) {
  const sig=request.headers.get('x-hub-signature-256') || '';
  if(!/^sha256=[\da-f]{64}$/i.test(sig)) return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(sig.slice(7).match(/../g),h=>parseInt(h,16));
  return crypto.subtle.verify('HMAC',key,bytes,raw);
}
async function webhook(req,env) {
  if(!env.WA_VERIFY_TOKEN || !env.WA_APP_SECRET || !env.WA_PHONE_NUMBER_ID || !env.DB) return json({error:'Webhook is not configured.'},503);
  if(req.method==='GET') {
    const q=new URL(req.url).searchParams;
    return q.get('hub.mode')==='subscribe' && q.get('hub.verify_token')===env.WA_VERIFY_TOKEN ?
      new Response(q.get('hub.challenge')||'',{headers:{'Content-Type':'text/plain'}}):new Response('Forbidden',{status:403});
  }
  if(req.method!=='POST') return new Response(null,{status:405});
  let raw;
  try {raw=await readLimitedBody(req,1024*1024);} catch {return new Response(null,{status:413});}
  if(!await verifySignature(req,raw,env.WA_APP_SECRET)) return new Response('Invalid signature',{status:403});
  const event=JSON.parse(new TextDecoder().decode(raw));
  for(const entry of event.entry || []) for(const change of entry.changes || []) {
    const payload=change.value;
    if(change.field!=='messages'||String(payload?.metadata?.phone_number_id)!==env.WA_PHONE_NUMBER_ID) continue;
    for(const message of payload.messages || []) {
      const word=clean(message.text?.body || message.button?.text || message.interactive?.button_reply?.title,120).toLowerCase().replace(/[.!]+$/,'').trim();
      if(phoneOK(message.from)&&['stop','unsubscribe','cancel','opt out','opt-out','நிறுத்து','நிறுத்தவும்'].includes(word))
        await recordConsent(env.DB,message.from,'optout','Inbound WhatsApp opt-out · '+clean(message.id,150));
    }
    for(const msg of payload.statuses || []) {
      const ranks={sent:1,delivered:2,read:3,failed:4};
      if(!ranks[msg.status]||!msg.id) continue;
      const at=Number(msg.timestamp)*1000 || Date.now();
      await query(env.DB,`UPDATE wa_sends SET delivery=?,delivery_at=?,updated_at=?,provider_id=?,state=?,
        detail=? WHERE (provider_id=? OR (id=? AND (provider_id IS NULL OR provider_id=?))) AND phone=?
        AND (delivery='' OR (delivery_at<=? AND CASE delivery WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 WHEN 'failed' THEN 4 ELSE 0 END<=?))`,
        msg.status,at,Date.now(),msg.id,msg.status==='failed'?'Failed':'Sent',
        msg.status==='failed'?'Meta reported delivery failure.':'',msg.id,clean(msg.biz_opaque_callback_data,128),msg.id,clean(msg.recipient_id,20),at,ranks[msg.status]).run();
    }
  }
  return json({received:true});
}
export async function handleQueue(req,env) {
  try {
    const path=new URL(req.url).pathname;
    if(path==='/api/whatsapp/webhook') return await webhook(req,env);
    if(path.startsWith('/api/whatsapp-web/')) {
      if(!env.waWeb) throw new Problem('WhatsApp Web session is only available on the local Node.js server.',503);
      if(path==='/api/whatsapp-web/status' && req.method==='GET') return json(env.waWeb.status());
      if(path==='/api/whatsapp-web/connect' && req.method==='POST') return json(await env.waWeb.connect());
      if(path==='/api/whatsapp-web/logout' && req.method==='POST') return json(await env.waWeb.logout());
      if(path==='/api/whatsapp-web/send' && req.method==='POST') {
        if(!env.DB) throw new Problem('Database is unavailable.',503);
        let data;
        try {data=JSON.parse(new TextDecoder().decode(await readLimitedBody(req,512*1024)));}
        catch {throw new Problem('Send a JSON request.');}
        const phone=clean(data.phone,20),leadId=clean(data.leadId,180),name=clean(data.name,150),draft=clean(data.draft,4096);
        if(!phoneOK(phone)||!leadId||!draft) throw new Problem('A valid recipient and approved message are required.');
        const optedOut=await query(env.DB,'SELECT opted_out FROM wa_contacts WHERE phone=?',phone).first();
        if(optedOut?.opted_out) throw new Problem('This contact has opted out.',409);
        const existing=await query(env.DB,'SELECT id,state FROM wa_sends WHERE phone=?',phone).first();
        if(existing) throw new Problem('This number already has a send record ('+existing.state+').',409);
        const sent=await env.waWeb.sendText(phone,draft);
        const now=Date.now();
        await query(env.DB,`INSERT INTO wa_sends(id,phone,lead_id,name,body,template_name,language,params,state,detail,created_at,updated_at,provider_id,dispatched_at)
          VALUES(?,?,?,?,?,?,?,'[]','Sent','Sent via WhatsApp Web',?,?,?,?)`,
          crypto.randomUUID(),phone,leadId,name||phone,draft,'wa-web','auto',now,now,sent.id,now).run();
        return json({sent:true,id:sent.id});
      }
      return json({error:'Route not found.'},404);
    }
    if(path!=='/api/queue') return json({error:'Route not found.'},404);
    if(req.method==='GET') return json(await state(env));
    if(req.method!=='POST') return json({error:'Method not supported.'},405);
    if(!env.DB) return json({error:'Queue storage is not configured.'},503);
    let data;
    try {data=JSON.parse(new TextDecoder().decode(await readLimitedBody(req,2*1024*1024)));}
    catch(e){throw new Problem(e instanceof RangeError?'Queue request too large.':'Send a JSON queue request.',e instanceof RangeError?413:400);}
    const action=data?.action;
    if(action==='consent') {
      await recordConsent(env.DB,clean(data.phone,20),data.choice,clean(data.evidence,800));
      return json({saved:true});
    }
    if(action==='manual') {
      const phone=clean(data.phone,20);
      if(!phoneOK(phone)||!clean(data.leadId)||!clean(data.draft)) throw new Problem('A recipient and approved message are required.');
      const now=Date.now();
      const result=await query(env.DB,`INSERT OR IGNORE INTO wa_sends(id,phone,lead_id,name,body,template_name,language,params,state,detail,created_at,updated_at)
        SELECT ?,?,?,?,?,'','','[]','Sent','Manually confirmed',?,? WHERE NOT EXISTS(SELECT 1 FROM wa_contacts WHERE phone=? AND opted_out=1)`,
        crypto.randomUUID(),phone,clean(data.leadId),clean(data.name),clean(data.draft,4096),now,now,phone).run();
      if(!changed(result)) throw new Problem('This number has opted out or already has a send record. Refresh the queue to review it.',409);
      return json({saved:true});
    }
    if(!ready(env) && !waWebReady(env)) throw new Problem('Connect WhatsApp Web (scan QR) or configure WhatsApp Business Platform first.',503);
    switch(action) {
      case 'template': return json(!ready(env)&&waWebReady(env)?{name:'wa-web',language:'auto',body:'',mode:'wa-web'}:await templateSpec(env));
      case 'enqueue': return json(await enqueue(env,data.entries));
      case 'pause': case 'resume':
        await query(env.DB,'INSERT INTO wa_queue_control(id,running) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET running=excluded.running',action==='resume'?1:0).run();
        return json({running:action==='resume'});
      case 'step': await stepQueue(env);return json(await state(env));
      default: throw new Problem('Unknown queue action.');
    }
  } catch(e) {return json({error:e instanceof Problem?e.message:'The queue service could not complete this request.'},e instanceof Problem?e.status:500);}
}
