# Labwork · F3 Schedule Tasks

[Open the deployed application](https://huanglingxiaocn.github.io/KQC7017/) · [Release checks](https://github.com/HuangLingxiaoCN/KQC7017/actions) · [Walkthrough](docs/Walkthrough.md) · [Test results](docs/QA.md)

Lab managers schedule recurring service and assign equipment repairs. Technicians receive only their own orders. A passed repair closes the job while the asset can remain restricted for other reasons. This is a single-student KQC7017 implementation using synthetic laboratory data. Obtain the separate access sheet from the project author for evaluation.

## Test both roles at once

Open [Side by side](https://huanglingxiaocn.github.io/KQC7017/#both) on a computer. Sign in as a manager on the left and a technician on the right. Choose the signed-in technician on a queued task, preview a free slot and confirm. Tap the incoming banner or find the order in **My work → Active**. Closed attempts move to **History**. **Alerts** shows deadline reminders. Sign out from **Profile** on the phone and from the header on the desktop.

**Desktop**, **Phone** and **Side by side** keep the same two sessions running. The full-screen control hides the toolbar until you exit. Each pane uses a separate tab-scoped session. Reloading preserves authentication. On a narrow phone screen, opening the main URL directly uses the responsive client without the outer frame. Extra identities can use [a standalone desktop](https://huanglingxiaocn.github.io/KQC7017/?client=desktop) in fresh tabs.

## Run the client

Use Node.js 22.14 or newer (24 in CI). The default build points to the deployed teaching database. Use a separate project for experiments. No API secrets are required to build.

```sh
npm ci --ignore-scripts
npm run dev
```

Open the local address printed by Vite. For a production build and a loopback preview on port 4173, run `npm run local`. The client needs an internet connection to sign in and work with records. Direct client links use hash routes on project Pages. The outer URL selects the display mode. The browser may display date inputs in its own locale. Stored timestamps and visible schedule values follow Malaysia time.

| Location | Responsibility |
|---|---|
| `src/main.tsx`, `src/device.ts`, `src/stage/` | Entry point, two independent embedded clients, responsive device layout and full screen |
| `src/client.tsx` | Auth state, scoped snapshot reload, personal Realtime subscription, reconnect and navigation |
| `src/pages/` | Login, S1 task queue and My Work, S2 plans, S3 booking, S4 status and the restricted integration desk |
| `src/services/api.ts` | Client types, RPC transport and MYT conversion |
| `supabase/migrations/` | Relational model, workflow transactions, conditional uniqueness, scheduler and access control |
| `supabase/seed.sql`, `supabase/qa.sql` | Demonstration and isolated validation labs |
| `public/`, `fixtures/` | Sample plan import and a CSV with an intentionally missing date |
| `tests/`, `scripts/` | Local database regression, opt-in live tests, browser checks, reporting and provisioning |
| `docs/` | QA, deployment decisions, AI-assisted iteration and demonstration notes |

## Database setup for an independent deployment

1. Create an empty Supabase project with Auth, PostgreSQL and Realtime. Use its migration environment or SQL editor as the project owner. Apply every file under `supabase/migrations` in filename order, once. Migration 0005 registers the minutely pg_cron job. Migration 0007 supersedes the locking in 0002 and 0003. Verify the `supabase_realtime` publication contains `public.f3_changes`.
2. Run `supabase/seed.sql` and then `supabase/qa.sql` once. The first creates Electronics and Optics, the second isolates repeatable QA input. The policy, asset, staff and fault data are fictional.
3. For a teaching instance run `node scripts/accounts.mjs` locally and execute the generated `.local/provision.sql` once in the new project's SQL editor. This project-specific bootstrap registers the sample accounts in Supabase Auth, linking each to a staff row. The SQL expects the Auth schema used in this release. Keep both the SQL and `.local/access.json` private. Never rerun provisioning on the assessed instance. For other Auth schemas create users through Auth administration and map their UUIDs to the same staff IDs.
4. Put the new URL and **publishable** key in `.env.production.local` using the two fields in `.env.example`. For a separate public fork replace its tracked `.env.production` with that fork's browser-safe configuration. Never expose a service key. A sign-up alone grants no lab membership.
5. Configure the repository's Pages source as GitHub Actions. A push to main runs `.github/workflows/pages.yml` and publishes only `dist`. For a different origin update the smoke check and the allowed URLs in the browser tests. Confirm that the site opens and a direct anonymous RPC request is denied.

## Verify

- `npm test` builds and tests the real migrations in a fresh local PostgreSQL cluster with stubbed Auth identity. Run under a regular user. No cloud credentials are used. A free loopback port is chosen, the database is stopped afterward and the temporary directory is removed. On Windows the test copies the packaged PostgreSQL runtime to an ASCII temporary path when necessary.
- `node scripts/check.mjs` checks the deployed HTML, its JS bundle and the anonymous RPC boundary. The scheduled assessment check runs twice weekly during the assessment window through 28 February 2027. A successful check does not guarantee future availability.
- Only the project maintainer should run the live suites. They require the private account file and **write persistent fictional records** in Validation Lab. Run `npm run test:live` then `npm run test:cron` in that order. The cron test compares observations over at least 66 seconds. Browser tests use installed Chrome on Windows, or Playwright Chromium elsewhere. Run `npm run test:dual` to verify both panes, layout, navigation and independent sign-out. Use `npm run test:web` on the original demonstration fixtures and `npm run test:workflow` for a four-session booking race, two live alerts, rework, verification and history. The latter uses a paired tab and two extra contexts. `npm run test:local` runs all three browser suites with a local preview and the same live database. The web smoke test previews T-014 and requires WO-000 and an unapproved OSC-04 calibration proposal. After assessments alter these records use a newly seeded project for that test.
- The assessment PDF uses the captured deployment run. Run `python scripts/report.py` with ReportLab, Pillow and pypdf, Windows Calibri fonts, local screenshots, result JSON and private author metadata. See the script header for inputs. The PDF and account sheet are deliberately excluded from Git.

## Scope

The deployed F3 transactions, Auth, database, notifications, realtime refresh, role checks and CSV handling are live. F1 is represented by an asset table with calculated restrictions. A separate integration identity provides simulated F2 tickets and F5 verdicts. F4, external identity directories and the repair evidence upload application are outside this deliverable. A single responsive web application serves both roles. No native app or live university systems are connected.
