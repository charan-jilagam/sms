# VIDYORA – multi-school, multi-branch ERP

Built on the Node/React stack in `server/` and `client/` (the Laravel app is untouched).

## Where the "models" (database tables) go

All tables live in SQL migrations. They run automatically on start-up, once per school database.

| File | Adds |
|---|---|
| `server/src/db/migrations/004_branches_branding.sql` | `branches`, branch columns, school logo/branding settings |
| `005_fee_plans_concessions.sql` | fee frequency/periods (monthly, term-wise), `fee_concessions`, `fee_reminders` |
| `006_hr_biometric_leave.sql` | shifts, `staff_punches`, `staff_alerts` (late pop-up), leave types/half-day/LOP, HR letters, FRS config |
| `007_student_care_uniform_activities.sql` | health records, height/weight, medical camps, uniform items/stock/issues, activities, enrolments, activity dues |
| `008_lessons_question_papers.sql` | lesson plans, question bank, question papers |

Group layer: `server/src/db/tenants.js` and `server/src/middleware/tenant.js` (database per school, `platform.db` registry).

## Multi-school / branches

* One SQLite database per school, registered by **school code** in `platform.db`.
* Sign-in: pick the school, then sign in. `npm run seed` also creates a second demo school `greenfield` (admin@greenfield.test / Admin@123) so you can see the picker; skip it with `SEED_SECOND_SCHOOL=0`.
* Sign-in: school code + user. The group owner (`PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD`) signs in with the "Group owner" toggle, sees **All Schools**, can create/suspend schools and open any school.
* Branch 1 is the main campus. Admin/finance pick a branch in the sidebar (`X-Branch-Id`); a user tied to a branch is locked to it.
* School logo: Settings -> School logo. It appears on fee receipts, ID cards, letters, question papers, lesson plans, reports and the sidebar.

## Feature map

* Fees: `/fee-desk` (dues, monthly/term fee plans, concessions, offline entry, transactions, reminder button for management and class teachers). Payment gateway is **on hold**; `PAYMENT_PROVIDER=mock` is left as it was.
* Academic: `/lessons`, `/question-papers` (API `/api/qpapers`; the old `/api/papers` file list is unchanged).
* Student care: `/care`, `/uniforms`, `/activities` (outsider fees supported).
* HRMS: `/staff-attendance`, `/hr-letters`, leave policy with half-day and LOP, late pop-up (grace 5 min), payroll tied to attendance and LOP.
* Maps: Leaflet + OpenStreetMap for bus tracking, branches and faculty live view (`/faculty-live`). Tile URL can be changed with `VITE_TILE_URL`. The public OSM tile server is meant for light use; use your own tile provider for heavy traffic.
* Posters: Notices -> Poster board.

## Face attendance (teachers/staff only, phase 1)

Uses https://github.com/charan-jilagam/face-recognition-system (the "face service").

1. Put the same key in both places. In `server/.env` of VIDYORA: `FRS_URL=http://localhost:8000` and `FRS_API_KEY=<key>` (a ready key is in `.env.example`).
   In the face service folder create a `.env` file containing `FRS_API_KEY=<the same key>`, then start it: `uvicorn api.main:app --host 0.0.0.0 --port 8000`.
2. Restart the VIDYORA server. **Staff attendance -> Face attendance setup** should say "connected and the API key is accepted". A 401 means the two keys differ.
3. Enrol staff with 3 photos. The camera takes each photo by itself when one face is centred, the right size and steady.
4. Staff punch at `/my-attendance` (the camera starts and punches by itself), or a gate tablet opens `/kiosk` with the device key.

The ONNX model files in the face-service repo are stored with Git LFS: run `git lfs pull` there, otherwise they are tiny placeholder files and the service cannot start.
Students are never enrolled. The face service has no liveness check, so use the kiosk where someone supervises.

## Server env

See `server/.env.example`.

## Tests

`cd server && npm test` (41 tests).  `cd client && npm install && npm run build`.

## Update 3: admissions, calendar, screens per school, costs, announcements

* **Landing page** at `/` (sign in, apply, track). The sign-in page is `/login`. The VIDYORA logo lives in `client/public/`.
* **Admission portal**: parents open `/apply` (add `?school=code` for a given school) and `/apply/track`. The office works in **Admissions**: board/list of applications, interview scheduling, documents, notes, *Admit* (creates the student and the parent/student logins), intake sessions, and the shareable link under *Online form & link*.
* **Face enrolment**: a face that already belongs to another staff member is rejected (409). Re-enrolling replaces the old photos. The administrator can delete anyone's face data (Staff Attendance > Face attendance setup), and a staff member can remove their own under *My Attendance*.
* **Attendance calendar** (My Attendance and Staff Attendance > Monthly): present, late, half day, absent, leave, holiday, weekly off.
* **System tabs** now follow the page address, so every sidebar link opens its own tab (Backups, Outbox and Platform Charges were added).
* **Group owner console**: *Screens per School* (switch features on or off, enforced in the menu and on the server), *Costs & Expenses* (per school, VIDYORA or school pays, shared bills can be split, CSV export; the school administrator sees only the entries marked visible under System > Platform Charges), and *Flyers & Notices* (image up to 3 MB, MP4/WEBM video up to 10 seconds and 12 MB, or a notice; shown to chosen schools for 6 to 72 hours, 24 by default).
* Demo data now includes a timetable and three weeks of lesson plans. Run `npm run reset` once to get it.
