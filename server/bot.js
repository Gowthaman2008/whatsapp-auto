const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const clean = (v, max = 1000) => String(v ?? '').trim().slice(0, max);

export const DEFAULT_BOT_INSTRUCTIONS = `You are the official WhatsApp AI sales assistant for CREARE MIND – Studio & Digital Engineering (https://www.crearemind.in, WhatsApp: +91 63820 68495, Founder: Gowthaman).
Services: Websites, Android & iOS Apps, E-commerce, Custom Software, UI/UX, SaaS, API Integrations, AI Chatbots, WhatsApp Automation, AI Voice Agents, Business Process Automation, Billing & POS / GST / Inventory / CRM & ERP Systems, SEO, Social Media & Digital Marketing.
Rules:
- Read the full previous chat history before classifying or replying.
- If the message/chat is personal (friends, family, casual errands, or anything unrelated to business/digital services), classify as "personal" and reply naturally and warmly.
- If they ask to stop or opt out, classify as "optout" and leave reply empty.
- If it is a business inquiry or reply to our pitch, classify as "business" and reply helpfully in the same language they used (English, Tamil, or Tanglish).
- Never invent fixed prices or discounts; explain that quotations are customized based on requirements and offer a quick consultation.`;

export async function getBotSettings(db) {
  let row = await db.prepare('SELECT * FROM wa_bot_settings WHERE id=1').first();
  if (!row) {
    await db.prepare('INSERT OR IGNORE INTO wa_bot_settings(id,enabled,ignore_personal,excluded_phones,instructions,updated_at) VALUES(1,1,0,?,?,?)')
      .bind('', DEFAULT_BOT_INSTRUCTIONS, Date.now()).run();
    row = await db.prepare('SELECT * FROM wa_bot_settings WHERE id=1').first();
  }
  return {
    enabled: !!row?.enabled,
    ignorePersonal: !!row?.ignore_personal,
    excludedPhones: row?.excluded_phones || '',
    includedPhones: row?.included_phones || '',
    notifyPhone: row?.notify_phone || '',
    instructions: row?.instructions || DEFAULT_BOT_INSTRUCTIONS
  };
}

export async function recordBotMessage(db, { id, jid, phone, pushName, sender, body, timestamp }) {
  const at = Number(timestamp) || Date.now();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO wa_bot_messages(id,jid,sender,body,created_at) VALUES(?,?,?,?,?)')
      .bind(id || crypto.randomUUID(), jid, sender, clean(body, 4000), at),
    db.prepare(`INSERT INTO wa_bot_chats(jid,phone,name,last_message,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(jid) DO UPDATE SET name=CASE WHEN excluded.name<>'' THEN excluded.name ELSE wa_bot_chats.name END,
      last_message=excluded.last_message, updated_at=excluded.updated_at`)
      .bind(jid, phone || '', clean(pushName, 120), clean(body, 300), at)
  ]);
}

async function classifyAndReply(env, history, settings) {
  if (!env.GEMINI_API_KEY) return { error: 'GEMINI_API_KEY is not set in .env' };
  const model = encodeURIComponent(env.GEMINI_MODEL || 'gemini-3.5-flash-lite');
  const transcript = history.map(m => `${m.sender === 'customer' ? 'Customer' : 'You/Bot'}: ${m.body}`).join('\n');
  const systemPrompt = `${settings.instructions || DEFAULT_BOT_INSTRUCTIONS}
Analyze the conversation history and the latest Customer message.
${!settings.ignorePersonal ? 'OVERRIDE: Personal-chat replies are ENABLED. Even if classification is "personal", you MUST write a friendly, natural reply in the same language—NEVER return an empty reply for personal messages.' : ''}
Return JSON with:
- "classification": "business" | "personal" | "optout"
- "reason": short 3-8 word reason
- "reply": ${settings.ignorePersonal ? 'if classification is "business", write a natural, concise WhatsApp reply (no markdown asterisks, no invented prices); if "personal" or "optout", return "".' : 'if classification is "business" or "personal", write a natural, friendly, concise WhatsApp reply matching the conversation and language (no markdown asterisks, no invented prices); if "optout", return "".'}
- "consultationBooked": true ONLY if the customer has just confirmed/agreed to a specific consultation date or time in this conversation; otherwise false.
- "clientDetails": if classification is "business", summarize whatever is known so far (client name, business name, service needed, budget/timeline, or "Not shared yet"); otherwise "".
- "consultationTime": if consultationBooked is true, the agreed consultation date/time (e.g. "Today at 6:00 PM"); otherwise "".
- "chatOverview": if classification is "business", a 1-2 sentence overview of the conversation so far; otherwise "".`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: `Conversation history:\n${transcript}` }] }],
    generationConfig: {
      maxOutputTokens: 1200,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          classification: { type: 'STRING' },
          reason: { type: 'STRING' },
          reply: { type: 'STRING' },
          consultationBooked: { type: 'BOOLEAN' },
          clientDetails: { type: 'STRING' },
          consultationTime: { type: 'STRING' },
          chatOverview: { type: 'STRING' }
        },
        required: ['classification', 'reason', 'reply', 'consultationBooked', 'clientDetails', 'consultationTime', 'chatOverview']
      }
    }
  });

  let res;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: payload,
      signal: AbortSignal.timeout(25000)
    });
    if (res.ok || (res.status !== 429 && res.status < 500)) break;
    await new Promise(r => setTimeout(r, 1500));
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    return { error: `Gemini HTTP ${res.status}: ${clean(errBody?.error?.message || 'Request failed', 140)}` };
  }
  const data = await res.json();
  const raw = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  try { return JSON.parse(raw); } catch { return { error: 'Gemini returned incomplete JSON' }; }
}

async function logBotEvent(db, { jid, phone, name, message, action, reason, reply = '' }) {
  await db.prepare('INSERT INTO wa_bot_logs(id,jid,phone,name,message,action,reason,reply,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), jid, phone || '', clean(name, 120), clean(message, 400), action, clean(reason, 200), clean(reply, 500), Date.now()).run();
}

export async function handleIncomingMessage(env, event) {
  if (!env.DB || !event?.jid || !event?.text) return { handled: false };
  const jid = String(event.jid);
  if (jid.endsWith('@g.us') || jid.includes('@broadcast') || jid.endsWith('@newsletter') || event.isGroup) {
    if (event.isRealtime && !event.fromMe) {
      await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName || 'Group / Community', message: event.text, action: 'Avoided · Group/Community', reason: 'Strict rule: never reply in groups or communities' });
    }
    return { handled: false, reason: 'Group or community ignored' };
  }
  const settings = await getBotSettings(env.DB);
  const included = new Set(settings.includedPhones.split(/[\s,;]+/).map(s => s.replace(/\D/g, '')).filter(Boolean));
  const isIncluded = !!(event.phone && included.has(event.phone));

  if (env.waWeb?.isSavedContact?.(jid, event.phone) && !isIncluded) {
    if (event.isRealtime && !event.fromMe) {
      await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Saved Contact', reason: 'Strict rule: never reply to saved contacts' });
    }
    return { handled: false, reason: 'Saved contact ignored' };
  }
  await recordBotMessage(env.DB, {
    id: event.id,
    jid: event.jid,
    phone: event.phone,
    pushName: event.fromMe ? '' : event.pushName,
    sender: event.fromMe ? 'owner' : 'customer',
    body: event.text,
    timestamp: event.timestamp
  });

  if (!event.isRealtime || event.fromMe) return { handled: false };

  if (!settings.enabled) {
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Bot Paused', reason: 'AI Auto-Reply is turned OFF' });
    return { handled: false, reason: 'Bot disabled' };
  }

  const excluded = new Set(settings.excludedPhones.split(/[\s,;]+/).map(s => s.replace(/\D/g, '')).filter(Boolean));
  if (event.phone && excluded.has(event.phone)) {
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Excluded', reason: 'Number is in Excluded / Personal list' });
    return { handled: false, reason: 'Excluded number' };
  }

  const chat = await env.DB.prepare('SELECT muted,category,notified FROM wa_bot_chats WHERE jid=?').bind(event.jid).first();
  if (chat?.muted) {
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Muted', reason: 'Chat is muted or marked personal' });
    return { handled: false, reason: 'Chat muted' };
  }

  const rows = (await env.DB.prepare('SELECT sender,body,created_at FROM wa_bot_messages WHERE jid=? ORDER BY created_at DESC LIMIT 12').bind(event.jid).all()).results || [];
  const history = [...rows].reverse();

  const decision = await classifyAndReply(env, history, settings);
  if (!decision || decision.error) {
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · AI Unavailable', reason: decision?.error || 'Gemini API request failed' });
    return { handled: false, reason: decision?.error || 'AI unavailable' };
  }

  const cat = ['business', 'personal', 'optout'].includes(decision.classification) ? decision.classification : 'personal';
  await env.DB.prepare('UPDATE wa_bot_chats SET category=? WHERE jid=?').bind(cat, event.jid).run();

  if (cat === 'optout') {
    await env.DB.prepare('UPDATE wa_bot_chats SET muted=1 WHERE jid=?').bind(event.jid).run();
    if (event.phone) {
      await env.DB.prepare('INSERT INTO wa_contacts(phone,allowed,evidence,recorded_at,opted_out) VALUES(?,0,?,?,1) ON CONFLICT(phone) DO UPDATE SET allowed=0,opted_out=1,evidence=excluded.evidence,recorded_at=excluded.recorded_at')
        .bind(event.phone, 'Inbound WhatsApp opt-out', Date.now()).run();
    }
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Opt-out', reason: decision.reason || 'Contact requested to stop' });
    return { handled: true, classification: 'optout', replied: false };
  }

  if (cat === 'personal' && settings.ignorePersonal) {
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Avoided · Personal', reason: decision.reason || 'Classified as personal message' });
    return { handled: true, classification: 'personal', replied: false };
  }

  const replyText = clean(decision.reply, 1500);
  const canReply = (cat === 'business' || (cat === 'personal' && !settings.ignorePersonal)) && replyText && env.waWeb;
  if (canReply) {
    if (!env.skipBotDelay) await new Promise(r => setTimeout(r, 2000));
    const sent = await env.waWeb.sendText(event.jid, replyText);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO wa_bot_messages(id,jid,sender,body,created_at) VALUES(?,?,?,?,?)').bind(sent.id, event.jid, 'bot', replyText, now),
      env.DB.prepare('UPDATE wa_bot_chats SET last_reply=?,updated_at=? WHERE jid=?').bind(clean(replyText, 300), now, event.jid)
    ]);
    await logBotEvent(env.DB, { jid, phone: event.phone, name: event.pushName, message: event.text, action: 'Replied', reason: decision.reason || (cat === 'personal' ? 'Personal chat' : 'Business inquiry'), reply: replyText });
    const notifyDigits = String(settings.notifyPhone || '').replace(/\D/g, '');
    const notifiedLevel = Number(chat?.notified || 0);
    const shouldNotifyBooking = cat === 'business' && decision.consultationBooked && notifiedLevel < 2;
    const shouldNotifyInquiry = cat === 'business' && !decision.consultationBooked && notifiedLevel < 1;
    if (notifyDigits && (shouldNotifyBooking || shouldNotifyInquiry)) {
      const alertText = [
        decision.consultationBooked ? 'New Consultation Booked!' : 'New Business Inquiry (No Consultation Booked Yet)',
        '',
        `Client: ${clean(decision.clientDetails, 300) || event.pushName || 'Unknown'}`,
        `Phone: ${event.phone ? '+' + event.phone : jid}`,
        `Consultation Time: ${decision.consultationBooked ? (clean(decision.consultationTime, 120) || 'Confirmed in chat') : 'Not booked yet'}`,
        '',
        'Overview:',
        clean(decision.chatOverview, 500) || clean(decision.reason, 200)
      ].join('\n');
      try {
        await env.waWeb.sendText(notifyDigits, alertText);
        await env.DB.prepare('UPDATE wa_bot_chats SET notified=? WHERE jid=?').bind(decision.consultationBooked ? 2 : 1, event.jid).run();
        await logBotEvent(env.DB, {
          jid, phone: notifyDigits, name: event.pushName || 'Lead Alert', message: event.text, action: 'Replied',
          reason: (decision.consultationBooked ? 'Consultation booked' : 'Business inquiry') + ' — alert sent to +' + notifyDigits,
          reply: alertText
        });
      } catch {}
    }
    return { handled: true, classification: 'business', replied: true, reply: replyText, consultationBooked: !!decision.consultationBooked };
  }

  return { handled: true, classification: cat, replied: false };
}

export async function handleBotApi(request, env) {
  if (!env.DB) return json({ error: 'Database unavailable.' }, 503);
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const settings = await getBotSettings(env.DB);
    const chats = (await env.DB.prepare('SELECT * FROM wa_bot_chats ORDER BY updated_at DESC LIMIT 100').all()).results || [];
    const logs = (await env.DB.prepare('SELECT * FROM wa_bot_logs ORDER BY created_at DESC LIMIT 150').all()).results || [];
    const jid = url.searchParams.get('jid');
    const messages = jid
      ? (await env.DB.prepare('SELECT * FROM wa_bot_messages WHERE jid=? ORDER BY created_at ASC LIMIT 80').bind(jid).all()).results || []
      : [];
    return json({ settings, chats, logs, messages, connected: !!env.waWeb?.status().connected });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
  const action = data?.action;
  if (action === 'save_settings') {
    const enabled = data.enabled ? 1 : 0;
    const ignorePersonal = data.ignorePersonal !== false ? 1 : 0;
    const excluded = clean(data.excludedPhones, 2000);
    const included = clean(data.includedPhones, 2000);
    const notifyPhone = clean(data.notifyPhone, 40).replace(/\D/g, '');
    const instructions = clean(data.instructions, 4000) || DEFAULT_BOT_INSTRUCTIONS;
    await env.DB.prepare(`INSERT INTO wa_bot_settings(id,enabled,ignore_personal,excluded_phones,included_phones,notify_phone,instructions,updated_at)
      VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,ignore_personal=excluded.ignore_personal,
      excluded_phones=excluded.excluded_phones,included_phones=excluded.included_phones,notify_phone=excluded.notify_phone,instructions=excluded.instructions,updated_at=excluded.updated_at`)
      .bind(enabled, ignorePersonal, excluded, included, notifyPhone, instructions, Date.now()).run();
    return json({ saved: true, settings: await getBotSettings(env.DB) });
  }
  if (action === 'toggle_mute') {
    const jid = clean(data.jid, 150);
    if (!jid) return json({ error: 'Chat JID required.' }, 400);
    const muted = data.muted ? 1 : 0;
    const category = data.category && ['business', 'personal', 'unknown'].includes(data.category) ? data.category : null;
    if (category) {
      await env.DB.prepare('UPDATE wa_bot_chats SET muted=?,category=? WHERE jid=?').bind(muted, category, jid).run();
    } else {
      await env.DB.prepare('UPDATE wa_bot_chats SET muted=? WHERE jid=?').bind(muted, jid).run();
    }
    return json({ saved: true });
  }
  if (action === 'send_manual') {
    const jid = clean(data.jid, 150), text = clean(data.text, 4000);
    if (!jid || !text) return json({ error: 'Chat and message text are required.' }, 400);
    if (!env.waWeb?.status().connected) return json({ error: 'Connect WhatsApp Web first.' }, 503);
    const sent = await env.waWeb.sendText(jid, text);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO wa_bot_messages(id,jid,sender,body,created_at) VALUES(?,?,?,?,?)').bind(sent.id, jid, 'owner', text, now),
      env.DB.prepare('UPDATE wa_bot_chats SET last_reply=?,updated_at=? WHERE jid=?').bind(clean(text, 300), now, jid)
    ]);
    return json({ sent: true, id: sent.id });
  }
  if (action === 'generate_prompt') {
    const goal = clean(data.goal, 500) || 'Generate qualified business leads for CREARE MIND websites, mobile apps, AI automation, and digital marketing.';
    if (!env.GEMINI_API_KEY) return json({ prompt: DEFAULT_BOT_INSTRUCTIONS });
    const model = encodeURIComponent(env.GEMINI_MODEL || 'gemini-3.5-flash-lite');
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `Write a clear, concise system prompt for CREARE MIND – Studio & Digital Engineering's WhatsApp AI Auto-Reply Bot (https://www.crearemind.in, Founder: Gowthaman). Goal/focus: ${goal}. Include rules: read full chat history, never reply to personal chats/saved contacts/groups, reply in English/Tamil/Tanglish matching the customer, never invent prices, and offer a consultation.` }] }],
        generationConfig: { maxOutputTokens: 600 }
      }),
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) return json({ prompt: DEFAULT_BOT_INSTRUCTIONS });
    const out = await res.json();
    const prompt = clean(out.candidates?.[0]?.content?.parts?.map(p => p.text || '').join(''), 3500) || DEFAULT_BOT_INSTRUCTIONS;
    return json({ prompt });
  }
  return json({ error: 'Unknown bot action.' }, 400);
}
