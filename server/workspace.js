const json = (body, status = 200) => Response.json(body, {status, headers: {'cache-control':'no-store'}});
const MAX_BYTES = 8 * 1024 * 1024;
const PART_BYTES = 192 * 1024;

export async function readLimitedBody(request, max = MAX_BYTES) {
  if (Number(request.headers.get('content-length')) > max) throw new RangeError('The upload is too large.');
  const chunks = [];
  const reader = request.body?.getReader();
  let length = 0;
  if (reader) {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > max) {
        await reader.cancel();
        throw new RangeError('The upload is too large.');
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  return bytes;
}

export async function workspace(request, db, owner) {
  if (!db) return json({error:'Workspace storage is unavailable. Changes can be kept on this device.'}, 503);
  if (request.method === 'GET') {
    // Both queries describe the same revision even while another device is saving.
    const [meta, parts] = await db.batch([
      db.prepare('SELECT version FROM pitch_workspaces WHERE owner = ?').bind(owner),
      db.prepare('SELECT p.payload FROM pitch_workspace_parts p JOIN pitch_workspaces w ON p.owner=w.owner AND p.state_key=w.state_key WHERE w.owner=? ORDER BY p.part').bind(owner)
    ]);
    if (!meta.results.length) return json({version:0, state:null});
    const decoder = new TextDecoder();
    const payload = parts.results.map(p=>decoder.decode(new Uint8Array(p.payload), {stream:true})).join('') + decoder.decode();
    return json({version:meta.results[0].version, state:JSON.parse(payload)});
  }
  if (request.method !== 'PUT') return json({error:'Use GET or PUT.'}, 405);
  if (!request.headers.get('content-type')?.includes('application/json')) return json({error:'Send JSON.'}, 415);
  let input;
  try { input = JSON.parse(new TextDecoder().decode(await readLimitedBody(request))); }
  catch (e) { return json({error:e instanceof RangeError ? e.message : 'Invalid JSON.'}, e instanceof RangeError ? 413 : 400); }
  if (!Number.isSafeInteger(input?.version) || input.version < 0 || !Array.isArray(input?.state?.leads) ||
      !input.state.settings || typeof input.state.settings !== 'object' || Array.isArray(input.state.settings)) {
    return json({error:'Provide the last workspace version, leads, and settings.'}, 400);
  }
  const bytes = new TextEncoder().encode(JSON.stringify(input.state));
  const stateKey = crypto.randomUUID();
  const changes = [
    db.prepare("INSERT OR IGNORE INTO pitch_workspaces(owner, version, state_key) VALUES(?,0,'')").bind(owner),
    db.prepare('UPDATE pitch_workspaces SET version=version+1, state_key=? WHERE owner=? AND version=?').bind(stateKey, owner, input.version)
  ];
  for (let start = 0; start < bytes.length; start += PART_BYTES) {
    changes.push(db.prepare('INSERT INTO pitch_workspace_parts(owner,state_key,part,payload) SELECT owner,state_key,?,? FROM pitch_workspaces WHERE owner=? AND state_key=?')
      .bind(start / PART_BYTES, bytes.slice(start, start + PART_BYTES).buffer, owner, stateKey));
  }
  changes.push(db.prepare('DELETE FROM pitch_workspace_parts WHERE owner=? AND state_key<>(SELECT state_key FROM pitch_workspaces WHERE owner=?)').bind(owner,owner));
  const result = await db.batch(changes);
  if (!result[1].meta.changes) return json({error:'Another session changed this workspace. Load the current version before saving.'}, 409);
  return json({version:input.version + 1});
}
