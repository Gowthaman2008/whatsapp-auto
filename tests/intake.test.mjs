import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mergeImportRows} from '../public/js/intake.js';
import {duplicateOf} from '../public/js/directory.js';

const rows=JSON.parse(await readFile(new URL('../public/data/directory.json',import.meta.url),'utf8'));
const records=rows.map(row=>({row,original:row}));
test('reimport merges all 200 original rows, preserves edited fields, consent and send history',()=>{
  const first=mergeImportRows([],records,duplicateOf);
  assert.equal(first.created,200);
  assert.equal(first.leads.filter(l=>l.status==='Ready').length,146);
  assert.equal(first.leads.filter(l=>l.status==='Needs Review').length,54);
  const lead=first.leads[0];
  lead.name='Corrected display name';lead.status='Sent';lead.draft='My approved draft';
  lead.consent={state:'opted-out'};lead.history=[{id:'manual-confirmation',status:'Sent'}];
  const second=mergeImportRows(first.leads,records,duplicateOf);
  assert.equal(second.created,0);
  assert.equal(second.merged,200);
  assert.equal(second.leads.length,200);
  assert.deepEqual(second.leads[0],lead);
  assert.equal(second.leads[0].sources.length,1);
  assert.equal(second.leads[0].sources[0].row,1);
  assert.equal(second.leads[0].sources[0].fields.name,rows[0].name);
});
test('editing a preview preserves the original evidence and distinguishes two branches',()=>{
  const original={sourceFile:'mock.pdf',sourceId:'pdf-digest',name:'Tee shop',category:'Clothing',address:'First Street',phone:'+1 202 555 0123',row:1,page:2};
  const row={...original,name:'Tee Shop Downtown'};
  const branch={...original,address:'Second Street',row:2};
  const result=mergeImportRows([],[{original,row},{original:branch,row:branch}],duplicateOf);
  assert.equal(result.created,2);
  assert.equal(result.leads[0].sources[0].fields.name,'Tee shop');
  assert.equal(result.leads[0].sources[1].type,'Manual');
  assert.equal(result.leads[0].sources[1].fields.name,'Tee Shop Downtown');
  assert.equal(result.leads[1].sources.length,1);
});
test('explicit preview edits preserve the text and require approval against changed facts',()=>{
  const original=rows[0];
  const existing={...original,id:'saved',status:'Approved',draft:'Previously approved text',history:[{action:'approved'}]};
  const edited={...original,name:'Updated by owner',phone:''};
  const result=mergeImportRows([existing],[{original,row:edited}],duplicateOf);
  assert.equal(result.merged,1);
  assert.equal(result.leads[0].name,'Updated by owner');
  assert.equal(result.leads[0].phone,'');
  assert.equal(result.leads[0].draft,existing.draft);
  assert.equal(result.leads[0].status,'Draft');
  assert.equal(result.leads[0].chatOpened,false);
  assert.equal(result.leads[0].approvedText,'');
  assert.deepEqual(result.leads[0].history[0],existing.history[0]);
  assert.equal(result.leads[0].history[1].title,'Lead details updated');
  assert.equal(existing.name,original.name);
});

test('changes to queued facts leave the frozen recipient and draft intact',()=>{
  const original=rows[0];
  const existing={...original,id:'queued',status:'Queued',draft:'Queued draft',history:[{title:'Queued'}]};
  const edited={...original,name:'Different business'};
  assert.throws(()=>mergeImportRows([existing],[{original,row:edited}],duplicateOf),/queued/);
  assert.equal(existing.status,'Queued');
  assert.equal(existing.name,original.name);
  assert.equal(existing.history.length,1);
  assert.equal(mergeImportRows([existing],[{original,row:original}],duplicateOf).merged,1);
});
