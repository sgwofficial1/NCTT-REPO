-- Apply after 0000-0002 with legacy writes paused. Keep planner_events intact.
-- Abort on legacy rows that cannot be migrated without guessing or losing data.
CREATE TABLE _nctt_0003_guard (invalid_count INTEGER NOT NULL CHECK (invalid_count=0));
--> statement-breakpoint
INSERT INTO _nctt_0003_guard SELECT count(*) FROM documents d WHERE
 (d.folder_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM document_folders f WHERE f.id=d.folder_id AND f.owner_id=d.owner_id))
 OR (d.linked_task IS NOT NULL AND d.linked_task NOT IN ('dd2648','vmet','jst','itp','guide','roob'));
--> statement-breakpoint
INSERT INTO _nctt_0003_guard SELECT count(*) FROM document_folders f WHERE f.parent_id IS NOT NULL AND
 (f.parent_id=f.id OR NOT EXISTS(SELECT 1 FROM document_folders p WHERE p.id=f.parent_id AND p.owner_id=f.owner_id));
--> statement-breakpoint
INSERT INTO _nctt_0003_guard SELECT count(*) FROM (SELECT object_key FROM documents GROUP BY object_key HAVING count(*)>1);
--> statement-breakpoint
INSERT INTO _nctt_0003_guard SELECT count(*) FROM planner_events WHERE payload IS NOT NULL AND NOT json_valid(payload);
--> statement-breakpoint
INSERT INTO _nctt_0003_guard SELECT count(*) FROM planner_events WHERE payload IS NOT NULL AND (
 json_extract(payload,'$.status') IS NULL OR json_extract(payload,'$.status') NOT IN ('Scheduled','In progress','Completed')
 OR json_extract(payload,'$.reminder') IS NULL OR json_extract(payload,'$.reminder') NOT IN ('None','At start','15 minutes before','1 hour before','1 day before')
 OR json_type(payload,'$.subtasks') IS NOT 'array');
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`display_name` text,
	`eas_date` text,
	`time_zone` text,
	`plan_revision` integer DEFAULT 0 NOT NULL,
	`write_token` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT "users_revision" CHECK("users"."plan_revision" >= 0)
);
--> statement-breakpoint
INSERT INTO users(id) SELECT owner_id FROM documents UNION SELECT owner_id FROM document_folders UNION SELECT owner_id FROM planner_events;
--> statement-breakpoint
CREATE TABLE `transition_tasks` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`parent_id` text,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`due_date` text,
	`status` text DEFAULT 'todo' NOT NULL,
	`completed_at` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `id`),
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`,`parent_id`) REFERENCES `transition_tasks`(`owner_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tasks_title" CHECK(length(trim("transition_tasks"."title")) > 0),
	CONSTRAINT "tasks_status" CHECK("transition_tasks"."status" IN ('todo','in_progress','completed')),
	CONSTRAINT "tasks_completion" CHECK("transition_tasks"."completed_at" IS NULL OR "transition_tasks"."status" = 'completed'),
	CONSTRAINT "tasks_parent" CHECK("transition_tasks"."parent_id" IS NULL OR "transition_tasks"."parent_id" <> "transition_tasks"."id"),
	CONSTRAINT "tasks_revision" CHECK("transition_tasks"."revision" >= 1)
);
--> statement-breakpoint
CREATE INDEX `tasks_owner_status_due` ON `transition_tasks` (`owner_id`,`status`,`due_date`);
--> statement-breakpoint
CREATE INDEX `tasks_owner_parent` ON `transition_tasks` (`owner_id`,`parent_id`);
--> statement-breakpoint
INSERT INTO transition_tasks(owner_id,id,parent_id,title,category,sort_order) SELECT u.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.parentId'),json_extract(j.value,'$.title'),json_extract(j.value,'$.category'),json_extract(j.value,'$.sortOrder') FROM users u,json_each('[{"id":"checklist/preic","parentId":null,"title":"Pre-Initial Counseling","category":"TRP","daysBeforeEas":null,"sortOrder":0,"optional":false},{"id":"checklist/ic","parentId":null,"title":"Initial Counseling","category":"TRP","daysBeforeEas":365,"sortOrder":1,"optional":false},{"id":"checklist/pre","parentId":null,"title":"Pre-Separation Counseling","category":"TRP","daysBeforeEas":365,"sortOrder":2,"optional":false},{"id":"checklist/trs","parentId":null,"title":"Attend TRS","category":"TRP","daysBeforeEas":180,"sortOrder":3,"optional":false},{"id":"checklist/itp","parentId":null,"title":"Update Individual Transition Plan","category":"TRP","daysBeforeEas":120,"sortOrder":4,"optional":false},{"id":"checklist/tier","parentId":null,"title":"Confirm tier-specific readiness documents","category":"TRP","daysBeforeEas":120,"sortOrder":5,"optional":false},{"id":"checklist/cap","parentId":null,"title":"Complete Capstone Review","category":"TRP","daysBeforeEas":120,"sortOrder":6,"optional":false},{"id":"checklist/cmd","parentId":null,"title":"Complete Commander\u2019s Verification","category":"TRP","daysBeforeEas":90,"sortOrder":7,"optional":false},{"id":"checklist/jst","parentId":null,"title":"Download JST and compare college programs","category":"College","daysBeforeEas":null,"sortOrder":8,"optional":false},{"id":"checklist/gi","parentId":null,"title":"Review GI Bill eligibility and apply","category":"College","daysBeforeEas":null,"sortOrder":9,"optional":false},{"id":"checklist/school","parentId":null,"title":"Choose schools and track application deadlines","category":"College","daysBeforeEas":null,"sortOrder":10,"optional":false},{"id":"checklist/sbbrief","parentId":null,"title":"Attend New River SkillBridge information session","category":"SkillBridge","daysBeforeEas":null,"sortOrder":11,"optional":false},{"id":"checklist/sbprovider","parentId":null,"title":"Select approved provider and training dates","category":"SkillBridge","daysBeforeEas":null,"sortOrder":12,"optional":false},{"id":"checklist/sbpacket","parentId":null,"title":"Submit application and obtain command approval","category":"SkillBridge","daysBeforeEas":null,"sortOrder":13,"optional":false},{"id":"checklist/bdd","parentId":null,"title":"Review BDD claim eligibility and submit if applicable","category":"VA benefits","daysBeforeEas":90,"sortOrder":14,"optional":false},{"id":"checklist/vahealth","parentId":null,"title":"Review VA healthcare enrollment and coverage","category":"VA benefits","daysBeforeEas":null,"sortOrder":15,"optional":false},{"id":"checklist/vso","parentId":null,"title":"Meet a VA-accredited representative","category":"VA benefits","daysBeforeEas":null,"sortOrder":16,"optional":false},{"id":"checklist/str","parentId":null,"title":"Obtain medical and dental records","category":"Medical","daysBeforeEas":null,"sortOrder":17,"optional":false},{"id":"checklist/sha","parentId":null,"title":"Arrange separation health assessment","category":"Medical","daysBeforeEas":null,"sortOrder":18,"optional":false},{"id":"checklist/coverage","parentId":null,"title":"Plan health insurance and prescriptions","category":"Medical","daysBeforeEas":null,"sortOrder":19,"optional":false},{"id":"checklist/budget","parentId":null,"title":"Build civilian monthly budget","category":"Finances","daysBeforeEas":null,"sortOrder":20,"optional":false},{"id":"checklist/pay","parentId":null,"title":"Review final pay, leave and TSP access","category":"Finances","daysBeforeEas":null,"sortOrder":21,"optional":false},{"id":"checklist/bank","parentId":null,"title":"Update personal banking and contact details","category":"Finances","daysBeforeEas":null,"sortOrder":22,"optional":false},{"id":"checklist/home","parentId":null,"title":"Choose post-service location and housing","category":"Housing","daysBeforeEas":null,"sortOrder":23,"optional":false},{"id":"checklist/move","parentId":null,"title":"Coordinate move and transportation","category":"Housing","daysBeforeEas":null,"sortOrder":24,"optional":false},{"id":"checklist/checkout","parentId":null,"title":"Obtain unit and IPAC checkout requirements","category":"Final checkout","daysBeforeEas":null,"sortOrder":25,"optional":false},{"id":"checklist/gear","parentId":null,"title":"Complete gear turn-in and clearances","category":"Final checkout","daysBeforeEas":null,"sortOrder":26,"optional":false},{"id":"checklist/dd214","parentId":null,"title":"Review DD214 and retain separation documents","category":"Final checkout","daysBeforeEas":null,"sortOrder":27,"optional":false},{"id":"checklist/access","parentId":null,"title":"Test personal access to government accounts","category":"Final checkout","daysBeforeEas":null,"sortOrder":28,"optional":false},{"id":"preic/dd2648","parentId":"checklist/preic","title":"Launch DD Form 2648 eForm","category":"TRP","daysBeforeEas":null,"sortOrder":0,"optional":false},{"id":"preic/va","parentId":"checklist/preic","title":"Register on VA.gov","category":"TRP","daysBeforeEas":null,"sortOrder":1,"optional":false},{"id":"preic/vmet","parentId":"checklist/preic","title":"Download VMET (DD Form 2586)","category":"TRP","daysBeforeEas":null,"sortOrder":2,"optional":false},{"id":"preic/jst","parentId":"checklist/preic","title":"Download Joint Services Transcript (JST)","category":"TRP","daysBeforeEas":null,"sortOrder":3,"optional":false},{"id":"preic/itp","parentId":"checklist/preic","title":"Complete NAVMC 17031 Self-Assessment / ITP","category":"TRP","daysBeforeEas":null,"sortOrder":4,"optional":false},{"id":"preic/mol","parentId":"checklist/preic","title":"Update your MOL email address","category":"TRP","daysBeforeEas":null,"sortOrder":5,"optional":false},{"id":"preic/guide","parentId":"checklist/preic","title":"Review the Pre-Separation Counseling Resource Guide","category":"TRP","daysBeforeEas":null,"sortOrder":6,"optional":false},{"id":"preic/roob","parentId":"checklist/preic","title":"Complete Reserve Obligations & Opportunities Brief (ROOB)","category":"TRP","daysBeforeEas":null,"sortOrder":7,"optional":false},{"id":"preic/mfl","parentId":"checklist/preic","title":"Join the Marine for Life Network","category":"TRP","daysBeforeEas":null,"sortOrder":8,"optional":true}]') j;
--> statement-breakpoint
CREATE TABLE `events` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`all_day` integer DEFAULT false NOT NULL,
	`time_zone` text,
	`location` text DEFAULT '' NOT NULL,
	`repeat` text DEFAULT 'None' NOT NULL,
	`repeat_until` text,
	`reminder_minutes` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`owner_id`, `id`),
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`,`task_id`) REFERENCES `transition_tasks`(`owner_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "events_kind" CHECK("events"."kind" IN ('Appointment','Task','Deadline')),
	CONSTRAINT "events_all_day" CHECK("events"."all_day" IN (0,1)),
	CONSTRAINT "events_range" CHECK("events"."ends_at" >= "events"."starts_at" AND (("events"."all_day"=1 AND length("events"."starts_at")=10 AND length("events"."ends_at")=10) OR ("events"."all_day"=0 AND length("events"."starts_at")=16 AND length("events"."ends_at")=16))),
	CONSTRAINT "events_repeat" CHECK("events"."repeat" IN ('None','Daily','Weekly','Monthly')),
	CONSTRAINT "events_repeat_until" CHECK(("events"."repeat"='None' AND "events"."repeat_until" IS NULL) OR ("events"."repeat"<>'None' AND "events"."repeat_until" IS NOT NULL AND length("events"."repeat_until")=10 AND "events"."repeat_until">=substr("events"."starts_at",1,10))),
	CONSTRAINT "events_reminder" CHECK("events"."reminder_minutes" IS NULL OR "events"."reminder_minutes" IN (0,15,60,1440)),
	CONSTRAINT "events_revision" CHECK("events"."revision">=1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_owner_task` ON `events` (`owner_id`,`task_id`);
--> statement-breakpoint
CREATE INDEX `events_owner_start` ON `events` (`owner_id`,`starts_at`);
--> statement-breakpoint
CREATE TABLE `event_occurrence_completions` (
	`owner_id` text NOT NULL,
	`event_id` text NOT NULL,
	`occurrence_date` text NOT NULL,
	`completed_at` text,
	PRIMARY KEY(`owner_id`, `event_id`, `occurrence_date`),
	FOREIGN KEY (`owner_id`,`event_id`) REFERENCES `events`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "occurrence_date_length" CHECK(length("event_occurrence_completions"."occurrence_date")=10)
);
--> statement-breakpoint
INSERT INTO transition_tasks(owner_id,id,title,category,notes,status,revision)
 SELECT owner_id,'planner/'||event_id,json_extract(payload,'$.title'),json_extract(payload,'$.category'),json_extract(payload,'$.notes'),
 CASE json_extract(payload,'$.status') WHEN 'Completed' THEN 'completed' WHEN 'In progress' THEN 'in_progress' ELSE 'todo' END,revision
 FROM planner_events WHERE payload IS NOT NULL;
--> statement-breakpoint
INSERT INTO events(owner_id,id,task_id,kind,starts_at,ends_at,all_day,location,repeat,repeat_until,reminder_minutes,revision)
 SELECT owner_id,event_id,'planner/'||event_id,json_extract(payload,'$.kind'),json_extract(payload,'$.start'),json_extract(payload,'$.end'),
 json_extract(payload,'$.allDay'),json_extract(payload,'$.location'),json_extract(payload,'$.repeat'),
 CASE WHEN json_extract(payload,'$.repeat')<>'None' THEN json_extract(payload,'$.until') END,
 CASE json_extract(payload,'$.reminder') WHEN 'At start' THEN 0 WHEN '15 minutes before' THEN 15 WHEN '1 hour before' THEN 60 WHEN '1 day before' THEN 1440 END,revision
 FROM planner_events WHERE payload IS NOT NULL;
--> statement-breakpoint
INSERT INTO transition_tasks(owner_id,id,parent_id,title,category,status,sort_order)
 SELECT p.owner_id,'planner/'||p.event_id||'/subtask/'||s.key,'planner/'||p.event_id,json_extract(s.value,'$.title'),json_extract(p.payload,'$.category'),
 CASE json_extract(s.value,'$.done') WHEN 1 THEN 'completed' ELSE 'todo' END,CAST(s.key AS INTEGER)
 FROM planner_events p,json_each(p.payload,'$.subtasks') s WHERE p.payload IS NOT NULL;
--> statement-breakpoint
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
CREATE TABLE `__new_document_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`parent_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`,`parent_id`) REFERENCES `__new_document_folders`(`owner_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "folders_not_self" CHECK("__new_document_folders"."parent_id" IS NULL OR "__new_document_folders"."parent_id"<>"__new_document_folders"."id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `folders_owner_id` ON `__new_document_folders` (`owner_id`,`id`);
--> statement-breakpoint
INSERT INTO __new_document_folders SELECT id,owner_id,name,parent_id,created_at FROM document_folders;
--> statement-breakpoint
CREATE TABLE `__new_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`folder_id` text,
	`linked_task` text,
	`name` text NOT NULL,
	`category` text DEFAULT 'Uncategorized' NOT NULL,
	`extension` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`object_key` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`,`folder_id`) REFERENCES `__new_document_folders`(`owner_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`,`linked_task`) REFERENCES `transition_tasks`(`owner_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "documents_size" CHECK("__new_documents"."size">=0)
);
--> statement-breakpoint
INSERT INTO __new_documents(id,owner_id,folder_id,linked_task,name,category,extension,mime,size,object_key,created_at)
 SELECT id,owner_id,folder_id,CASE WHEN linked_task IS NOT NULL THEN 'preic/'||linked_task END,name,category,extension,mime,size,object_key,created_at FROM documents;
--> statement-breakpoint
DROP TABLE documents;
--> statement-breakpoint
DROP TABLE document_folders;
--> statement-breakpoint
ALTER TABLE __new_document_folders RENAME TO document_folders;
--> statement-breakpoint
ALTER TABLE __new_documents RENAME TO documents;
--> statement-breakpoint
CREATE INDEX `folders_owner_parent` ON `document_folders` (`owner_id`,`parent_id`);
--> statement-breakpoint
CREATE INDEX `documents_owner_created` ON `documents` (`owner_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `documents_owner_folder` ON `documents` (`owner_id`,`folder_id`);
--> statement-breakpoint
CREATE INDEX `documents_owner_task` ON `documents` (`owner_id`,`linked_task`);
--> statement-breakpoint
CREATE UNIQUE INDEX `documents_object_key` ON `documents` (`object_key`);
--> statement-breakpoint
DROP TABLE _nctt_0003_guard;
--> statement-breakpoint
PRAGMA foreign_key_check;
--> statement-breakpoint
