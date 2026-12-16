// Backup control page. Same Supabase project/session as index.html; every write goes through admin_* RPCs
// (RLS + MFA aal2 enforced in the database). All agent-provided text is rendered with textContent only.
// Loaded as an ES module, so the project settings and the pure warn helpers are imported, not copied.
import { SUPABASE_URL, SUPABASE_ANON_KEY, IDLE_LOGOUT_MS } from "./config.js";
import { getWarnSettings, saveWarnSettings, outcomeTh, scheduleTh, flagPc, PC_COLUMNS } from "./backup-warn.js";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);
const S = { pcs: [], selected: new Set(), commands: [], browse: null, timers: [], idle: null, presets: [], dlgTrigger: null };

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") e.className = v;
    else if (k === "onclick") e.addEventListener("click", v);
    else if (k === "role" || k.startsWith("aria-")) e.setAttribute(k, v);
    else e[k] = v;
  }
  for (const k of kids) e.append(k);
  return e;
}
function svgIcon(d, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); s.append(p);
  return s;
}
const fmtTime = (t) => (t ? new Date(t).toLocaleString("th-TH") : "—");
function fmtBytes(n) {
  if (n == null) return "—";
  n = Number(n);
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + " " + u[i];
}
const STATUS_TH = { queued: "รอเครื่อง", claimed: "รับงานแล้ว", running: "กำลังทำ", success: "สำเร็จ", partial: "สำเร็จบางส่วน", failed: "ล้มเหลว", cancelled: "ยกเลิก", expired: "หมดเวลา" };
const TYPE_TH = { backup: "สำรองข้อมูล", set_schedule: "ตั้งตารางเวลา", browse: "ดูไฟล์", cancel: "ยกเลิกงาน", update: "อัปเดตโปรแกรม" };
const ACTION_TH = {
  pc_enrolled: "ลงทะเบียนเครื่องใหม่", pc_revoked: "ถอนสิทธิ์เครื่อง",
  enroll_code_created: "สร้างโค้ดลงทะเบียน", batch_created: "สั่งงานชุด",
  command_cancelled: "ยกเลิกงาน", cancel_requested: "ขอยกเลิกงาน",
  command_success: "งานสำเร็จ", command_partial: "งานสำเร็จบางส่วน", command_failed: "งานล้มเหลว", command_expired: "งานหมดเวลา",
  pc_group_set: "ย้ายกลุ่มเครื่อง", preset_saved: "บันทึก preset", preset_deleted: "ลบ preset", release_published: "เผยแพร่เวอร์ชันใหม่",
};

function banner(text, kind) {
  const b = $("banner");
  clearTimeout(S.bannerTimer);
  b.textContent = text || "";
  b.className = "bk-banner fade-in" + (kind ? " " + kind : "") + (text ? "" : " hidden");
  if (text && kind === "ok") S.bannerTimer = setTimeout(() => { b.classList.add("hidden"); }, 4000);
}
function show(id, on) {
  const e = $(id);
  e.classList.toggle("hidden", !on);
  const wrap = e.closest(".bk-modal");
  if (wrap) wrap.classList.toggle("hidden", !on);
  if (on) { e.classList.remove("fade-in"); void e.offsetWidth; e.classList.add("fade-in"); }
  if (!e.classList.contains("bk-dialog")) return;
  if (on) {
    S.dlgTrigger = document.activeElement;
    const f = e.querySelector("input:not([type=hidden]):not([disabled]), select") || e.querySelector(".close");
    if (f) setTimeout(() => f.focus(), 30);
  } else {
    if (S.dlgTrigger && S.dlgTrigger.isConnected) S.dlgTrigger.focus();
    S.dlgTrigger = null;
  }
}
function views(name) { for (const v of ["loginView", "mfaView", "appView"]) show(v, v === name); show("signOut", name !== "loginView"); }

// Simple Yes/Cancel modal for actions that cannot be undone, instead of the browser's native confirm().
function confirmDialog(message, confirmLabel) {
  return new Promise((resolve) => {
    const overlay = el("div", { class: "bk-modal bk-overlay fade-in" },
      el("div", { class: "card bk-narrow bk-confirm" },
        el("p", { textContent: message }),
        el("div", { class: "bk-bar" },
          el("button", { class: "btn primary", textContent: confirmLabel || "ยืนยัน", onclick: () => { overlay.remove(); resolve(true); } }),
          el("button", { class: "btn ghost", textContent: "ยกเลิก", onclick: () => { overlay.remove(); resolve(false); } }))));
    document.body.append(overlay);
  });
}

// Same style, but asks for one line of text (e.g. a preset name), instead of the browser's native prompt().
function promptDialog(message) {
  return new Promise((resolve) => {
    const input = el("input", { maxLength: 50 });
    const submit = () => { const v = input.value.trim(); overlay.remove(); resolve(v || null); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
    const overlay = el("div", { class: "bk-modal bk-overlay fade-in" },
      el("div", { class: "card bk-narrow bk-confirm" },
        el("p", { textContent: message }), input,
        el("div", { class: "bk-bar" },
          el("button", { class: "btn primary", textContent: "บันทึก", onclick: submit }),
          el("button", { class: "btn ghost", textContent: "ยกเลิก", onclick: () => { overlay.remove(); resolve(null); } }))));
    document.body.append(overlay);
    input.focus();
  });
}

async function rpc(fn, args) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

// ------------------------------------------------------------ auth + MFA

async function route() {
  const { data: { session } } = await client.auth.getSession();
  if (!session) { views("loginView"); return; }
  const { data: aal } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.currentLevel === "aal2") { startApp(); return; }
  views("mfaView");
  if (aal.nextLevel === "aal2") {
    $("mfaTitle").textContent = "ยืนยันตัวตน 2 ขั้น";
    show("mfaEnroll", false);
  } else {
    $("mfaTitle").textContent = "ตั้งค่ายืนยันตัวตน 2 ขั้น (ครั้งแรก)";
    const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "backup-" + Date.now() });
    if (error) { banner("ตั้งค่า 2 ขั้นไม่สำเร็จ: " + error.message, "bad"); return; }
    S.enrollFactor = data.id;
    $("mfaQr").src = data.totp.qr_code;
    $("mfaSecret").textContent = data.totp.secret;
    show("mfaEnroll", true);
  }
}

$("loginBtn").addEventListener("click", async () => {
  banner("");
  if (!$("email").value.trim() || !$("password").value) {
    banner("กรอกอีเมลและรหัสผ่านก่อน", "bad"); $("email").focus(); return;
  }
  const btn = $("loginBtn"), label = btn.textContent;
  btn.disabled = true; btn.textContent = "กำลังเข้าสู่ระบบ…";
  const { error } = await client.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
  $("password").value = "";
  btn.disabled = false; btn.textContent = label;
  if (error) { banner("เข้าสู่ระบบไม่สำเร็จ ตรวจอีเมลและรหัสผ่านอีกครั้ง", "bad"); return; }
  route();
});
for (const id of ["email", "password"]) $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("loginBtn").click(); } });
$("mfaCode").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("mfaBtn").click(); } });
$("mfaBtn").addEventListener("click", async () => {
  banner("");
  let factorId = S.enrollFactor;
  if (!factorId) {
    const { data, error } = await client.auth.mfa.listFactors();
    const f = !error && data.totp.find((x) => x.status === "verified");
    if (!f) { banner("ไม่พบอุปกรณ์ยืนยันตัวตน", "bad"); return; }
    factorId = f.id;
  }
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: $("mfaCode").value.trim() });
  $("mfaCode").value = "";
  if (error) { banner("รหัสไม่ถูกต้อง", "bad"); return; }
  S.enrollFactor = null;
  route();
});
$("signOut").addEventListener("click", async () => { stopTimers(); await client.auth.signOut(); views("loginView"); });

// Modal sheets: close with Escape, the X button, or a click on the backdrop.
document.addEventListener("keydown", (e) => {
  const open = [...document.querySelectorAll(".bk-dialog")].find((d) => !d.classList.contains("hidden"));
  if (!open) return;
  if (e.key === "Escape") { show(open.id, false); return; }
  if (e.key !== "Tab") return;
  const f = [...open.querySelectorAll("button, input, select, textarea, a[href]")]
    .filter((x) => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
document.addEventListener("click", (e) => {
  const closer = e.target.closest("[data-close]");
  if (closer) { show(closer.dataset.close, false); return; }
  if (e.target.classList && e.target.classList.contains("bk-modal")) {
    const dlg = e.target.querySelector(".bk-dialog");
    if (dlg) show(dlg.id, false);
  }
});

function resetIdle() {
  clearTimeout(S.idle);
  S.idle = setTimeout(async () => { stopTimers(); await client.auth.signOut(); views("loginView"); banner("ออกจากระบบอัตโนมัติ (ไม่มีการใช้งาน 30 นาที)"); }, IDLE_LOGOUT_MS);
}
for (const ev of ["click", "keydown", "mousemove"]) document.addEventListener(ev, resetIdle, { passive: true });

// ------------------------------------------------------------ data

function stopTimers() { S.timers.forEach(clearInterval); S.timers = []; clearTimeout(S.idle); }

for (const id of ["warnStaleDays", "warnOfflineDays", "warnExternalDays"]) {
  $(id).addEventListener("change", () => {
    saveWarnSettings({ staleDays: Number($("warnStaleDays").value) || 3, offlineDays: Number($("warnOfflineDays").value) || 7, externalDays: Number($("warnExternalDays").value) || 30 });
    renderPcs();
  });
}

async function startApp() {
  views("appView"); resetIdle();
  const { data: ok } = await client.rpc("cb_is_admin");
  if (!ok) { banner("บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ backup (ต้องเพิ่มในตาราง admins)", "bad"); show("appView", false); return; }
  await refresh();
  loadAudit();
  S.timers.push(setInterval(refresh, 10000));
}

// Thresholds, Thai wording and the "needs attention" rule live in backup-warn.js (imported above).

async function refresh() {
  const [pcs, cmds] = await Promise.all([
    client.from("pc_status").select(PC_COLUMNS).order("name"),
    client.from("commands").select("id,batch_id,pc_id,type,status,progress,result,created_at,finished_at,payload").order("created_at", { ascending: false }).limit(40),
  ]);
  if (pcs.error || cmds.error) { banner("โหลดข้อมูลไม่สำเร็จ (รัน migration แล้วหรือยัง?): " + (pcs.error || cmds.error).message, "bad"); return; }
  S.pcs = pcs.data; S.commands = cmds.data;
  renderPcs(); renderJobs();
}

function renderPcs() {
  const warn = getWarnSettings();
  $("warnStaleDays").value = warn.staleDays;
  $("warnOfflineDays").value = warn.offlineDays;
  $("warnExternalDays").value = warn.externalDays;

  const groups = [...new Set(S.pcs.map((p) => p.group_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
  const curGroup = $("grpFilter").value;
  $("grpFilter").replaceChildren(el("option", { value: "" }, "— ทั้งหมด —"), ...groups.map((g) => el("option", { value: g }, g)));
  $("grpFilter").value = groups.includes(curGroup) ? curGroup : "";

  const curAuditPc = $("auditPcFilter").value;
  $("auditPcFilter").replaceChildren(el("option", { value: "" }, "— ทั้งหมด —"),
    ...S.pcs.map((p) => el("option", { value: p.id }, p.name)));
  $("auditPcFilter").value = S.pcs.some((p) => p.id === curAuditPc) ? curAuditPc : "";
  const filter = $("grpFilter").value;
  const visible = filter ? S.pcs.filter((p) => p.group_name === filter) : S.pcs;

  const t = $("pcTable");
  t.setAttribute("role", "table");
  const cols = [
    ["pc-col-select", "เลือก"],
    ["pc-col-name", "เครื่อง"],
    ["pc-col-status", "สถานะ"],
    ["pc-col-backup", "การสำรองข้อมูล"],
    ["pc-col-free", "พื้นที่ว่าง"],
    ["pc-col-actions", "จัดการ"],
  ];
  t.replaceChildren(
    el("caption", { class: "sr-only", textContent: "ตารางเครื่องคอมพิวเตอร์" }),
    el("thead", { role: "rowgroup" }, el("tr", { role: "row" }, ...cols.map(([id, label], i) =>
      el("th", { id, role: "columnheader", scope: "col" }, i === 0 ? el("span", { class: "sr-only", textContent: label }) : label)))));
  const body = el("tbody", { role: "rowgroup" });
  const flagged = [];
  for (const pc of visible) {
    const revoked = !!pc.revoked_at;
    const flag = flagPc(pc, warn);
    if (flag) flagged.push(pc.name + ": " + flag);
    const cb = el("input", { type: "checkbox", checked: S.selected.has(pc.id), disabled: revoked });
    cb.setAttribute("aria-label", "เลือก " + pc.name);
    cb.addEventListener("change", () => { cb.checked ? S.selected.add(pc.id) : S.selected.delete(pc.id); });
    const free = pc.free_space_bytes == null ? "—" : fmtBytes(pc.free_space_bytes) + " / " + fmtBytes(pc.total_space_bytes) + (pc.low_space ? " ⚠ เหลือน้อย" : "");
    const last = pc.last_backup_at ? fmtTime(pc.last_backup_at) + (pc.last_backup_outcome ? " (" + outcomeTh(pc.last_backup_outcome) + ")" : "") : "—";
    const restoreCheck = pc.last_restore_check_at
      ? fmtTime(pc.last_restore_check_at) + " (" + (STATUS_TH[pc.last_restore_check_outcome] || pc.last_restore_check_outcome || "—") +
        (pc.last_restore_check_problems > 0 ? `, พบปัญหา ${pc.last_restore_check_problems}/${pc.last_restore_check_checked}` : "") + ")"
      : "—";
    const actions = el("td", { role: "cell", headers: "pc-col-actions" });
    if (!revoked) {
      actions.append(el("button", { class: "btn small", textContent: "ดูไฟล์", onclick: () => openBrowser(pc, "") }), " ",
        el("button", { class: "btn small ghost", textContent: "ประวัติ", onclick: () => openHistory(pc) }), " ",
        el("button", { class: "btn small ghost", textContent: "ถอนสิทธิ์", onclick: () => revokePc(pc) }));
    }
    const nameCell = el("td", { role: "cell", headers: "pc-col-name" },
      el("div", { class: "pc-name" }, el("span", { class: "pc-title", textContent: pc.name }),
        ...(flag ? [el("span", { class: "badge-warn", title: flag }, "⚠ " + flag)] : [])),
      el("div", { class: "pc-meta", textContent: (pc.group_name || "ไม่ระบุกลุ่ม") + " · v" + (pc.agent_version || "—") }));
    const statusCell = el("td", { role: "cell", headers: "pc-col-status" }, el("div", { class: "pc-status" },
      el("span", { class: "dot " + (revoked ? "off" : pc.online ? "on" : "") }),
      revoked ? "ถอนสิทธิ์แล้ว" : pc.online ? "ออนไลน์" : "ออฟไลน์"));
    if (!revoked && !pc.online && pc.last_seen_at) statusCell.append(el("div", { class: "pc-sub", textContent: "เห็นล่าสุด " + fmtTime(pc.last_seen_at) }));
    const line = (k, v) => el("div", { class: "pc-line" }, el("span", { class: "pc-k", textContent: k }), el("span", { class: "pc-v", textContent: v }));
    const backupCell = el("td", { role: "cell", headers: "pc-col-backup" },
      line("สำรอง", last),
      line("ตาราง", scheduleTh(pc.config_snapshot)),
      line("ไดรฟ์นอก", fmtTime(pc.last_external_copy_at)),
      line("ตรวจ", restoreCheck));
    body.append(el("tr", { role: "row", class: flag ? "row-warn" : "" },
      el("td", { role: "cell", headers: "pc-col-select" }, cb), nameCell, statusCell, backupCell,
      el("td", { role: "cell", headers: "pc-col-free" }, el("div", { class: "pc-free", textContent: free })), actions));
  }
  if (!visible.length) body.append(el("tr", { role: "row" }, el("td", { role: "cell", colSpan: 6, textContent: "ไม่มีเครื่องในกลุ่มนี้" })));
  t.append(body);
  const active = S.pcs.filter((p) => !p.revoked_at);
  const stat = (cls, n, label) => el("div", { class: "bk-stat " + cls }, el("b", { textContent: String(n) }), el("span", { textContent: label }));
  $("overview").replaceChildren(
    stat("", active.length, "เครื่องทั้งหมด"),
    stat("good", active.length - flagged.length, "ปกติ"),
    stat("bad", flagged.length, "ต้องดู"),
    stat("off", active.filter((p) => !p.online).length, "ออฟไลน์"));
  show("pcWarnBanner", flagged.length > 0);
  if (flagged.length) $("pcWarnBanner").textContent = `${flagged.length} เครื่องต้องดู: ` + flagged.join(" / ");
}

async function openHistory(pc) {
  $("histName").textContent = pc.name;
  const { data, error } = await client.from("commands").select("type,status,progress,result,created_at,finished_at")
    .eq("pc_id", pc.id).neq("type", "cancel").order("created_at", { ascending: false }).limit(20);
  if (error) { banner("โหลดประวัติไม่สำเร็จ: " + error.message, "bad"); return; }
  const t = $("histTable");
  t.replaceChildren(el("thead", {}, el("tr", {}, ...["เวลา", "งาน", "สถานะ", "เสร็จเมื่อ"].map((h) => el("th", { textContent: h })))));
  const body = el("tbody");
  for (const c of data) {
    const err = c.result && c.result.error ? " — " + c.result.error : "";
    body.append(el("tr", {}, el("td", { textContent: fmtTime(c.created_at) }), el("td", { textContent: TYPE_TH[c.type] || c.type }),
      el("td", { class: "st-" + c.status, textContent: (STATUS_TH[c.status] || c.status) + err }), el("td", { textContent: fmtTime(c.finished_at) })));
  }
  if (!data.length) body.append(el("tr", {}, el("td", { colSpan: 4, textContent: "ยังไม่มีงานที่สั่งจากเว็บ" })));
  t.append(body);
  show("histCard", true);
  $("histCard").scrollIntoView({ behavior: "smooth" });
}
$("histClose").addEventListener("click", () => show("histCard", false));

function renderJobs() {
  const names = new Map(S.pcs.map((p) => [p.id, p.name]));
  const t = $("jobTable");
  t.replaceChildren(el("thead", {}, el("tr", {}, ...["เวลา", "เครื่อง", "งาน", "สถานะ", ""].map((h) => el("th", { textContent: h })))));
  const body = el("tbody");
  for (const c of S.commands) {
    if (c.type === "cancel") continue;
    const status = STATUS_TH[c.status] || c.status;
    const pct = c.status === "running" && c.progress != null ? " " + c.progress + "%" : "";
    const err = c.result && c.result.error ? " — " + c.result.error : "";
    const act = el("td", {});
    if (c.type === "backup" && ["queued", "claimed", "running"].includes(c.status))
      act.append(el("button", { class: "btn small", textContent: "ยกเลิก", onclick: () => cancelCmd(c.id) }));
    if (c.batch_id && ["failed", "partial", "expired"].includes(c.status))
      act.append(el("button", { class: "btn small", textContent: "ลองใหม่เฉพาะที่ล้มเหลว", onclick: () => retryBatch(c.batch_id) }));
    body.append(el("tr", {}, el("td", { textContent: fmtTime(c.created_at) }), el("td", { textContent: names.get(c.pc_id) || "?" }),
      el("td", { textContent: TYPE_TH[c.type] || c.type }), el("td", { class: "st-" + c.status, textContent: status + pct + err }), act));
  }
  if (!body.children.length) body.append(el("tr", {}, el("td", { colSpan: 5, textContent: "ยังไม่มีงาน" })));
  t.append(body);
}

async function loadAudit() {
  const names = new Map(S.pcs.map((p) => [p.id, p.name]));
  const pcId = $("auditPcFilter").value;
  let q = client.from("audit_log").select("id,at,actor,actor_pc,action,pc_id,detail").order("at", { ascending: false }).limit(100);
  if (pcId) q = q.eq("pc_id", pcId);
  const { data, error } = await q;
  if (error) { banner("โหลดบันทึกกิจกรรมไม่สำเร็จ: " + error.message, "bad"); return; }
  const t = $("auditTable");
  t.replaceChildren(el("thead", {}, el("tr", {}, ...["เวลา", "การกระทำ", "โดย", "เครื่อง", "รายละเอียด"].map((h) => el("th", { textContent: h })))));
  const body = el("tbody");
  for (const a of data) {
    const by = a.actor ? "ผู้ดูแลระบบ" : a.actor_pc ? "เครื่อง (รายงานจากตัวเอง)" : "ระบบ";
    body.append(el("tr", {},
      el("td", { textContent: fmtTime(a.at) }),
      el("td", { textContent: ACTION_TH[a.action] || a.action }),
      el("td", { textContent: by }),
      el("td", { textContent: names.get(a.pc_id) || names.get(a.actor_pc) || "—" }),
      el("td", { textContent: a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail) : "—" })));
  }
  if (!data.length) body.append(el("tr", {}, el("td", { colSpan: 5, textContent: "ไม่มีบันทึก" })));
  t.append(body);
}
$("auditRefresh").addEventListener("click", loadAudit);
$("auditPcFilter").addEventListener("change", loadAudit);

// ------------------------------------------------------------ actions

function selectedIds() {
  const ids = S.pcs.filter((p) => !p.revoked_at && S.selected.has(p.id)).map((p) => p.id);
  if (!ids.length) banner("เลือกเครื่องก่อน (ติ๊กช่องหน้าชื่อเครื่อง)");
  return ids;
}
async function guarded(fn, btn) {
  banner("");
  const label = btn ? btn.textContent : null;
  if (btn) { btn.disabled = true; btn.textContent = "กำลังดำเนินการ..."; }
  try { await fn(); } catch (e) { banner("ไม่สำเร็จ: " + e.message, "bad"); }
  finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}
async function createBatch(type, payload, ids, ttl) {
  return rpc("admin_create_batch", { p_type: type, p_payload: payload, p_pc_ids: ids, p_ttl_minutes: ttl, p_idempotency_key: crypto.randomUUID(), p_note: null });
}
function reportBatch(r, what) {
  const skipped = (r.skipped || []).length;
  banner(what + ": ส่งให้ " + r.created + " เครื่อง" + (skipped ? " ข้าม " + skipped + " เครื่อง (มีงานค้างอยู่หรือถูกถอนสิทธิ์)" : ""), r.created ? "ok" : "");
}

$("btnBackup").addEventListener("click", () => guarded(async () => {
  const ids = selectedIds(); if (!ids.length) return;
  if (!(await confirmDialog("สำรองข้อมูล " + ids.length + " เครื่อง?", "สำรองข้อมูล"))) return;
  reportBatch(await createBatch("backup", {}, ids, 24 * 60), "สำรองข้อมูล"); refresh();
}, $("btnBackup")));
async function cancelCmd(id) { guarded(async () => { await rpc("admin_cancel_command", { p_command_id: id }); banner("ส่งคำสั่งยกเลิกแล้ว", "ok"); refresh(); }); }
async function retryBatch(id) { guarded(async () => { const r = await rpc("admin_retry_failed", { p_batch_id: id, p_idempotency_key: crypto.randomUUID() }); reportBatch(r, "ลองใหม่"); refresh(); }); }
async function revokePc(pc) {
  if (!(await confirmDialog("ถอนสิทธิ์เครื่อง " + pc.name + " ? เครื่องจะควบคุมจากเว็บไม่ได้อีกจนกว่าจะลงทะเบียนใหม่", "ถอนสิทธิ์"))) return;
  guarded(async () => { await rpc("admin_revoke_pc", { p_pc_id: pc.id }); S.selected.delete(pc.id); refresh(); });
}
$("btnRefresh").addEventListener("click", () => guarded(refresh, $("btnRefresh")));
$("grpFilter").addEventListener("change", renderPcs);
$("grpMoveBtn").addEventListener("click", () => guarded(async () => {
  const ids = selectedIds(); if (!ids.length) return;
  const name = $("grpMoveName").value;
  await rpc("admin_set_pc_group", { p_pc_ids: ids, p_group_name: name });
  $("grpMoveName").value = "";
  banner(name.trim() ? "ย้ายเข้ากลุ่ม \"" + name.trim() + "\" แล้ว" : "เอาออกจากกลุ่มแล้ว", "ok");
  refresh();
}, $("grpMoveBtn")));

// update dialog. Agents verify everything themselves; the signature check here only stops an admin from publishing a
// wrong file, because a published version can never be changed or deleted.
const RELEASE_PUBLIC_KEY = "RUNTMSAAAAAU8+jBBEnOLXyeXPXU/mHaQ56W8Sbn/nDcmKALfumDkDonZQpZng4MFRkOEVL/DDr8cb0vFa+93SpeB3oloes2"; // = ReleaseKey.cs
const VERSION_RE = /^[0-9]{1,4}(\.[0-9]{1,4}){2,3}$/;
const RELEASE_REPO = "golfgoddev1-Dev/companybackup-releases"; // = GitHubReleaseDownloader.Repository in the agent; public, binaries only
const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function releaseSignatureOk(bytes, version, sigB64) {
  const blob = b64bytes(RELEASE_PUBLIC_KEY); // Windows CNG "ECS1" blob: 8-byte header, then X and Y
  const raw = new Uint8Array(65); raw[0] = 4; raw.set(blob.subarray(8), 1);
  const key = await crypto.subtle.importKey("raw", raw, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const head = new TextEncoder().encode("CompanyBackup-release-v1\n" + version + "\n");
  const msg = new Uint8Array(head.length + bytes.length); msg.set(head); msg.set(bytes, head.length);
  let sig; try { sig = b64bytes(sigB64); } catch { return false; }
  return sig.length === 64 && crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, msg);
}
async function loadReleases() {
  const { data, error } = await client.from("releases").select("version,note,published_at").order("published_at", { ascending: false });
  if (error) throw new Error(error.message);
  $("upVersion").replaceChildren(...data.map((r) => el("option", { value: r.version, textContent: r.version + " (" + fmtTime(r.published_at) + ")" + (r.note ? " — " + r.note : "") })));
  if (!data.length) $("upVersion").append(el("option", { value: "", textContent: "— ยังไม่มีเวอร์ชันที่เผยแพร่ —" }));
}
$("btnUpdate").addEventListener("click", () => guarded(async () => {
  $("upCount").textContent = "(" + S.pcs.filter((p) => !p.revoked_at && S.selected.has(p.id)).length + " เครื่อง)";
  show("updateDlg", true);
  await loadReleases();
}));
$("upClose").addEventListener("click", () => show("updateDlg", false));
// null if either side doesn't parse; otherwise -1/0/1, treating "1.1" and "1.1.0.0" alike (same normalization as the agent).
function cmpVersion(a, b) {
  if (!VERSION_RE.test(a || "") || !VERSION_RE.test(b || "")) return null;
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
$("upSend").addEventListener("click", () => guarded(async () => {
  const version = $("upVersion").value; if (!version) { banner("ยังไม่มีเวอร์ชันให้เลือก เผยแพร่เวอร์ชันใหม่ก่อน"); return; }
  const ids = selectedIds(); if (!ids.length) return;
  const byId = new Map(S.pcs.map((p) => [p.id, p]));
  const notOlder = ids.filter((id) => cmpVersion(byId.get(id).agent_version, version) !== -1);
  if (notOlder.length) {
    banner("ข้าม " + notOlder.length + " เครื่องที่เป็นเวอร์ชัน " + version + " อยู่แล้วหรือใหม่กว่า (เครื่องจะปฏิเสธการถอยเวอร์ชันเองด้วย): "
      + notOlder.map((id) => byId.get(id).name).join(", "));
  }
  const toUpdate = ids.filter((id) => !notOlder.includes(id));
  if (!toUpdate.length) return;
  if (!(await confirmDialog("อัปเดต " + toUpdate.length + " เครื่องเป็นเวอร์ชัน " + version + "? บริการจะหยุดชั่วคราวประมาณ 1 นาทีต่อเครื่อง", "อัปเดต"))) return;
  reportBatch(await createBatch("update", { version }, toUpdate, 24 * 60), "อัปเดตโปรแกรม"); show("updateDlg", false); refresh();
}, $("upSend")));
$("upPublish").addEventListener("click", () => guarded(async () => {
  const picked = [...$("upFiles").files], file = picked.find((f) => /\.exe$/i.test(f.name)), sigFile = picked.find((f) => /\.sig$/i.test(f.name));
  if (!file || !sigFile) { banner("เลือกไฟล์ .exe และ .sig พร้อมกัน (ได้จาก release.ps1)", "bad"); return; }
  const [version, sig] = (await sigFile.text()).trim().split(/\s+/);
  if (!VERSION_RE.test(version || "") || !sig) { banner("ไฟล์ .sig ไม่ใช่รูปแบบใหม่ ให้รัน release.ps1 ใหม่", "bad"); return; }
  if (file.size > 100 * 1024 * 1024) { banner("ไฟล์ใหญ่เกิน 100 MB", "bad"); return; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(await releaseSignatureOk(bytes, version, sig))) { banner("ลายเซ็นไม่ตรงกับไฟล์หรือเวอร์ชันนี้ (เซ็นด้วยเวอร์ชันเดียวกับที่กรอกหรือไม่?) — ไม่ได้เผยแพร่", "bad"); return; }
  const name = "CompanyBackup-Setup-" + version + ".exe";
  if (file.name !== name) { banner("ชื่อไฟล์ต้องเป็น " + name + " (ตามที่ release.ps1 สร้าง และตรงกับไฟล์ใน GitHub Release)", "bad"); return; }
  if (RELEASE_REPO.startsWith("OWNER/")) { banner("ยังไม่ได้ตั้งค่า RELEASE_REPO (repo GitHub สำหรับไฟล์ติดตั้ง)", "bad"); return; }
  const sha = hex(await crypto.subtle.digest("SHA-256", bytes));
  // The file itself is on GitHub Releases (uploaded with `gh release create`); only version, URL, hash and signature go to Supabase.
  // Agents download that URL and refuse it unless its SHA-256 equals this one and the signature verifies.
  const url = "https://github.com/" + RELEASE_REPO + "/releases/download/v" + version + "/" + name;
  if (!(await confirmDialog("เผยแพร่เวอร์ชัน " + version + " (" + fmtBytes(file.size) + ") จาก " + url + " ? ต้องสร้าง GitHub Release ด้วยไฟล์เดียวกันนี้แล้ว เผยแพร่แล้วแก้หรือลบไม่ได้", "เผยแพร่"))) return;
  const r = await rpc("admin_publish_release", { p_version: version, p_sha256: sha, p_signature: sig, p_url: url, p_size: file.size, p_note: $("upNote").value.trim() || null });
  if (!r.ok) { banner(r.error === "exists" ? "เวอร์ชันนี้เผยแพร่ไปแล้ว" : "ข้อมูลไม่ถูกต้อง: " + r.error, "bad"); return; }
  for (const id of ["upFiles", "upNote"]) $(id).value = "";
  banner("เผยแพร่เวอร์ชัน " + version + " แล้ว", "ok");
  await loadReleases(); $("upVersion").value = version;
}, $("upPublish")));

// schedule dialog
const DAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
DAYS.forEach((d, i) => $("schDays").append(el("label", { class: "inline" }, el("input", { type: "checkbox", value: String(i) }), d)));
MONTHS.forEach((m, i) => $("schMonth").append(el("option", { value: String(i + 1), textContent: m })));
function readSchedulePayload() {
  const [h, m] = $("schTime").value.split(":").map(Number);
  return {
    enabled: $("schEnabled").checked, frequency: $("schFreq").value, time_of_day_minutes: h * 60 + m,
    day_of_month: Number($("schDom").value), month: Number($("schMonth").value),
    history_retention_days: Number($("schRet").value), vss_enabled: $("schVss").checked,
    days_of_week: [...$("schDays").querySelectorAll("input:checked")].map((c) => Number(c.value)),
  };
}
function applySchedulePayload(p) {
  $("schEnabled").checked = !!p.enabled;
  $("schFreq").value = p.frequency;
  const mins = Number(p.time_of_day_minutes) || 0;
  $("schTime").value = String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
  $("schDom").value = p.day_of_month ?? 1;
  $("schMonth").value = String(p.month ?? 1);
  $("schRet").value = p.history_retention_days ?? 90;
  $("schVss").checked = !!p.vss_enabled;
  const days = new Set(p.days_of_week || []);
  $("schDays").querySelectorAll("input").forEach((c) => { c.checked = days.has(Number(c.value)); });
  updateScheduleFields();
}
function updateScheduleFields() {
  const f = $("schFreq").value;
  $("schDaysWrap").classList.toggle("hidden", f !== "weekly");
  $("schDomWrap").classList.toggle("hidden", f !== "monthly" && f !== "yearly");
  $("schMonthWrap").classList.toggle("hidden", f !== "yearly");
}
async function loadPresets() {
  const { data, error } = await client.from("schedule_presets").select("id,name,payload").order("name");
  if (error) { banner("โหลด preset ไม่สำเร็จ: " + error.message, "bad"); return; }
  S.presets = data || [];
  $("schPreset").replaceChildren(el("option", { value: "" }, "— ไม่ใช้ preset —"), ...S.presets.map((p) => el("option", { value: p.id }, p.name)));
}
$("schFreq").addEventListener("change", updateScheduleFields);
$("btnSchedule").addEventListener("click", () => { const ids = selectedIds(); if (!ids.length) return; $("schCount").textContent = "(" + ids.length + " เครื่อง)"; show("scheduleDlg", true); updateScheduleFields(); loadPresets(); });
$("schCancel").addEventListener("click", () => show("scheduleDlg", false));
$("schSave").addEventListener("click", () => guarded(async () => {
  const ids = selectedIds(); if (!ids.length) return;
  const payload = readSchedulePayload();
  if (payload.enabled && payload.frequency === "weekly" && !payload.days_of_week.length) { banner("เลือกวันอย่างน้อย 1 วัน"); return; }
  reportBatch(await createBatch("set_schedule", payload, ids, 24 * 60), "ตั้งตารางเวลา");
  show("scheduleDlg", false); refresh();
}, $("schSave")));
$("schPresetApply").addEventListener("click", () => {
  const p = S.presets.find((p) => p.id === $("schPreset").value);
  if (!p) { banner("เลือก preset ก่อน"); return; }
  applySchedulePayload(p.payload);
});
$("schPresetSave").addEventListener("click", () => guarded(async () => {
  const name = await promptDialog("ชื่อ preset:");
  if (!name) return;
  await rpc("admin_save_preset", { p_name: name, p_payload: readSchedulePayload() });
  await loadPresets();
  banner("บันทึก preset แล้ว", "ok");
}, $("schPresetSave")));
$("schPresetDelete").addEventListener("click", () => guarded(async () => {
  const p = S.presets.find((p) => p.id === $("schPreset").value);
  if (!p) { banner("เลือก preset ก่อน"); return; }
  if (!(await confirmDialog("ลบ preset \"" + p.name + "\"?", "ลบ"))) return;
  await rpc("admin_delete_preset", { p_id: p.id });
  await loadPresets();
  banner("ลบ preset แล้ว", "ok");
}, $("schPresetDelete")));

// enroll dialog
// Machines already known to the USB Guard / IT Asset systems (read-only; those tables are
// owned by that project). The admin picks one instead of typing a name, so the CompanyBackup
// PC ends up named after its owner, not a hostname nobody will remember at install time.
async function loadMachines() {
  // Named pcRes, not pc: `pc` is reserved for a pc_status row everywhere else in this file, and
  // test-pc-columns.mjs scans `pc.<field>` reads to keep PC_COLUMNS complete.
  const [usb, pcRes, info] = await Promise.all([
    client.from("usbguard_machines").select("machine_id,hostname"),
    client.from("computers").select("machine_id,hostname"),
    client.from("machine_info").select("machine_id,owner_name"),
  ]);
  const ownerOf = new Map((info.data || []).map((r) => [r.machine_id, (r.owner_name || "").trim()]));
  const byId = new Map();
  for (const r of [...(usb.data || []), ...(pcRes.data || [])]) {
    if (!byId.has(r.machine_id)) byId.set(r.machine_id, r.hostname);
  }
  S.machines = [...byId.entries()].map(([machine_id, hostname]) => {
    const owner = ownerOf.get(machine_id) || "";
    return { machine_id, hostname, owner, display: owner || hostname, optionText: owner ? `${owner} (${hostname})` : hostname };
  }).sort((a, b) => a.optionText.localeCompare(b.optionText, "th"));
}

function renderMachinePicker(filterText) {
  const q = (filterText || "").trim().toLowerCase();
  const list = !q ? S.machines : S.machines.filter((m) => m.optionText.toLowerCase().includes(q));
  const sel = $("enPick");
  sel.replaceChildren();
  for (const m of list) sel.append(el("option", { value: m.machine_id }, m.optionText));
  if (!list.length) sel.append(el("option", { value: "", disabled: true }, "— ไม่พบเครื่อง —"));
  else if (!sel.value) sel.selectedIndex = 0; // a list taller than one row starts with nothing picked
}

function setEnrollManualMode(manual) {
  show("enPickWrap", !manual);
  show("enManualWrap", manual);
}

$("btnEnroll").addEventListener("click", () => guarded(async () => {
  show("enOut", false);
  $("enLabel").value = "";
  $("enSearch").value = "";
  $("enManualToggle").checked = false;
  setEnrollManualMode(false);
  show("enrollDlg", true);
  await loadMachines();
  renderMachinePicker("");
}, $("btnEnroll")));
$("enSearch").addEventListener("input", () => renderMachinePicker($("enSearch").value));
$("enManualToggle").addEventListener("change", () => setEnrollManualMode($("enManualToggle").checked));
$("enClose").addEventListener("click", () => { $("enCode").textContent = ""; $("enCmd").textContent = ""; show("enrollDlg", false); });
$("enMake").addEventListener("click", () => guarded(async () => {
  let label;
  if ($("enManualToggle").checked) {
    label = $("enLabel").value.trim();
  } else {
    const picked = S.machines.find((m) => m.machine_id === $("enPick").value);
    label = picked ? picked.display : "";
  }
  if (!label) { banner("กรุณาเลือกเครื่อง หรือพิมพ์ชื่อเครื่อง", "bad"); return; }
  const r = await rpc("admin_create_enroll_code", { p_label: label, p_ttl_minutes: 60 });
  $("enCode").textContent = r.code;
  $("enCmd").textContent = 'CompanyBackupService.exe --enroll "' + SUPABASE_URL + '" "' + SUPABASE_ANON_KEY + '" "' + r.code + '"';
  show("enOut", true);
}, $("enMake")));

// file browser. Nothing about the PC's files is stored in Supabase: a `browse` command (empty payload) opens a short session
// on the PC; folder requests and listings then go through the private Realtime channel browse:<pc_id> and the browse-agent
// Edge Function, in memory only. The PC ends the session after 2 idle minutes.
const BR_ERR = { path_not_allowed: "ไม่อนุญาตให้ดูตำแหน่งนี้ (ดูได้เฉพาะไดรฟ์ในเครื่อง)", cannot_read: "อ่านโฟลเดอร์นี้ไม่ได้" };
const BR_SESSION_IDLE_MS = 100 * 1000; // a bit under the PC's 2-minute idle limit: older sessions are reopened
const BR_SESSION_MAX_MS = 240 * 1000;  // the PC ends every session after 270 s whatever happens

function closeBrowseSession() {
  const s = S.browse && S.browse.session;
  if (s && s.channel) client.removeChannel(s.channel);
  if (S.browse) S.browse.session = null;
}

async function openBrowseSession(pc) {
  const r = await createBatch("browse", {}, [pc.id], 5);
  if (!r.created) {
    // one session per PC: reuse the one that is still open (e.g. after a page reload); otherwise the PC is revoked
    const { data, error } = await client.from("commands").select("id").eq("pc_id", pc.id).eq("type", "browse")
      .in("status", ["queued", "claimed", "running"]).limit(1);
    if (error) throw new Error("ตรวจงานดูไฟล์ที่มีอยู่ไม่สำเร็จ: " + error.message);
    if (!data || !data.length) throw new Error("เปิดการดูไฟล์ไม่ได้ (เครื่องถูกถอนสิทธิ์?)");
  }
  await client.realtime.setAuth(); // private channel: Realtime checks this admin's JWT against the RLS policy
  const session = { pcId: pc.id, ready: false, pending: null, lastUsed: Date.now(), openedAt: Date.now() };
  session.channel = client.channel("browse:" + pc.id, { config: { private: true, broadcast: { self: false } } })
    .on("broadcast", { event: "ready" }, () => { session.ready = true; if (session.pending) session.pending.send(); })
    .on("broadcast", { event: "res" }, ({ payload }) => {
      if (session.pending && payload && payload.req_id === session.pending.id) session.pending.done(payload);
    });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error("เชื่อมต่อช่องสัญญาณไม่ได้")), 10000);
    session.channel.subscribe((status) => {
      if (status === "SUBSCRIBED") { clearTimeout(t); ok(); }
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { clearTimeout(t); fail(new Error("ไม่มีสิทธิ์เปิดช่องสัญญาณ (ต้องเป็น admin ที่ยืนยัน MFA แล้ว)")); }
    });
  }).catch((e) => { client.removeChannel(session.channel); throw e; }); // no leaked channel when joining fails
  return session;
}

// One request at a time; resent every 6 s (and whenever the PC says "ready") until answered or 75 s pass.
function browseRequest(session, path, page, showAll) {
  if (session.pending) session.pending.cancel(); // a newer click wins
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const msg = { req_id: id, path: path || "", page, show_all: showAll };
    const send = () => session.channel.send({ type: "broadcast", event: "req", payload: msg });
    const stop = () => { clearInterval(timer); clearTimeout(giveUp); session.pending = null; };
    const timer = setInterval(send, 6000);
    const giveUp = setTimeout(() => { stop(); reject(new Error("timeout")); }, 75000);
    session.pending = {
      id, send,
      done: (payload) => { stop(); session.lastUsed = Date.now(); resolve(payload); },
      cancel: () => { stop(); reject(new Error("superseded")); },
    };
    send();
  });
}

async function openBrowser(pc, path, page = 0) {
  if (S.browse && S.browse.pc.id !== pc.id) closeBrowseSession();
  const session = S.browse && S.browse.session;
  S.browse = { pc, path, page, session, token: (S.browse && S.browse.token || 0) + 1 };
  const token = S.browse.token;
  $("brName").textContent = pc.name; $("brPath").textContent = path || "(ไดรฟ์ทั้งหมด)";
  $("brTable").replaceChildren(); show("browser", true);
  try {
    const cur = S.browse.session;
    if (!cur || Date.now() - cur.lastUsed > BR_SESSION_IDLE_MS || Date.now() - cur.openedAt > BR_SESSION_MAX_MS) {
      closeBrowseSession();
      $("brStatus").textContent = "กำลังเปิดการเชื่อมต่อกับเครื่อง… (อาจนานถึง ~30 วินาที)";
      const fresh = await openBrowseSession(pc);
      if (!S.browse || S.browse.token !== token) { client.removeChannel(fresh.channel); return; } // a newer click took over
      S.browse.session = fresh;
    }
    if (S.browse.token !== token) return;
    $("brStatus").textContent = "รอเครื่องตอบ…";
    const l = await browseRequest(S.browse.session, path, page, $("brAll").checked);
    if (!S.browse || S.browse.token !== token) return;
    if (l.error) { $("brStatus").textContent = "ดูไม่ได้: " + (BR_ERR[l.error] || l.error); return; }
    renderListing(l);
  } catch (e) {
    if (!S.browse || S.browse.token !== token) return;
    closeBrowseSession(); // the next click opens a fresh session
    $("brStatus").textContent = e.message === "timeout" ? "เครื่องไม่ตอบ (ออฟไลน์?) ลองกดอีกครั้ง" : "ไม่สำเร็จ: " + e.message;
  }
}
function renderListing(l) {
  S.browse.path = l.path; S.browse.page = l.page; S.browse.hasMore = l.has_more;
  $("brPath").textContent = l.path || "(ไดรฟ์ทั้งหมด)"; $("brStatus").textContent = l.entries.length + " รายการ (หน้า " + (l.page + 1) + ")";
  const join = (n) => (l.path ? l.path.replace(/\\$/, "") + "\\" + n : n + "\\");
  const body = el("tbody");
  for (const e of l.entries) {
    const icon = e.d
      ? svgIcon("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z")
      : svgIcon("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5");
    const name = e.d
      ? el("button", { class: "link", onclick: () => openBrowser(S.browse.pc, join(e.n)) }, icon, e.n)
      : el("span", { class: "file-name" }, icon, e.n);
    body.append(el("tr", {}, el("td", {}, name), el("td", { textContent: e.d ? "" : fmtBytes(e.s) }), el("td", { textContent: fmtTime(e.t) })));
  }
  $("brTable").replaceChildren(el("thead", {}, el("tr", {}, ...["ชื่อ", "ขนาด", "แก้ไขล่าสุด"].map((h) => el("th", { textContent: h })))), body);
  $("brPrev").disabled = l.page === 0; $("brNext").disabled = !l.has_more;
}
$("brPrev").addEventListener("click", () => openBrowser(S.browse.pc, S.browse.path, Math.max(0, S.browse.page - 1)));
$("brNext").addEventListener("click", () => openBrowser(S.browse.pc, S.browse.path, S.browse.page + 1));
$("brAll").addEventListener("change", () => S.browse && openBrowser(S.browse.pc, S.browse.path, 0));
$("brUp").addEventListener("click", () => {
  const p = (S.browse.path || "").replace(/\\$/, "");
  const i = p.lastIndexOf("\\");
  openBrowser(S.browse.pc, i > 2 ? p.slice(0, i) : i === 2 || p.length === 2 ? p + "\\" : "", 0);
});
$("brClose").addEventListener("click", () => { closeBrowseSession(); S.browse = null; show("browser", false); });

route();
