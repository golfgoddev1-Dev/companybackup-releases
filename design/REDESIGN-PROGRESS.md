# Fleet Control redesign — progress

Stitch project: `14556680877305534961` ("Fleet Control Dashboard Redesign")
Stitch design system: `assets/1c30577b8e9d4c7990e993078006ec6b` (Fleet Control, dark, Prompt, accent #2DD4BF)

Rules: see memory `stitch-page-by-page-workflow`. UI only; no logic/API/DB/auth changes; no invented data.

## Pages (fields and actions read from the code)

| # | Page | Real content / actions | Stitch screen | Status |
|---|------|------------------------|---------------|--------|
| 1 | Login (`index.html#loginView`) | logo + "Fleet Control", tagline, 3 feature lines, fields: อีเมล / รหัสผ่าน / รหัสถอดข้อมูลเครื่อง (ไม่บังคับ), button เข้าสู่ระบบ, error line. 3D: device model with shield (no data) | `4f4ad81bfa84400c86a468090cb5e2bd` | implemented, waiting for approval |
| 2 | Side nav + top bar (shared) | logo, search (`/`), page tabs: เครื่องทั้งหมด, อุปกรณ์ USB, นัดตรวจเช็ค (+count), อีเมลผู้ใช้, ลิขสิทธิ์/Windows, สแกนเครื่อง (+online count), สำรองข้อมูล (link); USB alert bell (+count, popover approve / approve 1 h / deny); lock chip (unlock popover: .pem file, key passphrase, old passphrase); sign out; banner; toasts | `36e3d2ce978344f797c22813241e31f4` (v3 new direction) | implemented with fleet, waiting for approval |
| 3 | Fleet | hero title + sub line (machines, owners, scanned, lock state), 7 KPI tiles (all / locked / offline / unlocked / no agent / blocked devices / needs care, click = filter), 3D gauge (% locked + online), 10 filter chips with counts, sort (status/name/owner/recent), card/table toggle, ส่งออก Excel, นำเข้าเครื่องเก่า. Card: status dot, hostname, owner + dept/title, serial + copy, spec line, badges (online, USB state, blocked n, duplicate id, agent version, scanned/not, risks n, health), USB last seen, scan last seen. Table: status, name, owner, dept, spec, health, blocked, last sent. Empty + skeleton states | `36e3d2ce978344f797c22813241e31f4` | implemented (v3: sidebar, amber accent, row list), waiting for approval |
| 4 | Machine drawer | header badges, owner form (ชื่อ นามสกุล ชื่อเล่น แผนก ตำแหน่ง + บันทึก), scan-from-web button, export, close; tabs ภาพรวม / ประวัติ / categories (ฮาร์ดแวร์ ดิสก์ เครือข่าย โปรแกรม ลิขสิทธิ์ บัญชีอีเมล ผู้ใช้ Windows ความปลอดภัย โปรแกรมเริ่มอัตโนมัติ ความเสี่ยง บันทึกการสแกน) / ข้อมูลดิบ JSON; overview: health checklist, UsbGuard block, specs, disk space, security summary, category counts; history timelines; locked/decrypt-failed states; 3D model | — | not started |
| 5 | อุปกรณ์ USB | per machine (collapsible): dot, hostname, owner, status, badges (allowed n, blocked n times), serial, allowed table (device, kind, requester, reason, added, by, Device ID, ถอนออก) and blocked history table (time, device, reason, status, Device ID) | — | not started |
| 6 | นัดตรวจเช็ค | settings form (cycle days, ahead days, group days, start/end time, minutes per machine), summary, per-day sections (date, count, time range, print day) with table (time, owner, hostname, serial, last scan, due, status), print-all button, empty state | — | not started |
| 7 | อีเมลผู้ใช้ | summary per domain, per-domain section (emails/machines/departments) with table (email, user, dept, title, hostname, serial, found in, Windows user, last scan), PDF button, locked/empty states | — | not started |
| 8 | ลิขสิทธิ์/Windows | summary, problem machines table (name, owner, issue pills), apps to verify (expand: show licensed toggle, table name/owner/status/confirm buttons มีลิขสิทธิ์ ไม่มีลิขสิทธิ์ ล้าง), PDF button, locked/empty states | — | not started |
| 9 | สแกนเครื่อง | title, sub (online x of y), scan-all button, 3D gauge (scan progress), table (name, owner, agent state, scan state, last online, สแกน) | — | not started |
| 10 | Export / Import modals | export picker + progress; import file, rows, go | — | not started |
| 11 | Backup page (`backup.html`) | login, MFA (enroll QR/secret, 6-digit code), action bar (backup, schedule, update, enroll, refresh), overview stats, job history card, PC table + warn settings + group filter/move, file browser, recent jobs, audit log; dialogs: schedule, update, enroll | — | not started |
| 12 | Print reports (PDF) | checkup / email / licence | — | not started (ask: in scope?) |


Note: v1 fleet (`842af46f…`, `39fa7dc7…`) looked the same as the old UI and was rejected. v3 direction: warm graphite, amber #FFB224 accent, left sidebar, hero with 3D on the left + KPI list, machine rows with status band. Stitch invented IP / disk size on cards: not used.

- Page 5 USB: Stitch `63b1706c9e544d0d95975b42ed74cabe`, implemented, approved by user. 3D: USB drive + port + checked shield (models3d.js).
- Page 6 นัดตรวจเช็ค: Stitch `e6ee8867558a428fa687b46a91609058`, implemented (3D calendar + clock + shield, 6-col settings grid, day panels with red/amber status band); waiting for approval. Stitch showed a time range "09:00 – 09:20" and 5-digit badge counts; real data only has start time, not used.
- Page 7 อีเมลผู้ใช้: Stitch `abdf2af10e5e403a9aa4fbde7daf245f`, implemented (3D envelope + @ seal + shield; domain panels with amber band), waiting for approval.
- Page 8 ลิขสิทธิ์/Windows: Stitch `2caa463c194343cc9c13734649c03ff2`, implemented (3D licence card + hologram seal + 4-pane window tile + shield), reviewed clean; deployed with pages 1-8.
