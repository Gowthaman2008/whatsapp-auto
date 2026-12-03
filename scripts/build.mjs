import {build} from 'esbuild';
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {standaloneArchive,projectRoot} from './standalone.mjs';

const {bytes,index}=await standaloneArchive();
await mkdir(join(projectRoot,'dist/server'),{recursive:true});
await mkdir(join(projectRoot,'dist/.openai'),{recursive:true});
const source=`
import {route} from './server/worker.js';
import {assetHeaders} from './server/assets.js';
const base64=${JSON.stringify(bytes.toString('base64'))};
const index=${JSON.stringify(index)};
function decode(encoded) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
  const binary=atob(encoded), bytes=new Uint8Array(binary.length);
  for(let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
  return bytes;
}
// Decode only the requested asset; the complete archive is opened on download.
function readPacked(start,length) {
  const startChar=Math.floor(start/3)*4;
  const encoded=base64.slice(startChar,Math.ceil((start+length)/3)*4);
  return decode(encoded).subarray(start%3,start%3+length);
}
const assets={async fetch(request) {
  const path=new URL(request.url).pathname, head=request.method==='HEAD';
  if(path==='/download/PitchDesk.zip') return new Response(head?null:decode(base64),{headers:{
    'Content-Type':'application/zip','Content-Disposition':'attachment; filename="PitchDesk.zip"',
    'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'
  }});
  const key=path==='/'?'/index.html':path;
  const item=Object.hasOwn(index,key)&&index[key];
  if(!item) return new Response('File not found.',{status:404});
  const headers=assetHeaders(key);
  if(head) return new Response(null,{headers});
  const [start,length,method]=item;
  const data=readPacked(start,length);
  if(!method) return new Response(data,{headers});
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream,{headers});
}};
export default {fetch(request,env,ctx){return route(request,{...env,ASSETS:assets},ctx)}};
`;
await build({stdin:{contents:source,resolveDir:projectRoot,sourcefile:'hosted.js'},bundle:true,
  platform:'browser',target:'es2022',format:'esm',minify:true,legalComments:'none',
  outfile:join(projectRoot,'dist/server/index.js')});
await cp(join(projectRoot,'.openai/hosting.json'),join(projectRoot,'dist/.openai/hosting.json'));
const migrations=join(projectRoot,'migrations');
const names=(await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort();
const journal={version:'7',dialect:'sqlite',entries:[]};
await mkdir(join(projectRoot,'dist/drizzle/meta'),{recursive:true});
for (const [idx,name] of names.entries()) {
  const sql=await readFile(join(migrations,name),'utf8');
  // Sites reads Drizzle migration statements individually, while local SQLite
  // applies the exact same statements transactionally with its migration ledger.
  const withBreakpoints=sql.replace(/;\s*\n(?=CREATE |ALTER |DROP )/gi,';\n--> statement-breakpoint\n');
  await writeFile(join(projectRoot,'dist/drizzle',name),withBreakpoints);
  journal.entries.push({idx,version:'6',when:1780000000000+idx,tag:name.replace(/\.sql$/,''),breakpoints:true});
}
await writeFile(join(projectRoot,'dist/drizzle/meta/_journal.json'),JSON.stringify(journal,null,2)+'\n');
await mkdir(join(projectRoot,'outputs'),{recursive:true});
await writeFile(join(projectRoot,'outputs/PitchDesk.zip'),bytes);
console.log('Built deployable Worker, database migrations and standalone ZIP.');
