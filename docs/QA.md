# Release evidence · 28 December 2026

The v1.1.0 public client from `f7476ea` served `index-DZigLI0p.js`, matching the local build. The combined evidence retains the original live API and scheduler runs on the unchanged database. The browser and disposable PostgreSQL checks were repeated for this version. RPC acceptance ran on the Singapore Supabase instance with migration 0007 deployed. The independent SQL suite used a disposable PostgreSQL instance. Browser sessions used Chrome on Windows, including emulated mobile widths. All record IDs below refer to the recorded run.

| ID | Check | Expected | Observed | Status |
|---|---|---|---|---|
| QA01 | Sign in as manager, technician and integration user. Sign out, reload. | Scoped landing pages, no residual session | Both roles survived reload. Phone sign-out left the manager active. FX opened its event desk. | Pass |
| QA02 | Save, read, edit and delete a draft. Try deletion as a second manager. | All four owner operations persist. Other author denied. | Interval changed from 6 to 9. Second manager rejected. Draft disappeared after owner deletion. | Pass |
| QA03 | Preview 15 Feb 2027 with seven days' lead. Race approvals on a separate QA asset. | 8 Feb release and one approved schedule | Preview returned 8 Feb. One approval produced P-104. | Pass |
| QA04 | Invalid third CSV row, absent policy, overlap and decline | Explain the issue and retain current data | Browser flagged row 3. SQL rolled back the batch, blocked missing policy and overlap. Decline preserved schedule. | Pass |
| QA05 | Replay a fault and run scheduled release | One task per source | Both receipts returned T-107. P-104 yielded one T-111. | Pass |
| QA06 | Leave technician session open while assigning | New order without manual refresh | WO-015 visible 814 ms after confirmation response. Both paired alerts opened the correct orders. | Pass |
| QA07 | Confirm two previews for one technician and time | One success, one conflict | API race gave WO-001 only. Paired browser test accepted T-122 and rejected T-123. | Pass |
| QA08 | Change staff eligibility after preview. Reuse stale and consumed confirmations. | No invalid booking | Local inactivation rejected. Cloud rejected changed version and reused token. | Pass |
| QA09 | Mark evidence received then pass with expired calibration | Pending then completed, access still blocked | QA-OSC retained calibration and another repair restriction after WO-018. | Pass |
| QA10 | Fail and reassign. Replay an event. | Preserve history, reject stale update | T-107 kept WO-001 and WO-002. Duplicate ignored. Closed attempt rejected. T-122 retained 17:00 and both attempts. | Pass |
| QA11 | Compare two clock windows | Stable reminder and escalation IDs | T-016 retained one reminder. T-108 retained one escalation per manager across 66 s. | Pass |
| QA12 | Anonymous read, another lab, another technician, forbidden writes | Denied or filtered | HTTP 401 for anonymous RPC. No foreign records. T-014 link blocked. Manager verdict and technician booking rejected. | Pass |
| QA13 | Export Queued filter | File matches visible rows | Four visible, four CSV rows, each Queued. | Pass |
| QA14 | Paired views, 390 and 320 px phones, reconnect | No horizontal overflow on checked screens and catch-up on reconnect | Three modes, full screen and width checks passed. WO-016 arrived after reconnect. | Pass |

## Paired browser scenario

On GitHub Pages the first Chrome tab ran Manager A and Technician B in two authenticated panes. A second manager and the F5 desk each used a separate browser context. Both managers tried to book 09:00 on 30 December 2026. T-122 won the slot. The phone banner opened WO-017, which moved to Pending verification then failed. At 13:00 the replacement booking WO-018 passed. Both clients showed Completed and retained the calibration hold. Mobile History listed WO-017 as Returned and WO-018 as Completed. The clock times refer to bookings. F5 events were simulated during the test.

The paired checks used 1600 × 960 and 1366 × 710 windows. Direct visits used a 1440 px desktop and 390 and 320 px emulated phones. No physical phone was used.

## Earlier database findings

The first simultaneous fault intake exposed a deadlock. Foreign-key checks and a conflicting asset lock competed. After the change to FOR NO KEY UPDATE the same concurrent requests succeeded. Full duplicate protection still depends on unique keys and exclusion constraints. Realtime timings are observations from a single session, not service guarantees.

The Auth leaked-password screening option was not enabled on the assessment project. Accounts use independently generated credentials. The authenticated SECURITY DEFINER RPC deliberately checks the verified identity, active staff membership, role, lab and assignment. Internal tables are in a private schema with RLS and no direct client grants. Do not reuse this teaching instance for personal or production data.
