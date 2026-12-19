import {env} from 'cloudflare:workers';
import {builtin,eventSchema,plannerCommand,type PlannerCommand} from '../../../lib/planner-validation';
import {sameOrigin} from '../../../lib/docs';
import {ensureUser, mutation, dateOnly, isoNow, reminderMinutes, taskStatus} from '../../../lib/persistence';

function reply(body:unknown,status=200){return Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})}
type EventRow = {
  id:string; task_id:string; revision:number; deleted_at:string|null; title:string; category:string; notes:string; status:string;
  kind:string; starts_at:string; ends_at:string; all_day:number; time_zone:string|null; location:string; repeat:string; repeat_until:string|null; reminder_minutes:number|null;
};
type SubtaskRow = {id:string; parent_id:string; title:string; status:string};
async function items(db:D1Database,owner:string){
  const results=await db.batch([
    db.prepare(`SELECT e.*,t.title,t.category,t.notes,t.status FROM events e JOIN transition_tasks t ON t.owner_id=e.owner_id AND t.id=e.task_id WHERE e.owner_id=?`).bind(owner),
    db.prepare(`SELECT * FROM transition_tasks WHERE owner_id=? AND id LIKE 'planner/%/subtask/%' ORDER BY sort_order,id`).bind(owner),
    db.prepare(`SELECT event_id,revision FROM planner_events p WHERE owner_id=? AND payload IS NULL AND NOT EXISTS(SELECT 1 FROM events e WHERE e.owner_id=p.owner_id AND e.id=p.event_id)`).bind(owner),
    db.prepare('SELECT event_id,occurrence_date FROM event_occurrence_completions WHERE owner_id=?').bind(owner),
  ]);
  const subs=results[1].results as SubtaskRow[];
  const rows=(results[0].results as EventRow[]).map(r=>({id:r.id,revision:r.revision,event:r.deleted_at?null:{
    id:r.id,title:r.title,category:r.category,notes:r.notes,kind:r.kind,start:r.starts_at,end:r.ends_at,allDay:!!r.all_day,
    location:r.location,repeat:r.repeat,until:r.repeat_until||'',timeZone:r.time_zone,
    reminder:Object.keys(reminderMinutes).find(k=>reminderMinutes[k]===r.reminder_minutes)||'None',
    status:r.status==='completed'?'Completed':r.status==='in_progress'?'In progress':'Scheduled',linked:builtin.includes(r.id),
    subtasks:subs.filter(s=>s.parent_id===r.task_id).map(s=>({id:s.id.split('/subtask/')[1],title:s.title,done:s.status==='completed'})),
  }}));
  rows.push(...(results[2].results as {event_id:string;revision:number}[]).map(r=>({id:r.event_id,revision:r.revision,event:null})));
  const completed=Object.fromEntries((results[3].results as {event_id:string;occurrence_date:string}[]).map(r=>[r.event_id+'@'+r.occurrence_date,true]));
  return {items:rows,completed};
}
export async function GET(request:Request){
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return reply({error:'Sign in to load your schedule.'},401);
  try{if(!env.DB)throw Error('Database unavailable');await ensureUser(env.DB,owner);return reply(await items(env.DB,owner))}
  catch{return reply({error:'Your schedule is temporarily unavailable.'},503)}
}
export async function PUT(request:Request){
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return reply({error:'Sign in to save your schedule.'},401);
  try{sameOrigin(request)}catch{return reply({error:'Origin not allowed.'},403)}
  let input:unknown;try{const raw=await request.text();if(raw.length>128000)return reply({error:'This appointment is too large.'},413);input=JSON.parse(raw)}catch{return reply({error:'Invalid appointment.'},400)}
  const parsed=plannerCommand.safeParse(input);if(!parsed.success)return reply({error:'Invalid appointment.'},400);
  const data=parsed.data;
  try{
    const db=env.DB;if(!db)throw Error('Database unavailable');await ensureUser(db,owner);
    if(data.occurrenceDate!==undefined)return await occurrence(db,owner,data);
    const valid=eventSchema.safeParse(data.event);
    if(data.event===null ? !(data.revision>0&&(!builtin.includes(data.id)||data.id==='trs')) : !valid.success||valid.data.id!==data.id)return reply({error:'Check your appointment details.'},400);
    const e=valid.success?valid.data:null;
    const predicate=data.revision===0
      ? 'NOT EXISTS(SELECT 1 FROM events WHERE owner_id=? AND id=?) AND NOT EXISTS(SELECT 1 FROM planner_events WHERE owner_id=? AND event_id=?)'
      : 'EXISTS(SELECT 1 FROM events WHERE owner_id=? AND id=? AND revision=? AND (deleted_at IS NULL OR ?=1))';
    const args=data.revision===0?[owner,data.id,owner,data.id]:[owner,data.id,data.revision,data.id==='trs'&&e!==null?1:0];
    const m=mutation(db,owner,predicate,args,builtin.includes(data.id)), now=isoNow(),taskId=builtin.includes(data.id)?'checklist/'+data.id:'planner/'+data.id;
    const batch=[m.first];
    if(e===null){
      batch.push(m.bind(`UPDATE events SET deleted_at=?,revision=revision+1 WHERE owner_id=? AND id=? AND ${m.gate}`,[now,owner,data.id]));
    }else{
      batch.push(m.bind(`INSERT INTO transition_tasks(owner_id,id,title,category,notes,status,completed_at)
        SELECT ?,?,?,?,?,?,? WHERE ${m.gate} ON CONFLICT(owner_id,id) DO UPDATE SET
        title=excluded.title,category=excluded.category,notes=excluded.notes,status=excluded.status,
        completed_at=CASE WHEN excluded.status='completed' THEN CASE WHEN transition_tasks.status='completed' THEN transition_tasks.completed_at ELSE excluded.completed_at END ELSE NULL END,
        revision=transition_tasks.revision+1,updated_at=excluded.created_at`,[owner,taskId,e.title,e.category,e.notes,taskStatus(e.status),e.status==='Completed'?now:null]));
      batch.push(m.bind(`INSERT INTO events(owner_id,id,task_id,kind,starts_at,ends_at,all_day,time_zone,location,repeat,repeat_until,reminder_minutes,revision)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${m.gate} ON CONFLICT(owner_id,id) DO UPDATE SET
        kind=excluded.kind,starts_at=excluded.starts_at,ends_at=excluded.ends_at,all_day=excluded.all_day,time_zone=excluded.time_zone,
        location=excluded.location,repeat=excluded.repeat,repeat_until=excluded.repeat_until,reminder_minutes=excluded.reminder_minutes,revision=excluded.revision,deleted_at=NULL`,
        [owner,data.id,taskId,e.kind,e.start,e.end,e.allDay?1:0,e.timeZone??null,e.location,e.repeat,e.repeat==='None'?null:e.until!,reminderMinutes[e.reminder],data.revision+1]));
      // Subtask IDs are stable in the UI; synchronize via upsert before removing absent rows.
      const subs=e.subtasks.map((s,i)=>({id:'planner/'+data.id+'/subtask/'+(s.id??String(i)),title:s.title,status:s.done?'completed':'todo',order:i}));
      batch.push(m.bind(`INSERT INTO transition_tasks(owner_id,id,parent_id,title,category,status,completed_at,sort_order)
        SELECT ?,json_extract(value,'$.id'),?,json_extract(value,'$.title'),?,json_extract(value,'$.status'),
          CASE WHEN json_extract(value,'$.status')='completed' THEN ? END,json_extract(value,'$.order') FROM json_each(?) WHERE ${m.gate}
        ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,status=excluded.status,sort_order=excluded.sort_order,
          completed_at=CASE WHEN excluded.status='completed' THEN CASE WHEN transition_tasks.status='completed' THEN transition_tasks.completed_at ELSE excluded.completed_at END ELSE NULL END,
          revision=transition_tasks.revision+1,updated_at=excluded.created_at`,[owner,taskId,e.category,now,JSON.stringify(subs)]));
      batch.push(m.bind(`DELETE FROM transition_tasks WHERE owner_id=? AND parent_id=? AND id LIKE ? AND id NOT IN(SELECT json_extract(value,'$.id') FROM json_each(?)) AND ${m.gate}`,[owner,taskId,'planner/'+data.id+'/subtask/%',JSON.stringify(subs)]));
      // Preserve completion by occurrence date. Dates outside an edited recurrence are ignored on read by the calendar.
    }
    const results=await db.batch(batch);
    if(!results[0].meta.changes)return reply({error:'This item changed elsewhere. Reload your schedule.'},409);
    return reply({revision:data.revision+1});
  }catch{return reply({error:'Could not save your schedule. Reload and try again.'},503)}
}
function belongs(row:EventRow,date:string){
  if(row.repeat==='None'||date<row.starts_at.slice(0,10)||(!row.repeat_until||date>row.repeat_until))return false;
  const start=row.starts_at.slice(0,10),delta=(Date.parse(date+'T12:00:00Z')-Date.parse(start+'T12:00:00Z'))/86400000;
  return row.repeat==='Daily'||(row.repeat==='Weekly'&&delta%7===0)||(row.repeat==='Monthly'&&date.slice(8)===start.slice(8));
}
async function occurrence(db:D1Database,owner:string,data:PlannerCommand){
  if(!dateOnly(data.occurrenceDate)||typeof data.completed!=='boolean')return reply({error:'Invalid occurrence.'},400);
  const row=await db.prepare('SELECT * FROM events WHERE owner_id=? AND id=? AND deleted_at IS NULL').bind(owner,data.id).first<EventRow>();
  if(!row||!belongs(row,data.occurrenceDate))return reply({error:'Choose an occurrence in this series.'},400);
  const m=mutation(db,owner,'EXISTS(SELECT 1 FROM events WHERE owner_id=? AND id=? AND revision=? AND deleted_at IS NULL)',[owner,data.id,data.revision]);
  const change=data.completed?m.bind(`INSERT INTO event_occurrence_completions(owner_id,event_id,occurrence_date,completed_at) SELECT ?,?,?,? WHERE ${m.gate} ON CONFLICT DO NOTHING`,[owner,data.id,data.occurrenceDate,isoNow()]):m.bind(`DELETE FROM event_occurrence_completions WHERE owner_id=? AND event_id=? AND occurrence_date=? AND ${m.gate}`,[owner,data.id,data.occurrenceDate]);
  const results=await db.batch([m.first,change,m.bind(`UPDATE events SET revision=revision+1 WHERE owner_id=? AND id=? AND ${m.gate}`,[owner,data.id])]);
  return results[0].meta.changes?reply({revision:data.revision+1}):reply({error:'This series changed elsewhere. Reload your schedule.'},409);
}
