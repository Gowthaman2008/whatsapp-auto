function styles() {
  if (document.getElementById('pd-q-style')) return;
  const el = document.createElement('link');
  el.id = 'pd-q-style';
  el.rel = 'stylesheet';
  el.href = '/css/queue.css';
  document.head.append(el);
}

async function botApi(method = 'GET', body = null, jid = '') {
  const url = '/api/bot' + (jid ? '?jid=' + encodeURIComponent(jid) : '');
  const opts = method === 'GET' ? { cache: 'no-store' } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) };
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({ error: 'Bot service unavailable.' }));
  if (!res.ok) throw Error(data.error || 'Bot request failed.');
  return data;
}

export function showWorkspacePage() {
  const ws = document.getElementById('workspace');
  const bp = document.getElementById('bot-page');
  if (ws) ws.hidden = false;
  if (bp) bp.hidden = true;
  document.querySelectorAll('.top-tabs .nav-item').forEach(b => b.classList.toggle('active', b.dataset.action === 'workspace'));
}

export async function openBotPage(ctx, activeJid = '', filterMode = 'all') {
  styles();
  const h = ctx.h;
  let data;
  try { data = await botApi('GET', null, activeJid); }
  catch (e) { ctx.toast(e.message); return; }

  const ws = document.getElementById('workspace');
  const container = document.getElementById('bot-page');
  if (!container) return;
  if (ws) ws.hidden = true;
  container.hidden = false;
  document.querySelectorAll('.top-tabs .nav-item').forEach(b => b.classList.toggle('active', b.dataset.action === 'bot'));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  const { settings, chats, logs = [], messages = [], connected } = data;
  const repliedLogs = logs.filter(l => l.action === 'Replied');
  const avoidedLogs = logs.filter(l => l.action.startsWith('Avoided'));

  // Group logs & chats into one entry per chat (chat-wise), keeping the latest status/reason.
  const chatMap = new Map();
  for (const c of chats) {
    chatMap.set(c.jid, {
      jid: c.jid, phone: c.phone, name: c.name, lastMessage: c.last_message || c.last_reply || '',
      action: c.muted ? 'Avoided · Muted' : c.category === 'business' ? 'Replied' : c.category === 'personal' ? 'Avoided · Personal' : 'Tracked',
      reason: '', updatedAt: c.updated_at, muted: !!c.muted
    });
  }
  for (const l of logs) {
    const prev = chatMap.get(l.jid);
    if (!prev || l.created_at >= prev.updatedAt) {
      chatMap.set(l.jid, {
        jid: l.jid, phone: l.phone || prev?.phone || '', name: l.name || prev?.name || '',
        lastMessage: l.reply ? `Bot: ${l.reply}` : l.message,
        action: l.action, reason: l.reason, updatedAt: l.created_at, muted: prev?.muted || false
      });
    }
  }
  const allThreads = [...chatMap.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const filteredThreads = filterMode === 'replied'
    ? allThreads.filter(t => t.action === 'Replied')
    : filterMode === 'avoided'
      ? allThreads.filter(t => t.action.startsWith('Avoided'))
      : allThreads;
  const selected = allThreads.find(t => t.jid === activeJid) || filteredThreads[0] || null;
  if (selected && !activeJid && messages.length === 0 && chats.some(c => c.jid === selected.jid)) {
    // Load messages for the first chat automatically if none was explicitly clicked yet.
    const fresh = await botApi('GET', null, selected.jid).catch(() => null);
    if (fresh?.messages) messages.push(...fresh.messages);
  }

  container.innerHTML = `
    <section class="hero" aria-label="AI Auto-Reply Bot">
      <div class="hero-art" aria-hidden="true"></div>
      <div class="hero-copy">
        <h1>AI Auto-Reply Bot</h1>
        <p>Monitors incoming WhatsApp messages, reads chat history, replies to business inquiries, and strictly skips groups, communities, saved contacts, and personal chats.</p>
        <div class="hero-actions">
          <button type="button" class="btn primary" id="bot-refresh-top">${ctx.icon('refresh')}Refresh activity</button>
          <button type="button" class="btn white" id="bot-back-ws">${ctx.icon('left')}Back to Workspace</button>
        </div>
      </div>
    </section>

    <section class="metrics" aria-label="Bot totals">
      <button type="button" class="metric ${filterMode === 'all' ? 'on' : ''}" data-bfilter="all">
        <span class="metric-icon tone-green">${ctx.icon('activity', 21)}</span>
        <span class="metric-text"><span class="metric-value">${logs.length}</span><span class="metric-label">Total events</span></span>
      </button>
      <button type="button" class="metric ${filterMode === 'replied' ? 'on' : ''}" data-bfilter="replied">
        <span class="metric-icon tone-blue">${ctx.icon('plane', 21)}</span>
        <span class="metric-text"><span class="metric-value">${repliedLogs.length}</span><span class="metric-label">Bot replied</span></span>
      </button>
      <button type="button" class="metric ${filterMode === 'avoided' ? 'on' : ''}" data-bfilter="avoided">
        <span class="metric-icon tone-peach">${ctx.icon('shield', 21)}</span>
        <span class="metric-text"><span class="metric-value">${avoidedLogs.length}</span><span class="metric-label">Avoided / Ignored</span></span>
      </button>
      <button type="button" class="metric" data-bfilter="all">
        <span class="metric-icon tone-purple">${ctx.icon('users', 21)}</span>
        <span class="metric-text"><span class="metric-value">${chats.length}</span><span class="metric-label">Tracked chats</span></span>
      </button>
    </section>

    ${!connected ? '<p class="pdq-note" style="margin-bottom:16px">WhatsApp Web is currently disconnected. Click <b>Connect WhatsApp</b> in the top-right header to activate live auto-replies.</p>' : ''}

    <div class="desk">
      <section class="panel" style="padding:18px;display:grid;gap:14px;align-content:start">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <h2 style="margin:0;font-size:17px">Chats (${filteredThreads.length})</h2>
          <div class="pdq-switch">
            <button type="button" class="${filterMode === 'all' ? 'current' : ''}" data-bfilter="all">All</button>
            <button type="button" class="${filterMode === 'replied' ? 'current' : ''}" data-bfilter="replied">Replied</button>
            <button type="button" class="${filterMode === 'avoided' ? 'current' : ''}" data-bfilter="avoided">Avoided</button>
          </div>
        </div>
        ${filteredThreads.length ? `<ul class="pdq-list" style="max-height:560px;overflow:auto">
          ${filteredThreads.map(t => {
            const isReplied = t.action === 'Replied';
            const isSelected = selected?.jid === t.jid;
            const time = new Date(t.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            return `<li style="cursor:pointer;align-items:flex-start;padding:12px 10px;border-radius:8px;${isSelected ? 'background:#eef5f0;' : ''}" data-bchat="${h(t.jid)}">
              <div style="gap:3px">
                <strong>${h(t.name || (t.phone ? '+' + t.phone : t.jid))}</strong>
                <small style="color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px">${h(t.lastMessage)}</small>
                <small>${t.reason ? h(t.reason) + ' · ' : ''}${h(time)}</small>
              </div>
              <span class="pill ${isReplied ? 'st-sent' : 'st-needs-review'}" style="white-space:nowrap">${h(t.action)}</span>
            </li>`;
          }).join('')}
        </ul>` : '<div class="pdq-empty"><strong>No chats recorded yet</strong><p>Incoming messages (replied and avoided) will appear here grouped by chat.</p></div>'}
      </section>

      <section class="panel" style="padding:20px;display:grid;gap:16px;align-content:start">
        ${selected ? `<div style="display:grid;gap:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:10px">
            <div>
              <strong style="font-size:16px">${h(selected.name || (selected.phone ? '+' + selected.phone : selected.jid))}</strong>
              <div style="font-size:13px;color:var(--quiet)">${selected.phone ? '+' + h(selected.phone) + ' · ' : ''}${h(selected.action)}${selected.reason ? ' · ' + h(selected.reason) : ''}</div>
            </div>
            <div class="pdq-actions">
              <button type="button" class="btn secondary" id="bot-mute">${selected.muted ? 'Enable Bot for Chat' : 'Mark Personal (Mute Bot)'}</button>
            </div>
          </div>
          <div id="bot-chat-scroll" style="display:flex;flex-direction:column;gap:8px;height:360px;overflow-y:auto;background:var(--wash);padding:14px;border-radius:10px;border:1px solid var(--line)">
            ${messages.length ? messages.map(m => {
              const isCustomer = m.sender === 'customer';
              const time = new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              return `<div style="align-self:${isCustomer ? 'flex-start' : 'flex-end'};max-width:82%;padding:9px 12px;border-radius:12px;background:${isCustomer ? '#ffffff' : '#d9efe3'};border:1px solid var(--line);box-shadow:0 1px 2px #0000000a">
                <div style="font-size:11px;color:var(--quiet);margin-bottom:3px"><b>${isCustomer ? h(selected.name || 'Customer') : m.sender === 'bot' ? 'AI Bot' : 'You'}</b> · ${h(time)}</div>
                <div style="white-space:pre-wrap;color:var(--ink);font-size:14px;line-height:1.45">${h(m.body)}</div>
              </div>`;
            }).join('') : `<div class="pdq-empty"><strong>${h(selected.action)}</strong><p>${h(selected.lastMessage || selected.reason || 'No 1-on-1 message history stored.')}</p></div>`}
          </div>
          <div class="pdq-actions">
            <input id="bot-manual-text" type="text" placeholder="Send a manual reply to this chat…" style="flex:1;min-width:180px;border:1px solid var(--line);border-radius:8px;padding:8px 11px">
            <button type="button" class="btn primary" id="bot-send-manual">Send</button>
          </div>
        </div>` : '<p class="hint">Select a chat on the left to view the full conversation.</p>'}

        <details style="border-top:1px solid var(--line);padding-top:14px"${!selected ? ' open' : ''}>
          <summary style="cursor:pointer;font-weight:600;font-size:15px">Bot Controls, Included/Excluded Numbers & Prompt Builder</summary>
          <form id="bot-settings-form" class="pdq" style="gap:12px;margin-top:12px">
            <div style="display:flex;gap:18px;flex-wrap:wrap">
              <label class="pdq-check"><input type="checkbox" name="enabled" ${settings.enabled ? 'checked' : ''}><span><b>Bot Active (Auto-Reply ON)</b></span></label>
              <label class="pdq-check"><input type="checkbox" name="ignorePersonal" ${settings.ignorePersonal ? 'checked' : ''}><span><b>Skip Personal Chats Automatically</b></span></label>
            </div>
            <p class="hint" style="margin:0">Strict rules always active: <b>Groups & Communities</b> and <b>Saved Contacts</b> are never replied to.</p>
            <label class="pdq-field">Consultation Alert Number (sends time, client details & chat overview when booked)<input name="notifyPhone" value="${h(settings.notifyPhone || '')}" placeholder="e.g. 916382068495" style="font-weight:400;border:1px solid var(--line);border-radius:8px;padding:.55em;background:#fff"></label>
            <label class="pdq-field">Included Numbers — Always Allow Bot Reply (even if saved)<input name="includedPhones" value="${h(settings.includedPhones || '')}" placeholder="e.g. 919876543210, 919123456789" style="font-weight:400;border:1px solid var(--line);border-radius:8px;padding:.55em;background:#fff"></label>
            <label class="pdq-field">Extra Excluded Numbers (comma-separated)<input name="excludedPhones" value="${h(settings.excludedPhones || '')}" placeholder="e.g. 919876543210, 919123456789" style="font-weight:400;border:1px solid var(--line);border-radius:8px;padding:.55em;background:#fff"></label>
            <div style="display:grid;gap:6px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:14px">Bot Sales Instructions (Prompt)</strong>
                <button type="button" class="btn secondary" id="bot-gen-prompt">${ctx.icon('sparkle', 14)}Generate Prompt with Gemini</button>
              </div>
              <input id="bot-prompt-goal" type="text" placeholder="Optional focus (e.g. Focus on e-commerce & WhatsApp automation in Tamil/English)" style="border:1px solid var(--line);border-radius:8px;padding:.5em .65em;font-size:13px">
              <textarea name="instructions" id="bot-instructions" rows="6" style="border:1px solid var(--line);border-radius:8px;padding:.65em;font-size:13px;width:100%">${h(settings.instructions || '')}</textarea>
            </div>
            <div class="pdq-actions"><button type="submit" class="btn primary">Save Bot Settings</button></div>
          </form>
        </details>

        <p role="alert" class="pdq-error" id="bot-err" hidden></p>
      </section>
    </div>
  `;

  const chatScroll = container.querySelector('#bot-chat-scroll');
  if (chatScroll) chatScroll.scrollTop = chatScroll.scrollHeight;

  const errBox = container.querySelector('#bot-err');
  const showErr = msg => { errBox.hidden = false; errBox.textContent = msg; };

  container.querySelector('#bot-back-ws').onclick = () => showWorkspacePage();
  container.querySelector('#bot-refresh-top').onclick = () => openBotPage(ctx, activeJid, filterMode);
  container.querySelectorAll('[data-bfilter]').forEach(btn => {
    btn.onclick = () => openBotPage(ctx, activeJid, btn.dataset.bfilter);
  });
  container.querySelectorAll('[data-bchat]').forEach(row => {
    row.onclick = () => openBotPage(ctx, row.dataset.bchat, filterMode);
  });

  container.querySelector('#bot-gen-prompt').onclick = async (e) => {
    const btn = e.currentTarget;
    const goal = container.querySelector('#bot-prompt-goal').value.trim();
    btn.disabled = true; btn.textContent = 'Generating…';
    try {
      const res = await botApi('POST', { action: 'generate_prompt', goal });
      container.querySelector('#bot-instructions').value = res.prompt || '';
      ctx.toast('Prompt generated! Click Save Bot Settings to apply it.');
    } catch (err) { showErr(err.message); }
    finally { btn.disabled = false; btn.innerHTML = ctx.icon('sparkle', 14) + 'Generate Prompt with Gemini'; }
  };

  container.querySelector('#bot-settings-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await botApi('POST', {
        action: 'save_settings',
        enabled: !!fd.get('enabled'),
        ignorePersonal: !!fd.get('ignorePersonal'),
        excludedPhones: String(fd.get('excludedPhones') || ''),
        includedPhones: String(fd.get('includedPhones') || ''),
        notifyPhone: String(fd.get('notifyPhone') || ''),
        instructions: String(fd.get('instructions') || '')
      });
      ctx.toast('Bot settings saved.');
      openBotPage(ctx, activeJid, filterMode);
    } catch (err) { showErr(err.message); }
  };

  if (selected) {
    container.querySelector('#bot-mute').onclick = async () => {
      try {
        await botApi('POST', { action: 'toggle_mute', jid: selected.jid, muted: !selected.muted, category: !selected.muted ? 'personal' : 'business' });
        ctx.toast(selected.muted ? 'Bot enabled for this chat.' : 'Marked personal — bot muted.');
        openBotPage(ctx, selected.jid, filterMode);
      } catch (err) { showErr(err.message); }
    };
    container.querySelector('#bot-send-manual').onclick = async (e) => {
      const btn = e.currentTarget;
      const input = container.querySelector('#bot-manual-text');
      const text = input.value.trim();
      if (!text) return;
      btn.disabled = true;
      try {
        await botApi('POST', { action: 'send_manual', jid: selected.jid, text });
        input.value = '';
        openBotPage(ctx, selected.jid, filterMode);
      } catch (err) { showErr(err.message); btn.disabled = false; }
    };
  }
}
