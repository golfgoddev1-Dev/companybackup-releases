// Machine drawer: the 3D header, owner form, tabs and every inventory pane, plus the change history.
// Split out of app.js. It reads live state through deps and asks app.js to resync the 3D scenes.
export function createDrawer(deps) {
  const {
    $, AGENT_BADGE, CATEGORIES, OWNER_FIELDS, SCAN_BUTTON, SCAN_HINT, agentOf, badge, buildTimeline, client,
    copyText, createDeviceScene, decryptPayload, exportMachines, fmtDate, h, icon, label, liveTime, machines,
    openExport, ownerTimeline, refresh, requestScan, scanOf, securityChecklist, serialLine, state, syncScenes,
    thaiShortDate, thaiTime, toast, tone, unlock, usbStatus,
  } = deps;

// ---- drawer --------------------------------------------------------------------------------
let deviceScene = null;
let opener = null; // the card that opened the drawer, so Escape can hand the focus back
function openDrawer(id) {
  opener = document.activeElement;
  state.openId = id;
  state.tab = "overview";
  state.drawerVersion = null;
  buildDrawerShell();
  renderDrawer();
  syncScenes();
  $("#drawer").classList.add("open");
  $("#drawer").setAttribute("aria-hidden", "false");
  setTimeout(() => $("#drawerClose")?.focus(), 50);
}
function closeDrawer() {
  if (!state.openId) return;
  state.openId = null;
  syncScenes();
  $("#drawer").classList.remove("open");
  $("#drawer").setAttribute("aria-hidden", "true");
  const scene = deviceScene;
  deviceScene = null;
  const back = opener;
  opener = null;
  setTimeout(() => { if (back?.isConnected) back.focus(); }, 0);
  setTimeout(() => scene?.dispose(), 600);
}

function buildDrawerShell() {
  const panel = $("#drawerPanel");
  deviceScene?.dispose();
  const canvas = h("canvas", { class: "scene", "aria-hidden": "true" });
  panel.replaceChildren(
    h("div", { class: "drawer-head" },
      h("div", { class: "device-3d" }, canvas),
      h("div", { class: "drawer-title" },
        h("h2", null, h("span", { class: "dot", id: "dTitleDot" }), h("span", { id: "dTitle" })),
        h("div", { id: "dSerial" }),
        h("div", { class: "badges", id: "dBadges", style: { marginTop: "8px" } }),
        h("form", { class: "owner-edit", id: "ownerForm", on: { submit: e => { e.preventDefault(); saveOwner(); } } },
          ...OWNER_FIELDS.map(([key, label]) => h("label", { class: "owner-field" }, h("span", null, label),
            h("input", { class: "input", name: key, maxlength: "100", autocomplete: "off" }))),
          h("button", { class: "btn primary small", type: "submit", id: "ownerSave" }, "บันทึก")),
        h("div", { class: "owner-meta", id: "ownerMeta" })),
      h("div", { class: "head-actions" },
        h("button", { class: "btn small primary", id: "drawerScan", type: "button", title: SCAN_HINT, on: { click: requestScan } },
          icon("refresh", 15), h("span", { id: "drawerScanText" }, SCAN_BUTTON.idle[0])),
        h("button", { class: "btn small", id: "drawerExport", type: "button", title: "ส่งออกเครื่องนี้เป็น Excel (รูปแบบเดียวกับ ITAssetChecker)",
          on: { click: () => (state.key && current()?.inv?.data ? exportMachines([state.openId]) : openExport([state.openId])) } },
          icon("download", 15), "ส่งออก Excel"),
        h("button", { class: "close", id: "drawerClose", type: "button", "aria-label": "ปิด", on: { click: closeDrawer } }, icon("close", 18)))),
    h("nav", { class: "tabs", id: "dTabs", role: "tablist" }),
    h("div", { class: "drawer-body", id: "dBody" }));
  requestAnimationFrame(() => { deviceScene = createDeviceScene(canvas, { compact: true, interactive: true, camera: [0, 2.4, 6.6], fov: 34 }); renderDrawerHead(); });
}

function current() { return machines().find(m => m.id === state.openId); }

function renderDrawerHead(m = current()) {
  if (!m) return;
  const st = usbStatus(m);
  $("#dTitleDot").className = "dot " + st.dot;
  $("#dTitle").textContent = m.hostname;
  $("#dSerial").replaceChildren(serialLine(m.id));
  const [agentLabel, agentTone] = AGENT_BADGE[agentOf(m)];
  $("#dBadges").replaceChildren(...[badge(st.label, st.tone), m.usb?.blocked_count > 0 ? badge(`บล็อกอยู่ ${m.usb.blocked_count} อุปกรณ์`, "bad") : null, badge(agentLabel, agentTone)].filter(Boolean)); // replaceChildren(null) would print "null"
  const form = $("#ownerForm");
  // Rows saved before the split have only owner_name: show it under ชื่อ so saving doesn't drop it.
  const legacy = m.info && !OWNER_FIELDS.some(([k]) => m.info[k]) ? { first_name: m.info.owner_name } : {};
  for (const [key] of OWNER_FIELDS) {
    const input = form.elements[key];
    if (!form.contains(document.activeElement)) input.value = m.info?.[key] ?? legacy[key] ?? "";
    input.disabled = !state.infoReady;
  }
  $("#ownerSave").disabled = !state.infoReady;
  $("#ownerMeta").textContent = !state.infoReady ? "ยังไม่ได้สร้างตาราง machine_info"
    : m.info ? `แก้ไขล่าสุดโดย ${m.info.updated_by || "—"} · ${fmtDate(m.info.updated_at)}` : "ยังไม่เคยบันทึกเจ้าของเครื่องนี้";
  const [scanText, scanBusy] = SCAN_BUTTON[scanOf(m)];
  $("#drawerScanText").textContent = state.scansReady ? scanText : "สแกนจากเว็บ (ยังไม่ได้ตั้งค่า)";
  $("#drawerScan").disabled = scanBusy || !state.scansReady;
  $("#drawerScan").title = state.scansReady ? SCAN_HINT : "ยังไม่ได้สร้างตาราง scan_requests (รัน supabase/schema.sql ใหม่)";
  deviceScene?.setScreen({ mode: "device", title: m.hostname.length > 18 ? m.hostname.slice(0, 17) + "…" : m.hostname,
    sub: m.info?.owner_name || st.short, color: st.color, locked: st.key === "locked" || st.key === "offline" });
}

async function saveOwner() {
  const m = current();
  if (!m) return;
  const form = $("#ownerForm");
  // owner_name null: the server trigger rebuilds it from the fields (all empty -> cleared).
  const row = { machine_id: m.id, owner_name: null };
  for (const [key] of OWNER_FIELDS) row[key] = form.elements[key].value.trim() || null;
  $("#ownerSave").disabled = true;
  const { error } = await client.from("machine_info").upsert(row, { onConflict: "machine_id" });
  $("#ownerSave").disabled = false;
  if (error) { toast("บันทึกไม่สำเร็จ: " + error.message, "bad"); return; }
  document.activeElement?.blur();
  const typed = OWNER_FIELDS.map(([k]) => row[k]).filter(Boolean).join(" · ");
  toast(typed ? `บันทึกเจ้าของเครื่อง: ${typed}` : "ล้างข้อมูลเจ้าของเครื่องแล้ว", "ok");
  await refresh();
}

// ---- change history (ประวัติการเปลี่ยนแปลง): fetched + decrypted on demand, cached per machine ----
const histCache = new Map(); // machine_id -> { timeline: [...], owners: [...] } | "loading" | "error"
async function loadHistory(machineId) {
  if (histCache.has(machineId) || !state.key) return;
  histCache.set(machineId, "loading");
  try {
    const key = state.key;
    const [{ data: snaps, error: e1 }, { data: owners, error: e2 }] = await Promise.all([
      client.from("computers_history").select("payload_enc,payload_iv,captured_at").eq("machine_id", machineId).order("captured_at"),
      client.from("machine_info_history").select("owner_name,department,changed_at,changed_by").eq("machine_id", machineId).order("changed_at"),
    ]);
    if (e1 || e2) throw e1 || e2;
    const inv = state.inv.get(machineId);
    const snapshots = [];
    for (const row of snaps) {
      let data = null;
      try { data = JSON.parse(await decryptPayload(key, row.payload_enc, row.payload_iv)); } catch { /* skip undecryptable snapshot */ }
      snapshots.push({ at: row.captured_at, data });
    }
    if (inv?.data) snapshots.push({ at: inv.version, data: inv.data });
    const ownerRows = owners.map(r => ({ owner_name: r.owner_name, department: r.department, updated_at: r.changed_at, updated_by: r.changed_by }));
    histCache.set(machineId, { timeline: buildTimeline(snapshots), owners: ownerTimeline(ownerRows, state.info.find(i => i.machine_id === machineId)) });
  } catch (e) { histCache.set(machineId, "error:" + e.message); }
  if (state.openId === machineId && state.tab === "history") { state.drawerVersion = null; renderDrawer(); }
}
const when = at => thaiShortDate(new Date(at)) + " " + thaiTime(new Date(at));
function historyPane(m) {
  const cached = histCache.get(m.id);
  if (!state.key) return h("p", { class: "empty" }, "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นประวัติ");
  if (cached === undefined || cached === "loading") { loadHistory(m.id); return h("p", { class: "empty" }, "กำลังโหลดประวัติ…"); }
  if (typeof cached === "string") return h("p", { class: "empty" }, "โหลดประวัติไม่สำเร็จ: " + cached.replace(/^error:/, ""));
  const { timeline, owners } = cached;
  if (!timeline.length && !owners.length) return h("p", { class: "empty" }, "ยังไม่พบการเปลี่ยนแปลงที่บันทึกไว้ (เริ่มเก็บประวัติตั้งแต่เปิดใช้ฟีเจอร์นี้)");
  const row = (k, v) => [h("div", { class: "k" }, k), h("div", null, v)];
  const ownerRow = o => row(when(o.at),
    `${o.from.owner || "ไม่มี"} (${o.from.department || "-"}) → ${o.to.owner || "ไม่มี"} (${o.to.department || "-"})` + (o.by ? ` · โดย ${o.by}` : ""));
  const changeRow = t => row(when(t.to), h("div", null, t.changes.map(c => h("div", null, c.text))));
  return h("div", { class: "section" },
    owners.length ? h("div", null, h("h3", null, icon("users", 16), "ประวัติเจ้าของเครื่อง"),
      h("div", { class: "kv", style: { marginBottom: "16px" } }, owners.slice().reverse().flatMap(ownerRow))) : null,
    timeline.length ? h("div", null, h("h3", null, icon("list", 16), "ประวัติเครื่อง (RAM / ดิสก์ / โปรแกรม)"),
      h("div", { class: "kv" }, timeline.slice().reverse().filter(t => t.changes.length).flatMap(changeRow))) : null);
}

// ---- AdminFix runs (แก้สิทธิ์ admin): fetched once per machine when the tab opens, no polling ----
const fixCache = new Map(); // machine_id -> rows | "loading" | "error:..."
const FIX_KIND = { CreateAdmin: "สร้างบัญชี admin", SetPassword: "ตั้งรหัส admin ใหม่", Demote: "เอาออกจาก Administrators",
  DisableBuiltin: "ปิด built-in Administrator", FixUac: "ตั้งค่า UAC" };
async function loadFixRuns(machineId) {
  fixCache.set(machineId, "loading");
  const { data, error } = await client.from("admin_fix_runs")
    .select("run_at,run_by,findings_before,findings_after,actions").eq("machine_id", machineId)
    .order("run_at", { ascending: false }).limit(20);
  fixCache.set(machineId, error ? "error:" + error.message : data);
  if (state.openId === machineId && state.tab === "adminfix") { state.drawerVersion = null; renderDrawer(); }
}
function adminFixPane(m) {
  const cached = fixCache.get(m.id);
  if (cached === undefined || cached === "loading") { if (cached === undefined) loadFixRuns(m.id); return h("p", { class: "empty" }, "กำลังโหลด…"); }
  if (typeof cached === "string") return h("p", { class: "empty" }, "โหลดไม่สำเร็จ: " + cached.replace(/^error:/, ""));
  if (!cached.length) return h("p", { class: "empty" }, "ยังไม่เคยรัน AdminFix บนเครื่องนี้");
  const actionLine = a => h("div", null, a.ok ? "✓ " : "✗ ", FIX_KIND[a.kind] || String(a.kind), a.target ? ` (${a.target})` : "", a.ok ? "" : " — ไม่สำเร็จ");
  const findingsBadge = r => {
    const before = r.findings_before ?? null, after = r.findings_after ?? null;
    if (before === null && after === null) return null;
    return badge(`ปัญหา ${before ?? "?"} → ${after ?? "?"}`, after !== null && Number(after) === 0 ? "ok" : "warn");
  };
  return h("div", { class: "section" }, h("h3", null, icon("shield", 16), "ประวัติการแก้สิทธิ์ admin (AdminFix)"),
    h("div", { class: "kv" }, cached.flatMap(r => [
      h("div", { class: "k" }, when(r.run_at)),
      h("div", null,
        h("div", null, findingsBadge(r), r.run_by ? ` โดย ${r.run_by}` : ""),
        ...(Array.isArray(r.actions) && r.actions.length ? r.actions.map(actionLine) : [h("div", { class: "muted" }, "ไม่ได้แก้รายการใด")])),
    ])));
}

function tabsFor(m) {
  const tabs = [{ key: "overview", label: "ภาพรวม", icon: "eye" }, { key: "adminfix", label: "แก้สิทธิ์ admin", icon: "shield" }];
  if (!m.pc) return tabs;
  tabs.push({ key: "history", label: "ประวัติ", icon: "list" });
  const d = m.inv?.data;
  if (!d) return [...tabs, ...CATEGORIES.map(c => ({ ...c }))];
  const known = new Set(CATEGORIES.map(c => c.key));
  const extra = Object.keys(d).filter(k => !known.has(k)).map(k => ({ key: k, label: label(k), icon: "list" }));
  return [...tabs, ...CATEGORIES.filter(c => c.key in d), ...extra, { key: "raw", label: "ข้อมูลดิบ (JSON)", icon: "code" }]
    .map(t => ({ ...t, count: Array.isArray(d[t.key]) ? d[t.key].length : null }));
}

function renderDrawer() {
  const m = current();
  if (!m) { closeDrawer(); return; }
  renderDrawerHead(m);
  const version = JSON.stringify([m.pc?.updated_at, !!m.inv?.data, m.usb?.enabled, m.usb?.blocked_count, m.usb?.last_reason, usbStatus(m).key, m.info?.owner_name, m.info?.updated_at]);
  if (version === state.drawerVersion) return; // keep table search/sort while nothing changed
  state.drawerVersion = version;

  const tabs = tabsFor(m);
  if (!tabs.some(t => t.key === state.tab)) state.tab = "overview";
  const nav = $("#dTabs");
  nav.replaceChildren(...tabs.map(t => h("button", {
    class: "tab" + (t.key === state.tab ? " active" : ""), type: "button", role: "tab", "aria-selected": String(t.key === state.tab),
    dataset: { key: t.key }, on: { click: () => { state.tab = t.key; state.drawerVersion = null; renderDrawer(); } },
  }, icon(t.icon, 15), t.label, t.count != null ? h("span", { class: "count" + (t.alert && t.count ? " alert" : "") }, t.count) : null)),
  h("span", { class: "tab-ink" }));
  requestAnimationFrame(() => {
    const active = nav.querySelector(".tab.active"), ink = nav.querySelector(".tab-ink");
    if (active && ink) { ink.style.left = active.offsetLeft + "px"; ink.style.width = active.offsetWidth + "px"; active.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  });

  $("#dBody").replaceChildren(h("div", { class: "pane", role: "tabpanel" }, renderPane(m, state.tab)));
}

function renderPane(m, tab) {
  if (tab === "overview") return overviewPane(m);
  if (tab === "history") return historyPane(m);
  if (tab === "adminfix") return adminFixPane(m);
  const d = m.inv?.data;
  if (!d) return lockedPane(m);
  if (tab === "raw") {
    const json = JSON.stringify(d, null, 2);
    return [h("div", { class: "table-tools" }, h("span", { class: "muted" }, "ข้อมูลทั้งหมดที่ ITAssetChecker ส่งมา ไม่มีการตัดหรือแปลง"),
      h("button", { class: "btn small", type: "button", style: { marginLeft: "auto" }, on: { click: () => copyText(json) } }, icon("copy", 14), "คัดลอก")),
      h("pre", { class: "log" }, json)];
  }
  const cat = CATEGORIES.find(c => c.key === tab);
  const value = d[tab];
  if (tab === "log") return h("pre", { class: "log" }, (value || []).join("\n") || "—");
  return h("div", { class: "section" }, h("h3", null, icon(cat?.icon || "list", 16), cat?.label || label(tab)), renderValue(value, tab, true));
}

function lockedPane(m) {
  if (m.inv?.error) return h("div", { class: "locked-pane" }, h("div", { class: "lock-icon" }, icon("alert", 30)),
    h("h3", null, "ถอดรหัสข้อมูลเครื่องนี้ไม่ได้"), h("p", { class: "muted" }, "ข้อมูลเครื่องนี้ถูกส่งมาด้วยรหัสถอดข้อมูลคนละตัวกับที่ใช้ปลดล็อคอยู่ ให้สแกนและส่งจากเครื่องนี้ใหม่ด้วยรหัสเดียวกับเครื่องอื่น"));
  const input = h("input", { class: "input", type: "password", placeholder: "รหัสถอดข้อมูลเครื่อง", autocomplete: "off" });
  return h("div", { class: "locked-pane" }, h("div", { class: "lock-icon" }, icon("lock", 30)),
    h("h3", null, "ข้อมูลเครื่องถูกเข้ารหัสไว้"),
    h("p", { class: "muted" }, "ใส่รหัสถอดข้อมูลเครื่อง (ตัวเดียวกับใน config.json ของ ITAssetChecker) เพื่อดูข้อมูลทุกหมวด รหัสนี้ไม่ถูกส่งออกไปไหน"),
    h("form", { on: { submit: async e => { e.preventDefault(); const p = input.value; input.value = ""; if (p) await unlock(p); } } },
      input, h("button", { class: "btn primary", type: "submit" }, icon("unlock", 16), "ปลดล็อค")));
}

const tile = (k, v, opts = {}) => h("div", { class: "tile" + (opts.onClick ? " link" : ""), style: { animationDelay: (opts.i || 0) * 40 + "ms" },
  on: opts.onClick ? { click: opts.onClick } : null }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));

const CHECK_ICON = { pass: "✓", warn: "!", fail: "✕", unknown: "?" };
const CHECK_BADGE = { pass: ["ผ่าน", "ok"], warn: ["ควรตรวจ", "warn"], fail: ["ไม่ผ่าน", "bad"], unknown: ["ไม่มีข้อมูล", ""] };
function healthSection(d) {
  const r = securityChecklist(d);
  const color = { ok: "var(--neon-emerald)", warn: "var(--neon-amber)", bad: "var(--neon-rose)" }[r.grade.tone] || "var(--faint)";
  const ring = h("div", { class: "score-ring", style: { "--p": r.score ?? 0, "--c": color } },
    h("div", { class: "num" }, h("b", null, r.score ?? "—"), h("span", null, r.grade.label)));
  const row = i => h("div", { class: "check-row" },
    h("span", { class: "check-ico " + i.state, "aria-hidden": "true" }, CHECK_ICON[i.state]),
    h("div", null, h("div", { class: "check-title" }, i.label), i.detail ? h("div", { class: "check-detail" }, i.detail) : null),
    badge(...CHECK_BADGE[i.state]));
  return h("div", { class: "section" }, h("h3", null, icon("shield", 16), "สุขภาพระบบและการป้องกัน"),
    h("div", { class: "health-card" },
      h("div", { class: "score-box" }, ring, h("div", { class: "score-sub" }, `ผ่าน ${r.passed} จาก ${r.known} มาตรการ`)),
      h("div", { class: "check-list" }, r.items.map(row))));
}

function overviewPane(m) {
  const st = usbStatus(m);
  const out = [];
  out.push(h("div", { class: "section" }, h("h3", null, icon("usb", 16), "การล็อค USB (UsbGuard)"),
    m.usb ? h("div", { class: "tiles" },
      tile("สถานะ", badge(st.label, st.tone)),
      tile("อุปกรณ์ที่ถูกบล็อกตอนนี้", String(m.usb.blocked_count), { i: 1 }),
      tile("เหตุผลที่บล็อกล่าสุด", m.usb.last_reason || "—", { i: 2 }),
      tile("ส่งสัญญาณล่าสุด", h("span", null, liveTime(m.id, "usb"), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, fmtDate(m.usb.last_seen))), { i: 3 }))
      : h("p", { class: "muted" }, "เครื่องนี้ยังไม่ได้ติดตั้ง UsbGuard หรือยังไม่เคยส่งสถานะเข้ามา")));

  if (!m.pc) {
    out.push(h("div", { class: "section" }, h("h3", null, icon("cpu", 16), "ข้อมูลเครื่อง (ITAssetChecker)"),
      h("p", { class: "muted" }, "ยังไม่มีข้อมูลเครื่องนี้ — เปิด ITAssetChecker บนเครื่อง กดสแกน แล้วกด ส่งขึ้นเว็บ")));
    return out;
  }
  const d = m.inv?.data;
  if (!d) { out.push(lockedPane(m)); return out; }

  out.push(healthSection(d));
  const x = d.hardware || {};
  out.push(h("div", { class: "section" }, h("h3", null, icon("cpu", 16), "สเปกเครื่อง"), h("div", { class: "tiles" },
    tile("ผู้ผลิต / รุ่น", [x.manufacturer, x.model].filter(Boolean).join(" ") || "—"),
    tile("CPU", h("span", null, x.cpuName || "—", h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, `${x.cpuCores ?? "?"} คอร์ · ${x.cpuThreads ?? "?"} เธรด`)), { i: 1 }),
    tile("RAM ทั้งหมด", x.totalRAM || "—", { i: 2 }),
    tile("ระบบปฏิบัติการ", h("span", null, x.osCaption || "—", h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, `เวอร์ชัน ${x.osVersion || "?"} · บิลด์ ${x.osBuild || "?"}`)), { i: 3 }),
    tile("การ์ดจอ", (x.gpUs || x.gpus || []).join(", ") || "—", { i: 4 }),
    tile("ซีเรียล BIOS", h("span", { class: "mono" }, x.biosSerial || "—"), { i: 5 }),
    tile("สแกนล่าสุด", h("span", null, liveTime(m.id, "pc"), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, fmtDate(m.pc.last_seen))), { i: 6 }))));

  if (d.disks?.length) {
    out.push(h("div", { class: "section" }, h("h3", null, icon("disk", 16), "พื้นที่ดิสก์"), h("div", { class: "tiles" },
      d.disks.map((k, i) => tile(`${k.driveLetter || "?"} ${k.label || ""}`.trim(), h("div", null,
        usageBar(k.freePercent), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400", marginTop: "4px" } },
          `ว่าง ${k.freeGB} GB จาก ${k.totalGB} GB (${k.fileSystem || "?"})`)), { i })))));
  }

  const s = d.security || {};
  const pill = (k, v, bad = false) => tile(k, badge(v === true ? "เปิด" : v === false ? "ปิด" : (v || "—"), bad ? (tone(v) === "ok" ? "warn" : tone(v) === "bad" ? "ok" : "") : tone(v)));
  out.push(h("div", { class: "section" }, h("h3", null, icon("shield", 16), "ความปลอดภัยโดยสรุป"), h("div", { class: "tiles" },
    pill("ไฟร์วอลล์ (Domain)", s.firewallDomain), pill("ไฟร์วอลล์ (Private)", s.firewallPrivate), pill("ไฟร์วอลล์ (Public)", s.firewallPublic),
    pill("Defender แบบเรียลไทม์", s.defenderRealTime), pill("UAC", s.uacEnabled), pill("Remote Desktop (RDP)", s.rdpEnabled, true),
    tile("BitLocker", h("div", { class: "pills" }, (s.bitLocker || []).length ? s.bitLocker.map(b => badge(`${b.driveLetter} ${b.protectionStatus}`, tone(b.protectionStatus))) : "—")),
    tile("อัปเดตล่าสุด", s.latestHotfix || "—"))));

  const counts = CATEGORIES.filter(c => Array.isArray(d[c.key]) && c.key !== "log");
  out.push(h("div", { class: "section" }, h("h3", null, icon("list", 16), "จำนวนรายการในแต่ละหมวด (คลิกเพื่อเปิด)"), h("div", { class: "tiles" },
    counts.map((c, i) => tile(c.label, h("span", { style: { fontSize: "22px", color: c.alert && d[c.key].length ? "#fca5a5" : null } }, String(d[c.key].length)),
      { i, onClick: () => { state.tab = c.key; state.drawerVersion = null; renderDrawer(); } })))));
  return out;
}

function usageBar(freePercent) {
  const free = Number(freePercent);
  const used = Number.isFinite(free) ? Math.max(0, Math.min(100, 100 - free)) : 0;
  const cls = free < 10 ? "bad" : free < 20 ? "warn" : "";
  return h("div", { class: "usage", title: `ว่าง ${freePercent}%` },
    h("div", { class: "track" }, h("div", { class: "fill " + cls, style: { width: used + "%" } })), h("span", { class: "num" }, `${used.toFixed(0)}%`));
}

// ---- generic rendering: shows every field, whatever its shape -------------------------------
function renderValue(v, key = "", top = false) {
  if (v == null || v === "") return h("span", { class: "muted" }, "—");
  if (typeof v === "boolean") return h("span", { class: "bool " + (v ? "yes" : "no") }, v ? "✓ ใช่" : "✗ ไม่ใช่");
  if (Array.isArray(v)) {
    if (!v.length) return h("span", { class: "muted" }, top ? "ไม่มีรายการ" : "—");
    if (v.every(x => x == null || typeof x !== "object")) return h("div", { class: "pills" }, v.map(x => badge(String(x ?? "—"))));
    return renderTable(v, { searchable: top || v.length > 8 });
  }
  if (typeof v === "object") return renderKV(v);
  return String(v);
}

function renderKV(obj) {
  return h("div", { class: "kv" }, Object.entries(obj).flatMap(([k, v]) => [
    h("div", { class: "k", title: k }, label(k)), h("div", null, renderValue(v, k)),
  ]));
}

function renderTable(rows, { searchable = true } = {}) {
  const cols = [];
  for (const r of rows) for (const k of Object.keys(r ?? {})) if (!cols.includes(k)) cols.push(k);
  let sortKey = null, sortDir = 1, query = "";
  const tbody = h("tbody");
  const countEl = h("span", { class: "count" });
  const headCells = cols.map(k => h("th", { title: `${k} — คลิกเพื่อเรียง`, on: { click: () => { sortDir = sortKey === k ? -sortDir : 1; sortKey = k; draw(); } } },
    label(k), h("span", { class: "arrow" }, "▲")));

  const cellText = v => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  function draw() {
    let list = rows;
    if (query) { const q = query.toLowerCase(); list = list.filter(r => cols.some(k => cellText(r?.[k]).toLowerCase().includes(q))); }
    if (sortKey) {
      list = [...list].sort((a, b) => {
        const x = a?.[sortKey], y = b?.[sortKey];
        if (typeof x === "number" && typeof y === "number") return (x - y) * sortDir;
        return cellText(x).localeCompare(cellText(y), "th", { numeric: true }) * sortDir;
      });
    }
    headCells.forEach((th, i) => {
      th.classList.toggle("sorted", cols[i] === sortKey);
      th.querySelector(".arrow").textContent = cols[i] === sortKey && sortDir < 0 ? "▼" : "▲";
    });
    tbody.replaceChildren(...list.map(r => h("tr", null, cols.map(k => {
      const v = r?.[k];
      if (k.toLowerCase() === "freepercent" && v != null) return h("td", null, h("div", null, String(v)), usageBar(v));
      return h("td", { class: typeof v === "number" ? "num" : null }, renderValue(v, k));
    }))));
    countEl.textContent = query ? `แสดง ${list.length} จาก ${rows.length} รายการ` : `${rows.length} รายการ`;
  }
  draw();

  const tools = h("div", { class: "table-tools" },
    searchable ? h("input", { class: "input", type: "search", placeholder: "ค้นหาในตารางนี้…", on: { input: e => { query = e.target.value; draw(); } } }) : null,
    countEl);
  return h("div", null, tools, h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, headCells)), tbody)));
}

  function clearHistory() { histCache.clear(); fixCache.clear(); }

  // renderTable is also used by the USB page, which still lives in app.js.
  // historySize is test-only (test/harness-driver.js): it lets the browser check see that the
  // decrypted history is really gone after sign-out, which the DOM cannot show.
  return { openDrawer, closeDrawer, current, renderDrawer, clearHistory, historySize: () => histCache.size, renderTable };
}
