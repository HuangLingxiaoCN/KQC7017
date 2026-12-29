# Labwork · F3 Schedule Tasks

## Sign in online

[Open both screens](https://huanglingxiaocn.github.io/KQC7017/#both) · [Manager on desktop](https://huanglingxiaocn.github.io/KQC7017/?client=desktop) · [Technician on phone](https://huanglingxiaocn.github.io/KQC7017/?client=phone)

Open the first link on a computer. Sign in on the left as a manager and on the right as a technician. On a phone, use the technician link. The same four accounts work online and locally.

| Role | Demo user | Email address | Password |
|---|---|---|---|
| Manager | Nadia Tan | manager1@labwork.test | Scope!M1-27 |
| Manager | H. Wong | manager2@labwork.test | Meter!M2-27 |
| Technician | A. Lim | tech1@labwork.test | Probe!T1-27 |
| Technician | S. Raj | tech2@labwork.test | Relay!T2-27 |

**Shared teaching accounts.** These passwords are public. Anyone with this table can use the corresponding role. Enter fictional data only. Do not reuse these passwords. Cloud changes persist and are visible to other assessors with the relevant role.

### Test both roles

1. Sign in as Nadia Tan and A. Lim. The manager sees the task queue. A. Lim sees only their own orders. For a second manager, open the desktop link in a fresh tab or separate browser profile and sign in as H. Wong.
2. Select a queued task, choose A. Lim, preview a free slot and confirm it. Open the alert on the phone. Use **Events** in a manager session to simulate F2 tickets and F5 decisions.
3. Choose **Profile → Sign out** on the phone and switch to S. Raj. A. Lim’s order should be hidden. The manager stays signed in. Use **Sign out** in the desktop header to end that session.
4. The server rejects incorrect passwords and wrong-role logins. Five consecutive wrong passwords pause sign-in for that account for 30 seconds. Sessions survive reloads and expire after four hours.

### Run locally

With Node.js 22.14 or newer, run these commands from the project root.

```sh
npm ci --ignore-scripts
npm run local
```

Wait for **Local Labwork** and open [both screens](http://127.0.0.1:4173/#both) on the same computer. The local server uses a separate PostgreSQL database that resets on restart. Use Ctrl+C to stop it. Local changes never reach Supabase.

### Deployment and access

GitHub Actions builds the production client on pushes to main and publishes it to GitHub Pages. Supabase stores the shared Electronics Lab data. The browser uses a publishable client configuration. The server checks bcrypt password hashes and stores only a digest of each session key. Each request checks role, active status and lab membership. URL parameters cannot select a staff identity.

The two login migrations install `f3_sign_in` and `f3_session_api`, then revoke direct browser access to the older `f3_demo_api`. Supabase Realtime signals updates to the cloud client. The local server uses server-sent events. Each client then requests its own authorised records.

### Verification

- `node scripts/check.mjs` checks Pages, all four cloud accounts, role restrictions, sign-out and the anonymous access boundary. It leaves task and plan records unchanged.
- `npm test` checks TypeScript, the production build and database rules in a disposable cluster.
- `npm run test:login` checks local browser sessions, assignments, plan changes and pagination on port 4189.
- `npm run test:local` runs both local suites. Use Chrome on Windows or Playwright Chromium on other platforms.
- `node tests/run.mjs --upgrade` checks the upgrade from the signed-in release with legacy visits and an open order.
- `npm run test:dual` checks both hosted panes with the sample logins, including role changes and sign-out. The older persona-based scripts for QA01–QA14 require the retired API. Keep that API closed.
- See the [QA evidence](docs/QA.md), [AI log](docs/AI-Iteration.md) and [walkthrough](docs/Walkthrough.md). QA01–QA19 describe v1.3.0 before sign-in was restored. Use the current account table above for all new sessions.

## Technician phone

**My work** shows only orders assigned to the signed-in technician. Today and Upcoming count open orders by booking start in Malaysia time. Upcoming starts tomorrow. Overdue uses the working deadline, so a job booked today can also be overdue. The overview and the next booking always refer to all active work. Tap a count to filter the results or tap it again to remove that filter. The clock row opens the current or next booking.

Search by work order, task, plan, equipment, service or instructions. Combine words with source, priority and status. Active and History keep separate searches and filters while you switch tabs or open details. Active orders default to booking time, falling back to deadline for older records. If the connection drops, the last loaded orders stay visible until a refresh succeeds.

## Manager desktop

**Dashboard** shows open one-off tasks, active plans, overdue work and pending verification. The work list uses each open order’s working deadline or the original task deadline if unassigned. It includes booked plan visits. The seven-day chart and list start today in Malaysia time. The chart counts open reservations by start date. The list filters by deadline. Select a status in the ring chart to filter the list, or select a bar to open that day. Monthly completion counts tasks and plan visits due this month that have passed verification, divided by all records due this month. Workload bars compare open order counts across technicians.

**Schedule** shows open reservations from 08:00 to 20:00 MYT. Week view starts Monday. Choose a day heading to see individual technicians. Select a reservation for its work order, or a future hour to start a plan or assign an existing queued task. The calendar passes the time and technician into the editor. Nothing is reserved until approval or confirmation. Minute-level reservations also appear in the list below the grid.

**Concurrent editing** checks the latest snapshot and rejects conflicting writes in PostgreSQL. If a different job takes the selected slot, use the suggested next opening and preview again. The suggestion keeps the duration, searches up to 31 calendar days and can cross into another day. Check the working deadline after moving. If the same task or plan was changed, reopen its current version.

**Activity Log** records committed changes to tasks, plans, bookings and F2/F5 events from authenticated sessions after migration `20261229000800_activity.sql`. The Events view records the signed-in manager. Only managers can read their lab’s log. Search and filter by operator, action and inclusive MYT dates. The default export includes the full filtered set. Deleted records keep their log entries. Previews, private drafts and failed writes do not appear.

**Plans** uses MYT throughout. Choose a one-hour shortcut or set start and end to the minute within 08:00–20:00. The end is the visit deadline. A technician can start another job as soon as a booking ends. Preview checks availability without reserving a slot. Approval and restore enforce the same rule in PostgreSQL across one-off tasks and plan visits.

Only the current cycle reserves time. A failed verification retries it. A pass preserves the completed visit and attempts to book the next occurrence at the same time. If another order has taken that slot, find **Needs booking** in Plans or Dashboard and revise the plan. There is no new work order until the manager approves a free slot. Revision keeps the plan ID and completed visits. Delete releases the current slot and moves the plan to **History**.

Search **Tasks** and **Plans** with one or more terms, including equipment, technician and order IDs. Each list remembers its page size. **Export CSV** includes all matching rows across pages in the displayed order. Dashboard exports the selected work list. Active plans and History export separately. Task rows include the current or most recent non-cancelled work order. Dates and times use MYT and text uses UTF-8 with a BOM.

**Batch export** is available on Tasks, Plans, Dashboard and Activity Log. Tick individual records across pages, select This page or select all matches. The main download button uses the selection while any rows are checked. Narrowing the filters or receiving live updates drops rows that no longer match. Check the count before downloading.

**Customize CSV** captures the current data when opened. Choose selected rows, filtered results or all records in the current view. Choose a date field, an inclusive MYT date range and the output columns. A date range excludes records missing that date. Check the first three records and the total, then download. Spreadsheet formula prefixes in text are escaped. Reopen the dialog for newer data.

**Input checks** in `20261229000900_input_checks.sql` apply to new reservations and plan revisions. Choose a future start. A duplicate asset and service links to the existing plan. Editors prompt before discarding changes. If a new task's save response is lost, retrying the same unchanged form reuses its request ID. Check Tasks before starting a new form or changing the values.

For imports use [the plan template](public/plan-template.csv). Import up to 100 rows per file, up to 80,000 bytes. The last two columns accept HH:MM. Older five-column files default to 17:00–18:00. A conflict within a file rejects the whole batch and identifies the row. Plan exports include reporting fields and use a separate format.

The schema migration `20261229000700_plan_times.sql` converts unfinished legacy visits to explicit 17:00–18:00 slots. If two existing orders overlap for the same technician, the migration stops with their IDs so the schedules can be reconciled first.

## Program structure

| Location | Responsibility |
|---|---|
| `src/main.tsx`, `src/device.ts`, `src/stage/` | Entry point, two independent embedded clients, responsive device layout and full screen |
| `src/client.tsx` | Demo views, scoped snapshot reload, revision notifications, reconnect and navigation |
| `src/pages/` | S1 task queue and My Work, S2 plans, S3 booking, S4 status and the event simulator |
| `src/services/api.ts` | Role-specific sessions, client types, RPC transport and MYT conversion |
| `supabase/migrations/` | Relational model, workflow transactions, conditional uniqueness, scheduler and access control |
| `supabase/seed.sql`, `supabase/qa.sql` | Legacy private lab fixtures |
| `public/`, `fixtures/` | Sample plan import and a CSV with an intentionally missing date |
| `tests/`, `scripts/` | Local database regression, opt-in live tests, browser checks, reporting and provisioning |
| `docs/` | QA, deployment decisions, AI-assisted iteration and demonstration notes |
| `scripts/local.mjs` | Loopback API, local scheduler and change notifications |
