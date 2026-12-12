// Fleet page: KPI cards, filter chips, the machine grid/table and the hero gauge.
// Split out of app.js. The helpers and live state come in through deps, so the bodies are unchanged.
export function createFleetPage(deps) {
  const {
    $, C, FILTERS, SORTS, badge, countUp, h, healthBadge, healthIssues, healthSeverity,
    lastActivity, liveOnlineBadge, liveTime, openDrawer, ownerLine, relTime, rerender, searchText,
    serialLine, specLine, state, updateRelTimes, usbStatus, duplicateBadge, outdatedBadge, getScene,
  } = deps;

// ---- KPIs, chips, grid, hero ---------------------------------------------------------------
const KPI_DEFS = [
  { key: "all", label: "เครื่องทั้งหมด", color: C.accent, value: list => list.length },
  { key: "locked", label: "ล็อค USB อยู่", color: C.ok, value: list => list.filter(m => usbStatus(m).key === "locked").length },
  { key: "offline", label: "ออฟไลน์ (ล็อคไว้)", color: C.bad, value: list => list.filter(m => usbStatus(m).key === "offline").length },
  { key: "unlocked", label: "ไม่ได้ล็อค USB", color: C.warn, value: list => list.filter(m => usbStatus(m).key === "unlocked").length },
  { key: "none", label: "ยังไม่ลงโปรแกรมล็อค", color: C.idle, value: list => list.filter(m => !m.usb).length },
  { key: "blocked", label: "อุปกรณ์ที่ถูกบล็อกตอนนี้", color: "#a371f7", value: list => list.reduce((s, m) => s + (m.usb?.blocked_count || 0), 0) },
  { key: "health", label: "ต้องดูแลเครื่อง", color: C.bad, value: list => list.filter(m => !!healthSeverity(m.inv?.data)).length },
];
function renderKpis(list) {
  const box = $("#kpis");
  if (!box.children.length) {
    for (const d of KPI_DEFS) {
      const card = h("button", { class: "kpi glass", type: "button", dataset: { key: d.key }, style: { "--kpi-color": d.color },
        on: { click: () => setFilter(state.filter === d.key ? "all" : d.key) } },
        h("div", { class: "label" }, h("i"), d.label), h("div", { class: "value" }, "0"), h("div", { class: "bar", style: { width: "0%" } }));
      box.append(card);
    }
  }
  for (const d of KPI_DEFS) {
    const card = box.querySelector(`[data-key="${d.key}"]`);
    const v = d.value(list);
    countUp(card.querySelector(".value"), v);
    const pct = d.key === "blocked" ? Math.min(100, v * 10) : list.length ? (v / list.length) * 100 : 0;
    card.querySelector(".bar").style.width = pct + "%";
    card.classList.toggle("active", state.filter === d.key && d.key !== "all");
  }
}

function renderChips(list) {
  const box = $("#chips");
  box.replaceChildren(...FILTERS.map(f => h("button", {
    class: "chip" + (state.filter === f.key ? " active" : ""), type: "button", "aria-pressed": String(state.filter === f.key),
    on: { click: () => setFilter(f.key) },
  }, f.label, h("span", { class: "count" }, list.filter(f.test).length))));
}

function setFilter(key) { state.filter = key; rerender(); }

// Cards are built once per machine and reused until that machine's data changes, so typing
// in search or switching filters only re-orders existing nodes.
const cardCache = new Map(); // id -> { sig, el, text }
function cardEntry(m) {
  const sig = JSON.stringify([m.hostname, usbStatus(m).key, m.usb?.blocked_count, m.info?.owner_name, !!m.pc,
    specLine(m), m.inv?.data?.risks?.length ?? null, healthIssues(m.inv?.data), m.usb?.agent_version, m.usb?.other_seen]);
  let entry = cardCache.get(m.id);
  if (!entry || entry.sig !== sig) {
    entry = { sig, el: machineCard(m), text: searchText(m) };
    cardCache.set(m.id, entry);
  }
  return entry;
}

function visibleMachines(list) {
  const q = state.query.trim().toLowerCase();
  const f = FILTERS.find(x => x.key === state.filter) ?? FILTERS[0];
  return list.filter(f.test).filter(m => !q || cardEntry(m).text.includes(q)).sort(SORTS[state.sort]);
}

function machineCard(m) {
  const st = usbStatus(m);
  const spec = specLine(m);
  const card = h("article", {
    class: "card glass", tabindex: "0", role: "button", "aria-label": `เปิดรายละเอียด ${m.hostname}`,
    style: { "--status-color": st.color },
    on: {
      click: () => openDrawer(m.id),
      keydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDrawer(m.id); } },
      animationend: e => e.currentTarget.classList.remove("enter"), // lets the hover tilt take over
    },
  },
    h("div", { class: "card-head" }, h("span", { class: "dot " + st.dot, title: st.label }), h("h3", { title: m.hostname }, m.hostname)),
    ownerLine(m),
    serialLine(m.id),
    spec ? h("div", { class: "specs", title: spec }, spec) : null,
    h("div", { class: "badges" },
      liveOnlineBadge(m.id),
      badge(st.short, st.tone),
      m.usb?.blocked_count > 0 ? badge(`บล็อกอยู่ ${m.usb.blocked_count} อุปกรณ์`, "bad") : null,
      duplicateBadge(m), outdatedBadge(m),
      m.pc ? badge("มีข้อมูลเครื่อง", "info") : badge("ยังไม่มีข้อมูลเครื่อง"),
      m.inv?.data?.risks?.length ? badge(`ความเสี่ยง ${m.inv.data.risks.length}`, "warn") : null,
      healthBadge(m)),
    h("div", { class: "card-foot" },
      h("span", null, "USB: ", m.usb ? liveTime(m.id, "usb") : "—"),
      h("span", null, "สแกน: ", m.pc ? liveTime(m.id, "pc") : "—")));
  return card;
}

let viewMode = "card";
try { viewMode = localStorage.getItem("fc.view") === "table" ? "table" : "card"; } catch { /* storage blocked: keep the default */ }
function setView(mode) {
  viewMode = mode;
  try { localStorage.setItem("fc.view", mode); } catch { /* preference just isn't remembered */ }
  rerender();
}
function syncViewButtons() {
  for (const [id, mode] of [["#viewCardBtn", "card"], ["#viewTableBtn", "table"]]) {
    $(id).classList.toggle("active", viewMode === mode);
    $(id).setAttribute("aria-pressed", String(viewMode === mode));
  }
}
function renderMachinesTable(shown) {
  const head = ["สถานะ", "ชื่อเครื่อง", "เจ้าของ", "แผนก", "สเปก", "สุขภาพเครื่อง", "ถูกบล็อก", "ส่งข้อมูลล่าสุด"];
  const rows = shown.map(m => {
    const st = usbStatus(m), act = lastActivity(m);
    const open = () => openDrawer(m.id);
    return h("tr", { tabindex: "0", on: { click: open, keydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } } },
      h("td", null, h("span", { style: { display: "inline-flex", gap: "8px", alignItems: "center", whiteSpace: "nowrap" } }, h("span", { class: "dot " + st.dot }), badge(st.short, st.tone), liveOnlineBadge(m.id))),
      h("td", { class: "mname" }, m.hostname),
      h("td", null, m.info?.owner_name || "—"),
      h("td", null, m.info?.department || "—"),
      h("td", null, specLine(m) || "—"),
      h("td", null, m.inv?.data ? (healthBadge(m) || badge("ปกติ", "ok")) : "—"),
      h("td", { class: "num" }, m.usb?.blocked_count > 0 ? badge(String(m.usb.blocked_count), "bad") : "0"),
      h("td", null, act ? relTime(act) : "—"));
  });
  $("#machinesTable").replaceChildren(h("thead", null, h("tr", null, ...head.map(t => h("th", null, t)))), h("tbody", null, ...rows));
}

function renderGrid(list, animate) {
  const ids = new Set(list.map(m => m.id));
  for (const id of cardCache.keys()) if (!ids.has(id)) cardCache.delete(id);
  const shown = visibleMachines(list);
  syncViewButtons();
  $("#grid").classList.toggle("hidden", viewMode === "table");
  $("#machinesTableWrap").classList.toggle("hidden", viewMode !== "table");
  if (viewMode === "table") renderMachinesTable(shown);
  else {
    const els = shown.map(m => cardEntry(m).el);
    if (animate) els.forEach((el, i) => { el.classList.add("enter"); el.style.animationDelay = Math.min(i * 45, 700) + "ms"; });
    $("#grid").replaceChildren(...els);
  }
  const empty = $("#gridEmpty");
  empty.classList.toggle("hidden", shown.length > 0);
  empty.textContent = list.length ? "ไม่พบเครื่องที่ตรงกับการค้นหาหรือตัวกรอง" : "ยังไม่มีเครื่องรายงานเข้ามา — ติดตั้ง UsbGuard หรือส่งข้อมูลจาก ITAssetChecker";
  updateRelTimes();
}

function renderHero(list) {
  const withUsb = list.filter(m => m.usb);
  const locked = withUsb.filter(m => usbStatus(m).key === "locked").length;
  const pct = withUsb.length ? Math.round((locked / withUsb.length) * 100) : 0;
  const color = !withUsb.length ? C.accent : pct >= 90 ? C.ok : pct >= 60 ? C.warn : C.bad;
  getScene()?.setScreen({ mode: "gauge", percent: pct, label: "ล็อค USB และออนไลน์", sub: `${locked} จาก ${withUsb.length} เครื่องที่มีโปรแกรมล็อค`, color });
  const owners = list.filter(m => m.info?.owner_name).length;
  $("#heroSub").textContent = `${list.length} เครื่อง · ระบุเจ้าของแล้ว ${owners} · มีข้อมูลเครื่อง ${state.pcs.length}` +
    (state.key ? " · ปลดล็อคข้อมูลแล้ว" : " · ข้อมูลเครื่องยังล็อคอยู่");
}

  // The card cache holds DOM per machine; sign-out drops it so the next user starts clean.
  function clearCards() { cardCache.clear(); }

  return {
    renderKpis, renderChips, setFilter, cardEntry, visibleMachines, renderGrid, renderHero, setView, clearCards,
  };
}
