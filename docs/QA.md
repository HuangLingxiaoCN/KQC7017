# Local regression · 30 December 2026 (MYT)

Run `npm run test:local` from the project root. This builds the production client, applies the migrations to disposable PostgreSQL databases and exercises the local app in Chrome. The checks use simulated phone widths and local change notifications. They do not verify GitHub Pages, Supabase Realtime or the hosted scheduler.

| Case | Reproduction | Result after the fix |
|---|---|---|
| Concurrent draft edits | Open one author's draft in two sessions. Enter 8 months in one and save 9 in the other. The older editor could overwrite the saved value. | The first editor keeps 8 on screen and warns about the conflict. Reopening shows 9. PostgreSQL rejects stale saves, previews, approvals and deletes. Approving the current version consumes it once. |
| Rescheduled reminders | Move overdue plan P-09 to tomorrow, 08:00–09:00 MYT, keeping WO-000. The old escalation remained and the new reminder was missing. | After the scheduler runs, the old escalation is gone and the technician has one reminder due at 09:00. Repeating the check keeps the same reminder. Reassigning twice moves it to the current technician. Moving the visit outside the reminder window clears it. |

The draft checks use `tests/plans-ui.mjs` and `tests/run.mjs`. The reminder checks call `f3_demo.tick()` in `tests/run.mjs` and inspect the database notices returned to each role. They do not test external message delivery.

The final run passed the build, 20 database checks and 23 browser and session checks. In `tests/manager.mjs`, F5 rejected a failure without a reason. After the manager supplied a reason, the original slot became available for reassignment. The replacement order passed verification. After a reload, phone History showed the first order as Returned with its reason and the replacement as Completed.

The release run added a paired browser check with empty login fields, all three display modes, session recovery, account switching and sign-out. All 24 browser and session checks passed. A separate `node tests/run.mjs --upgrade` run applied the nine pending migrations in one transaction. It preserved an issued order whose plan had been purged and kept superseded unassigned visits out of active work.

## Local sign-in tests · 29 December 2026 (MYT)

Run `npm run test:login` in the project directory. The test uses an isolated PostgreSQL instance and a local browser on port 4189. It reads the four sample accounts from [README.md](../README.md). The hosted client uses the same accounts with a separate data store. Run `node scripts/check.mjs` to check the deployed accounts and access rules.

| ID | Check | Observed result | Status |
|---|---|---|---|
| L01 | Load both panes before signing in | Neither pane showed any records. | Pass |
| L02 | Enter an incorrect password and swap both roles | All three attempts were rejected. | Pass |
| L03 | Reload both signed-in panes | Nadia Tan kept the queue and A. Lim kept WO-000. | Pass |
| L04 | Open Events with a conflicting identity in the URL | H. Wong remained the manager on return to Plans. | Pass |
| L05 | Switch technicians and sign out of the manager pane | S. Raj could not see WO-000 and stayed signed in. | Pass |
| L06 | Assign T-014 to S. Raj | The alert opened the work order without a manual refresh. | Pass |
| L07 | Check 320 and 390 px screens and a direct link | Both widths fit. S. Raj could not open A. Lim’s order. | Pass |
| L08 | Check sessions and forbidden actions | Invalid and revoked sessions returned 401. Restricted actions returned 403. | Pass |

The same run passed plan creation, revision, deletion, restoration, purge, manager navigation, pagination, filtering and CSV export. The extra rows for pagination were browser fixtures.

`npm test` passed the build and nine database test groups. Five failed passwords set a 30-second lock. The test moved the stored deadline into the past to check recovery. It also disabled a test staff member and expired a session. Both changes blocked access. The test rolled back those changes.

## Earlier release evidence · 29 December 2026 (MYT)

Version 1.3.0 (dae6b1c). Browser and API tests used the public f3_demo sandbox and its Validation Lab. QA01–QA14 combine browser, API, scheduler and local database checks. QA13 includes a local cross-page fixture. QA15–QA19 were run locally.

| ID | Check | Expected | Observed | Status |
|---|---|---|---|---|
| QA01 | Open both panes, reload and switch profiles. | Immediate access without credentials | Manager queue, A. Lim’s work list and Events opened directly. Profile changes stayed in their pane. | Pass |
| QA02 | Save, read, edit and delete a draft. Try deletion as a second manager. | All four owner operations persist. Other author denied. | Interval changed from 6 to 9. Second manager rejected. Draft disappeared after owner deletion. | Pass |
| QA03 | Preview 15 Feb 2027 with seven days' lead. Race approvals on a separate QA asset. | 8 Feb release and one approved schedule | Preview returned 8 Feb. One approval succeeded. P-102 remained the sole active plan for QA-DMM. | Pass |
| QA04 | Invalid third CSV row, absent policy, overlap and decline | Explain the issue and retain current data | Browser flagged row 3. SQL rolled back the batch, blocked missing policy and overlap. Decline preserved schedule. | Pass |
| QA05 | Replay a fault and run scheduled release | One task per source | Both receipts returned T-133. P-102 yielded one T-136. | Pass |
| QA06 | Leave technician session open while assigning | New order without manual refresh | WO-039 visible 107 ms after confirmation response. Both paired alerts opened the correct orders. | Pass |
| QA07 | Confirm two previews for one technician and time | One success, one conflict | API race gave WO-036 only. Browser booked WO-038 for T-137 and rejected T-138. | Pass |
| QA08 | Change staff eligibility after preview. Reuse stale and consumed confirmations. | No invalid booking | Local inactivation rejected. Cloud rejected changed version and reused token. | Pass |
| QA09 | Mark evidence received then pass with expired calibration | Pending then completed, access still blocked | QA-OSC retained calibration and another repair restriction after WO-041. | Pass |
| QA10 | Fail and reassign. Replay an event. | Preserve history, reject stale update | T-134 kept WO-036 and WO-037. Duplicate ignored. Closed attempt rejected. T-137 retained 17:00 and both attempts. | Pass |
| QA11 | Compare two clock windows | Stable reminder and escalation IDs | T-016 retained one reminder. T-135 retained one escalation per manager across 66 s. | Pass |
| QA12 | Compare public and private APIs. Try forbidden actions. | Demo only, scoped by profile | Original API returned 401. T-015 blocked on phone. Manager verdict and technician booking rejected. | Pass |
| QA13 | Export Queued filter | Export all filtered rows across pages | Live CSV had 2 queued tasks. Local page 2 showed 11 of 31 matches. CSV contained all 31. | Pass |
| QA14 | Paired views, 390 and 320 px phones, reconnect | No horizontal overflow on checked screens and catch-up on reconnect | Three modes, full screen and width checks passed. WO-040 arrived after reconnect. | Pass |
| QA15 | Change 6 months to 3. Retry the old edit. | Keep ID and date. Reject stale edits. | One plan reached revision 2. The stale edit failed. | Pass |
| QA16 | Delete, run scheduler and try to restore. | No release or overlap | No task appeared. Restore worked only after removing the conflict. | Pass |
| QA17 | Cancel, then confirm a purge. Also purge P-09. | Keep linked tasks and orders. | Only confirmation removed the row. T-016 kept source P-09 and WO-000 survived. | Pass |
| QA18 | Reduce Active from 41 to 40 rows. | Keep a valid page and separate sizes. | Active moved to page 2 of 2 at 20 per page. History kept 10 and the queue opened at 5. | Pass |
| QA19 | Return from Events to Plans and Task queue. | Keep all links and the manager. | All three links appeared. Both managers retained their profiles on return. | Pass |

## What was rerun on 29 December 2026

The application revision was [dae6b1c](https://github.com/HuangLingxiaoCN/KQC7017/tree/dae6b1c). The release results above retain the original IDs and timings. The following checks were repeated without writing to the cloud.

| Environment | Check | Outcome |
|---|---|---|
| Local build | TypeScript and Vite | Passed. The Windows workspace blocked the default config loader, so Vite used the runner loader. The entry file matched the deployed index-ChHvyBN4.js. |
| Temporary PostgreSQL | `node tests/run.mjs` | All seven test groups passed, including competing reservations, stale revisions, role checks and replay handling. |
| Local browser and PostgreSQL | `node tests/plans-ui.mjs` with the isolated plans preview | Passed same-ID revision, reload, restore, cancellation and confirmed purge. Both manager profiles returned from Events correctly. |
| Local browser fixture | `node tests/pagination.mjs` | Passed independent sizes, narrow widths, shrinking the last page and export of all 31 matches. |
| Deployed browser | `npm run test:dual` | Passed the three display modes, direct access, refresh, role switching and Events navigation. |

Live write tests and the two scheduler observations were retained from the release run. Phone layouts were emulated. The public profiles demonstrate action and record scope. Anyone with the link can select a profile.

## Paired browser scenario

On GitHub Pages the first Chrome tab ran Manager A and Technician B in two panes without a login. A second manager and the F5 desk each used a separate browser context. In the simulation, both managers tried to book 09:00 on 31 December 2026. T-137 won the slot. The phone banner opened WO-038, which moved to Pending verification then failed. At 13:00 the replacement booking WO-041 passed. Both clients showed Completed and retained the calibration hold. Mobile History listed WO-038 as Returned and WO-041 as Completed. The clock times refer to bookings. F5 events were simulated during the test.

The paired checks used 1600 × 960 and 1366 × 710 windows. Direct visits used a 1440 px desktop and 390 and 320 px emulated phones. No physical phone was used.

## Earlier database findings

The first simultaneous fault intake exposed a deadlock. Foreign-key checks and a conflicting asset lock competed. After the change to FOR NO KEY UPDATE the same concurrent requests succeeded. Full duplicate protection still depends on unique keys and exclusion constraints. Realtime timings are observations from a single session, not service guarantees.

The shared public demo accepts fictional inputs only. The earlier v1.3.0 release allowed profile selection. The original private API continues to require authenticated lab membership. The public demo RPC cannot access the private schema through its fixed search path.
