import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/sqlite.js';
import { route } from '../server/worker.js';

const base='https://private.example';
const userHeaders={'oai-authenticated-user-id':'one', 'content-type':'application/json'};
const fetcher=(db,path,init={})=>route(new Request(base+path,{headers:userHeaders,...init}),{DB:db,PITCHDESK_OWNER_ID:'one'}, {});
const state = {settings:{name:'One'},leads:[{id:'1',name:'தமிழ் 👍',source:'📁'.repeat(180000)}]};

test('workspace persists large multilingual state atomically and rejects stale saves',async()=>{
  const db=openDatabase();
  const path='/api/workspace';
  try {
    assert.deepEqual(await (await fetcher(db,path)).json(),{version:0,state:null});
    const put=state=>fetcher(db,path,{method:'PUT',body:JSON.stringify({version:0,state})});
    assert.equal((await put(state)).status,200);
    assert.deepEqual(await (await fetcher(db,path)).json(),{version:1,state});
    assert.equal((await put({...state,leads:[]})).status,409);
    assert.deepEqual(await (await fetcher(db,path)).json(),{version:1,state});
    assert.equal(db.prepare('SELECT COUNT(DISTINCT state_key) AS n FROM pitch_workspace_parts').first('n'),1);
  } finally {db.close();}
});

test('workspace checks owner and origin, while an invalid webhook signature is rejected',async()=>{
  const db=openDatabase(), path='/api/workspace';
  try {
    assert.equal((await fetcher(db,path,{headers:{'oai-authenticated-user-id':'other'}})).status,403);
    const headers={...userHeaders,origin:'https://another.example'};
    assert.equal((await fetcher(db,path,{method:'PUT',headers,body:'{}'})).status,403);
    const fake=new Request(base+'/api/whatsapp/webhook',{method:'POST',body:'{}'});
    const response=await route(fake,{DB:db,WA_APP_SECRET:'test',WA_PHONE_NUMBER_ID:'123',WA_VERIFY_TOKEN:'test-verify'}, {});
    assert.ok([401,403].includes(response.status));
  } finally {db.close();}
});
