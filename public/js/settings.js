const zipLink = '<a class="btn secondary" href="/download/PitchDesk.zip" download>Download standalone app</a>';

function selectField(name, label, values, selected) {
  return `<label class="field">${label}<select name="${name}">${values.map(value =>
    `<option${selected === value ? ' selected' : ''}>${value}</option>`
  ).join('')}</select></label>`;
}

async function updateConnections(element) {
  async function read(path) {
    try {
      const res = await fetch(path, {cache: 'no-store', signal: AbortSignal.timeout(5000)});
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }
  const [intelligence, queue] = await Promise.all([read('/api/intelligence-status'), read('/api/queue')]);
  if (!element.isConnected) return;
  for (const [key, flag] of [['ai', intelligence?.ai], ['places', intelligence?.places], ['whatsapp', queue?.configured]]) {
    const badge = element.querySelector(`[data-connection="${key}"]`);
    badge.textContent = typeof flag !== 'boolean' ? 'Unavailable' : flag ? 'Configured' : 'Not configured';
    badge.className = 'pill ' + (flag ? 'st-approved' : 'st-ready');
  }
}

function connections(ctx) {
  return [
    ['ai', 'sparkle', 'Gemini AI', 'Vision extraction and AI-assisted drafts'],
    ['places', 'pin', 'Google Places', 'Business details from supported Maps links'],
    ['whatsapp', 'message', 'WhatsApp Business Platform', 'Approved templates and delivery updates']
  ].map(([key, icon, label, detail]) => `<div class="source-row">${ctx.icon(icon)}<div><b>${label}</b><small>${detail}</small></div>
    <span class="pill" data-connection="${key}">Checking…</span></div>`).join('');
}

export function openSettings(ctx, afterSave = null, reason = '') {
  const s = ctx.getState().settings, h = ctx.h;
  const generating = typeof afterSave === 'function';
  ctx.modal('Pitch settings', `<section id="pitch-settings">
    ${reason ? `<p class="notice">${h(reason)}</p>` : ''}
    <form id="sender-form">
      <div class="field-grid">
        <label class="field">Your name<input name="name" autocomplete="given-name" maxlength="65" value="${h(s.name || '')}"></label>
        <label class="field">Company<input name="company" autocomplete="organization" maxlength="80" value="${h(s.company || '')}"></label>
        <label class="field full">Service<input name="service" maxlength="140" placeholder="e.g. WhatsApp catalog setup" value="${h(s.service || '')}" ${generating ? 'required' : ''}></label>
        <label class="field full">Offer<textarea name="offer" rows="2" maxlength="200" placeholder="What can you offer this business?" ${generating ? 'required' : ''}>${h(s.offer || '')}</textarea>
          <small class="hint">Complete your service and offer to generate a pitch.</small></label>
        <label class="field full">Proof or portfolio link <input name="proof" type="url" maxlength="240" placeholder="https://" value="${h(s.proof || '')}"></label>
        ${selectField('tone', 'Message tone', ['Friendly', 'Professional', 'Direct'], s.tone)}
        ${selectField('language', 'Preferred language', ['English', 'Tamil', 'Tanglish'], s.language)}
      </div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn primary">${generating ? 'Save and continue' : 'Save settings'}</button>
      </div>
    </form>
    <div class="guide">
      <h3>Integrations</h3>${connections(ctx)}
      <h3>Delivery</h3>
      <div class="source-row">${ctx.icon('message')}<div><b>Individual chats</b><small>Open approved messages directly in WhatsApp.</small></div></div>
      <div class="source-row">${ctx.icon('layers')}<div><b>Send queue</b><small>Live WhatsApp Business queue. Manage bulk sending in Send queue.</small></div></div>
      <h3>Workspace</h3><p>${h(ctx.storageStatus?.() || 'This browser')}. Your workspace export includes lead details, settings and pitch history. Keep original screenshots separately.</p>
      <div class="draft-actions"><button type="button" class="btn secondary" data-export>Export workspace</button>${zipLink}</div>
      <button type="button" class="menu-row" data-guide>${ctx.icon('book')}<span><b>Setup guide</b><small>Local installation and optional integrations</small></span></button>
    </div>
  </section>`);
  const section = document.getElementById('pitch-settings');
  const form = section.querySelector('form');
  section.querySelector('[data-cancel]').onclick = () => ctx.close();
  section.querySelector('[data-guide]').onclick = () => openGuide(ctx);
  section.querySelector('[data-export]').onclick = () => {
    const blob = new Blob([JSON.stringify(ctx.getState(), null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'PitchDesk-workspace.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  form.addEventListener('input', event => event.target.setCustomValidity?.(''));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const values = Object.fromEntries([...data].map(([key, value]) => [key, String(value).trim()]));
    for (const key of ['service','offer']) {
      if (generating && !values[key]) form.elements[key].setCustomValidity('Enter your ' + key + ' before generating a pitch.');
    }
    if (values.proof) {
      try {
        const url = new URL(values.proof);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw Error();
      } catch { form.elements.proof.setCustomValidity('Enter a public http or https link.'); }
    }
    if (!form.reportValidity()) return;
    try {
      Object.assign(ctx.getState().settings, values);
      await ctx.save(); ctx.close(); ctx.render();
      if (generating) await afterSave();
      else ctx.toast('Pitch settings saved.');
    } catch (error) { ctx.toast(error.message || 'Could not save pitch settings.'); }
  });
  updateConnections(section);
}

export function openMode(ctx) {
  ctx.modal('WhatsApp delivery mode', `<div class="guide">
    <p>PitchDesk is running in <b>production mode</b>.</p>
    <p><b>Individual chats:</b> Approved pitches open directly in WhatsApp (<code>wa.me</code>) and are recorded after you confirm sending.</p>
    <p><b>Live queue:</b> Bulk template messages are sent via the WhatsApp Business Platform to opted-in contacts.</p>
    <div class="modal-actions"><button type="button" class="btn primary" data-action="close">Done</button></div></div>`);
}

export function openGuide(ctx) {
  ctx.modal('Setup guide', `<article class="guide">
    <h3 style="margin-top:0">Workflow</h3>
    <p>Import a PDF directory or add a lead from a Google Maps link or Instagram screenshot. Confirm the details you want to use. Complete your service and offer in Settings, generate a draft with Gemini AI, review its evidence, and approve the message.</p>
    <p>The standalone app includes PDF parsing, English screenshot OCR, and built-in drafts in English, Tamil, and Tanglish as fallbacks. A Maps link with missing details stays attached for manual review.</p>
    <h3>Send messages</h3>
    <p>For individual outreach, approve a draft and click <b>Open in WhatsApp</b>. Send the message in WhatsApp, then return to confirm it.</p>
    <p>For bulk sending, configure the WhatsApp Business Platform, record each contact’s verified opt-in, and queue approved templates in <b>Send queue</b>.</p>
    <h3>Run on your computer</h3>
    <p>Download and extract PitchDesk. Install Node.js 24 or later. Open a terminal in the extracted folder, run <code>npm start</code>, and visit <code>http://127.0.0.1:3000</code>. The local server stores leads and history in SQLite.</p>
    ${zipLink}
    <h3>Add provider credentials</h3>
    <p>Copy <code>.env.example</code> to <code>.env</code> in the project folder. Add the values you need, then restart the server. For hosted deployments, use encrypted server secrets.</p>
    <details><summary><b>Gemini AI drafting and screenshot vision</b></summary><p>Set <code>GEMINI_API_KEY</code> to your Google AI Studio / Gemini API key. Optionally set <code>GEMINI_MODEL</code> (the default is <code>gemini-3.5-flash-lite</code>). Configured vision sends the reduced screenshot to Gemini. Drafting sends your pitch settings and selected business facts.</p></details>
    <details><summary><b>Official Google Places lookups</b></summary><p>Enable billing and Places API (New) in Google Cloud. Create a key restricted to Places API (New) and set <code>GOOGLE_PLACES_API_KEY</code>. Paste a supported Maps link in Add lead, then review the business match.</p></details>
    <details><summary><b>WhatsApp Business Platform</b></summary>
      <p>Register a sender phone in Meta, grant the system user messaging and management access, and obtain approval for a text template in your sending language.</p>
      <p>Set <code>WA_ACCESS_TOKEN</code>, <code>WA_PHONE_NUMBER_ID</code>, <code>WA_BUSINESS_ACCOUNT_ID</code>, <code>WA_GRAPH_VERSION</code>, <code>WA_TEMPLATE_NAME</code>, and <code>WA_TEMPLATE_LANGUAGE</code>. Set <code>WA_DAILY_LIMIT</code> at or below your available rolling 24-hour allowance.</p>
      <p>Set <code>WA_APP_SECRET</code> and <code>WA_VERIFY_TOKEN</code>. Configure an externally reachable HTTPS callback at <code>/api/whatsapp/webhook</code>, subscribe to <code>messages</code>, and subscribe the app to your WhatsApp Business Account. Use the standalone HTTPS deployment if the host requires sign-in on the callback.</p>
      <p>In Live queue, record each contact’s actual WhatsApp opt-in, review each personalized template, and approve it for queuing. A directory link alone provides no consent. Keep the workspace open while the queue runs. See <code>docs/whatsapp.md</code> in the download for approved template formats and delivery tracking.</p>
    </details>
    <p class="hint">The download includes installation instructions, provider setup, and tests. Run <code>npm ci</code> and <code>npm test</code> to check your installation.</p>
  </article>`);
}
