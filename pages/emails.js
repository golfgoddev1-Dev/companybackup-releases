// Email report page: groups the addresses found on each machine by domain.
// Split out of app.js. EMAIL_HEAD / emailCells / personCell are also used by the PDF report.
export function createEmailsPage(deps) {
  const { $, groupEmails, groupStats, h, state, thaiShortDate } = deps;

// ---- email accounts by domain (from the decrypted ITAssetChecker scan) -------------------------
function emailData(list) {
  const scanned = list.filter(m => m.inv?.data);
  const missing = list.filter(m => !m.inv?.data); // locked, wrong key, or never scanned
  const groups = groupEmails(scanned.map(m => ({ id: m.id, hostname: m.hostname, info: m.info, lastScan: m.pc?.last_seen,
    emails: (m.inv.data.emailAccounts || []).map(e => ({ email: e.email, source: e.source, windowsUser: e.windowsUser })) })));
  const noEmail = scanned.filter(m => !groups.some(g => g.rows.some(r => r.id === m.id)));
  return { groups, missing, noEmail };
}
const personCell = r => r.name ? (r.nickname ? `${r.name} (ชื่อเล่น)` : r.name) : "ยังไม่ระบุ";
const EMAIL_HEAD = ["อีเมล", "ผู้ใช้", "แผนก", "ตำแหน่ง", "ชื่อเครื่อง", "ซีเรียล", "พบที่", "ผู้ใช้ Windows", "สแกนล่าสุด"];
const emailCells = r => [r.email, personCell(r), r.department || "-", r.jobTitle || "-", r.hostname, r.id,
  r.sources.join(", ") || "-", r.windowsUsers.join(", ") || "-", r.lastScan ? thaiShortDate(new Date(r.lastScan)) : "-"];
function renderEmails(list) {
  if (state.page !== "emails") return;
  const { groups, missing } = emailData(list);
  const q = state.query.trim().toLowerCase();
  const shown = groups.map(g => ({ ...g, rows: g.rows.filter(r => !q || emailCells(r).join(" ").toLowerCase().includes(q)) })).filter(g => g.rows.length);
  $("#emailsSummary").textContent = groups.map(g => `@${g.domain} ${groupStats(g).emails} อีเมล`).join(" · ") +
    (missing.length ? ` · ยังไม่มีข้อมูลเครื่อง/ยังล็อค ${missing.length} เครื่อง` : "");
  const empty = $("#emailsEmpty");
  empty.textContent = !state.key ? "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นอีเมล" : q ? "ไม่พบอีเมลที่ตรงกับคำค้น" : "ยังไม่พบอีเมลในข้อมูลเครื่อง";
  empty.classList.toggle("hidden", shown.length > 0);
  $("#emailsList").replaceChildren(...shown.map(g => {
    const st = groupStats(g);
    return h("section", { class: "usb-machine glass is-accent" },
      h("div", { class: "checkup-day" }, h("h3", null, "@" + g.domain),
        h("span", { class: "muted" }, `${st.emails} อีเมล · ${st.machines} เครื่อง · ${st.departments} แผนก`)),
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ...EMAIL_HEAD.map(t => h("th", null, t)))),
        h("tbody", null, ...g.rows.map(r => h("tr", null, ...emailCells(r).map((c, i) => h("td", { class: i === 5 ? "mono" : "" }, c))))))));
  }));
}

  return { emailData, personCell, EMAIL_HEAD, emailCells, renderEmails };
}
