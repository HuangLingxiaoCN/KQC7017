# Labwork · F3 Schedule Tasks

## Local sign-in rehearsal

Start `npm run local` and open [both panes](http://127.0.0.1:4173/#both). Use the [four demo accounts](../README.md) or page 1 of the report. Sign in as Nadia Tan and A. Lim. Open Plans → P-09 → Details. Compare T-016 with WO-000 on the phone. Check that P-18 is already assigned. Choose a technician and a free time such as 09:15–10:45. Approve the plan and check the same time in My work. Try a second plan for the same technician starting at 10:44, then 10:45. Only the second time is available if the rest of that interval is free. Plans and one-off work orders appear together in order of booking time. A passed verification assigns the next cycle. In Tasks, select New task to create a one-off job. Assign it to A. Lim and check that both kinds of work appear together. Overdue appears beside the current state until the task is completed or its working deadline changes. Select Profile → Sign out and sign in as S. Raj. The order disappears from the phone while the manager stays signed in. Assign a queued task to S. Raj and open the new work order on the phone. Use a separate tab for H. Wong.

Open Dashboard and select Overdue. Export CSV and check the full result count. Search Tasks by equipment and Plans by technician or work order. Compare the filtered exports with the two lists.

## Local phone and export rehearsal

1. On the phone, tap Today or Upcoming, depending on the booking date. Search for the work order number. Filter by Task or Plan and open the result. Return to the list to show the retained search. Switch to History and back, then clear the filters.
2. On the manager screen, select two records in Tasks. Choose Customize, keep Selected, clear the columns and tick Task, Equipment and State. Check the preview, download and compare the two IDs. Clear the selection before exporting the full filtered list.
3. Edit a new task and select Plans. Cancel the warning and show the retained text. Repeat and accept to leave. Try the same asset and service as an existing plan to show the revision shortcut.

## Local calendar and concurrency rehearsal

1. Start with the Dashboard. Select a status legend to show the matching work, then select a date in the bookings chart.
2. On Schedule, toggle Week and Day and select a technician. Open a reservation and return to the same date. Open a future blank hour and select an unassigned task.
3. Use a separate browser window with a separate login for the other manager. Preview a different task for the same technician and hour in both sessions. Confirm the first job. Leave the second preview visible so the conflict and suggested time appear. Check the new deadline and preview again before confirming.
4. Compare both reservations on the phone. In Activity Log, search by work order or task, filter by operator and export. Send an F5 Received event from the second manager and check that the first manager sees the new entry with the correct operator.

## Online walkthrough

**Target duration 7 min 35 s** · 25 seconds of margin under the eight-minute limit.

## Before recording

Open [both panes](https://huanglingxiaocn.github.io/KQC7017/#both) in a browser. Sign in as Nadia Tan and A. Lim. In a separate browser profile, open the [desktop view](https://huanglingxiaocn.github.io/KQC7017/?client=desktop) as H. Wong. Each manager can open Events from the navigation bar. Use fictional data only. Changes persist in the shared Electronics Lab.

Check the technician selected in My work. Use that technician in both manager tabs. Pick a future day in Malaysia time and open Assign to check for two free slots. Check scheduled plan times before choosing a slot. Prepare two different queued repairs using your own fictional F2 tickets if necessary. Choose a fault category from the list. Each submission receives one automatic T-number shared by the ticket and its repair task. Set their target to 17:00. Note the actual task and work order IDs. The report examples are historical.

Have [the invalid CSV](../fixtures/invalid.csv) ready. It has an empty date on row 3. For a valid proposal, select a lab asset and owner in the form. Choose a category with a policy and no active plan for that asset. The [sample CSV](../public/plan-template.csv) uses the main Electronics Lab identifiers. Choose a free asset and category in the form.

## Recording sequence

| Time | On screen | Spoken point |
|---|---|---|
| 0:00–0:35 | State your full name, matric number, group and module. Show the deployed URL. | A manager schedules maintenance. A technician needs to see personal jobs and deadlines on a phone. |
| 0:35–1:15 | Compare Task queue and My work. Show one equipment hold beside the task state. | A completed repair can still leave calibration overdue. Keeping the two labels separate prevents premature release. |
| 1:15–2:20 | Import the invalid CSV. Show the row number. Use a valid plan, preview the dates, approve and reload. | Preview catches errors before saving. The new plan ID survives a refresh. Show either a draft edit or the reversible Delete and Restore on your own new example if time permits. |
| 2:20–3:50 | Pick different tasks, the same technician and the same free slot. Preview both, then confirm A and B. Open the new work order on the phone. | The first confirmation wins. The second manager must pick another time. A preview does not reserve a slot. |
| 3:50–5:25 | Use Events (F2/F5 simulator). Send Received and Failed with an evidence reference and failure reason. Reassign to a later slot. Send Passed for the new order. | Compare both attempts in My work → History. The original deadline remains. Check any remaining restrictions. |
| 5:25–6:20 | Filter the queue to a non-empty status. Export CSV and open the file. Show the direct phone layout at a narrow width. | Count the data rows against the full filtered total. Identify the mobile view as emulated if applicable. |
| 6:20–7:35 | Show Active, History and the return from Events. Briefly point to QA07 and QA15. | Explain the slot constraint and the prompt that fixed plan revisions. Cloud writes persist. The server checks each role. Events simulates F2 and F5. |

If a banner disappears, open Updates on the phone. To demonstrate reassignment, edit the assigned task and choose another available technician. The original booking stays in place and both technicians receive an update. Times run from 08:00 to 20:00 MYT, with the last full slot at 19:00. If a preview expires, preview again. If a conflict is already present before the race, choose a different free slot in both windows. Never permanently remove a shared example for a recording.

## Delivery

Check sound, readability, duration and playback of `Group 9a.mp4`. Deliver the PDF to SPeCTRUM and the MP4 to MS Teams under “Submission-PROGRAM IMPLEMENTATION” by 24 January 2027 at 23:59 MYT. Keep the repository, Pages and backend available through 28 February 2027.
