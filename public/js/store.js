const STORE='pitchdesk.workspace.v1';
const initialSettings={
  name:'Gowthaman',
  company:'CREARE MIND – Studio & Digital Engineering',
  service:'Websites, mobile apps, AI automation & custom business software',
  offer:'A quick consultation on digital development and automation solutions tailored to your business',
  proof:'https://www.crearemind.in',
  tone:'Professional',
  language:'English',
  queueMode:'live',
  manualEnabled:true
};
const isState=v=>Array.isArray(v?.leads)&&v.settings&&typeof v.settings==='object';
function cached(){try{return JSON.parse(localStorage.getItem(STORE)||'null')}catch{return null}}
export async function initStore(notify,onExternal){
  let local=cached(),state=local?.state,version=local?.version||0,dirty=!!local?.dirty;
  let online=false,conflict=false,busy=false,revision=0,timer;
  try {
    const res=await fetch('/api/workspace',{cache:'no-store',signal:AbortSignal.timeout(4000)});
    if(res.ok){const remote=await res.json();online=Number.isInteger(remote.version);
      if(online&&isState(remote.state)&&(!dirty||!isState(state))) {state=remote.state;dirty=false;version=remote.version;}
      else if(online&&dirty&&version!==remote.version)conflict=true;
      else if(online)version=remote.version;
    }
  }catch{}
  if(!isState(state)){
    state={leads:[],settings:{...initialSettings},selectedId:null};dirty=true;
  }
  state.settings={...initialSettings,...state.settings,queueMode:'live',manualEnabled:true};
  for(const key of ['name','company','service','offer','proof']) {
    if(!String(state.settings[key]||'').trim()) state.settings[key]=initialSettings[key];
  }
  function writeLocal(){localStorage.setItem(STORE,JSON.stringify({state,version,dirty,revision}));}
  function warn(message){notify(message);}
  async function flush(){
    if(!online||conflict||busy||!dirty)return;
    busy=true;const sentRevision=revision;
    try{
      const r=await fetch('/api/workspace',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({version,state})});
      if(r.status===409){conflict=true;warn('Changes are saved on this device. Another session updated the server copy.');return;}
      if(!r.ok)throw new Error();
      version=(await r.json()).version;if(revision===sentRevision)dirty=false;
      writeLocal();
    }catch{online=false;warn('Working on this device. Server sync will resume when you reopen PitchDesk.');}
    finally{busy=false;if(online&&!conflict&&dirty)timer=setTimeout(flush,500);}
  }
  function save(){dirty=true;revision++;try{writeLocal()}catch{warn('Device storage is full. Export your workspace in Settings.');if(!online)throw new Error('Device storage unavailable.');}clearTimeout(timer);timer=setTimeout(flush,400);}
  try{writeLocal()}catch{warn('Browser storage is unavailable on this device.');}
  if(dirty&&online&&!conflict)timer=setTimeout(flush,1000);
  // A second tab can update the queue. Adopt its latest persisted workspace between edits.
  window.addEventListener('storage',event=>{if(event.key!==STORE||!event.newValue)return;
    try{const next=JSON.parse(event.newValue);if(!isState(next.state)||busy)return;
      Object.assign(state,next.state);version=next.version;dirty=!!next.dirty;revision++;onExternal?.();
    }catch{}
  });
  return {state,save,storageStatus:()=>conflict?'Saved locally · server revision conflict':online?'Private server and this browser':'This browser',hasConflict:()=>conflict};
}
