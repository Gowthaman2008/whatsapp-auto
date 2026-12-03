import {generatePitch} from './intelligence.js';
import {normalizeInstagram} from './pitch-core.js';

function styles() {
  if (document.getElementById('pd-q-style')) return;
  const el = document.createElement('link');
  el.id = 'pd-q-style';
  el.rel = 'stylesheet';
  el.href = '/css/queue.css';
  document.head.append(el);
}

function importApifyItems(ctx, items) {
  const state = ctx.getState();
  let added = 0;
  for (const item of items) {
    const ig = normalizeInstagram(item.username || item.instagram || item.instagrams?.[0] || item.url || '');
    const name = String(item.fullName || item.title || item.name || ig || '').trim().slice(0, 150);
    if (!ig && !name) continue;
    const existing = state.leads.find(l => (ig && l.instagram === ig) || (name && l.name === name));
    if (existing) {
      if (ig && !existing.instagram) existing.instagram = ig;
      continue;
    }
    const lead = {
      id: 'insta-' + crypto.randomUUID(),
      name: name || '@' + ig,
      category: String(item.businessCategoryName || item.categoryName || item.category || '').trim().slice(0, 120),
      address: String(item.city || item.address || '').trim().slice(0, 200),
      phone: String(item.businessPhoneNumber || item.phone || item.phoneUnformatted || '').trim().slice(0, 40),
      email: String(item.businessEmail || item.email || '').trim().slice(0, 120),
      instagram: ig,
      bio: String(item.biography || item.bio || '').trim().slice(0, 250),
      map: String(item.googleMapsUri || (String(item.url || '').includes('google.com/maps') ? item.url : '')).trim().slice(0, 300),
      status: ig || item.phone || item.businessPhoneNumber ? 'Ready' : 'Needs Review',
      draft: '',
      history: [{ at: new Date().toISOString(), title: 'Imported from Apify', detail: ig ? '@' + ig : name }],
      sources: [{ type: 'Instagram', name: 'Apify Import', fields: { name, instagram: ig } }]
    };
    state.leads.unshift(lead);
    added++;
  }
  if (added) {
    state.selectedId = state.leads[0]?.id;
    ctx.save();
    ctx.render();
  }
  return added;
}

export async function copyAndOpenInstagram(ctx, lead) {
  const handle = normalizeInstagram(lead.instagram);
  if (!handle) throw Error('Add an Instagram handle (@username) to this lead first.');
  if (!String(lead.draft || '').trim()) throw Error('Generate a pitch message before opening Instagram.');
  try { await navigator.clipboard.writeText(lead.draft); } catch {}
  window.open('https://www.instagram.com/' + encodeURIComponent(handle) + '/', '_blank', 'noopener,noreferrer');
  ctx.toast('Pitch copied! Paste and send DM to @' + handle + '.');
}

export function openInstaDM(ctx) {
  styles();
  const state = ctx.getState();
  const h = ctx.h;
  const igLeads = state.leads.filter(l => normalizeInstagram(l.instagram));
  const missingIg = state.leads.filter(l => !normalizeInstagram(l.instagram) && !['Sent', 'Opted Out'].includes(l.status)).slice(0, 12);
  const readyDrafts = igLeads.filter(l => l.draft && !l.instaSent).length;
  const sentCount = igLeads.filter(l => l.instaSent).length;

  ctx.modal('Instagram DM Outreach', `<section id="pd-insta" class="pdq">
    <p>Find Instagram leads via <b>Apify</b>, generate personalized CREARE MIND DMs, and use <b>Copy & Open</b> to send safely with zero ban risk.</p>
    <div class="pdq-stats">
      <div><b>${igLeads.length}</b><span>Instagram IDs</span></div>
      <div><b>${readyDrafts}</b><span>Ready to DM</span></div>
      <div><b>${sentCount}</b><span>DMs Sent</span></div>
    </div>
    <div class="pdq-summary" style="border:1px solid var(--line);border-radius:10px;padding:12px">
      <strong>Discover & Import Leads (Apify)</strong>
      <div class="pdq-actions" style="margin-top:6px">
        <input id="apify-query" type="search" placeholder="e.g. clothing store coimbatore" style="flex:1;min-width:180px;border:1px solid var(--line);border-radius:8px;padding:7px 10px">
        <button type="button" class="btn primary" id="apify-search">Search Apify</button>
        <label class="btn secondary" style="cursor:pointer">Import Apify JSON<input id="apify-file" type="file" accept=".json,application/json" hidden></label>
      </div>
    </div>
    <p role="alert" class="pdq-error" id="insta-err" hidden></p>
    ${igLeads.length ? `<div class="pdq-previews" style="max-height:290px;overflow:auto">
      ${igLeads.map((l, i) => {
        const handle = normalizeInstagram(l.instagram);
        return `<div class="pdq-preview">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div><strong>${h(l.name || '@' + handle)}</strong> <small>@${h(handle)} · ${h(l.category || 'Business')}</small></div>
            <span class="pill ${l.instaSent ? 'st-sent' : l.draft ? 'st-approved' : 'st-ready'}">${l.instaSent ? 'DM Sent' : l.draft ? 'Draft Ready' : 'No Draft'}</span>
          </div>
          ${l.draft ? `<p style="font-size:13px;max-height:76px;overflow:hidden;text-overflow:ellipsis">${h(l.draft)}</p>` : ''}
          <div class="pdq-actions" style="margin-top:8px">
            ${!l.draft ? `<button type="button" class="btn secondary" data-igen="${i}">Generate DM</button>` : ''}
            ${l.draft && !l.instaSent ? `<button type="button" class="btn primary" data-icopy="${i}">Copy & Open Instagram</button><button type="button" class="btn secondary" data-imark="${i}">Mark DM Sent</button>` : ''}
            <button type="button" class="text-btn" data-iselect="${i}">View lead</button>
          </div>
        </div>`;
      }).join('')}
    </div>` : `<div class="pdq-empty"><strong>No Instagram handles yet</strong><p>Upload an Instagram screenshot in <b>Add lead</b>, search via <b>Apify</b> above, or import an Apify JSON file.</p></div>`}
    ${missingIg.length ? `<details><summary style="cursor:pointer;font-size:13px;color:var(--quiet)">Find Instagram IDs for existing leads (${missingIg.length})</summary>
      <div class="pdq-previews" style="margin-top:8px;max-height:180px;overflow:auto">
        ${missingIg.map((l, i) => `<div class="pdq-preview" style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div><strong>${h(l.name)}</strong><br><small>${h(l.address || l.category || '')}</small></div>
          <div class="pdq-actions">
            <a class="btn secondary" href="https://www.google.com/search?q=${encodeURIComponent('site:instagram.com "' + l.name + '" ' + (l.address || ''))}" target="_blank" rel="noopener noreferrer">Find on Google</a>
            <button type="button" class="btn secondary" data-iattach="${i}">Add @handle</button>
          </div>
        </div>`).join('')}
      </div></details>` : ''}
  </section>`);

  const box = document.getElementById('pd-insta');
  const errBox = document.getElementById('insta-err');
  const showErr = msg => { errBox.hidden = false; errBox.textContent = msg; };

  box.querySelector('#apify-search').onclick = async (e) => {
    const btn = e.currentTarget;
    const query = box.querySelector('#apify-query').value.trim();
    if (!query) return showErr('Enter a niche and city to search on Apify.');
    btn.disabled = true; btn.textContent = 'Searching…'; errBox.hidden = true;
    try {
      const res = await fetch('/api/apify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, limit: 15 }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || 'Apify search failed.');
      const count = importApifyItems(ctx, data.leads || []);
      ctx.toast(`Imported ${count} new leads from Apify.`);
      openInstaDM(ctx);
    } catch (err) {
      showErr(err.message);
      btn.disabled = false; btn.textContent = 'Search Apify';
    }
  };

  box.querySelector('#apify-file').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
      const count = importApifyItems(ctx, items);
      ctx.toast(`Imported ${count} new leads from Apify JSON.`);
      openInstaDM(ctx);
    } catch { showErr('Could not read Apify JSON file.'); }
  };

  box.querySelectorAll('[data-igen]').forEach(btn => btn.onclick = async () => {
    const lead = igLeads[Number(btn.dataset.igen)];
    btn.disabled = true; btn.textContent = 'Drafting…';
    try {
      const res = await generatePitch(lead, state.settings, (lead.variant ?? -1) + 1);
      Object.assign(lead, { draft: res.text, evidence: res.evidence, engine: res.engine || 'AI draft', language: state.settings.language, status: 'Draft' });
      ctx.save(); ctx.render(); openInstaDM(ctx);
    } catch (err) { showErr(err.message); btn.disabled = false; btn.textContent = 'Generate DM'; }
  });

  box.querySelectorAll('[data-icopy]').forEach(btn => btn.onclick = async () => {
    try { await copyAndOpenInstagram(ctx, igLeads[Number(btn.dataset.icopy)]); }
    catch (err) { showErr(err.message); }
  });

  box.querySelectorAll('[data-imark]').forEach(btn => btn.onclick = () => {
    const lead = igLeads[Number(btn.dataset.imark)];
    lead.instaSent = true;
    (lead.history ||= []).unshift({ at: new Date().toISOString(), title: 'Instagram DM sent', detail: '@' + normalizeInstagram(lead.instagram) });
    ctx.save(); ctx.render(); openInstaDM(ctx);
    ctx.toast('Marked Instagram DM as sent.');
  });

  box.querySelectorAll('[data-iselect]').forEach(btn => btn.onclick = () => {
    const lead = igLeads[Number(btn.dataset.iselect)];
    ctx.close(); ctx.selectLead(lead.id);
  });

  box.querySelectorAll('[data-iattach]').forEach(btn => btn.onclick = () => {
    const lead = missingIg[Number(btn.dataset.iattach)];
    const val = prompt('Enter Instagram username or URL for ' + lead.name + ':');
    const handle = normalizeInstagram(val);
    if (!handle) return;
    lead.instagram = handle;
    ctx.save(); ctx.render(); openInstaDM(ctx);
    ctx.toast('Added @' + handle);
  });
}
