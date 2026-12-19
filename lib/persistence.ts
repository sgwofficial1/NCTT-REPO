import catalog from './task-catalog.json';
export {catalog};
export const isoNow = () => new Date().toISOString();
export function dateOnly(value: unknown): value is string {
  if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d=new Date(value+'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value;
}
export function zone(value: unknown): value is string {
  if(typeof value !== 'string' || value.length>100)return false;
  try { new Intl.DateTimeFormat('en-US',{timeZone:value}); return true; } catch {return false;}
}
export async function ensureUser(db:D1Database, id:string) {
  await db.prepare('INSERT INTO users(id) VALUES(?) ON CONFLICT(id) DO NOTHING').bind(id).run();
  // One statement keeps parent/child provisioning atomic and avoids D1 parameter limits.
  await db.prepare(`INSERT INTO transition_tasks(owner_id,id,parent_id,title,category,sort_order)
    SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.parentId'),json_extract(value,'$.title'),
      json_extract(value,'$.category'),json_extract(value,'$.sortOrder')
    FROM json_each(?) WHERE true ON CONFLICT(owner_id,id) DO NOTHING`).bind(id,JSON.stringify(catalog)).run();
}
// D1 batch is transactional. Every dependent statement is gated by a unique token
// acquired with a revision predicate INSIDE that same batch; stale writes do nothing.
export function mutation(db:D1Database, owner:string, predicate:string, args:unknown[], bumpPlan=false) {
  const token=crypto.randomUUID();
  const first=db.prepare(`UPDATE users SET write_token=?${bumpPlan?',plan_revision=plan_revision+1':''} WHERE id=? AND (${predicate})`).bind(token,owner,...args);
  const gate='EXISTS (SELECT 1 FROM users WHERE id=? AND write_token=?)';
  return {first,gate,bind:(query:string,values:unknown[]=[])=>db.prepare(query).bind(...values,owner,token)};
}
export function taskStatus(status:string){return status==='Completed'?'completed':status==='In progress'?'in_progress':'todo';}
export const reminderMinutes:Record<string,number|null>={'None':null,'At start':0,'15 minutes before':15,'1 hour before':60,'1 day before':1440};
