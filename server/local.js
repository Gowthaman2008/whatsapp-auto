import { createServer } from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { route } from './worker.js';
import { openDatabase } from './sqlite.js';
import { assetHeaders } from './assets.js';
import { createWhatsAppWeb } from './whatsapp-web.js';
import { handleIncomingMessage } from './bot.js';

const options = process.argv.slice(2);
const arg = (name, fallback) => options.includes(name) ? options[options.indexOf(name)+1] : fallback;
const host = arg('--host', process.env.HOST || '127.0.0.1');
const port = Number(arg('--port',process.env.PORT || 3000));
const loopback = name=>['localhost','::1','127.0.0.1','[::1]'].includes(name);
const root = fileURLToPath(new URL('../public/', import.meta.url));
const dbPath=process.env.PITCHDESK_DATABASE || fileURLToPath(new URL('../data-local/pitchdesk.sqlite', import.meta.url));
const db=openDatabase(dbPath);
const waAuthDir=fileURLToPath(new URL('../data-local/wa-auth', import.meta.url));
const waWeb=createWhatsAppWeb(waAuthDir);
const password=process.env.PITCHDESK_ADMIN_PASSWORD;
if (password && password.length<16) throw new Error('PITCHDESK_ADMIN_PASSWORD requires 16 or more characters.');
const managedPreview=options.includes('--strictPort') || process.env.SITES_MANAGED_LINUX_CONTAINER==='1';
if (!loopback(host) && !password && !managedPreview) throw new Error('Configure a private owner password before binding a public interface.');
if (!loopback(host) && !password && (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || process.env.GOOGLE_PLACES_API_KEY || process.env.APIFY_API_TOKEN || process.env.WA_ACCESS_TOKEN)) {
  throw new Error('Configure PITCHDESK_ADMIN_PASSWORD before exposing a server with live credentials.');
}
const assets={async fetch(req) {
  let path;
  if (new URL(req.url).pathname==='/download/PitchDesk.zip') {
    const headers={'Content-Type':'application/zip','Content-Disposition':'attachment; filename="PitchDesk.zip"','Cache-Control':'private, no-cache'};
    if (req.method==='HEAD') return new Response(null,{headers});
    const {standaloneArchive}=await import('../scripts/standalone.mjs');
    return new Response((await standaloneArchive()).bytes,{headers});
  }
  try { path=decodeURIComponent(new URL(req.url).pathname); } catch { return new Response('Invalid URL',{status:400}); }
  path=path==='/' ? '/index.html' : path;
  const resolved=resolve(root, '.'+path);
  if (!resolved.startsWith(resolve(root)+sep) || path.split('/').some(name=>name.startsWith('.'))) return new Response('Missing file',{status:404});
  try {
    const target=await realpath(resolved);
    if (!target.startsWith(resolve(root)+sep) || !(await stat(target)).isFile()) return new Response('Missing file',{status:404});
    return new Response(req.method==='HEAD' ? null : await readFile(target),{headers:assetHeaders(path)});
  } catch { return new Response('Missing file',{status:404}); }
}};
const env={...process.env,DB:db,ASSETS:assets,PITCHDESK_HOST:'standalone',waWeb};
waWeb.setMessageHandler(event => handleIncomingMessage(env, event).catch(() => {}));
const context={waitUntil(promise) { Promise.resolve(promise).catch(()=>console.warn('A background task did not complete.')); }};
const server=createServer(async (incoming,out)=>{
  try {
    const authority=incoming.headers.host||'localhost';
    const incomingURL=new URL(incoming.url,'http://'+authority);
    if (loopback(host) && !loopback(incomingURL.hostname) && !password) {
      out.writeHead(403); out.end('Use a loopback address to open PitchDesk.'); return;
    }
    const canonical=process.env.PITCHDESK_PUBLIC_ORIGIN ? new URL(process.env.PITCHDESK_PUBLIC_ORIGIN) : null;
    if (canonical) { incomingURL.protocol=canonical.protocol; incomingURL.host=canonical.host; }
    const headers=new Headers();
    for (const [key,value] of Object.entries(incoming.headers)) if (value!==undefined && !key.startsWith('oai-')) headers.set(key,Array.isArray(value)?value.join(','):value);
    const init={method:incoming.method,headers};
    if (!['GET','HEAD'].includes(incoming.method)) {
      const max=9*1024*1024;
      if (Number(headers.get('content-length') || 0)>max) {out.writeHead(413);out.end('Upload too large');return;}
      const data=[];
      let length=0;
      for await (const chunk of incoming) {
        length+=chunk.length;
        if (length>max) {out.writeHead(413);out.end('Upload too large');return;}
        data.push(chunk);
      }
      init.body=Buffer.concat(data);
    }
    const req=new Request(incomingURL,init);
    const isLocal=loopback(host) && loopback(incomingURL.hostname);
    const result=await route(req,env,context,{owner:isLocal ? 'owner' : null});
    out.writeHead(result.status,Object.fromEntries(result.headers));
    out.end(incoming.method==='HEAD' ? undefined : Buffer.from(await result.arrayBuffer()));
  } catch { if (!out.headersSent) out.writeHead(400); out.end('The request could not be read.'); }
});
server.listen(port,host,()=>console.log('PitchDesk listening on http://'+host+':'+port));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.close(()=>{waWeb.close().finally(()=>{db.close();process.exit(0);});}));
