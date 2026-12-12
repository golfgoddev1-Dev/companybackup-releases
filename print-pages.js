// Printed reports for the dashboard: check-up appointment slips, email report, licence report.
// These build white A4 landscape pages in #printReport, then the browser's print dialog makes the
// PDF. Split out of app.js so the fleet console keeps its data/filter logic in one place; the
// functions only need the helpers and live state they are given below.
//
// createPrintPages() takes its dependencies as one object, so this file has no imports and no
// module-level state. Every dependency is a live function/object from app.js (e.g. machines(),
// state), so prices/rows are always the current ones at click time.
export function createPrintPages(deps) {
  const {
    $, h, state, machines, checkupSettings, licenseData, emailData, groupStats, ownerName,
    personCell, emailCells, EMAIL_HEAD, toast, thaiDate, thaiShortDate, thaiTime,
    printHead, printStats, printNote, printSection, printMachineList,
  } = deps;

  // Builds a white A4 landscape report in #printReport (one page per visit day) and opens the print
  // dialog; "Save as PDF" there gives the file. Uses the browser's Thai fonts, so tone marks render right.
  function printCheckup(visits) {
    if (!visits.length) { toast("ยังไม่มีนัดตรวจเช็คให้พิมพ์"); return; }
    const printed = new Date();
    const slot = checkupSettings().slotMin;
    $("#printReport").replaceChildren(...visits.map(v => {
      const start = thaiTime(v.items[0].at), end = thaiTime(v.items.at(-1).at);
      return h("section", { class: "print-page print-wide" },
        printHead("ใบนัดเข้าตรวจเช็คคอมพิวเตอร์", "รายงานจากระบบตรวจสอบทรัพย์สินไอที", printed, thaiDate(v.date)),
        printStats([["เครื่องในนัดนี้", v.items.length], ["เวลาเข้าตรวจ", `${start} – ${end}`], ["เวลาต่อเครื่อง", `${slot} นาที`]]),
        printNote("ลำดับเวลาในตารางคือลำดับที่ผู้ตรวจจะเข้าตรวจ · กรุณาเปิดเครื่องและอยู่ที่เครื่องตามเวลานัด"),
        printSection(1, "รายการเครื่องที่นัดตรวจ",
          ["เวลาเข้าตรวจ", "ชื่อเจ้าของเครื่อง", "ชื่อเครื่อง", "ซีเรียล", "สแกนล่าสุด", "ลงชื่อเจ้าของเครื่อง"],
          v.items.map(m => [thaiTime(m.at), m.owner || "-", m.hostname, m.id,
            m.lastScan ? thaiShortDate(new Date(m.lastScan)) : "ยังไม่เคยสแกน", h("span", { class: "print-sign-space" })])),
        h("div", { class: "print-sign" },
          h("div", null, "ลงชื่อ ................................................ ผู้ตรวจเช็ค"),
          h("div", null, "วันที่ ......../......../........")));
    }));
    const title = document.title;
    document.title = "นัดตรวจเช็ค_" + thaiShortDate(visits[0].date).replace(/\s+/g, "-"); // default PDF file name
    window.print();
    document.title = title;
  }

  // A4 landscape licence report: cover, summary boxes, then one numbered table per problem type.
  function printLicenses() {
    const list = machines();
    const { scanned, rows, apps: all } = licenseData(list);
    const apps = all.filter(a => a.open.length);
    if (!rows.length && !apps.length) { toast(state.key ? "ไม่พบปัญหาลิขสิทธิ์หรือ Windows หมดซัพพอร์ตให้ออกรายงาน" : "ปลดล็อคข้อมูลเครื่องก่อน จึงจะออกรายงานได้", "bad"); return; }
    const printed = new Date();
    const ownerOf = m => m.info?.owner_name || "ยังไม่ระบุเจ้าของ";
    const osOf = m => m.inv?.data?.hardware?.osCaption || "-";
    const winRows = rows.filter(r => r.issues.some(i => i.key === "windows"));
    const licRows = rows.filter(r => r.issues.some(i => i.key === "license"));
    // Machines that are not yet checked are listed by the owner's name (hostname after it), so the
    // reader knows whose PC still needs checking.
    const machineList = (a, status) => printMachineList(a.machines.filter(m => m.status === status));
    const sections = [];
    const add = (title, head, body) => { const s = printSection(sections.length + 1, title, head, body); if (s) sections.push(s); };
    add("Windows ที่หมดซัพพอร์ตหรือควรอัปเกรด",
      ["ชื่อเครื่อง", "เจ้าของเครื่อง", "ระบบปฏิบัติการ", "รายละเอียด"],
      winRows.map(r => [r.m.hostname, ownerOf(r.m), osOf(r.m),
        r.issues.filter(x => x.key === "windows").map(x => x.label).join(" · ")]));
    add("เครื่องที่พบปัญหาลิขสิทธิ์ซอฟต์แวร์",
      ["ชื่อเครื่อง", "เจ้าของเครื่อง", "รายละเอียด"],
      licRows.map(r => [r.m.hostname, ownerOf(r.m),
        r.issues.filter(x => x.key === "license").map(x => x.label).join(" · ")]));
    add("โปรแกรมที่ยังต้องตรวจสอบลิขสิทธิ์ (ไม่รวมเครื่องที่ยืนยันว่ามีลิขสิทธิ์แล้ว)",
      ["โปรแกรม", "ผู้พัฒนา", "ยืนยันว่าไม่มีลิขสิทธิ์", "ยังไม่ตรวจ"],
      apps.map(a => [a.name, a.publisher || "-", machineList(a, "unlicensed"), machineList(a, "unchecked")]));
    $("#printReport").replaceChildren(h("section", { class: "print-page print-wide" },
      printHead("รายงานลิขสิทธิ์ซอฟต์แวร์ และ Windows ที่หมดซัพพอร์ต", "รายงานจากข้อมูลที่ ITAssetChecker สแกน · ระบบตรวจสอบทรัพย์สินไอที", printed),
      printStats([["เครื่องที่มีปัญหา", rows.length], ["Windows หมดซัพพอร์ต", winRows.length], ["โปรแกรมที่ยังต้องตรวจลิขสิทธิ์", apps.length]]),
      printNote(`ข้อมูลจากเครื่องที่ปลดล็อคได้ ${scanned.length} จาก ${list.length} เครื่อง` +
        (list.length > scanned.length ? ` · อีก ${list.length - scanned.length} เครื่องยังไม่มีข้อมูลหรือยังล็อคอยู่ จึงไม่ปรากฏในรายงานนี้` : "")),
      ...sections));
    const title = document.title;
    document.title = "รายงานลิขสิทธิ์_" + thaiShortDate(printed).replace(/\s+/g, "-");
    window.print();
    document.title = title;
  }

  // Same print path as the other reports: white A4 landscape pages in #printReport, then "Save as PDF".
  function printEmails() {
    const list = machines();
    const { groups, missing, noEmail } = emailData(list);
    if (!groups.length) { toast(state.key ? "ยังไม่พบอีเมลให้ออกรายงาน" : "ปลดล็อคข้อมูลเครื่องก่อน จึงจะออกรายงานอีเมลได้", "bad"); return; }
    const printed = new Date();
    const all = groups.flatMap(g => g.rows);
    const depts = [...new Set(all.map(r => r.department || "ไม่ระบุแผนก"))].sort((a, b) => a.localeCompare(b, "th"));
    const unnamed = all.filter(r => !r.name || r.nickname);
    const sub = "รายงานจากข้อมูลที่ ITAssetChecker สแกน · ระบบตรวจสอบทรัพย์สินไอที";
    const pages = [h("section", { class: "print-page print-wide" },
      printHead("รายงานอีเมลผู้ใช้งาน แยกตามโดเมน", sub, printed),
      printStats([["อีเมลทั้งหมด", new Set(all.map(r => r.email)).size], ["เครื่องที่มีข้อมูล", new Set(all.map(r => r.id)).size], ["โดเมน", groups.length]]),
      printNote(`ข้อมูลจากเครื่องที่ปลดล็อคได้ ${list.length - missing.length} จาก ${list.length} เครื่อง` +
        (missing.length ? ` · อีก ${missing.length} เครื่องยังไม่มีข้อมูลหรือยังล็อคอยู่ จึงไม่ปรากฏในรายงานนี้` : "")),
      printSection(1, "สรุปตามโดเมน", ["โดเมน", "จำนวนอีเมล", "จำนวนเครื่อง", "จำนวนแผนก"],
        groups.map(g => { const st = groupStats(g); return ["@" + g.domain, st.emails, st.machines, st.departments]; })),
      printSection(2, "สรุปตามแผนก (จำนวนอีเมล)", ["แผนก", ...groups.map(g => "@" + g.domain), "รวม"],
        depts.map(d => {
          const n = g => new Set(g.rows.filter(r => (r.department || "ไม่ระบุแผนก") === d).map(r => r.email)).size;
          return [d, ...groups.map(n), groups.reduce((s, g) => s + n(g), 0)];
        })),
      unnamed.length ? printNote(`หมายเหตุ: ${new Set(unnamed.map(r => r.id)).size} เครื่องยังไม่ได้กรอกชื่อ-นามสกุล รายงานใช้ชื่อเล่นแทน (มีวงเล็บ "ชื่อเล่น") หรือ "ยังไม่ระบุ" ถ้าไม่มีชื่อเล่น`) : null)];
    for (const g of groups) {
      const st = groupStats(g);
      pages.push(h("section", { class: "print-page print-wide" },
        printHead("อีเมล @" + g.domain, sub, printed),
        printStats([["อีเมล", st.emails], ["เครื่อง", st.machines], ["แผนก", st.departments]]),
        printSection(1, "รายการอีเมล", EMAIL_HEAD, g.rows.map(r => emailCells(r)))));
    }
    if (missing.length || noEmail.length) pages.push(h("section", { class: "print-page print-wide" },
      printHead("เครื่องที่ไม่มีข้อมูลอีเมลในรายงานนี้", sub, printed),
      printStats([["ยังไม่มีข้อมูล/ยังล็อค", missing.length], ["สแกนแล้วไม่พบอีเมล", noEmail.length], ["รวม", missing.length + noEmail.length]]),
      printSection(1, "รายการเครื่อง", ["ชื่อเครื่อง", "ซีเรียล", "ผู้ใช้", "แผนก", "เหตุผล"], [
        ...missing.map(m => [m.pc ? (m.inv?.error ? "ถอดรหัสไม่ได้" : "ข้อมูลยังล็อค") : "ยังไม่เคยสแกนด้วย ITAssetChecker", m]),
        ...noEmail.map(m => ["สแกนแล้ว ไม่พบอีเมล", m]),
      ].map(([why, m]) => [m.hostname, m.id, personCell(ownerName(m.info)), m.info?.department || "-", why]))));
    $("#printReport").replaceChildren(...pages.filter(Boolean));
    const title = document.title;
    document.title = "รายงานอีเมล_" + thaiShortDate(printed).replace(/\s+/g, "-"); // default PDF file name
    window.print();
    document.title = title;
  }

  return { printCheckup, printEmails, printLicenses };
}
