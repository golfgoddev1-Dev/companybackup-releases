# Company fleet dashboard setup

Live: https://dashboard-ruddy-omega-nxsl0usgf0.vercel.app (Vercel project `golfgoddev1-5456/dashboard`)

Two agents report into one Supabase project:
- **UsbGuard** (C# version in `src/`) → `usbguard_machines` — USB lock status, plain fields,
  sent on every change and as a 30 s heartbeat while the watcher runs.
- **ITAssetChecker** (`D:\Prpgram chack PC&NB\ITAssetChecker`) → `computers` — full
  inventory, **encrypted on the PC** (new uploads: hybrid RSA+AES-GCM v2, decrypted with the private key file in the browser; older rows: passphrase, see SECURITY-NOTES.md in the ITAssetChecker project).

Agents can only call the `report_usb_status` / `report_computer` functions; they can't
read or touch the tables. Only the signed-in admin can read.

Both use the same `machine_id`: the BIOS serial, or the Windows MachineGuid when the
serial is a placeholder like "To be filled by O.E.M." (common on custom-built PCs).
The logic lives in `MachineId.cs` in both projects and must stay identical.

## 1. Supabase project (already done)
1. SQL Editor → run `supabase/schema.sql` from the ITAssetChecker project (safe to re-run).
2. Authentication → Users → the admin account (only account that can read).
3. URL and publishable key are already in `index.html` and below.

## 2. Passphrase
One long passphrase, kept in a password manager. Used only to encrypt/decrypt inventory;
never stored in Supabase. **Lose it and every uploaded scan is unreadable forever.**
Every machine must use the same one — a row uploaded with another passphrase can't be
opened in the dashboard.

## 3. Each machine running UsbGuard
Copy the `release-web` folder to the PC, run `UsbGuard.Gui.exe` as administrator, turn
protection on. That's all — the dashboard URL/key are built in (`StatusReporter.cs`).

Optional overrides in `HKLM\SOFTWARE\USBSecurityManager` (admin PowerShell):
- another project: set `SupabaseUrl` and `SupabaseAnonKey`
- reporting off: `Set-ItemProperty 'HKLM:\SOFTWARE\USBSecurityManager' -Name SupabaseUrl -Value ''`

Reporting never slows down USB blocking (it runs in the
background) and works on Windows 7 (TLS 1.2 is forced). When protection is turned
off the watcher sends a final "Unlocked" and stops — the dashboard shows a hollow dot.

Dashboard dot: green = reporting, grey = no heartbeat for 90 s while protection is on
(PC off or offline), hollow = protection off.

## 4. Each machine running ITAssetChecker
Use the build in `publish-web\`. Keep `config.json` next to `ITAssetChecker.exe`:

```json
{
  "SupabaseUrl": "https://ukcoazbbhuvvdmvoigmf.supabase.co",
  "SupabaseAnonKey": "sb_publishable_SZbV44TuCOg8Op467zCDlg_Oaepg-U2",
  "EncryptionPassphrase": "the passphrase from step 2"
}
```

If the passphrase contains `"` or `\`, write them as `\"` and `\\`. The upload button
says exactly what's wrong (file missing / not valid JSON / which value is empty).
Scan → **Upload to Web**.

Self-test (no UI): `ITAssetChecker.exe --selftest report.txt` — exit code = failures.

## Machine owner
Stored in `machine_info` (plain text, so owners show without the passphrase). Two ways in:
- Dashboard → open a machine → owner box → บันทึก (records who changed it and when)
- ITAssetChecker → Upload to Web asks "who uses this PC" (pre-filled with the logged-in
  Windows user). Empty = keep the owner already set on the web.

## 5. Dashboard
Sign in with the admin account. To view inventory, type the passphrase at sign-in or
in **Unlock** (top right) — it's checked against the data right away, kept in memory
only, so a page reload needs Unlock again.

Files (no build step; the browser loads them as they are):
- `index.html` — layout + Content-Security-Policy
- `app.js` — entry point: state, poll, unlock, USB page, alerts, routing, event wiring
- `pages/fleet.js` — KPI cards, filter chips, machine grid/table, hero gauge
- `pages/checkup.js` — check-up settings, schedule and visit list
- `pages/emails.js` — email report by domain
- `pages/licenses.js` — licence / Windows support report
- `pages/scan.js` — remote scan page and its request functions
- `drawer.js` — machine drawer (3D header, owner form, tabs, history)
- `export-import.js` — Excel export and the old-machine import dialog
- `print-pages.js` — the three PDF reports (check-up, emails, licences)
- `dom.js` — the `h()` DOM builder used by `app.js`, `icons.js` and the printed reports
- `icons.js` — the inline icon map used by `app.js`

Each page module exports `create…Page(deps)`; `app.js` passes the shared helpers and live state in,
so the page code has no imports of its own. `test/test-page-deps.mjs` fails if the two lists drift,
and also fails if a module uses a shared name (`client`, `state`, `machines`, …) without taking it
from deps.

## Check the pages without an account

`npm run check:browser` loads the real `index.html` in headless Chrome with fake Supabase rows
(`test/harness-mock.js`), then drives it (`test/harness-driver.js`, which runs the checks in the
order below). The backup page gets the same treatment: `backup.html` with `test/backup-harness-mock.js`
and `test/backup-harness-driver.js`, which keeps every RPC call in `window.__rpc` so a check can
prove what the page sent. Together they run **136 checks**. The dashboard checks live in
`test/harness/*-checks.js`, one file per page: `fleet`, `drawer`, `export`, `import`, `pdf`,
`alerts`, `usb`, `licences`, `checkup`, `scan`, `emails`, `keyboard`, `relock`, `signout`, `errors`
(and `backup` for the backup page). `keyboard` closes the drawer and both dialogs with Escape and
checks that the focus lands back on the card or button that opened them. `licences`, `checkup`, `scan` and `emails` only check the work: counts worked
out from the inventories, the licence confirm, the saved check-up settings, `request_scan` and the
row it turns into (waiting, then scanning), and the addresses grouped by domain.
It also opens the three print samples in `test/print-*-sample.html` and checks that their modules
load and a report page with rows appears, so a broken `import` path fails here too, not only in lint.
Those samples are then loaded once more with a small script that switches the `@media print` rules
on and gives the report the printed width (277 mm = A4 landscape minus the 2 x 10 mm side margins of
`@page wide` in `styles.css`). A pass means no text or table line sticks out of that box into the
margin of the printout. The same layout also answers whether a page break can cut a row in half:
no row may be taller than the 186mm of a page, `thead` must still be `table-header-group` so the
column header repeats, and every `tr` must keep `break-inside: avoid`. Every section heading must
keep `break-after: avoid`, so a heading is never left alone at the bottom of a page. The check-up
slip's signature blocks must fit their page, and the last one must sit on the last sheet.

- fleet cards, KPI cards, filter chips, hero summary, alert badge
- drawer: opens, tabs, specs, owner form, hardware tab, history tab (and its cache)
- export dialog, the three PDF reports (`window.print` is counted, not opened)
- import dialog: opens, empty list, "นำเข้า" disabled, "ดาวน์โหลดเทมเพลต" builds the file, a picked
  file (built from the template's sheets) turns the row ready and the upload runs, close
- alert popover: deny; allow; "อนุญาต 1 ชม." (sends `allow_hours: 1`); and the cancel path
  of the same buttons (no write, no badge change)
- USB page: sections, allow-list, block history, revoke, and the cancel path of revoke
- "ล็อคอีกครั้ง" and sign-out: both must drop the decrypted drawer history
- backup page: only the paths that write — the confirm dialog (cancelled = nothing sent,
  confirmed = one batch with the right id), a weekly schedule with no weekday (refused), the
  schedule time in minutes, cancelling a running job, and the enroll code. Display is not checked.

Headless Chrome auto-dismisses `confirm()`, which the app reads as "cancel", so the mock answers it
and can be switched to "no" per check (`window.__confirmAnswer`). It can also fail a load (`window.__failRead`) or answer with no rows
(`window.__empty`), which the `errors` checks use. It also counts writes
(`window.__writes`), keeps the last payload (`window.__lastWrite`), records what a download button
tried to save (`window.__downloads`) instead of letting Chrome wait for a file, and answers
`fetch()` so the import upload never reaches the network (`window.__uploads`).

It needs Chrome; set `CHROME=/path/to/chrome` if it is not in the default place. It is not part of
`npm test`.
- `config.js` — Supabase URL/key, passphrase KDF constants, idle timeout (one copy for both pages)
- page logic in small modules: `checkup-schedule.js`, `email-groups.js`, `health.js`, `history.js`,
  `license-rules.js`, `scan-state.js`, `report.js` (print building blocks), `xlsx.js` (Excel write/read),
  `import.js`, `crypto-v2.js`

Page logic lives at the top level; the page UI lives in `pages/`. The names never match:
`checkup-schedule.js` / `pages/checkup.js`, `email-groups.js` / `pages/emails.js`,
`license-rules.js` / `pages/licenses.js`, `scan-state.js` / `pages/scan.js`.
- `backup.html` + `backup.js` + `backup.css` — the backup page; `backup-warn.js` holds its pure helpers
- `scene3d.js` — procedural 3D laptop; `styles.css` — the visual system for both pages
- `vendor/` — three.js r187, served locally on purpose

Redeploy after editing: `cd web/dashboard` then `npx vercel --prod`.
If you upgrade supabase-js, update both the pinned version and the `integrity` hash.
Caching: `vercel.json` pins every file to `public, max-age=0, must-revalidate`, so the
browser checks the ETag on each load (304 when unchanged) and edits appear on a normal
reload. Do not add `?v=` to CSS/JS URLs.
Local preview: `py -3 serve.py 8123` → http://127.0.0.1:8123/ (sends `no-cache`, so
CSS/JS are revalidated on every load; the plain `python -m http.server` caches heuristically).
`window.__fleet` (client/state) is exposed on localhost only, so the Supabase client can
be mocked.

## Excel export
"ส่งออก Excel" (toolbar: pick machines / all; or one machine from its detail panel).
One .xlsx per machine named after its owner (`<owner>.xlsx`; `<owner>_<computer>.xlsx` when
that owner has several machines in the export; `ไม่ระบุเจ้าของ_<computer>.xlsx` when no owner
is set); several machines -> one .zip.
Built in the browser from the decrypted inventory (needs Unlock) — nothing is sent anywhere.
`xlsx.js` is a line-by-line port of ITAssetChecker's `Export/ExcelExporter.cs`; verified
16/16 parts byte-identical and opened in Excel. **If you change ExcelExporter.cs, change
xlsx.js the same way.**
`test/fixtures/xlsx-golden.json` keeps every part of one sample machine's .xlsx, so an unwanted
change to a header, a column or the XML shows up as a failed test. After a real format change,
re-check the sample against the C# exporter, then run `node test/test-xlsx.mjs --update`.

## How the dashboard loads data
- Every 15 s (only while the tab is visible, never two polls at once): three queries with
  explicit columns — no `select=*`, no encrypted payloads. ~0.25 KB per machine.
- Encrypted inventory: fetched only while unlocked, only for machines whose `updated_at`
  changed, 40 ids per request (`machine_id=in.(...)`), then cached in memory.
- Measured with 300 mock machines: 13.6 MB → 77 KB per poll; typing in search 428 ms →
  6 ms; unlocking 280 machines no longer freezes the page.
- Keep it that way: add new list columns to `LIST_COLUMNS` in `app.js` (backup page: `PC_COLUMNS`
  in `backup-warn.js`), never `select("*")`. `npm run lint` fails on `select("*")`.

## Tests
- Dashboard: `npm test` (runs every `test/test-*.mjs`, no install needed; `npm run lint` checks
  two groups: **every file** (`test/` included) for syntax and broken relative imports, static or
  dynamic, and every `<script type="module">` block in `.html` files (inline imports and `src=`);
  **shipped files only** for `select("*")`, leftover `console.log` and remote imports)
- UsbGuard: `dotnet test src/UsbGuard.sln -c Release`
- ITAssetChecker: `--selftest` above
