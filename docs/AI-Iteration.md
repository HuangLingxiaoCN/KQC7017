# AI-assisted development record

Codex worked from the user's development checklist, F3 design and Part 2 model. The opening and steering instructions below are English translations. The refinements are condensed task descriptions reconstructed from code changes and test failures. They do not represent additional verbatim messages from the student.

| Instruction or test input | First result | Refinement and verification |
|---|---|---|
| Implement the steps in Part3_Development_Completion_Steps.md in a structured KQC7017 project under Git. Complete the work except video recording. | The design included native and desktop views, prototype role switches and example records. | Keep the use cases, replace the switches with Auth and use a responsive client. Test the same URL with manager and technician identities. QA01 and QA12. |
| Use the zero-cost Singapore project and the public KQC7017 repository with GitHub Pages. | The suggested host in the preliminary plan was Vercel. | Configure a relative Vite base, hash navigation and a Pages workflow. Check the built bundle and a reloaded detail URL. QA14. |
| Populate the isolated QA lab and call the F1 restriction calculation directly. | PostgreSQL could not resolve assets outside the original function path. | Pin the helper's search path and timezone. Rerun the seed and verify the restricted asset. Migration 0006. |
| Submit a fault twice while another fault for the same equipment is arriving. | The initial live run returned a deadlock error. | Use a non-key-changing asset lock, serialize technician confirmation and retain database exclusion constraints. Repeat the race and inspect persisted orders. Migration 0007, QA05 and QA07. |
| Rebuild and test from the coursework path on Windows. | PostgreSQL rejected a byte sequence in the installation path. The initial server launcher also held an output pipe. | Copy the test runtime to a temporary ASCII path and avoid inheriting its output pipe. A clean checkout passed all local test groups. |
| Review the initial production build and the mobile status screen. | A single 507 kB script prompted a build warning. An empty restriction state repeated itself. | Split React DOM and Supabase bundles and remove the redundant label. Compare the deployed bundle and exported file on a fresh browser run. QA13 and QA14. |
| Adopt the phone preview as the main interface and test both roles at once. | A shared browser session could replace one identity with another. A small laptop also reported overflow when scaling the phone. | Give each pane its own session, contain the scaled devices and test switching, reload and sign-out. Race two bookings, open both incoming alerts and compare returned and completed orders. QA01, QA06, QA07, QA10 and QA14. |
| Open the queue and phone work list immediately without credentials. | The previous version required two accounts. Exposing private records would mix demonstration edits with assessment history. | Use an independent cloud schema and synthetic profiles for desktop and phone. Check direct entry and verify anonymous calls to the original API remain denied. |
| Change the interval on an approved plan while keeping its original number and a valid due date. | A change from six to three months on P-111 triggered an overlap warning. | Update the current version in place. Reject stale saves. Move deleted plans to History and protect existing tasks on purge. QA15–QA17, commits 66e01fd and dae6b1c. |
| Separate Active and History. Let each view and the queue use 5, 10 or 20 rows per page. Keep Plans visible on Events. | A long list obscured older entries. Events lost the Plans link. | Keep three page sizes, move to a valid page if the list shrinks and preserve the returning manager. QA18–QA19, commit dae6b1c. |

## Plan revision example

These prompts paraphrase the request and follow-up. They describe the test conditions in English.

- **First prompt.** Change P-111 from six months to three. Keep the first due date.
- **Observed problem.** The preview reported an overlap with the plan being edited.
- **Follow-up.** Update that plan under the same ID. Keep the date if it is at least the original anchor and today, and later than the latest original due date already issued for that asset and service category. Reject an outdated revision. Keep existing task deadlines.
- **Verification.** QA15 saved one plan at revision 2 and rejected the old edit. QA16 and QA17 checked deletion, restoration and the task history after a purge. The report’s before-and-after screenshots use a separate example, P-112.

The original access design used signed identities. The v1.3.0 demo used a separate schema and selectable fictional profiles. QA12 covers role checks and the separate private API. The simulator supplies F2 and F5 inputs. These tests do not establish integration with another team’s live service.

## 11. Restore role-specific sign-in in the local build

The student asked for two managers and two technicians with assessment credentials in the README and report. The earlier role selector let visitors choose an identity without proving it. The local server now verifies the password and role, then resolves each action from the session. The database denies anonymous calls to the old profile function.

The plan test originally navigated back to the same URL and expected History to reset. The page stayed on History, so the test now selects Active explicitly. Both managers passed the navigation test. L01–L08 cover authentication, live work assignment, independent sign-out and restricted actions. The cloud client uses the same session checks and listens for changes through Supabase Realtime.
