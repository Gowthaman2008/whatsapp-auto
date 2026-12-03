import { workspace } from './workspace.js';
import { handleIntelligence } from './intelligence.js';

const WEBHOOK = '/api/whatsapp/webhook';
const json = (error, status) => Response.json({error},{status,headers:{'cache-control':'no-store'}});

async function matchesPassword(request, expected) {
  if (!expected || expected.length < 16) return false;
  const value = request.headers.get('authorization') || '';
  if (!value.startsWith('Basic ')) return false;
  let candidate;
  try { candidate = atob(value.slice(6)); } catch { return false; }
  const hash = value=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const [left,right] = await Promise.all([hash(candidate),hash('owner:'+expected)]);
  let diff = 0;
  const actual = new Uint8Array(left), wanted = new Uint8Array(right);
  for (let i=0;i<actual.length;i++) diff |= actual[i]^wanted[i];
  return diff===0;
}

function loginChallenge() {
  return new Response('Sign in as owner to open PitchDesk.', {status:401,headers:{
    'www-authenticate':'Basic realm="PitchDesk", charset="UTF-8"', 'cache-control':'no-store'
  }});
}

export async function route(request, env, context, local = null) {
  const url = new URL(request.url), path = url.pathname;
  const isApi = path.startsWith('/api/');
  const isWebhook = path===WEBHOOK;
  let owner = local ? local.owner : null;
  if (!isWebhook) {
    if (!local && env.PITCHDESK_HOST==='standalone' && !env.PITCHDESK_ADMIN_PASSWORD) return json('Configure a private owner password before using this deployment.',503);
    if (env.PITCHDESK_ADMIN_PASSWORD) {
      if (!(await matchesPassword(request,env.PITCHDESK_ADMIN_PASSWORD))) return loginChallenge();
      owner = 'owner';
    } else if (!local && env.PITCHDESK_HOST !== 'standalone') {
      owner = request.headers.get('oai-authenticated-user-id');
      if (env.PITCHDESK_OWNER_ID && owner !== env.PITCHDESK_OWNER_ID) return json('Owner access required.',403);
    }
  }
  if (!isApi) {
    if (!['GET','HEAD'].includes(request.method)) return json('Use GET or HEAD.',405);
    return env.ASSETS.fetch(request);
  }
  if (path !== WEBHOOK && !owner) {
    if (path==='/api/intelligence-status') return Response.json({ai:false,places:false});
    return json('Open the private owner workspace for this action.',401);
  }
  if (!isWebhook && !['GET','HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if ((origin && origin!==url.origin && origin!==env.PITCHDESK_PUBLIC_ORIGIN) ||
        request.headers.get('sec-fetch-site')==='cross-site') return json('Use this workspace to make changes.',403);
  }
  try {
    if (path==='/api/workspace') return await workspace(request,env.DB,owner);
    if (path==='/api/queue' || path.startsWith('/api/whatsapp-web/') || isWebhook) {
      const { handleQueue } = await import('./queue.js');
      return await handleQueue(request,env,context);
    }
    if (path==='/api/bot') {
      const { handleBotApi } = await import('./bot.js');
      return await handleBotApi(request,env);
    }
    if (['/api/maps','/api/screenshot','/api/pitch','/api/apify','/api/intelligence-status'].includes(path)) {
      return await handleIntelligence(request, env);
    }
    return json('Unknown route.',404);
  } catch { return json('The service could not complete this request. Check the server configuration.',503); }
}

export default {fetch: (request, env, ctx) => route(request,env,ctx)};
