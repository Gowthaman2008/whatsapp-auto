import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import worker from '../dist/server/index.js';
import {openDatabase} from '../server/sqlite.js';

const db=openDatabase();
const env={DB:db};
const origin='https://owner.example';
const digest=value=>createHash('sha256').update(value).digest('hex');
const get=path=>worker.fetch(new Request(origin+path,{headers:{'oai-authenticated-user-id':'owner'}}),env,{});
try {
  for (const path of ['/','/js/app.js','/js/directory.js','/css/app.css','/data/directory.json','/vendor/ocr/eng.traineddata.gz','/download/PitchDesk.zip']) {
    const response=await get(path);
    assert.equal(response.status,200,path);
    const source=path==='/download/PitchDesk.zip'?'../outputs/PitchDesk.zip':'../public'+(path==='/'?'/index.html':path);
    assert.equal(digest(new Uint8Array(await response.arrayBuffer())),digest(await readFile(new URL(source,import.meta.url))),path);
  }
  assert.deepEqual(await (await get('/api/workspace')).json(),{version:0,state:null});
  assert.deepEqual(await (await get('/api/intelligence-status')).json(),{ai:false,places:false});
  assert.equal((await get('/.env')).status,404);
  console.log('Verified compiled Worker routes, compressed assets, source ZIP and database binding.');
} finally {db.close();}
