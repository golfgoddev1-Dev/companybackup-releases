// Remote scan page: which machines are online, sending request_scan, and the progress table.
// Split out of app.js; the drawer's scan button uses requestScan() from here too.
import { scanState, agentState } from "../scan-state.js";

export function createScanPage(deps) {
  const {
    $, C, SCAN_GIVE_UP_MS, badge, client, current, h, machines, openDrawer, refresh, relTime, state, toast, getScene,
  } = deps;

// ---- remote scan: the PC's hidden ITAssetChecker --poll task picks requests up within a minute ----
async function fetchScans() {
  const { data, error } = await client.from("scan_requests").select("machine_id,requested_at,claimed_at");
  state.scansReady = !error; // schema.sql not re-run yet: the button stays disabled
  state.scans = new Map((data || []).map(r => [r.machine_id, r]));
}
const scanOf = m => scanState(state.scans.get(m.id), m.pc?.updated_at);

async function fetchAgents() {
  const { data, error } = await client.from("scan_agents").select("machine_id,last_seen");
  if (!error) state.agents = new Map(data.map(r => [r.machine_id, r.last_seen]));
}
const agentOf = m => agentState(state.agents.get(m.id));

// Toast once when a scan this page was waiting on has landed.
function notifyScans(list) {
  for (const m of list) {
    const s = scanOf(m);
    if (s === "waiting" || s === "scanning") state.scanBusy.add(m.id);
    else if (state.scanBusy.delete(m.id))
      toast(s === "idle" ? `${m.hostname}: สแกนเสร็จ ข้อมูลล่าสุดขึ้นเว็บแล้ว` : `${m.hostname}: สแกนไม่สำเร็จ ลองกดสแกนใหม่`, s === "idle" ? "ok" : "bad");
  }
}

const SCAN_BUTTON = {
  idle: ["สแกนตอนนี้", false],
  waiting: ["รอเครื่องรับคำสั่ง… (กดเพื่อส่งใหม่)", false], // PC may be off for days: keep re-sendable
  scanning: ["กำลังสแกน…", true],
  failed: ["สแกนไม่สำเร็จ · ลองใหม่", false],
};
const SCAN_HINT = "สั่งให้เครื่องสแกนแล้วส่งข้อมูลล่าสุดขึ้นเว็บแบบเงียบๆ (ไม่มีหน้าต่างเด้ง)\nเครื่องต้องเปิดอยู่และเปิด \"สแกนจากเว็บ\" ใน ITAssetChecker ไว้แล้ว — ดูสถานะออนไลน์/ออฟไลน์ก่อนกด\nหมายเหตุ: สแกนจากเว็บไม่เห็นบัญชีอีเมล ต้องให้คนที่เครื่องนั้นกดสแกนเองเป็นครั้งคราว";
const AGENT_BADGE = {
  online: ["ออนไลน์ (สแกนจากเว็บได้)", "ok"],
  offline: ["ไม่ออนไลน์ (ปิดอยู่หรือสลีป)", "bad"],
  unknown: ["ยังไม่เปิดสแกนจากเว็บ", ""],
};

async function requestScan() {
  const m = current();
  if (!m) return;
  const btn = $("#drawerScan");
  btn.disabled = true;
  const { error } = await client.rpc("request_scan", { p_machine_id: m.id });
  if (error) { btn.disabled = false; toast("สั่งสแกนไม่สำเร็จ: " + error.message, "bad"); return; }
  toast(`ส่งคำสั่งสแกนแล้ว รอเครื่อง ${m.hostname} รับคำสั่ง (ประมาณ 1 นาที)`, "ok");
  await refresh();
}

// ---- สแกนเครื่อง page: request_scan on every machine whose agent is online right now ----------
async function requestScanBulk(ids) {
  if (!ids.length) return;
  state.scanRun = { ids: new Set(ids), startedAt: Date.now() };
  renderScanPage(machines());
  const failed = [];
  for (const id of ids) {
    const { error } = await client.rpc("request_scan", { p_machine_id: id });
    if (error) failed.push(id);
  }
  if (failed.length === ids.length) { state.scanRun = null; toast("สั่งสแกนไม่สำเร็จ: " + failed.length + " เครื่อง", "bad"); renderScanPage(machines()); return; }
  toast(`ส่งคำสั่งสแกนแล้ว ${ids.length - failed.length} จาก ${ids.length} เครื่อง รอเครื่องรับคำสั่ง`, "ok");
  await refresh();
}

function renderScanPage(list) {
  if (state.page !== "scan") return;
  const online = list.filter(m => agentOf(m) === "online");
  const sendable = online.filter(m => !["waiting", "scanning"].includes(scanOf(m)));
  const chip = $("#scanOnlineCount");
  chip.textContent = online.length;
  chip.classList.toggle("count-off", !online.length);
  $("#scanSub").textContent = state.scansReady
    ? `ออนไลน์พร้อมสแกน ${online.length} จาก ${list.length} เครื่อง`
    : "ยังไม่ได้สร้างตาราง scan_requests (รัน supabase/schema.sql ใหม่)";
  $("#scanAllBtn").disabled = !state.scansReady || !sendable.length;

  if (state.scanRun) {
    const byId = new Map(list.map(m => [m.id, m]));
    const ids = [...state.scanRun.ids];
    const done = ids.filter(id => scanOf(byId.get(id) || {}) !== "waiting").length;
    const timedOut = Date.now() - state.scanRun.startedAt > SCAN_GIVE_UP_MS;
    if (done === ids.length || timedOut) {
      state.scanRun = null;
      toast(timedOut ? `หมดเวลารอ: ${ids.length - done} เครื่องยังไม่รับคำสั่ง` : `สแกนครบ ${ids.length} เครื่องแล้ว`, timedOut ? "bad" : "ok");
    } else {
      getScene()?.setScreen({ mode: "gauge", percent: Math.round((done / ids.length) * 100), label: "กำลังสแกน…",
        sub: `${done} จาก ${ids.length} เครื่องรับคำสั่งแล้ว`, color: C.accent });
    }
  }
  if (!state.scanRun) getScene()?.setScreen({ mode: "gauge", percent: 0, label: "พร้อมสั่งสแกน", sub: `${online.length} เครื่องออนไลน์`, color: C.accent });

  const rows = list.slice()
    .sort((a, b) => (agentOf(b) === "online") - (agentOf(a) === "online") || a.hostname.localeCompare(b.hostname, "th"))
    .map(m => {
      const [agentLabel, agentTone] = AGENT_BADGE[agentOf(m)];
      const [scanLabel, scanBusy] = SCAN_BUTTON[scanOf(m)];
      const canSend = agentOf(m) === "online" && !scanBusy;
      const lastSeen = state.agents.get(m.id);
      return h("tr", null,
        h("td", null, h("button", { class: "btn ghost small", type: "button", on: { click: () => openDrawer(m.id) } }, m.hostname)),
        h("td", null, m.info?.owner_name || "—"),
        h("td", null, badge(agentLabel, agentTone)),
        h("td", null, badge(scanLabel, scanBusy ? "warn" : "")),
        h("td", null, lastSeen ? relTime(lastSeen) : "—"),
        h("td", null, h("button", { class: "btn small", type: "button", disabled: !canSend || !state.scansReady,
          on: { click: () => requestScanBulk([m.id]) } }, "สแกน")));
    });
  $("#scanTable").replaceChildren(
    h("thead", null, h("tr", null, ...["ชื่อเครื่อง", "เจ้าของ", "สถานะเครื่อง", "สถานะสแกน", "ออนไลน์ล่าสุด", ""].map(t => h("th", null, t)))),
    h("tbody", null, ...rows));
  $("#scanEmpty").classList.toggle("hidden", list.length > 0);
}

  return {
    fetchScans, scanOf, fetchAgents, agentOf, notifyScans, requestScan, requestScanBulk, renderScanPage,
    SCAN_BUTTON, SCAN_HINT, AGENT_BADGE,
  };
}
