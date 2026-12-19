const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {database,binding,loader}=require('./helpers/runtime.cjs');
const db=binding(database()),load=loader({DB:db}),transition=load('app/api/transition/route.ts'),planner=load('app/api/planner/route.ts');
const legacy={eas:'2027-03-15',done:{ic:true},notes:{ic:{text:'Legacy note'}},planner:{events:[{id:'legacy-event',title:'Legacy appointment',start:'2026-12-19',end:'2026-12-19',allDay:true,kind:'Appointment',category:'Medical',location:'',notes:'',status:'Scheduled',repeat:'None',reminder:'None',subtasks:[]}],completed:{}},preIC:{steps:{jst:true}}};
function session(owner,storage=new Map()){
 const nodes=new Map([['view',{}],['account-sync-status',{}]]),key='nctt-account-v2:'+owner;
 const ctx={NCTT_SIGNED_IN:true,KEY:key,state:{eas:'2027-03-15',done:{},notes:{},profile:{displayName:'Profile'},planner:{events:[],completed:{}}},page:'Overview',
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  document:{getElementById:id=>nodes.get(id)||null},render(){},esc:String,confirm:()=>true,setTimeout:()=>1,clearTimeout(){},
  save(){storage.set(key,JSON.stringify(ctx.state));ctx.sync?.changed()},
  async fetch(path,options={}){const req=new Request('https://tracker.test'+path,{...options,headers:{...options.headers,origin:'https://tracker.test','oai-authenticated-user-id':owner}});return (path==='/api/planner'?planner:transition)[options.method||'GET'](req);}};
 vm.createContext(ctx);
 for(const file of ['account-model','preic','planner-account','account-sync'])vm.runInContext(fs.readFileSync('public/'+file+'.js','utf8'),ctx);
 vm.runInContext('this.sync=AccountSync;this.account=PlannerAccount',ctx);
 return {ctx,storage,key,nodes};
}
(async()=>{
 const storage=new Map([['nextchapter-stefan-v1',JSON.stringify(legacy)]]),a=session('alice',storage);
 await a.ctx.sync.load();assert.equal(a.ctx.state.done.ic,false,'legacy progress must not silently import');
 await a.ctx.account.load();assert.equal(a.ctx.state.planner.events.length,0);
 a.ctx.state.done.ic=true;a.ctx.sync.changed();assert.ok(storage.get(a.key+'-pending'));
 await Promise.all([a.ctx.sync.flush(),a.ctx.sync.flush()]);assert.equal(storage.has(a.key+'-pending'),false);
 const fresh=session('alice');await fresh.ctx.sync.load();assert.equal(fresh.ctx.state.done.ic,true);
 const b=session('bob',storage);await b.ctx.sync.load();assert.equal(b.ctx.state.done.ic,false);assert.notEqual(a.key,b.key);
 await b.ctx.sync.importLocal();assert.equal(b.ctx.state.done.ic,true);assert.equal(b.ctx.state.notes.ic.text,'Legacy note');
 assert.equal(b.ctx.state.planner.events[0].id,'legacy-event');assert.ok(storage.has('nextchapter-stefan-v1'),'original legacy backup survives import');
 assert.equal(await b.ctx.account.scheduleTrs({trsScheduled:true,trsStart:'2026-11-02',trsEnd:'2026-11-06',transitionOffice:'Office'}),true);
 const onNewDevice=session('bob');await onNewDevice.ctx.sync.load();await onNewDevice.ctx.account.load();assert.equal(onNewDevice.ctx.state.profile.trsScheduled,true);assert.equal(onNewDevice.ctx.state.profile.trsStart,'2026-11-02');
 assert.equal(await onNewDevice.ctx.account.scheduleTrs({trsScheduled:false}),true);assert.equal(onNewDevice.ctx.state.profile.trsScheduled,false);
 assert.equal(await onNewDevice.ctx.account.scheduleTrs({trsScheduled:true,trsStart:'2026-12-01',trsEnd:'2026-12-05',transitionOffice:'Office'}),true);assert.equal(onNewDevice.ctx.state.profile.trsStart,'2026-12-01');
 const one=session('alice'),two=session('alice');await one.ctx.sync.load();await two.ctx.sync.load();
 one.ctx.state.notes.ic={text:'New note',date:''};one.ctx.sync.changed();assert.equal(await one.ctx.sync.flush(),true);
 two.ctx.state.notes.ic={text:'Stale note',date:''};two.ctx.sync.changed();assert.equal(await two.ctx.sync.flush(),false);
 assert.ok(two.storage.get(two.key+'-pending'),'conflict preserves a recoverable local copy');
 const verify=session('alice');await verify.ctx.sync.load();assert.equal(verify.ctx.state.notes.ic.text,'New note');
 console.log('PASS: explicit legacy import, account-scoped browser storage, checklist round trip, no cross-account import, and recoverable revision conflicts.');
})().catch(e=>{console.error(e);process.exitCode=1});
