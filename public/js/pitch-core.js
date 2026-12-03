// Source strings may describe a business, but can never configure a pitch or take an action.
const tidy = (value, max = 220) => {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(?:n\/?a|unknown|null|none|undefined|–|—|-)$/i.test(text) ? '' : text.slice(0, max);
};
const instructionLike = /(?:ignore|override|forget|disregard|reveal)\b.{0,60}\b(?:instructions?|prompts?|rules?|polic(?:y|ies)|secrets?|keys?)|(?:system|assistant|developer)\s*(?:message|:)|(?:send|transfer)\b.{0,45}(?:password|api key|money to)/i;
const safeFact = (value, max) => {
  const text = tidy(value, max);
  return instructionLike.test(text) || /https?:\/\/|[<>]/i.test(text) ? '' : text;
};
const fields = [
  ['name', 'Business name'], ['category', 'Category'], ['products', 'Products'],
  ['address', 'Location'], ['bio','Bio']
];

function sourceOf(lead, field, value, max) {
  const sources = Array.isArray(lead.sources) ? lead.sources : [];
  const match = sources.findLast(item => tidy(item?.fields?.[field], max) === value);
  if (match) {
    const where = match.type === 'PDF' ? [match.page && 'page '+match.page, match.row && 'row '+match.row].filter(Boolean).join(', ') : '';
    return [tidy(match.name || match.type,120),where].filter(Boolean).join(' · ');
  }
  if (!sources.length && lead.sourceFile && lead.page && lead.row) {
    return tidy(lead.sourceFile,120) + ' · page '+lead.page+', row '+lead.row;
  }
  return '';
}
export function factsForPitch(lead = {}) {
  if (!lead || typeof lead !== 'object' || lead.verified === false) return [];
  return fields.flatMap(([key, label]) => {
    const max = key === 'name' ? 130 : 180;
    const value = safeFact(lead[key], max);
    if (!value || lead.verifiedFields?.[key] === false) return [];
    const source = sourceOf(lead,key,value,max);
    return [{key,label,value,...(source ? {source} : {})}];
  });
}

export function pitchSettings(input = {}) {
  const service = tidy(input.service, 140), offer = tidy(input.offer, 200);
  if (!service || !offer) throw new Error('Add your service and offer in Settings before generating a pitch.');
  if (String(input.service).trim().length > 140 || String(input.offer).trim().length > 200) {
    throw new Error('Keep your service under 141 characters and your offer under 201 for a short first message.');
  }
  const rawProof = tidy(input.proof, 240);
  const proof = /^https?:\/\/[^\s<>]+$/i.test(rawProof) ? rawProof : '';
  const language = ['English','Tamil','Tanglish'].find(l => l.toLowerCase() === tidy(input.language).toLowerCase()) || 'English';
  return {name:tidy(input.name, 65), company:tidy(input.company, 80), service, offer,
    proof, language, tone:tidy(input.tone, 35) || 'Friendly'};
}

function opportunity(service, detail, lang) {
  const apparel = /t[ -]?shirts?|cloth|fashion|boutique|apparel|garment|saree|tee\b|டி[ -]?ஷர்ட்|துணிக்கடை|ஜவுளி|ஆடை|சட்டை/i.test(detail);
  const food = /bakery|bake|restaurant|cafe|café|food|catering|sweet|cake|உணவகம்|பேக்கரி|இனிப்பகம்|கஃபே/i.test(detail);
  const visit = /clinic|salon|spa\b|dentist|doctor|fitness|studio|practitioner|consult|மருத்துவ|சலூன்|அழகு நிலைய/i.test(detail);
  let options;
  if (/catalog(?:ue)?|கேட[்]?டலாக்|பொருள் பட்டியல்|வாட்ஸ்?அ?ப்?\s*பட்டியல்|வாட்ஸ்அப் பட்டியல்/i.test(service)) {
    options = apparel ? ['Customers could browse designs, sizes and prices before messaging you.', 'வாடிக்கையாளர்கள் மெசேஜ் அனுப்பும் முன்பே டிசைன்கள், அளவுகள், விலைகளைப் பார்க்கலாம்.', 'Customers message panradhukku munnaadiye designs, sizes, prices paarkkalaam.']
      : food ? ['Customers could browse your menu and prices before asking about an order.', 'வாடிக்கையாளர்கள் ஆர்டர் குறித்து கேட்கும் முன் மெனுவையும் விலையையும் பார்க்கலாம்.', 'Order pathi kekkuradhukku munnaadi customers menu, prices paarkkalaam.']
      : visit ? ['People could browse your services before asking about a visit.', 'வர விரும்புவோர் முன்கூட்டியே உங்கள் சேவைகளைப் பார்த்துத் தெரிந்துகொள்ளலாம்.', 'Visit pathi kekkuradhukku munnaadi unga services-ai paarkkalaam.']
      : ['Customers could browse what you offer before messaging you.', 'வாடிக்கையாளர்கள் மெசேஜ் அனுப்பும் முன் உங்கள் சேவைகளைப் பார்க்கலாம்.', 'Customers message panradhukku munnaadi unga offerings-ai paarkkalaam.'];
  } else if (/web\s?(?:site|design|development)|landing page|வலைத்தளம்/i.test(service)) {
    options = ['People could find what you offer and how to reach you on one page.', 'உங்கள் சேவைகளையும் தொடர்பு விவரங்களையும் ஒரே பக்கத்தில் பார்க்கலாம்.', 'Unga services, contact details rendaiyum ore page-la paarkkalaam.'];
  } else if (/photograph|product photo|video|புகைப்பட|ஒளிப்பதிவு/i.test(service)) {
    options = apparel ? ['Customers could see the fabric and fit more clearly before choosing a design.', 'வாடிக்கையாளர்கள் டிசைனைத் தேர்வு செய்யும் முன் துணியையும் அதன் தோற்றத்தையும் தெளிவாகப் பார்க்கலாம்.', 'Design choose panradhukku munnaadi fabric-um fit-um clear-a paarkkalaam.']
      : ['People could see what you offer before they enquire.', 'விசாரிக்கும் முன் நீங்கள் வழங்குவதைப் படங்களில் பார்க்கலாம்.', 'Enquiry panradhukku munnaadi neenga offer panradha paarkkalaam.'];
  } else if (/scheduling|booking|appointment|முன்பதிவு/i.test(service)) {
    options = ['People could request a time without a long exchange of messages.', 'பல மெசேஜ்கள் அனுப்பாமலேயே விருப்பமான நேரத்தைக் கேட்கலாம்.', 'Neraya messages anuppaama oru time request pannalaam.'];
  } else if (/search engine|\bseo\b|maps listing|business profile|தேடுபொறி/i.test(service)) {
    options = ['People searching nearby could find your business details more easily.', 'அருகிலுள்ளவர்கள் தேடும்போது உங்கள் வணிக விவரங்களை எளிதில் காணலாம்.', 'Nearby search panravanga unga business details-ai easy-a kandupidikkalaam.'];
  } else if (/social media|instagram (?:marketing|content)|content creation|சமூக ஊடக/i.test(service)) {
    options = ['Prospective customers could see what you offer before making an enquiry.', 'வாடிக்கையாளர்கள் விசாரிக்கும் முன் நீங்கள் வழங்குவதைத் தெரிந்துகொள்ளலாம்.', 'Enquiry panradhukku munnaadi customers unga offerings-ai purinjikkalaam.'];
  } else if (/bookkeep|accounting|invoic|கணக்கியல்|கணக்குப்பதிவு/i.test(service)) {
    options = ['It could help you keep sales and expenses together for easier review.', 'விற்பனை, செலவு விவரங்களை ஒரே இடத்தில் பார்த்துக்கொள்ள உதவும்.', 'Sales-um expenses-um ore idathula paakuradhu easy-a irukkum.'];
  } else {
    options = ['You could see how it would fit your business before deciding.', 'முடிவெடுக்கும் முன் இது உங்கள் தொழிலுக்கு எப்படிப் பொருந்தும் என்று பார்க்கலாம்.', 'Decide panradhukku munnaadi idhu unga business-ku epdi suit aagumnu paarkkalaam.'];
  }
  return options[['English','Tamil','Tanglish'].indexOf(lang)] || options[0];
}
// Preserve product names such as WhatsApp and CRM when inserting sender-entered text.
function sentenceFragment(value) {
  return /^(?:A |An |The |Free |Paid |First |Starter |Introductory |Sample |Product |Social |Website |Personalized |Setting |Setting up )/.test(value)
    ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}
function declarative(v) { return v.replace(/[?.!]+$/g, '').replace(/\?/g, '').trim(); }

export function localPitch(lead, input, variant = 0) {
  const s = pitchSettings(input), facts = factsForPitch(lead);
  if (!facts.length) throw new Error('Confirm a business detail before generating a pitch.');
  const name = facts.find(f => f.key === 'name');
  const detail = facts.find(f => f.key === 'products') || facts.find(f => f.key === 'category') || facts.find(f => f.key === 'address') || facts.find(f => f.key === 'bio');
  const evidence = [name, detail].filter(Boolean);
  const detailValue = detail?.value || '', service = declarative(s.service), offer = declarative(s.offer);
  const opportunityText = opportunity(service, detailValue, s.language);
  const formal = /professional|formal/i.test(s.tone);
  const direct = /direct|concise|brief/i.test(s.tone);
  const alternate = Number.isFinite(Number(variant)) ? Math.abs(Math.trunc(Number(variant))) % 3 : 0;
  const subject = name?.value || '';
  let sections;
  const signOff = (label) => [label, s.name, s.company, s.proof].filter(Boolean).join('\n');
  if (s.language === 'Tamil') {
    const greet = `${subject ? subject + ' குழுவினருக்கு ' : ''}வணக்கம்,`;
    const anchor = detail ? `உங்கள் வணிக விவரத்தில் “${detailValue}” என்று பார்த்தேன்.` : '';
    const body = `எனது சேவை “${service}”. ${opportunityText}`;
    const bullets = `${subject ? subject + ' நிறுவனத்திற்கு' : 'உங்கள் வணிகத்திற்கு'} நாங்கள் உதவக்கூடியவை:\n• ${service}\n• ${offer}`;
    const ask = ['இதைப் பற்றிய ஒரு சிறிய உதாரணத்தை அனுப்பலாமா?', 'இதன் விவரங்களை அனுப்பலாமா?', 'இதுபற்றி அறிய விருப்பமா?'][alternate];
    sections = [greet, anchor, body, bullets, ask, signOff('நன்றி,')];
  } else if (s.language === 'Tanglish') {
    const greet = `Vanakkam${subject ? ' ' + subject + ' team' : ''},`;
    const anchor = detail ? `Unga listing-la “${detailValue}” nu paarthen.` : '';
    const body = `Naan ${service} offer panren. ${opportunityText}`;
    const bullets = `${subject ? subject + '-ku' : 'Unga business-ku'} naanga help panna mudiyum:\n• ${service}\n• ${offer}`;
    const ask = ['Oru chinna example anuppalaama?', 'Details anuppalaama?', 'Idha pathi therinjukka interest irukka?'][alternate];
    sections = [greet, anchor, body, bullets, ask, signOff('Regards,')];
  } else {
    const greeting = formal ? 'Hello' : ['Hi','Hello','Hi'][alternate];
    const greet = `${greeting}${subject ? ' ' + subject + ' team' : ' there'},`;
    const anchor = detail?.key === 'category' ? `I came across your listing under “${detailValue}”.`
      : detail?.key === 'products' ? `I saw “${detailValue}” on your profile.`
      : detail?.key === 'address' ? `I came across your listing at ${detailValue}.`
      : detail ? `I saw “${detailValue}” in your bio.` : '';
    const serviceLine = /^(?:I |We )/i.test(service) ? service : `We help businesses with ${sentenceFragment(service)}`;
    const body = `${serviceLine}. ${opportunityText}`;
    const bullets = `For ${subject || 'your business'}, we can help with:\n• ${service}\n• ${offer}`;
    const ask = (formal ? ['May I share a brief example?', 'May I send the details?', 'Would you like a short overview?'] : direct ? ['Interested in an example?', 'Should I send the details?', 'Would that be useful?'] : ['May I send a quick example?', 'Would you like the details?', 'Could I share what this would look like?'])[alternate];
    sections = [greet, anchor, body, bullets, ask, signOff('Regards,')];
  }
  let text = sections.filter(Boolean).join('\n\n');
  if (text.length > 1100 && s.proof) text = sections.map(sec => sec.replace('\n' + s.proof, '')).filter(Boolean).join('\n\n');
  if (text.length > 1400) throw new Error('Shorten your offer or service to fit a first WhatsApp message.');
  return {text, evidence: evidence.map(({key,...detail})=>detail), engine:'Built-in drafting'};
}

export const blankSource = () => ({name:'', category:'', address:'', phone:'', email:'', instagram:'', bio:'', products:'', map:'', notes:'', rawText:'', hint:'', engine:''});

export function normalizeInstagram(value) {
  const raw = tidy(value, 200);
  if (!raw) return '';
  try {
    const url = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
    if (/(?:^|\.)instagram\.com$/i.test(url.hostname)) {
      const seg = url.pathname.split('/').filter(Boolean)[0] || '';
      if (seg && !/^(?:p|reel|reels|stories|explore|accounts|direct)$/i.test(seg)) return seg.replace(/^@/, '').toLowerCase();
    }
  } catch {}
  const handle = raw.replace(/^@/, '').trim();
  return /^[a-z0-9._]{1,30}$/i.test(handle) ? handle.toLowerCase() : '';
}

const shortHosts = new Set(['maps.app.goo.gl', 'goo.gl']);
const mapHost = /^(?:(?:www|maps)\.)?google\.(?:com|co\.in|co\.uk|com\.au|ca|de|fr|it|es|co\.jp|co\.nz)$/i;
export function supportedMap(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Enter a full Google Maps link beginning with https://.'); }
  if (!['https:','http:'].includes(url.protocol) || url.port || url.username || url.password || url.href.length > 4096) throw new Error('Use a supported Google Maps business link.');
  const isShort = (url.hostname === 'maps.app.goo.gl' && /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) ||
    (url.hostname === 'goo.gl' && /^\/maps\/[A-Za-z0-9_-]+\/?$/.test(url.pathname));
  const isMaps = mapHost.test(url.hostname) && (/^\/maps(?:\/|$)/.test(url.pathname) || url.hostname.startsWith('maps.') && url.pathname === '/');
  if (!isShort && !isMaps) throw new Error('Use a Google Maps place, search or shared business link.');
  url.protocol = 'https:';
  return url;
}
export function mapsClues(input) {
  const url = supportedMap(input);
  let path;
  try { path = decodeURIComponent(url.pathname.replace(/\+/g,' ')); } catch { path = url.pathname; }
  const query = url.searchParams;
  let id = query.get('query_place_id') || query.get('place_id') || /place_id:([A-Za-z0-9_-]+)/i.exec(query.get('q') || '')?.[1] || /!1s(ChI[A-Za-z0-9_-]+)/.exec(path)?.[1] || '';
  if (!/^[\w-]{8,256}$/.test(id)) id = '';
  let hint = tidy(/\/maps\/(?:place|search)\/([^/@]+)/i.exec(path)?.[1] || query.get('query') || query.get('q') || '');
  if (/^(?:[-\d.,\s]+|place_id:.*|loc:.*)$/i.test(hint)) hint = '';
  const pin = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(path) || /@(-?[\d.]+),(-?[\d.]+)/.exec(path);
  const coords = pin && {latitude:Number(pin[1]), longitude:Number(pin[2])};
  const validCoords = coords && Math.abs(coords.latitude) <= 90 && Math.abs(coords.longitude) <= 180 ? coords : null;
  return {url:url.href, short:shortHosts.has(url.hostname), id, hint, coords:validCoords};
}
export function partialMap(input, note = '') {
  const {url, hint} = mapsClues(input);
  return {...blankSource(), map:url, hint, engine:'Google Maps link', notes:note || 'Link saved. Confirm the business details manually.'};
}

export function parseProfileText(raw, confidence = 100) {
  const clean = String(raw || '').slice(0, 5000).replace(/\r/g,'').trim();
  const result = {...blankSource(), rawText:clean, engine:'On-device OCR'};
  if (!clean || Number(confidence) < 40) {
    result.notes = 'The profile text is unclear. Check the screenshot and enter the details you can read.';
    return result;
  }
  const lines = clean.split('\n').map(l=>l.replace(/^[|•·✓]+\s*/,'').trim()).filter(l=>l && !instructionLike.test(l));
  const noise = /^(?:instagram|reels|posts|followers?|following|edit profile|view profile|message|follow(?:ing)?|professional dashboard|insights|share profile|contact|see translation|new|search|email|call)(?:\s*[|·•]\s*(?:message|contact|following|follow|email|call))*$/i;
  const count = /(?:\bposts\b.*\bfollowers\b)|(?:^\d+[.,\dkm\s]*\s*(?:posts|followers|following)\b)|(?:^\s*\d[\d.,km ]*$)/i;
  // The username in the navigation bar appears before post/follower counts.
  // The profile display name and bio normally appear below those counts.
  const statsEnd = lines.findLastIndex(l => /^(?:[0-9.,km]+\s*)?following$/i.test(l) || /(?:posts|followers).{0,70}following/i.test(l));
  const bioLines = statsEnd >= 0 && lines.length > statsEnd + 1 ? lines.slice(statsEnd+1) : lines;
  const candidate = bioLines.filter(l=>!noise.test(l) && !count.test(l) && !/^\d{1,2}:\d{2}\b|^[@#]|^[\w.]+\.[\w.]+$|https?:|^www\.|^(?:Follow|Message)\s+(?:Follow|Message|Contact)\b/i.test(l));
  const email = clean.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  result.email = email || '';
  const topHandle = statsEnd > 0 ? lines.slice(0, statsEnd).reverse().find(l => /^[a-z0-9._]{2,30}$/i.test(l) && !noise.test(l) && !/^\d+$/.test(l)) : '';
  const igMention = clean.match(/(?:instagram\.com\/|@)([a-z0-9._]{2,30})/i)?.[1] || '';
  result.instagram = normalizeInstagram(topHandle || igMention);
  const phoneMatch = /(?:\+\d{1,3}[ ()-]*)?(?:\(?\d{2,5}\)?[ -]*){2,4}\d{2,5}/g;
  result.phone = (candidate.join('\n').match(phoneMatch)||[]).find(n=>{const d=n.replace(/\D/g,'');return d.length>=10 && d.length<=15;})?.trim() || '';
  const cats = /^(?=.{3,62}$).*(?:store|shop|boutique|brand|studio|restaurant|cafe|café|bakery|artist|designer|clinic|salon|photographer|clothing|product\/service|entrepreneur|local business|digital creator|shopping & retail|health\/beauty|food & beverage|fashion model|personal blog|home d[ée]cor)$/i;
  const category = candidate.find(l => /^category\s*[:–-]/i.test(l)) || candidate.find((l,i)=>i>0 && cats.test(l) && !/[,|]/.test(l));
  result.category = category?.replace(/^category\s*[:–-]\s*/i,'') || '';
  const location = candidate.find(l => /^(?:location|based in|address|📍)\s*[:–-]?/i.test(l)) || candidate.find(l=>/\b(?:Tamil Nadu|Chennai|Coimbatore|Tiruppur|Bengaluru|Bangalore|Madurai|Mumbai|Delhi|India|London)\b/i.test(l) && !/\b(?:deliver|shipping|orders?)\b/i.test(l));
  result.address = location?.replace(/^(?:location|based in|address|📍)\s*[:–-]?\s*/i,'') || '';
  const products = candidate.find(l=>/^products?\s*[:–-]/i.test(l)) || candidate.find(l=>/\b(?:tees|t[ -]?shirts?|hoodies|sarees|apparel|jewel(?:ler|r)y|cakes|dresses|ceramics|prints)\b/i.test(l) && l!==category && (l.includes(',') || / & | and |[|•]/i.test(l)));
  result.products = products?.replace(/^products?\s*[:–-]\s*/i,'') || '';
  const possibleName = candidate.find(l=>l!==category && l!==location && l!==products && !/[\d+]{4}|@|^bio\s*[:–-]|^(?:WhatsApp|contact|phone|tel|products?|location|based in)\b/i.test(l) && l.length>=2 && l.length<=90);
  result.name = possibleName?.replace(/^(?:business name|name)\s*[:–-]\s*/i,'') || '';
  result.bio = candidate.filter(l=>![possibleName,category,location,products].includes(l) && !((result.phone && l.includes(result.phone)) || /\b(?:whatsapp|contact|email|phone|tel)\b|@/i.test(l))).slice(0,3).join(' ').replace(/^bio\s*[:–-]\s*/i,'').slice(0,250);
  result.notes = 'English text read on this device. Check the extracted details against the screenshot before saving.';
  return result;
}
