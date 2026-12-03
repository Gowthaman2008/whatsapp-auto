import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/sqlite.js';
import { handleBotApi, handleIncomingMessage } from '../server/bot.js';

test('AI auto-reply bot reads chat history, replies to business inquiries, and ignores personal messages', async t => {
  const db = openDatabase();
  t.after(() => db.close());

  const sent = [];
  const env = {
    DB: db,
    GEMINI_API_KEY: 'gemini-test',
    skipBotDelay: true,
    waWeb: {
      status: () => ({ available: true, connected: true }),
      async sendText(jid, text) { sent.push({ jid, text }); return { id: 'bot.' + sent.length }; }
    }
  };

  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body);
    const prompt = body.contents[0].parts[0].text;
    if (prompt.includes('lunch')) {
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ classification: 'personal', reason: 'Personal lunch message', reply: '' }) }] } }] });
    }
    assert.match(prompt, /website/i);
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ classification: 'business', reason: 'Website inquiry', reply: 'Hi! Yes, we at CREARE MIND build custom websites. Would you like a quick call?' }) }] } }] });
  });

  // 1. Personal message -> when ignorePersonal is true, classified personal and no reply sent; when false, replies naturally
  await handleBotApi(new Request('https://pitchdesk.test/api/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'save_settings', enabled: true, ignorePersonal: true })
  }), env);
  const personalRes = await handleIncomingMessage(env, {
    id: 'm1', jid: '919876500001@s.whatsapp.net', phone: '919876500001',
    fromMe: false, pushName: 'Friend', text: 'Bro coming for lunch?', isRealtime: true, timestamp: 1000
  });
  assert.equal(personalRes.classification, 'personal');
  assert.equal(personalRes.replied, false);
  assert.equal(sent.length, 0);

  // 2. Previous message in business chat + follow-up -> reads previous context and replies
  await handleIncomingMessage(env, {
    id: 'm2', jid: '919876500002@s.whatsapp.net', phone: '919876500002',
    fromMe: false, pushName: 'Shop Owner', text: 'I need a website for my textile shop', isRealtime: false, timestamp: 2000
  });
  const bizRes = await handleIncomingMessage(env, {
    id: 'm3', jid: '919876500002@s.whatsapp.net', phone: '919876500002',
    fromMe: false, pushName: 'Shop Owner', text: 'Can you share details?', isRealtime: true, timestamp: 3000
  });
  assert.equal(bizRes.classification, 'business');
  assert.equal(bizRes.replied, true);
  assert.equal(sent.length, 1);

  // 3. Muting chat prevents future bot replies
  await handleBotApi(new Request('https://pitchdesk.test/api/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'toggle_mute', jid: '919876500002@s.whatsapp.net', muted: true, category: 'personal' })
  }), env);
  const mutedRes = await handleIncomingMessage(env, {
    id: 'm4', jid: '919876500002@s.whatsapp.net', phone: '919876500002',
    fromMe: false, pushName: 'Shop Owner', text: 'Hello?', isRealtime: true, timestamp: 4000
  });
  assert.equal(mutedRes.handled, false);
  assert.equal(sent.length, 1);

  // 4. Strict rule: Groups, communities, and saved contacts are NEVER replied to
  const grpRes = await handleIncomingMessage(env, {
    id: 'm5', jid: '120363000000000000@g.us', phone: '',
    fromMe: false, pushName: 'Community Group', text: 'I need a website', isRealtime: true, timestamp: 5000
  });
  assert.equal(grpRes.handled, false);
  assert.equal(grpRes.reason, 'Group or community ignored');

  env.waWeb.isSavedContact = (jid, phone) => phone === '919876500099';
  const savedRes = await handleIncomingMessage(env, {
    id: 'm6', jid: '919876500099@s.whatsapp.net', phone: '919876500099',
    fromMe: false, pushName: 'Saved Friend', text: 'I need a website', isRealtime: true, timestamp: 6000
  });
  assert.equal(savedRes.handled, false);
  assert.equal(savedRes.reason, 'Saved contact ignored');
  assert.equal(sent.length, 1);

  const botState = await (await handleBotApi(new Request('https://pitchdesk.test/api/bot'), env)).json();
  assert.ok(botState.logs.some(l => l.action === 'Replied'));
  assert.ok(botState.logs.some(l => l.action === 'Avoided · Group/Community'));
  assert.ok(botState.logs.some(l => l.action === 'Avoided · Saved Contact'));
  assert.ok(botState.logs.some(l => l.action === 'Avoided · Personal'));

  // 5. Included numbers override saved-contact block so you can allow specific saved clients/test numbers
  await handleBotApi(new Request('https://pitchdesk.test/api/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'save_settings', enabled: true, ignorePersonal: true, includedPhones: '919876500099' })
  }), env);
  const allowedSaved = await handleIncomingMessage(env, {
    id: 'm7', jid: '919876500099@s.whatsapp.net', phone: '919876500099',
    fromMe: false, pushName: 'Saved Friend', text: 'I need a website for my business', isRealtime: true, timestamp: 7000
  });
  assert.equal(allowedSaved.replied, true);
  assert.equal(sent.length, 2);

  // 6. Business inquiry WITHOUT consultation booking -> sends inquiry alert to notifyPhone
  await handleBotApi(new Request('https://pitchdesk.test/api/bot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'save_settings', enabled: true, ignorePersonal: true, includedPhones: '919876500099', notifyPhone: '916382068495' })
  }), env);
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({
      classification: 'business',
      reason: 'Website inquiry',
      reply: 'Sure! What kind of website do you need?',
      consultationBooked: false,
      clientDetails: 'Abinesh · Interested in website',
      consultationTime: '',
      chatOverview: 'Client asked about website services without booking a call yet.'
    }) }] } }]
  }));
  await handleIncomingMessage(env, {
    id: 'm8a', jid: '919876500099@s.whatsapp.net', phone: '919876500099',
    fromMe: false, pushName: 'Abinesh', text: 'Tell me about website services', isRealtime: true, timestamp: 7500
  });
  assert.equal(sent.length, 4);
  assert.equal(sent[3].jid, '916382068495');
  assert.match(sent[3].text, /Not booked yet/);

  // 7. Consultation booked -> sends booking alert with time, client details & overview to notifyPhone
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({
      classification: 'business',
      reason: 'Consultation time confirmed',
      reply: 'Great, booked for 6:00 PM today!',
      consultationBooked: true,
      clientDetails: 'Abinesh · Moai Enterprises · T-shirt e-commerce website · 20k budget',
      consultationTime: 'Today at 6:00 PM',
      chatOverview: 'Client wants a basic t-shirt e-commerce website and booked a call for 6:00 PM today.'
    }) }] } }]
  }));
  const booked = await handleIncomingMessage(env, {
    id: 'm8', jid: '919876500099@s.whatsapp.net', phone: '919876500099',
    fromMe: false, pushName: 'Abinesh', text: '6:00 PM today works', isRealtime: true, timestamp: 8000
  });
  assert.equal(booked.consultationBooked, true);
  assert.equal(sent.length, 6);
  assert.equal(sent[5].jid, '916382068495');
  assert.match(sent[5].text, /Today at 6:00 PM/);
  assert.match(sent[5].text, /Moai Enterprises/);
});
