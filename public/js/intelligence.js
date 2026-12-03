import {blankSource, factsForPitch, localPitch, mapsClues, parseProfileText, partialMap} from './pitch-core.js';

async function api(path, data, timeout = 37000) {
  const response = await fetch(path, data === undefined
    ? {cache:'no-store',signal:AbortSignal.timeout(5000)}
    : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(timeout)});
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The workspace integration is unavailable.');
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The integration is unavailable.');
  return body;
}

export async function integrationStatus() {
  try { return await api('/api/intelligence-status'); }
  catch { return {ai:false,places:false}; }
}

export async function resolveMaps(url) {
  const input = mapsClues(url);
  try {
    const data = await api('/api/maps',{url:input.url});
    if (!data?.map) throw new Error();
    return {...blankSource(),...data};
  } catch {
    return partialMap(input.url,'The link is attached. Open Maps and enter the business details you can verify.');
  }
}

async function prepareImage(file) {
  if (!file || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG or WebP screenshot.');
  if (file.size>8*1024*1024) throw new Error('Choose a screenshot smaller than 8 MB.');
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error();
    const scale = Math.min(1,2600/Math.max(img.naturalWidth,img.naturalHeight),Math.sqrt(4_000_000/(img.naturalWidth*img.naturalHeight)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  } catch { throw new Error('This image could not be read. Upload a clear PNG or JPEG screenshot.'); }
  finally { URL.revokeObjectURL(url); }
}

async function recognize(canvas, onProgress) {
  const {default:Tesseract} = await import('../vendor/ocr/tesseract.esm.min.js');
  const base = new URL('../vendor/ocr/',import.meta.url);
  let worker;
  try {
    worker = await Tesseract.createWorker('eng',1,{
      workerPath:new URL('worker.min.js',base).href,workerBlobURL:false,
      corePath:new URL('tesseract-core-lstm.wasm.js',base).href,langPath:base.href,
      logger: typeof onProgress==='function' ? onProgress : ()=>{},
      errorHandler:()=>{}
    });
    await worker.setParameters({tessedit_pageseg_mode:'6'});
    const {data} = await worker.recognize(canvas);
    return parseProfileText(data.text,data.confidence);
  } finally { if (worker) await worker.terminate(); }
}

export async function readScreenshot(file,onProgress) {
  const canvas = await prepareImage(file);
  const status = await integrationStatus();
  if (status.ai) {
    try {
      const result = await api('/api/screenshot',{dataUrl:canvas.toDataURL('image/jpeg',0.93)});
      if (result?.engine && result.rawText) return result;
    } catch { /* Use bundled OCR when the configured provider is unavailable. */ }
  }
  try { return await recognize(canvas,onProgress); }
  catch { return {...blankSource(),engine:'Screenshot',notes:'Text recognition is unavailable. Check the screenshot and enter the details you can read.'}; }
}

export async function generatePitch(lead,settings,variant=0) {
  const fallback = localPitch(lead,settings,variant);
  const status = await integrationStatus();
  if (!status.ai) return fallback;
  const approvedFields = Object.fromEntries(['name','category','address','products','bio','verified','verifiedFields']
    .filter(key=>lead[key]!==undefined).map(key=>[key,lead[key]]));
  try {
    const data = await api('/api/pitch',{lead:approvedFields,settings,variant});
    if (data?.text && Array.isArray(data.evidence)) {
      const facts = factsForPitch(lead);
      const evidence = data.evidence.map(item => {
        const fact = facts.find(f => f.label===item.label && f.value===item.value);
        return fact?.source ? {...item,source:fact.source} : item;
      });
      return {...data,evidence};
    }
  } catch { /* Keep the requested workflow available if the service cannot answer. */ }
  return {...fallback,notes:'The built-in draft is available while AI drafting is unavailable.'};
}
