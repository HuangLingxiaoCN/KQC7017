# Release evidence · 28 December 2026

The public build from `200ab55` used the same JS bundle as the clean checkout. RPC acceptance ran on the Singapore Supabase instance with migration 0007 deployed. The independent SQL suite used a disposable PostgreSQL instance. Browser sessions used Chrome on Windows, including emulated mobile widths. All record IDs below refer to the recorded run.

| ID | Check | Expected | Observed | Status |
|---|---|---|---|---|
| QA01 | Sign in as manager, technician and integration user. Sign out, reload. | Scoped landing pages, no residual session | Queue, My work and External events opened. Signed-out reload returned to Login. | Pass |
| QA02 | Save, read, edit and delete a draft. Try deletion as a second manager. | All four owner operations persist. Other author denied. | Interval changed from 6 to 9. Second manager rejected. Draft disappeared after owner deletion. | Pass |
| QA03 | Preview 15 Feb 2027 with seven days' lead. Race approvals on a separate QA asset. | 8 Feb release and one approved schedule | Preview returned 8 Feb. One approval produced P-104. | Pass |
| QA04 | Invalid third CSV row, absent policy, overlap and decline | Explain the issue and retain current data | Browser flagged row 3. SQL rolled back the batch, blocked missing policy and overlap. Decline preserved schedule. | Pass |
| QA05 | Replay a fault and run scheduled release | One task per source | Both receipts returned T-107. P-104 yielded one T-111. | Pass |
| QA06 | Leave technician session open while assigning | New order without manual refresh | WO-005 visible 827 ms after the API response in one run. | Pass |
| QA07 | Confirm two previews for one technician and time | One success, one conflict | API race gave WO-001 only. Four-context browser race accepted T-114 and rejected T-115. | Pass |
| QA08 | Change staff eligibility after preview. Reuse stale and consumed confirmations. | No invalid booking | Local inactivation rejected. Cloud rejected changed version and reused token. | Pass |
| QA09 | Mark evidence received then pass with expired calibration | Pending then completed, access still blocked | QA-OSC retained calibration and another repair restriction after WO-008. | Pass |
| QA10 | Fail and reassign. Replay an event. | Preserve history, reject stale update | T-107 kept WO-001 and WO-002. Duplicate ignored. Closed attempt rejected. Browser T-114 kept 17:00. | Pass |
| QA11 | Compare two clock windows | Stable reminder and escalation IDs | T-016 retained one reminder. T-108 retained one escalation per manager across 66 s. | Pass |
| QA12 | Anonymous read, another lab, another technician, forbidden writes | Denied or filtered | HTTP 401 for anonymous RPC. No foreign records. T-014 link blocked. Manager verdict and technician booking rejected. | Pass |
| QA13 | Export Queued filter | File matches visible rows | Five visible, five CSV rows, each Queued. | Pass |
| QA14 | 1440, 390 and 320 px layouts, disconnect and reconnect | No horizontal overflow on checked screens and catch-up on reconnect | Width checks passed. WO-006 appeared after network recovery. | Pass |

The first simultaneous fault intake exposed a deadlock. Foreign-key checks and a conflicting asset lock competed. After the change to FOR NO KEY UPDATE the same concurrent requests succeeded. Full duplicate protection still depends on unique keys and exclusion constraints. Realtime timings are observations from a single session, not service guarantees.

The Auth leaked-password screening option was not enabled on the assessment project. Accounts use independently generated credentials. The authenticated SECURITY DEFINER RPC deliberately checks the verified identity, active staff membership, role, lab and assignment. Internal tables are in a private schema with RLS and no direct client grants. Do not reuse this teaching instance for personal or production data.
