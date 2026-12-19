import {z} from 'zod';
import {dateOnly,zone,reminderMinutes} from './persistence';
export const builtin=['trs','cap','cmd'];
export const eventId=z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).refine(id=>!['__proto__','constructor','prototype'].includes(id));
const civilDateTime=z.string().refine(v=>/^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(v)&&dateOnly(v.slice(0,10)));
export const eventSchema=z.object({
  id:eventId,title:z.string().max(180).refine(v=>!!v.trim()),category:z.string().max(64),notes:z.string().max(16000),
  kind:z.enum(['Appointment','Task','Deadline']),status:z.enum(['Scheduled','In progress','Completed']),
  start:civilDateTime,end:civilDateTime,allDay:z.boolean(),linked:z.boolean().optional(),
  repeat:z.enum(['None','Daily','Weekly','Monthly']),until:z.string().optional(),
  reminder:z.string().refine(v=>Object.hasOwn(reminderMinutes,v)),location:z.string().max(1000),
  timeZone:z.string().refine(zone).nullable().optional(),
  subtasks:z.array(z.object({id:eventId.optional(),title:z.string().max(180).refine(v=>!!v.trim()),done:z.boolean()})).max(100),
}).refine(e=>!!e.linked===builtin.includes(e.id)&&(!e.linked||e.repeat==='None')&&e.end>=e.start&&
  e.start.length===(e.allDay?10:16)&&e.end.length===e.start.length&&
  (e.repeat==='None'||(dateOnly(e.until)&&e.until>=e.start.slice(0,10)))&&
  new Set(e.subtasks.map((s,i)=>s.id??String(i))).size===e.subtasks.length);
export const plannerCommand=z.object({
  id:eventId,revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),event:z.unknown().optional(),
  occurrenceDate:z.string().optional(),completed:z.boolean().optional(),
});
export type PlannerCommand=z.infer<typeof plannerCommand>;
