# CareerDot — Manual Acceptance Test Plan (Google Chrome)

> **Safety & Policy**: Use **disposable test data** only. Do **not** modify your live Naukri account or any real external account during testing. Use your existing local **Google Chrome** installation (`chrome://extensions`, Developer mode, Load unpacked -> `.output/chrome-mv3`).

## Execution Status Legend

- `[ ]` **Not Run** (awaiting manual verification in local Google Chrome)
- `[x]` **Pass**
- `[!]` **Fail** (record defect and reproduction steps)

---

## Manual Verification Checklist

| #   | Test Area                          | Disposable Steps & Expected Result                                                                                                                                        | Status        |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | **Fresh installation**             | Load `.output/chrome-mv3` unpacked in `chrome://extensions`. Open Popup -> shows `Local · Private`, `v0.1.0`, `No upcoming reminders`.                                    | `[ ] Not Run` |
| 2   | **Extension reload**               | Create a test draft (`Test Draft`), reload extension in `chrome://extensions`, reopen Dashboard -> draft persists without errors.                                         | `[ ] Not Run` |
| 3   | **Appearance persistence**         | In Settings, switch Theme to `Dark`, reload Dashboard tab and reopen Popup -> both remain in Dark appearance.                                                             | `[ ] Not Run` |
| 4   | **Popup & Dashboard sync**         | Create a schedule in Dashboard Scheduler -> open Popup -> `Upcoming` updates immediately without reloading Popup.                                                         | `[ ] Not Run` |
| 5   | **Profile draft management**       | In Profiles, create/edit/duplicate/select/delete a disposable draft, create a manual snapshot, and verify diff view.                                                      | `[ ] Not Run` |
| 6   | **Profile maintenance**            | Start a maintenance session, edit the underlying draft, copy a field, confirm only selected fields -> verify `naukri_confirmed` snapshot preserves prepared content.      | `[ ] Not Run` |
| 7   | **Job capture & matching**         | In Job Radar, set preferences, paste a disposable JD -> verify extracted fields, eligibility badge, and 5-category match score.                                           | `[ ] Not Run` |
| 8   | **Duplicate detection**            | Re-capture the same job URL or same company/title/location -> verify exact duplicate block or possible duplicate warning.                                                 | `[ ] Not Run` |
| 9   | **Application tracking**           | Shortlist job -> click `Track Application` -> verify `Preparing` (excluded from `Submitted`), then change to `Applied` -> `Submitted` increments.                         | `[ ] Not Run` |
| 10  | **Interview & follow-up schedule** | Add an Interview event 2 minutes in the future with `Create one-time local scheduler reminder` checked -> verify `Upcoming Interviews` in Today & Popup.                  | `[ ] Not Run` |
| 11  | **Real short-duration alarm**      | Wait ~2 minutes for the Chrome alarm to fire -> verify desktop notification appears and one-time task auto-disables (`enabled: false`).                                   | `[ ] Not Run` |
| 12  | **Notification click routing**     | Click the Chrome desktop notification -> verify Dashboard opens directly to `?section=applications` (or the task's target section).                                       | `[ ] Not Run` |
| 13  | **Activity history**               | Open `Activity` -> verify chronological execution log (`scheduled`, `succeeded`, `manual`) matches actual runs with no fabricated remote activity.                        | `[ ] Not Run` |
| 14  | **Browser restart recovery**       | Schedule a reminder 2 minutes ahead, quit Chrome completely before it fires, reopen Chrome within grace window -> verify recovery runs or marks missed outside grace.     | `[ ] Not Run` |
| 15  | **Backup export**                  | In `Settings > Data & Privacy`, click `Export Backup` -> verify `.json` file downloads cleanly.                                                                           | `[ ] Not Run` |
| 16  | **Backup import**                  | Import the exported `.json` file -> preview counts match, imported schedules remain inactive (`enabled: false`), and `naukriIntegrationEnabled` resets to `false`.        | `[ ] Not Run` |
| 17  | **Workspace reset**                | Click `Reset Workspace`, confirm dialog -> verify all collections reset to empty defaults and CareerDot alarms are cleared.                                               | `[ ] Not Run` |
| 18  | **Light & dark appearance**        | Inspect Popup, Today, Profiles, Job Radar, Scheduler, Applications, Activity, Settings, and dialogs in both Light and Dark modes -> verify contrast and Polar Orbit mark. | `[ ] Not Run` |
| 19  | **Keyboard navigation**            | Navigate Dashboard sidebar, forms, switches, and modals using `Tab` / `Shift+Tab` / `Enter` / `Space` / `Escape` -> verify visible focus rings and focus restoration.     | `[ ] Not Run` |
