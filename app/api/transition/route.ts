import {z} from 'zod';
import {env} from 'cloudflare:workers';
import {sameOrigin} from '../../../lib/docs';
import {catalog,ensureUser,mutation,dateOnly,zone,isoNow} from '../../../lib/persistence';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function snapshot(db:D1Database,owner:string){
  const result=await db.batch([
    db.prepare('SELECT display_name AS displayName,eas_date AS easDate,time_zone AS timeZone,plan_revision AS revision FROM users WHERE id=?').bind(owner),
    db.prepare(`SELECT id,status,notes,due_date AS dueDate,completed_at AS completedAt FROM transition_tasks WHERE owner_id=? AND id IN(SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(owner,JSON.stringify(catalog)),
    db.prepare("SELECT id,revision FROM events WHERE owner_id=? AND id IN ('trs','cap','cmd') AND deleted_at IS NULL").bind(owner),
  ]);
  return {profile:result[0].results[0],tasks:result[1].results,eventRevisions:result[2].results};
}
export async function GET(request:Request){
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return reply({error:'Sign in to load your checklist.'},401);
  try{if(!env.DB)throw Error();await ensureUser(env.DB,owner);return reply(await snapshot(env.DB,owner))}
  catch{return reply({error:'Your checklist is temporarily unavailable.'},503)}
}
export async function PUT(request:Request){
  const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return reply({error:'Sign in to save your checklist.'},401);
  try{sameOrigin(request)}catch{return reply({error:'Origin not allowed.'},403)}
  let input:unknown;
  try{const raw=await request.text();if(raw.length>128000)return reply({error:'Checklist is too large.'},413);input=JSON.parse(raw)}catch{return reply({error:'Invalid checklist.'},400)}
  const known=new Set(catalog.map(t=>t.id));
  const parsed=z.object({
    revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),importing:z.boolean().optional(),
    profile:z.object({easDate:z.string().refine(dateOnly).nullable(),timeZone:z.string().refine(zone).nullable(),displayName:z.string().max(80).refine(v=>!!v.trim()).nullable()}),
    tasks:z.array(z.object({id:z.string().refine(id=>known.has(id)),status:z.enum(['todo','in_progress','completed']),notes:z.string().max(16000),dueDate:z.string().refine(dateOnly).nullable()})).length(catalog.length)
      .refine(rows=>new Set(rows.map(t=>t.id)).size===catalog.length),
  }).safeParse(input);
  if(!parsed.success)return reply({error:'Check your checklist and profile details.'},400);
  const data=parsed.data;
  // The pre-counseling parent is derived from its required children, never an independent flag.
  const steps=data.tasks.filter((t)=>catalog.some(c=>c.id===t.id&&c.parentId==='checklist/preic'&&!c.optional));
  data.tasks.find((t)=>t.id==='checklist/preic')!.status=steps.every((t)=>t.status==='completed')?'completed':steps.some((t)=>t.status!=='todo')?'in_progress':'todo';
  try{
    const db=env.DB;if(!db)throw Error();await ensureUser(db,owner);
    const m=mutation(db,owner,'plan_revision=?',[data.revision],true),payload=JSON.stringify(data.tasks),now=isoNow();
    const results=await db.batch([
      m.first,
      m.bind(`UPDATE users SET display_name=?,eas_date=?,time_zone=? WHERE id=? AND ${m.gate}`,[data.profile.displayName,data.profile.easDate,data.profile.timeZone,owner]),
      // A checklist change also invalidates an open linked-calendar editor.
      m.bind(`UPDATE events SET revision=revision+1 WHERE owner_id=? AND id IN ('trs','cap','cmd') AND EXISTS(
        SELECT 1 FROM transition_tasks t,json_each(?) j WHERE t.owner_id=events.owner_id AND t.id=events.task_id
        AND t.id=json_extract(j.value,'$.id') AND (t.status<>json_extract(j.value,'$.status') OR t.notes<>json_extract(j.value,'$.notes'))
      ) AND ${m.gate}`,[owner,payload]),
      m.bind(`UPDATE transition_tasks AS t SET
        status=json_extract(j.value,'$.status'),notes=json_extract(j.value,'$.notes'),due_date=json_extract(j.value,'$.dueDate'),
        completed_at=CASE WHEN json_extract(j.value,'$.status')='completed' THEN CASE WHEN t.status='completed' THEN t.completed_at ELSE ? END ELSE NULL END,
        updated_at=?,revision=t.revision+1 FROM json_each(?) j
        WHERE t.owner_id=? AND t.id=json_extract(j.value,'$.id') AND ${m.gate}`,[data.importing?null:now,now,payload,owner]),
    ]);
    if(!results[0].meta.changes)return reply({error:'Your checklist changed elsewhere. Reload before saving.'},409);
    return reply(await snapshot(db,owner));
  }catch{return reply({error:'Could not save your checklist. Reload and try again.'},503)}
}
