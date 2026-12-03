import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {standaloneArchive} from '../scripts/standalone.mjs';

test('standalone ZIP indexes each public asset and excludes private runtime data',async()=>{
  const {bytes,index}=await standaloneArchive();
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  for (const path of ['/index.html','/data/directory.json','/data/Business_Directory_Part1.pdf','/vendor/ocr/eng.traineddata.gz']) {
    const [offset,len,method]=index[path],payload=bytes.subarray(offset,offset+len);
    const actual=method===8?inflateRawSync(payload):payload;
    assert.deepEqual(actual,await readFile(new URL('../public'+path,import.meta.url)));
  }
  const tail=bytes.readUInt32LE(bytes.length-6),central=bytes.subarray(tail,bytes.length-22).toString('latin1');
  assert.ok(central.includes('PitchDesk/server/local.js'));
  assert.ok(!central.includes('PitchDesk/.env\x50') && !central.includes('/data-local/'));
});
