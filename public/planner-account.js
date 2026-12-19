const PlannerAccount = (() => {
  const revisions = new Map();
  let phase = 'idle';
  let notice = '';
  let writing = false;
  const isPersonal = event => !['trs', 'cap', 'cmd'].includes(event.id);
  async function request(options) {
    const response = await fetch('/api/planner', {credentials:'same-origin', cache:'no-store', ...options});
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Your account schedule is unavailable. Reopen the tracker and try again.');
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || 'Could not reach your account schedule.'), {status:response.status});
    return data;
  }
  async function write(id, event, revision) {
    return request({method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id,event,revision})});
  }
  async function load() {
    if (phase === 'loading' || writing) return;
    phase = 'loading';
    if (page === 'Schedule & Plan') renderPlanner();
    try {
      const {items,completed={}} = await request();
      if(typeof AccountSync!=='undefined')await AccountSync.load();
      revisions.clear();
      for (const item of items) revisions.set(item.id,item.revision);
      state.planner ??= {events:[],completed:{},dismissed:{}};
      state.planner.events = items.filter(row => row.event).map(row => row.event);
      state.planner.completed = completed;
      for(const event of state.planner.events)if(event.linked)state.done[event.id]=event.status==='Completed';
      const trs=state.planner.events.find(event=>event.id==='trs');
      if(trs){state.profile??={};state.profile.trsScheduled=true;state.profile.trsStart=trs.start.slice(0,10);state.profile.trsEnd=trs.end.slice(0,10);}
      else if(items.some(row=>row.id==='trs')){state.profile??={};state.profile.trsScheduled=false;}
      save();
      phase = 'ready';
      notice = 'Calendar items and recurring completion saved to your account.';
    } catch (error) {
      phase = 'error';
      notice = 'Could not sync your schedule. ' + error.message;
    }
    if (page === 'Schedule & Plan') renderPlanner();
    else if(['Overview','My checklist'].includes(page)&&typeof render==='function')render();
  }
  async function persist(id,event) {
    if (!NCTT_SIGNED_IN) return true;
    if (writing) return false;
    if (phase !== 'ready') { show('Reload your account schedule before saving.'); return false; }
    writing = true;
    show('Saving to your account…');
    try {
      const result = await write(id,event,revisions.get(id) || 0);
      revisions.set(id,result.revision);
      if(event?.linked && typeof AccountSync!=='undefined')await AccountSync.load();
      notice = event ? 'Saved to your account.' : 'Deleted from your account.';
      return true;
    } catch (error) {
      show('Change not confirmed. ' + error.message);
      return false;
    } finally { writing = false; }
  }
  function show(message) {
    notice = message;
    for (const id of ['p-error','planner-save-status']) {
      const target = document.getElementById(id);
      if (target) target.textContent = message;
    }
  }
  function shell() {
    if (!NCTT_SIGNED_IN) return '';
    if (phase === 'idle') queueMicrotask(load);
    if (phase === 'loading' || phase === 'idle') return '<p role="status">Loading your account schedule…</p>';
    return '';
  }
  function status() {
    if (!NCTT_SIGNED_IN) return '<p class="p-caption">This calendar is stored in this browser.</p>';
    return '<p class="p-caption" role="status"><span id="planner-save-status">' + esc(notice) + '</span> <button type="button" onclick="PlannerAccount.load()">Reload schedule</button></p>';
  }
  async function completeOccurrence(id,date,completed){
    if(!NCTT_SIGNED_IN)return true;
    if(phase!=='ready'||writing){show('Reload your schedule before saving.');return false;}
    writing=true;
    try{const result=await request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,revision:revisions.get(id)||0,occurrenceDate:date,completed})});revisions.set(id,result.revision);return true;}
    catch(error){show(error.message);return false;}finally{writing=false;}
  }
  async function importLocal(source){
    await load();if(phase!=='ready')throw Error(notice);
    for(const event of source.planner?.events||[]){
      if(revisions.has(event.id))continue; // Includes deletion markers: never resurrect deleted events.
      const normalized={...event,linked:!isPersonal(event),timeZone:event.timeZone||null};
      if(!await persist(event.id,normalized))throw Error(notice);
    }
    await load();if(phase!=='ready')throw Error(notice);
    for(const [key,done] of Object.entries(source.planner?.completed||{})){
      if(!done||state.planner.completed[key])continue;const separator=key.lastIndexOf('@'),id=key.slice(0,separator),date=key.slice(separator+1);
      if(!state.planner.events.some(event=>event.id===id&&event.repeat!=='None'))continue;
      if(!await completeOccurrence(id,date,true))throw Error(notice);
    }
    await load();if(phase!=='ready')throw Error(notice);
  }
  async function scheduleTrs(raw){
    if(!NCTT_SIGNED_IN)return true;
    if(phase!=='ready')await load();if(phase!=='ready')return false;
    const existing=state.planner?.events?.find(event=>event.id==='trs');
    if(!raw.trsScheduled){if(existing&&!await persist('trs',null))return false;}
    else{
      const event={id:'trs',title:'Transition Readiness Seminar',kind:'Appointment',category:'TRP',allDay:true,location:raw.transitionOffice||'',notes:'',repeat:'None',reminder:'None',subtasks:[],...existing,
        start:raw.trsStart+(existing&&!existing.allDay?existing.start.slice(10):''),end:raw.trsEnd+(existing&&!existing.allDay?existing.end.slice(10):''),
        status:state.done.trs?'Completed':'Scheduled',linked:true};
      if(!await persist('trs',event))return false;
    }
    await load();return phase==='ready';
  }
  return {load,persist,shell,status,completeOccurrence,importLocal,scheduleTrs};
})();
