# Normalized persistence cutover

This is an upgrade from migrations 0000–0002, not a fresh 0000 migration. Keep the
original migrations and their metadata. The 0003 Drizzle snapshot was generated
with the repository's pinned drizzle-kit; its SQL was then adapted for data copying
and D1 foreign-key enforcement. Do not replace the reviewed SQL with the default
SQLite rebuild output that disables foreign keys.

## Data model

- users: stable authenticated ID, optional display/email/EAS/time-zone fields.
  `plan_revision` guards checklist snapshots. `write_token` gates dependent writes
  inside one atomic D1 batch; it is never exposed to the client.
- transition_tasks: owned task records and parent/child subtasks. The main checklist
  uses `checklist/…`, preparation uses `preic/…`, and calendar actions use `planner/…`.
  A calendar item has one task and at most one schedule/series. There are no
  free-form reparenting endpoints. Pre-counseling parent completion derives from
  its required children; the optional Marine for Life item does not block it.
- events: civil dates/times, recurrence, reminder, revision, and deletion marker.
  A linked checklist event shares its task's completion and notes. Individual
  recurring completion is stored in event_occurrence_completions.
- documents/document_folders: existing IDs and R2 keys are preserved. Composite
  foreign keys reject links to another user's folder or task. Account/file deletion
  must coordinate R2 cleanup explicitly; D1 must not cascade away R2 metadata.
- planner_events: retained legacy payloads and deletion markers, never dual-written.
  Do not remove it until data reconciliation and deletion-marker retention have
  been separately designed and verified.

An imported completed task may have an unknown completed_at. Reopening clears the
value; a newly completed action records server time. Overdue status and overall
percentages remain derived. New IDs come from the application, not SQL defaults.

## Before applying 0003

1. Export/back up D1 and rehearse on a copy. Verify which old migrations are already
   applied: the documented `d1 execute --file` flow does not maintain an applied
   migrations ledger. Do not replay applied files.
2. Pause legacy writes for the migration and coordinated application deployment.
   The old document API cannot write canonical `preic/…` links or register users.
   The old planner API would continue writing the retained JSON table.
3. Check legacy payloads against the planner contract, including valid real dates,
   recurrence, ordered subtasks, and statuses. Resolve empty subtask titles,
   unknown document task keys, folder cycles/orphans, cross-owner references,
   and duplicate object keys rather than silently discarding records.
4. The migration has fail-fast checks for invalid JSON, recognized legacy status,
   reminders, subtask arrays, document references, and duplicate object keys.
   Remaining constraints reject incompatible rows during copying. If a local CLI
   failure leaves partial migration state, restore the rehearsal copy; do not
   blindly rerun 0003 or delete the original records.

## Local execution

Build first to generate the repository's Wrangler configuration:

```sh
npm run build
```

On a new local database apply 0000, 0001, and 0002 in order first. On an existing
local database apply only pending migrations. Apply 0003 once:

```sh
node --import ./scripts/sites-env.mjs \
  ./node_modules/wrangler/bin/wrangler.js d1 execute DB \
  --local --config dist/server/wrangler.json \
  --persist-to .wrangler/state \
  --file drizzle/0003_nctt_normalized_core.sql
```

Then inspect counts, preserved object keys, namespaced links, event revisions,
subtask order, and deletion markers. `PRAGMA foreign_key_check` must return no rows.
A fresh `npm run db:generate` should report no schema changes.

Production migration and application deployment are separate operations. This
change does not execute production SQL. Do not roll the old application back onto
the upgraded database without restoring a compatible database backup as well.

## Browser imports and recovery

The migration cannot read browser-local checklist state. On the updated tracker,
sign in and use **Import browser checklist & calendar**. Confirm ownership before
replacing the online checklist/basic profile. New accounts do not inherit the old
hardcoded counseling completion. Calendar import adds missing events, respects
known deletion markers, and imports valid recurring completion dates.

The source browser backup is retained, including when an import fails partway.
Normal checklist save failures retain an account-scoped pending copy. Reload the
online checklist, then explicitly import that pending copy if it should replace
the online version. Do not bypass revision conflicts automatically.

Settings outside the basic profile, calculators, and encrypted vault remain local.
Time zones are stored for new calendar edits; historical civil times are preserved
without guessing their zone. This change does not add server-push/SMS reminders.

## Verification

```sh
npm test
npm run typecheck
npm run build
```

Tests cover upgrades with existing data, failed-preflight rollback, isolated owners,
checklist/profile round trips, atomic stale-write rejection, shared milestone
completion, stable subtasks, recurring completion, document compatibility, explicit
legacy imports, preserved browser recovery copies, and retained deletion markers.
