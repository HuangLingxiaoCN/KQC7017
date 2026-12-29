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
- See the [QA evidence](docs/QA.md), [AI log](docs/AI-Iteration.md) and [walkthrough](docs/Walkthrough.md). QA01–QA19 describe v1.3.0 before sign-in was restored. Use the current account table above for all new sessions.

## Plans and task queue

Use **Active** to edit a plan. Approval updates its schedule under the same ID and keeps existing task deadlines. Delete moves the plan to **History** and stops new releases. Restore resumes scheduling if there is no conflict. **Delete permanently** removes the plan after confirmation. Existing work orders remain linked to their tasks, which retain the original plan number.

Each list remembers its own page size of 5, 10 or 20. CSV export includes every task matching the current filters. Use **Events** to open the integration desk and return to **Plans** or **Task queue** with the same manager selected.

The first due date on a revision can stay the same if it is on or after both today and the original anchor, and later than every previously released scheduled task’s original due date for that asset and category. A stale revision must be reloaded.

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
