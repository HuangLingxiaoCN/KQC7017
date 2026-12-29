# Labwork · F3 Schedule Tasks

[Open the deployed application](https://huanglingxiaocn.github.io/KQC7017/) · [Release checks](https://github.com/HuangLingxiaoCN/KQC7017/actions) · [Walkthrough](docs/Walkthrough.md) · [19 QA cases](docs/QA.md) · [AI iterations](docs/AI-Iteration.md)

Lab managers schedule recurring service and assign equipment repairs. Technicians receive only their own orders. A passed repair closes the job while the asset can remain restricted for other reasons. This is a single-student KQC7017 implementation using synthetic laboratory data. Open the URL directly. No account, password or installation is required. Changes in the public demo are shared and persistent. Enter fictional data only.

## Test both roles at once

Open [Side by side](https://huanglingxiaocn.github.io/KQC7017/#both) on a computer. Nadia Tan’s task queue and A. Lim’s work list appear automatically. Choose A. Lim on a queued task, preview a free slot and confirm. Tap the incoming banner or find the order in **My work → Active**. Closed attempts move to **History**. **Alerts** shows deadline reminders. Change technicians in **Profile** or choose another manager in the desktop header. **Events** opens the F2/F5 simulator.

**Desktop**, **Phone** and **Side by side** keep the same two sessions running. The full-screen control hides the toolbar until you exit. Each pane independently requests its own demo view. On a narrow phone screen, opening the main URL directly uses the responsive client without the outer frame. Open [Manager B](https://huanglingxiaocn.github.io/KQC7017/?client=desktop&person=2) and [Events](https://huanglingxiaocn.github.io/KQC7017/?client=events) separately for a concurrent scenario.

### Direct links for demonstrations

| Screen | First view |
|---|---|
| [Manager](https://huanglingxiaocn.github.io/KQC7017/?client=desktop) | Task queue for Nadia Tan |
| [Technician](https://huanglingxiaocn.github.io/KQC7017/?client=phone) | My work for A. Lim |
| [Phone preview](https://huanglingxiaocn.github.io/KQC7017/#phone) | Framed phone with the option to return to both panes |

To check current sandbox records in the Supabase Table Editor, select the `f3_demo` schema. The earlier `f3` tables are separate. The demo has its own work order numbers and task history.

## Plans and task queue in v1.3.0

Use **Active** to edit a plan. Approval updates its schedule under the same ID and keeps existing task deadlines. Delete moves the plan to **History** and stops new releases. Restore resumes scheduling if there is no conflict. **Delete permanently** removes the plan after confirmation. Existing work orders remain linked to their tasks, which retain the original plan number.

Each list remembers its own page size of 5, 10 or 20. CSV export includes every task matching the current filters. Use **Events** to open the integration desk and return to **Plans** or **Task queue** with the same manager selected.

The first due date on a revision can stay the same if it is on or after both today and the original anchor, and later than every previously released scheduled task’s original due date for that asset and category. A stale revision must be reloaded.

For an isolated preview, run `npm run plans:local` and open [local plans](http://127.0.0.1:4189/?client=desktop#plans). This uses temporary PostgreSQL data that resets on restart. While it runs, use `node tests/plans-ui.mjs` and `node tests/pagination.mjs` in another terminal.

## Run the client

Use Node.js 22.14 or newer (24 in CI). The default build points to the deployed teaching database. Use a separate project for experiments. No API secrets are required to build.

```sh
npm ci --ignore-scripts
npm run dev
```

Open the local address printed by Vite. If Windows blocks esbuild from traversing the parent directories while loading the Vite config, run `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build --configLoader runner` and `node tests/run.mjs` separately. For a production build and a loopback preview on port 4173, run `npm run local`. The client needs an internet connection to work with records. Direct client links use hash routes on project Pages. The outer URL selects the display mode. The browser may display date inputs in its own locale. Stored timestamps and visible schedule values follow Malaysia time.

| Location | Responsibility |
|---|---|
| `src/main.tsx`, `src/device.ts`, `src/stage/` | Entry point, two independent embedded clients, responsive device layout and full screen |
| `src/client.tsx` | Demo views, scoped snapshot reload, lab Realtime subscription, reconnect and navigation |
| `src/pages/` | S1 task queue and My Work, S2 plans, S3 booking, S4 status and the event simulator |
| `src/services/api.ts` | Client types, RPC transport and MYT conversion |
| `supabase/migrations/` | Relational model, workflow transactions, conditional uniqueness, scheduler and access control |
| `supabase/seed.sql`, `supabase/qa.sql` | Legacy private lab fixtures |
| `public/`, `fixtures/` | Sample plan import and a CSV with an intentionally missing date |
| `tests/`, `scripts/` | Local database regression, opt-in live tests, browser checks, reporting and provisioning |
| `docs/` | QA, deployment decisions, AI-assisted iteration and demonstration notes |

## Database setup for an independent deployment

1. Create an empty Supabase project with Auth, PostgreSQL and Realtime. Use its migration environment or SQL editor as the project owner. Apply every file under `supabase/migrations` in filename order, once. Migration 0008 creates and seeds the isolated public demo and its validation lab. Migration 0009 schedules demo releases and reminders. Check that the Realtime publication includes public.f3_demo_changes.
2. The public UI uses only f3_demo_api. The original f3 schema, legacy API and optional account provisioning remain separate. Skip the legacy seed and account scripts for the demo.
3. Put the new URL and **publishable** key in `.env.production.local` using the two fields in `.env.example`. For a separate public fork replace its tracked `.env.production` with that fork's browser-safe configuration. Never expose a service key. A sign-up alone grants no lab membership.
4. Configure the repository's Pages source as GitHub Actions. A push to main runs `.github/workflows/pages.yml` and publishes only `dist`. For a different origin update the smoke check and the allowed URLs in the browser tests. Confirm that the site opens and a direct anonymous request to the original private RPC is denied.

## Verify

- `npm test` builds and tests the real migrations in a fresh local PostgreSQL cluster with stubbed Auth identity. Run under a regular user. No cloud credentials are used. A free loopback port is chosen, the database is stopped afterward and the temporary directory is removed. On Windows the test copies the packaged PostgreSQL runtime to an ASCII temporary path when necessary.
- `node scripts/check.mjs` checks the deployed HTML, its JS bundle and the anonymous RPC boundary. The scheduled assessment check runs twice weekly during the assessment window through 28 February 2027. A successful check does not guarantee future availability.
- Browser tests use installed Chrome on Windows or Playwright Chromium elsewhere. Run `npm run test:dual` for immediate access, switching, full screen and navigation. Run `npm run test:web` for the original demo fixtures and `npm run test:workflow` for a booking race, two alerts, rework and history. These last two suites persist fictional records in the demo validation lab. `npm run test:local` runs all three through a local preview with the same backend. Run `npm run test:live` followed by `npm run test:cron` for the demo lab API checks and the two scheduler observations.
- The assessment PDF uses the captured deployment run. Run `python scripts/report.py` with ReportLab, Pillow and pypdf, Windows Calibri fonts, local screenshots, result JSON and private author metadata. See the script header for inputs. Set `F3_REPORT_DIR` for a review copy and optionally `F3_FIGMA_URL` for the design link in the private PDF. The PDF and previous private account files are excluded from Git. Assessment requires no account sheet.

## Scope

The shared sandbox runs PostgreSQL workflows, reminders and Realtime. Profiles simulate jobs, not identity checks. Anyone with the URL can choose a demo profile and edit sample data. The private lab has no anonymous access. The F2 and F5 inputs are simulated, and F1 holds are calculated from demo records. No university service or native mobile app is connected.
