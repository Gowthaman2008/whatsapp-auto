import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDatabase } from '../server/sqlite.js';
import { handleQueue } from '../server/queue.js';
import { recipientNumber } from '../public/js/queue.js';

const num=i=>'9198765000'+String(i).padStart(2,'0');
function fixture() {
  const calls=[];
  const env={DB:openDatabase(),WA_ACCESS_TOKEN:'test',WA_PHONE_NUMBER_ID:'123',WA_BUSINESS_ACCOUNT_ID:'456',
    WA_TEMPLATE_NAME:'intro',WA_TEMPLATE_LANGUAGE:'en',WA_GRAPH_VERSION:'v23.0',WA_APP_SECRET:'test-secret',
    WA_VERIFY_TOKEN:'test-verify',WA_DAILY_LIMIT:'25'};
  env.fetchMeta=async(url,init)=>{
    if(String(url).includes('message_templates')) return Response.json({data:[{name:'intro',status:'APPROVED',language:'en',components:[{type:'BODY',text:'Hi {{1}}, would you like a catalog demo?'}]}]});
    calls.push(JSON.parse(init.body));
    return Response.json({messages:[{id:'wamid.'+calls.length}]});
  };
  async function req(action,data={}) {
    const options=action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})}:{};
    const res=await handleQueue(new Request('https://pitchdesk.test/api/queue',options),env);
    return {status:res.status,...await res.json()};
  }
  const entry=i=>({name:'Shop '+i,phone:num(i),leadId:'lead-'+i,template:'intro',language:'en',draft:'An approved draft.',
    approved:true,preview:'Hi Shop '+i+', would you like a catalog demo?'});
  const consent=i=>req('consent',{phone:num(i),choice:'optin',evidence:'Signed test opt-in'});
  const event=async data=>{
    const raw=JSON.stringify({entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'123'},...data}}]}]});
    return handleQueue(new Request('https://pitchdesk.test/api/whatsapp/webhook',{method:'POST',headers:{
      'x-hub-signature-256':'sha256='+createHmac('sha256',env.WA_APP_SECRET).update(raw).digest('hex')},body:raw}),env);
  };
  return {env,calls,req,entry,consent,event};
}
test('recipientNumber validates E.164 numbers and wa.me links',()=>{
  assert.equal(recipientNumber({phone:'123 456 7890'}),'');
  assert.equal(recipientNumber({phone:'+91 98765 00001'}),num(1));
  assert.equal(recipientNumber({whatsapp:'https://wa.me/'+num(1)}),num(1));
});
test('only consented and expressly approved template recipients enter the queue; repeated imports cannot duplicate a send',async t=>{
  const {env,req,entry,consent,calls,event}=fixture();t.after(()=>env.DB.close());
  assert.equal((await req()).configured,true);
  assert.equal((await req('enqueue',{entries:[entry(1)]})).count,0);
  await consent(1);await consent(2);
  assert.equal((await req('enqueue',{entries:[{...entry(1),approved:false}]})).status,409);
  assert.equal((await req('enqueue',{entries:[{...entry(1),preview:'different'}]})).status,409);
  assert.equal((await req('enqueue',{entries:[entry(1),entry(2)]})).count,2);
  assert.equal((await req('enqueue',{entries:[{...entry(1),leadId:'another-branch'}]})).count,0);
  await req('step');assert.equal(calls.length,0);
  await req('resume');await req('step');
  assert.equal(calls.length,1);assert.equal(calls[0].to,num(1));assert.equal(calls[0].type,'template');
  await req('pause');await req('step');assert.equal(calls.length,1);
  await req('resume');await req('step');await req('step');assert.equal(calls.length,2);
  assert.deepEqual((await req()).records.map(r=>r.state),['Sent','Sent']);
  assert.equal((await event({statuses:[{id:'wamid.1',recipient_id:num(1),status:'read',timestamp:100}]})).status,200);
  await event({statuses:[{id:'wamid.1',recipient_id:num(1),status:'sent',timestamp:90}]});
  assert.equal((await req()).records[0].delivery,'read');
});
test('concurrent processors claim one record and signed inbound opt-out prevents a pending dispatch',async t=>{
  const {env,req,consent,entry,event}=fixture();t.after(()=>env.DB.close());
  await consent(1);await consent(2);await req('enqueue',{entries:[entry(1),entry(2)]});await req('resume');
  let release,started;const ready=new Promise(r=>{started=r}),hold=new Promise(r=>{release=r});
  const lookup=env.fetchMeta;let calls=0;env.fetchMeta=async(url,init)=>{if(String(url).includes('message_templates'))return lookup(url,init);calls++;started();await hold;return Response.json({messages:[{id:'unique-id'}]});};
  const sending=req('step');await ready;await req('step');assert.equal(calls,1);
  const invalid=new Request('https://pitchdesk.test/api/whatsapp/webhook',{method:'POST',body:'{}'});
  assert.equal((await handleQueue(invalid,env)).status,403);
  await event({messages:[{from:num(2),id:'s',text:{body:'STOP'}}]});
  release();await sending;await req('step');assert.equal(calls,1);assert.equal((await req()).records[1].state,'Opted Out');
});
test('rate limits back off, ambiguous outcomes are never resent, and the daily limit caps dispatch',async t=>{
  const {env,req,consent,entry}=fixture();t.after(()=>env.DB.close());
  await consent(1);await consent(2);await req('enqueue',{entries:[entry(1),entry(2)]});await req('resume');
  env.WA_DAILY_LIMIT='1';
  const lookup=env.fetchMeta;let hits=0;
  env.fetchMeta=async(url,init)=>{if(String(url).includes('message_templates'))return lookup(url,init);hits++;return Response.json({error:{code:130429}},{status:429,headers:{'Retry-After':'180'}});};
  const before=Date.now();const limited=await req('step');assert.equal(limited.records[0].state,'Queued');assert.ok(limited.nextAt>=before+180000);
  await req('step');assert.equal(hits,1);
  env.DB.prepare('UPDATE wa_queue_control SET next_at=0').run();
  env.fetchMeta=async(url,init)=>{if(String(url).includes('message_templates'))return lookup(url,init);hits++;throw Error('disconnected');};
  const failed=await req('step');assert.equal(failed.records[0].state,'Failed');assert.match(failed.records[0].detail,/Outcome unknown/);
  await req('step');assert.equal(hits,2);assert.equal((await req('enqueue',{entries:[entry(1)]})).count,0);assert.ok((await req()).nextAt>Date.now());
});
test('manual send confirmation reserves the same durable recipient record and honors opt-out',async t=>{
  const {env,req,entry}=fixture();t.after(()=>env.DB.close());
  assert.equal((await req('manual',entry(1))).status,200);
  assert.equal((await req('manual',entry(1))).status,409);
  await req('consent',{phone:num(2),choice:'optout',evidence:'Contact asked to stop'});
  assert.equal((await req('manual',entry(2))).status,409);
});

test('a changed template is never substituted after the owner approves its exact text',async t=>{
  const {env,req,consent,entry,calls}=fixture();t.after(()=>env.DB.close());
  await consent(1);await req('enqueue',{entries:[entry(1)]});await req('resume');
  env.fetchMeta=async url=>{
    assert.match(String(url),/message_templates/);
    return Response.json({data:[{name:'intro',status:'APPROVED',language:'en',components:[{type:'BODY',text:'Updated promotion'}]}]});
  };
  const state=await req('step');
  assert.equal(state.records[0].state,'Failed');assert.match(state.records[0].detail,/template changed/);assert.equal(calls.length,0);
});

test('WhatsApp Web session sends single messages and processes live queue automatically',async t=>{
  const {env,req,consent}=fixture();t.after(()=>env.DB.close());
  delete env.WA_ACCESS_TOKEN;
  const sentMessages=[];
  env.waWeb={
    status:()=>({available:true,connected:true,phone:'916382068495',name:'CREARE MIND'}),
    async sendText(phone,text){sentMessages.push({phone,text});return {id:'waweb.'+sentMessages.length};}
  };
  const sendRes=await handleQueue(new Request('https://pitchdesk.test/api/whatsapp-web/send',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({phone:num(1),leadId:'lead-1',name:'Shop 1',draft:'Hi Shop 1, automated pitch!'})
  }),env);
  assert.equal(sendRes.status,200);
  assert.equal(sentMessages.length,1);
  assert.equal(sentMessages[0].phone,num(1));

  await consent(2);
  const enq=await req('enqueue',{entries:[{name:'Shop 2',phone:num(2),leadId:'lead-2',draft:'Hi Shop 2, queued auto pitch!',approved:true}]});
  assert.equal(enq.count,1);
  await req('resume');
  const stepped=await req('step');
  assert.equal(sentMessages.length,2);
  assert.equal(stepped.records.find(r=>r.phone===num(2))?.state,'Sent');
});
