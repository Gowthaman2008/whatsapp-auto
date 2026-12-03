import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import makeWASocket, { ALL_WA_PATCH_NAMES, Browsers, DisconnectReason, fetchLatestWaWebVersion, useMultiFileAuthState } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';

const silentLogger = {
  level: 'silent',
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  child() { return silentLogger; }
};

export function createWhatsAppWeb(authDir, options = {}) {
  let sock = null;
  let connected = false;
  let connecting = false;
  let qrDataUrl = null;
  let userPhone = null;
  let userName = null;
  let lastError = null;
  let manualStop = false;
  let reconnectTimer = null;
  let messageHandler = options.onMessage || null;
  const savedFile = join(authDir, 'saved-contacts.json');
  const savedContacts = new Set();
  try {
    if (existsSync(savedFile)) {
      for (const item of JSON.parse(readFileSync(savedFile, 'utf8'))) savedContacts.add(String(item));
    }
  } catch {}

  function saveContactsFile() {
    try {
      mkdirSync(authDir, { recursive: true });
      writeFileSync(savedFile, JSON.stringify([...savedContacts]));
    } catch {}
  }

  function recordSavedContacts(list) {
    if (!Array.isArray(list)) return;
    let changed = false;
    for (const c of list) {
      // In Baileys, `c.name` is the phone's address-book saved name (distinct from `c.notify` pushName).
      if (!c?.name || !String(c.name).trim()) continue;
      for (const rawId of [c.id, c.lid, c.phoneNumber]) {
        const id = String(rawId || '');
        if (!id) continue;
        const phone = id.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (!savedContacts.has(id)) { savedContacts.add(id); changed = true; }
        if (phone && !savedContacts.has(phone)) { savedContacts.add(phone); changed = true; }
      }
    }
    if (changed) saveContactsFile();
  }

  function isSavedContact(jid, phone = '') {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    return savedContacts.has(String(jid || '')) || (!!cleanPhone && savedContacts.has(cleanPhone));
  }

  function setMessageHandler(fn) {
    messageHandler = fn;
  }

  function status() {
    return {
      available: true,
      connected,
      connecting,
      qr: qrDataUrl,
      phone: userPhone,
      name: userName,
      savedContacts: savedContacts.size,
      error: lastError
    };
  }

  async function connect() {
    if (connected || connecting) return status();
    manualStop = false;
    connecting = true;
    lastError = null;
    clearTimeout(reconnectTimer);
    mkdirSync(authDir, { recursive: true });

    try {
      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      let version;
      try {
        const fetched = await fetchLatestWaWebVersion({});
        if (fetched?.version) version = fetched.version;
      } catch {}

      sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        browser: Browsers.ubuntu('Chrome'),
        logger: silentLogger,
        printQRInTerminal: false,
        syncFullHistory: false,
        markOnlineOnConnect: false
      });

      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('messaging-history.set', ({ contacts }) => recordSavedContacts(contacts));
      sock.ev.on('contacts.upsert', recordSavedContacts);
      sock.ev.on('contacts.update', recordSavedContacts);

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (!messageHandler || !Array.isArray(messages)) return;
        for (const msg of messages) {
          const jid = msg?.key?.remoteJid || '';
          if (!jid || jid === 'status@broadcast' || jid.includes('@broadcast') || jid.endsWith('@newsletter')) continue;
          const isGroup = jid.endsWith('@g.us') || !!msg?.key?.participant;
          const m = msg.message;
          if (!m) continue;
          const text = String(
            m.conversation ||
            m.extendedTextMessage?.text ||
            m.imageMessage?.caption ||
            m.videoMessage?.caption ||
            ''
          ).trim();
          if (!text) continue;
          let phone = '';
          if (!isGroup) {
            let pnJid = jid.endsWith('@s.whatsapp.net') ? jid : '';
            if (!pnJid && msg?.key?.remoteJidAlt?.endsWith('@s.whatsapp.net')) {
              pnJid = msg.key.remoteJidAlt;
            }
            if (!pnJid && jid.endsWith('@lid')) {
              try {
                const mapped = await sock?.signalRepository?.lidMapping?.getPNForLID?.(jid);
                if (mapped) pnJid = mapped;
              } catch {}
            }
            if (pnJid) phone = pnJid.split('@')[0].split(':')[0].replace(/\D/g, '');
          }
          try {
            await messageHandler({
              id: msg.key.id || `msg.${Date.now()}`,
              jid,
              phone,
              isGroup,
              fromMe: !!msg.key.fromMe,
              pushName: msg.pushName || '',
              text,
              isRealtime: type === 'notify',
              timestamp: Number(msg.messageTimestamp || 0) * 1000 || Date.now()
            });
          } catch {}
        }
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          try {
            qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
          } catch {
            qrDataUrl = null;
          }
        }
        if (connection === 'open') {
          connected = true;
          connecting = false;
          qrDataUrl = null;
          lastError = null;
          const rawId = sock?.user?.id || '';
          userPhone = rawId.split(':')[0].split('@')[0] || null;
          userName = sock?.user?.name || null;
          if (savedContacts.size < 10) {
            setTimeout(() => {
              sock?.resyncAppState?.(ALL_WA_PATCH_NAMES).catch(() => {});
            }, 1500);
          }
        }
        if (connection === 'close') {
          connected = false;
          connecting = false;
          const code = lastDisconnect?.error?.output?.statusCode;
          if (code === DisconnectReason.loggedOut) {
            qrDataUrl = null;
            userPhone = null;
            userName = null;
            lastError = 'WhatsApp Web session logged out. Scan the QR code again.';
            try { rmSync(authDir, { recursive: true, force: true }); } catch {}
          } else if (!manualStop) {
            lastError = 'Reconnecting to WhatsApp Web…';
            reconnectTimer = setTimeout(() => { connect().catch(() => {}); }, 2500);
          }
        }
      });
    } catch (err) {
      connecting = false;
      connected = false;
      lastError = err?.message || 'Could not start WhatsApp Web session.';
    }
    return status();
  }

  async function logout() {
    manualStop = true;
    clearTimeout(reconnectTimer);
    try { await sock?.logout(); } catch {}
    try { sock?.end?.(); } catch {}
    sock = null;
    connected = false;
    connecting = false;
    qrDataUrl = null;
    userPhone = null;
    userName = null;
    lastError = null;
    try { rmSync(authDir, { recursive: true, force: true }); } catch {}
    return status();
  }

  async function close() {
    manualStop = true;
    clearTimeout(reconnectTimer);
    try { sock?.end?.(); } catch {}
    sock = null;
    connected = false;
    connecting = false;
  }

  async function sendText(phoneOrJid, text) {
    if (!connected || !sock) throw new Error('WhatsApp Web is not connected. Scan the QR code first.');
    const raw = String(phoneOrJid).trim();
    let jid;
    if (raw.includes('@')) {
      jid = raw;
    } else {
      const digits = raw.replace(/\D/g, '');
      if (!/^[1-9]\d{7,14}$/.test(digits)) throw new Error('Invalid international WhatsApp number.');
      jid = `${digits}@s.whatsapp.net`;
    }
    const sent = await sock.sendMessage(jid, { text: String(text) });
    return { id: sent?.key?.id || `waweb.${Date.now()}` };
  }

  if (existsSync(join(authDir, 'creds.json'))) {
    connect().catch(() => {});
  }

  return { status, connect, logout, close, sendText, setMessageHandler, isSavedContact };
}
