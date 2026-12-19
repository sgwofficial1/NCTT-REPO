import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
export const users = sqliteTable('users', {
  id: text('id').primaryKey().notNull(), email: text('email'), displayName: text('display_name'),
  easDate: text('eas_date'), timeZone: text('time_zone'),
  planRevision: integer('plan_revision').notNull().default(0),
  writeToken: text('write_token'),
  createdAt: text('created_at').notNull().default(now),
}, t => [check('users_revision', sql`${t.planRevision} >= 0`)]);
export const transitionTasks = sqliteTable('transition_tasks', {
  ownerId: text('owner_id').notNull().references(() => users.id, {onDelete:'restrict'}),
  id: text('id').notNull(), parentId: text('parent_id'), title: text('title').notNull(),
  category: text('category').notNull(), notes: text('notes').notNull().default(''), dueDate: text('due_date'),
  status: text('status', {enum:['todo','in_progress','completed']}).notNull().default('todo'),
  completedAt: text('completed_at'), sortOrder: integer('sort_order').notNull().default(0),
  revision: integer('revision').notNull().default(1),
  createdAt: text('created_at').notNull().default(now), updatedAt: text('updated_at').notNull().default(now),
}, t => [
  primaryKey({columns:[t.ownerId,t.id]}),
  foreignKey({columns:[t.ownerId,t.parentId],foreignColumns:[t.ownerId,t.id]}).onDelete('restrict'),
  index('tasks_owner_status_due').on(t.ownerId,t.status,t.dueDate), index('tasks_owner_parent').on(t.ownerId,t.parentId),
  check('tasks_title',sql`length(trim(${t.title})) > 0`),
  check('tasks_status',sql`${t.status} IN ('todo','in_progress','completed')`),
  check('tasks_completion',sql`${t.completedAt} IS NULL OR ${t.status} = 'completed'`),
  check('tasks_parent',sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
  check('tasks_revision',sql`${t.revision} >= 1`),
]);
export const events = sqliteTable('events', {
  ownerId:text('owner_id').notNull().references(()=>users.id,{onDelete:'restrict'}), id:text('id').notNull(),
  taskId:text('task_id').notNull(), kind:text('kind',{enum:['Appointment','Task','Deadline']}).notNull(),
  startsAt:text('starts_at').notNull(),endsAt:text('ends_at').notNull(),
  allDay:integer('all_day',{mode:'boolean'}).notNull().default(false), timeZone:text('time_zone'),
  location:text('location').notNull().default(''), repeat:text('repeat',{enum:['None','Daily','Weekly','Monthly']}).notNull().default('None'),
  repeatUntil:text('repeat_until'),reminderMinutes:integer('reminder_minutes'),revision:integer('revision').notNull().default(1),deletedAt:text('deleted_at'),
},t=>[
  primaryKey({columns:[t.ownerId,t.id]}),
  foreignKey({columns:[t.ownerId,t.taskId],foreignColumns:[transitionTasks.ownerId,transitionTasks.id]}).onDelete('restrict'),
  uniqueIndex('events_owner_task').on(t.ownerId,t.taskId),index('events_owner_start').on(t.ownerId,t.startsAt),
  check('events_kind',sql`${t.kind} IN ('Appointment','Task','Deadline')`),check('events_all_day',sql`${t.allDay} IN (0,1)`),
  check('events_range',sql`${t.endsAt} >= ${t.startsAt} AND ((${t.allDay}=1 AND length(${t.startsAt})=10 AND length(${t.endsAt})=10) OR (${t.allDay}=0 AND length(${t.startsAt})=16 AND length(${t.endsAt})=16))`),
  check('events_repeat',sql`${t.repeat} IN ('None','Daily','Weekly','Monthly')`),
  check('events_repeat_until',sql`(${t.repeat}='None' AND ${t.repeatUntil} IS NULL) OR (${t.repeat}<>'None' AND ${t.repeatUntil} IS NOT NULL AND length(${t.repeatUntil})=10 AND ${t.repeatUntil}>=substr(${t.startsAt},1,10))`),
  check('events_reminder',sql`${t.reminderMinutes} IS NULL OR ${t.reminderMinutes} IN (0,15,60,1440)`),check('events_revision',sql`${t.revision}>=1`),
]);
export const eventOccurrenceCompletions=sqliteTable('event_occurrence_completions',{
  ownerId:text('owner_id').notNull(),eventId:text('event_id').notNull(),occurrenceDate:text('occurrence_date').notNull(),completedAt:text('completed_at'),
},t=>[primaryKey({columns:[t.ownerId,t.eventId,t.occurrenceDate]}),
  foreignKey({columns:[t.ownerId,t.eventId],foreignColumns:[events.ownerId,events.id]}).onDelete('cascade'),
  check('occurrence_date_length',sql`length(${t.occurrenceDate})=10`)]);
export const documentFolders=sqliteTable('document_folders',{
  id:text('id').primaryKey().notNull(),ownerId:text('owner_id').notNull().references(()=>users.id,{onDelete:'restrict'}),
  name:text('name').notNull(),parentId:text('parent_id'),createdAt:text('created_at').notNull(),
},t=>[uniqueIndex('folders_owner_id').on(t.ownerId,t.id),index('folders_owner_parent').on(t.ownerId,t.parentId),
  foreignKey({columns:[t.ownerId,t.parentId],foreignColumns:[t.ownerId,t.id]}).onDelete('no action'),
  check('folders_not_self',sql`${t.parentId} IS NULL OR ${t.parentId}<>${t.id}`)]);
export const documents=sqliteTable('documents',{
  id:text('id').primaryKey().notNull(),ownerId:text('owner_id').notNull().references(()=>users.id,{onDelete:'restrict'}),
  folderId:text('folder_id'),linkedTask:text('linked_task'),name:text('name').notNull(),category:text('category').notNull().default('Uncategorized'),
  extension:text('extension').notNull(),mime:text('mime').notNull(),size:integer('size').notNull(),objectKey:text('object_key').notNull(),createdAt:text('created_at').notNull(),
},t=>[
  foreignKey({columns:[t.ownerId,t.folderId],foreignColumns:[documentFolders.ownerId,documentFolders.id]}).onDelete('restrict'),
  foreignKey({columns:[t.ownerId,t.linkedTask],foreignColumns:[transitionTasks.ownerId,transitionTasks.id]}).onDelete('restrict'),
  index('documents_owner_created').on(t.ownerId,t.createdAt),index('documents_owner_folder').on(t.ownerId,t.folderId),index('documents_owner_task').on(t.ownerId,t.linkedTask),
  uniqueIndex('documents_object_key').on(t.objectKey),check('documents_size',sql`${t.size}>=0`),
]);
// Legacy payloads and tombstones are retained for cutover verification only.
export const plannerEvents=sqliteTable('planner_events',{
  owner:text('owner_id').notNull(),id:text('event_id').notNull(),payload:text('payload'),revision:integer('revision').notNull(),
},t=>[primaryKey({columns:[t.owner,t.id]})]);
