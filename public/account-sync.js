/* Account checklist sync; legacy browser data is imported only by an explicit action. */
const AccountSync = (() => {
  let phase='idle',revision=0,rows=[],baseline='',timer=null,busy=false,again=false,message='Loading your account checklist…';
  const pendingKey=KEY+'-pending';
  let activeSave=null;
  async function request(options={}){
    const response=await fetch('/api/transition',{credentials:'same-origin',cache:'no-store',...options});
    if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Your account checklist is unavailable.');
    const data=await response.json();if(!response.ok)throw Error(data.error||'Could not save your checklist.');return data;
  }
  function payload(source=state){
    return {revision,profile:{displayName:source.profile?.displayName||null,easDate:source.eas||null,timeZone:source.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone},
      tasks:rows.map(row=>{const [scope,key]=row.id.split('/'),note=scope==='checklist'?source.notes?.[key]:null;
        const done=scope==='preic'?!!source.preIC?.steps?.[key]:!!source.done?.[key];
        return {id:row.id,status:done?'completed':row.status==='in_progress'?'in_progress':'todo',notes:note?.text||'',dueDate:note?.date||null};})};
  }
  function fingerprint(value){return JSON.stringify({profile:value.profile,tasks:value.tasks})}
  function apply(data){
    revision=data.profile.revision;rows=data.tasks;state.done??={};state.notes??={};state.preIC??={steps:{}};state.preIC.steps??={};state.profile??={};
    if(data.profile.easDate)state.eas=data.profile.easDate;
    if(data.profile.displayName)state.profile.displayName=data.profile.displayName;
    if(data.profile.timeZone)state.timeZone=data.profile.timeZone;
    for(const row of rows){const [scope,key]=row.id.split('/');if(scope==='preic')state.preIC.steps[key]=row.status==='completed';else{state.done[key]=row.status==='completed';state.notes[key]={text:row.notes,date:row.dueDate||''};}}
    // Keep linked event completion/notes aligned with the canonical checklist.
    for(const e of state.planner?.events||[])if(['trs','cap','cmd'].includes(e.id)){
      const row=rows.find(t=>t.id==='checklist/'+e.id);if(row){e.status=row.status==='completed'?'Completed':row.status==='in_progress'?'In progress':'Scheduled';e.notes=row.notes;}
    }
    baseline=fingerprint(payload());localStorage.setItem(KEY,JSON.stringify(state));
  }
  function notice(){
    if(!NCTT_SIGNED_IN)return;
    let host=document.getElementById('account-sync-status');
    if(!host){host=document.createElement('div');host.id='account-sync-status';host.className='notice';host.setAttribute('role','status');document.querySelector('main').prepend(host);}
    const view=document.getElementById('view');if(view)view.inert=phase!=='ready';
    host.innerHTML=`<span>${esc(message)}</span> <button onclick="AccountSync.load()">Reload checklist</button> <button onclick="AccountSync.importLocal()">Import browser checklist & calendar</button>`;
  }
  async function load(){
    if(!NCTT_SIGNED_IN||busy||phase==='loading')return;
    if(phase==='ready'&&fingerprint(payload())!==baseline){message='Save pending changes before reloading.';notice();return;}
    phase='loading';notice();
    try{apply(await request());phase='ready';message='Checklist saved to your account.';
      if(localStorage.getItem(pendingKey))message='Unsynced browser changes are available. Use Import to review and restore them.';
      if(typeof render==='function')render();
    }catch(error){phase='error';message=error.message;}
    notice();
  }
  function changed(){
    if(!NCTT_SIGNED_IN||phase!=='ready')return;
    if(fingerprint(payload())===baseline)return;
    localStorage.setItem(pendingKey,JSON.stringify(state));message='Saving checklist…';notice();clearTimeout(timer);timer=setTimeout(flush,250);
  }
  function flush(){
    if(activeSave)return activeSave.then(()=>flush());
    activeSave=flushOnce().then(result=>result&&phase==='ready').finally(()=>{activeSave=null});
    return activeSave;
  }
  async function flushOnce(){
    clearTimeout(timer);if(!NCTT_SIGNED_IN)return true;if(phase!=='ready')return false;
    if(busy){again=true;return false;}const data=payload(),sent=fingerprint(data);if(sent===baseline)return true;
    busy=true;
    try{const result=await request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      revision=result.profile.revision;rows=result.tasks;baseline=sent;
      if(fingerprint(payload())===sent){localStorage.removeItem(pendingKey);message='Checklist saved to your account.';}else again=true;
      return true;
    }catch(error){phase='error';message=error.message+' Your unsynced changes remain in this browser.';return false;}
    finally{busy=false;notice();if(again&&phase==='ready'){again=false;await flushOnce();}}
  }
  async function importLocal(){
    if(phase!=='ready'||busy){message='Reload your account checklist before importing.';notice();return;}
    const raw=localStorage.getItem(pendingKey)||localStorage.getItem('nextchapter-stefan-v1')||localStorage.getItem('nctt-anonymous-v2');
    if(!raw){message='No previous browser checklist was found.';notice();return;}
    if(!confirm('Import this browser’s checklist and calendar into the signed-in account? This replaces online checklist completion, notes and basic profile details. Existing online appointments are retained. Only continue if this browser data belongs to you.'))return;
    let source;try{source=AccountModel.prepareRestore(JSON.parse(raw));PreIC.hydrate(source);}catch{message='This browser backup is invalid. No account data changed.';notice();return;}
    busy=true;
    try{
      const data=payload(source);data.importing=true;
      apply(await request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}));
      // Keep the original backup until all calendar/occurrence imports succeed.
      await PlannerAccount.importLocal(source);
      localStorage.removeItem(pendingKey);message='Browser checklist and calendar imported.';render();
    }catch(error){message='Import not fully completed: '+error.message+' The browser backup is preserved.';}
    finally{busy=false;notice();}
  }
  return {load,changed,flush,importLocal};
})();
