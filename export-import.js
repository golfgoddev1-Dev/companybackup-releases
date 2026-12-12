// Excel export (one .xlsx per machine, zipped when several) and the import of old machines from a
// filled-in template. Split out of app.js; both dialogs live in index.html.
export function createExportImport(deps) {
  const {
    $, C, SORTS, SUPABASE_ANON_KEY, SUPABASE_URL, assetXlsx, cardEntry, client, h, icon, machines,
    parseImportFile, refresh, relTime, state, templateXlsx, toast, unlock, uploadMachine, yieldToUi, zip,
  } = deps;

// ---- Excel export (same format as ITAssetChecker's "Export Excel") ---------------------------
function download(bytes, filename, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = h("a", { href: url, download: filename, style: { display: "none" } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const safeName = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || "unknown";
const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD

// File named after the machine's owner. Owner with several machines -> "<owner>_<computer>";
// no owner yet -> "ไม่ระบุเจ้าของ_<computer>" so it's obvious which still need one.
function exportFileName(m, ownerCount) {
  const computer = safeName(m.inv.data.hardware?.computerName || m.hostname);
  const owner = m.info?.owner_name?.trim();
  if (!owner) return `ไม่ระบุเจ้าของ_${computer}`;
  return ownerCount.get(owner.toLowerCase()) > 1 ? `${safeName(owner)}_${computer}` : safeName(owner);
}

// One .xlsx per machine; several machines -> one .zip of them.
async function exportMachines(ids, onProgress = () => {}) {
  const list = machines().filter(m => ids.includes(m.id));
  const ready = list.filter(m => m.inv?.data);
  const skipped = list.filter(m => !m.inv?.data).map(m => m.hostname);
  if (!ready.length) { toast("ไม่มีเครื่องที่ส่งออกได้ (ต้องมีข้อมูลเครื่องและปลดล็อคแล้ว)", "bad"); return false; }

  const ownerCount = new Map();
  for (const m of ready) {
    const o = m.info?.owner_name?.trim().toLowerCase();
    if (o) ownerCount.set(o, (ownerCount.get(o) || 0) + 1);
  }
  const all = ready.length === state.pcs.length;
  const root = `IT_Asset_${all ? "ทั้งหมด" : ready.length + "เครื่อง"}_${today()}`;
  const files = [], used = new Set();
  for (const [i, m] of ready.entries()) {
    onProgress(i + 1, ready.length);
    // zip layout: <root>/<แผนก>/<owner>.xlsx — extracting gives one folder per department
    const dept = m.info?.department?.trim() ? safeName(m.info.department) : "ไม่ระบุแผนก";
    let name = `${dept}/${exportFileName(m, ownerCount)}`;
    if (used.has(name.toLowerCase())) name += `_${safeName(m.id)}`; // still clashing (same owner + same hostname)
    used.add(name.toLowerCase());
    files.push({ name: `${root}/${name}.xlsx`, data: await assetXlsx(m.inv.data) });
    await yieldToUi();
  }

  if (files.length === 1) {
    download(files[0].data, files[0].name.split("/").pop(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  } else {
    download(await zip(files), `${root}.zip`, "application/zip");
  }
  toast(`ส่งออกแล้ว ${files.length} เครื่อง` + (skipped.length ? ` (ข้าม ${skipped.length} เครื่องที่ไม่มีข้อมูล)` : ""), "ok");
  return true;
}

// A dialog remembers the control that opened it, takes the focus itself, and hands the focus back on close.
function openModal(sel, focusIn) {
  const modal = $(sel);
  modal._opener = document.activeElement;
  modal.classList.remove("hidden");
  setTimeout(() => $(focusIn).querySelector("input, button")?.focus(), 30);
}
function closeModal(sel) {
  const modal = $(sel);
  modal.classList.add("hidden");
  const back = modal._opener;
  modal._opener = null;
  if (back?.isConnected) back.focus();
}

function closeExport() { closeModal("#exportModal"); }

function openExport(preselect = []) {
  openModal("#exportModal", "#exportPanel");
  const panel = $("#exportPanel");
  const heading = [h("h2", null, icon("sheet", 20), "ส่งออกข้อมูลเครื่องเป็น Excel"),
    h("p", { class: "muted" }, "รูปแบบเดียวกับปุ่ม Export Excel ของ ITAssetChecker · 1 ไฟล์ต่อ 1 เครื่อง · เลือกหลายเครื่องจะได้ไฟล์ .zip แตกออกมาเป็นโฟลเดอร์แยกตามแผนก")];

  if (!state.key) {
    const input = h("input", { class: "input", type: "password", placeholder: "รหัสถอดข้อมูลเครื่อง", autocomplete: "off" });
    panel.replaceChildren(...heading, h("div", { class: "locked-pane", style: { margin: "20px auto" } },
      h("div", { class: "lock-icon" }, icon("lock", 30)),
      h("p", { class: "muted" }, "ต้องปลดล็อคข้อมูลเครื่องก่อน ไฟล์ Excel สร้างจากข้อมูลที่ถอดรหัสในเบราว์เซอร์นี้เท่านั้น"),
      h("form", { on: { submit: async e => { e.preventDefault(); const p = input.value; input.value = ""; if (p && await unlock(p)) openExport(preselect); } } },
        input, h("button", { class: "btn primary", type: "submit" }, icon("unlock", 16), "ปลดล็อค"))),
      h("div", { class: "modal-foot" }, h("button", { class: "btn", type: "button", on: { click: closeExport } }, "ปิด")));
    return;
  }

  const all = machines().sort(SORTS.name);
  const exportable = all.filter(m => m.inv?.data);
  const noData = all.length - exportable.length;
  const selected = new Set(preselect.filter(id => exportable.some(m => m.id === id)));
  let query = "";

  const listEl = h("div", { class: "pick-list" });
  const countEl = h("span", { class: "muted" });
  const goBtn = h("button", { class: "btn primary", type: "button" });
  const visible = () => exportable.filter(m => !query || cardEntry(m).text.includes(query));

  function update() {
    countEl.textContent = `เลือก ${selected.size} จาก ${exportable.length} เครื่อง`;
    goBtn.disabled = !selected.size;
    goBtn.replaceChildren(icon("download", 16), selected.size > 1 ? `ส่งออก ${selected.size} เครื่อง (.zip)` : "ส่งออก (.xlsx)");
  }
  function drawList() {
    const rows = visible();
    listEl.replaceChildren(...(rows.length ? rows.map(m => {
      const box = h("input", { type: "checkbox", on: { change: e => { e.target.checked ? selected.add(m.id) : selected.delete(m.id); update(); } } });
      box.checked = selected.has(m.id);
      return h("label", { class: "pick-row" }, box,
        h("span", { class: "pick-main" }, h("b", null, m.hostname), h("span", { class: "muted" }, m.info?.owner_name || "ยังไม่ระบุเจ้าของ")),
        h("span", { class: "mono muted" }, m.id),
        h("span", { class: "muted" }, "สแกน ", relTime(m.pc?.last_seen)));
    }) : [h("p", { class: "muted", style: { padding: "16px" } }, "ไม่พบเครื่องที่ตรงกับคำค้น")]));
  }

  goBtn.addEventListener("click", async () => {
    goBtn.disabled = true;
    const ok = await exportMachines([...selected], (i, n) => { goBtn.replaceChildren(icon("download", 16), `กำลังสร้างไฟล์ ${i}/${n}…`); });
    update();
    if (ok) closeExport();
  });

  panel.replaceChildren(...heading,
    h("div", { class: "table-tools" },
      h("input", { class: "input", type: "search", placeholder: "ค้นหาชื่อเครื่อง เจ้าของ ซีเรียล…",
        on: { input: e => { query = e.target.value.trim().toLowerCase(); drawList(); } } }),
      h("button", { class: "btn small", type: "button", on: { click: () => { visible().forEach(m => selected.add(m.id)); drawList(); update(); } } }, "เลือกทั้งหมด"),
      h("button", { class: "btn small ghost", type: "button", on: { click: () => { selected.clear(); drawList(); update(); } } }, "ล้าง")),
    listEl,
    noData ? h("p", { class: "muted", style: { fontSize: "12px", margin: "8px 0 0" } },
      `อีก ${noData} เครื่องยังไม่มีข้อมูลจาก ITAssetChecker หรือถอดรหัสไม่ได้ จึงไม่อยู่ในรายการ`) : null,
    h("div", { class: "modal-foot" }, countEl, h("button", { class: "btn ghost", type: "button", on: { click: closeExport } }, "ยกเลิก"), goBtn));
  drawList();
  update();
}

// ---- Import: historical machines from a filled-in .xlsx template ---------------------------
// Serial-number collision rule (explicit, not guessed): if a machine_id already has a row in
// `computers`, ask per file whether to overwrite it or skip — never silently overwrite real data.
function closeImport() { closeModal("#importModal"); }

function openImport() {
  openModal("#importModal", "#importPanel");
  const panel = $("#importPanel");
  const heading = [h("h2", null, icon("upload", 20), "นำเข้าข้อมูลเครื่องเก่า"),
    h("p", { class: "muted" }, "1 ไฟล์ Excel ต่อ 1 เครื่อง รูปแบบเดียวกับที่ ITAssetChecker ส่งออก (เพิ่มชีท Owner) · เลือกได้หลายไฟล์พร้อมกัน")];

  const rows = []; // { file, status, machineId, hostname, owner, data, error, existing, decision }
  const listEl = h("div", { class: "pick-list" });
  const goBtn = h("button", { class: "btn primary", type: "button", disabled: true }, icon("upload", 16), "นำเข้า");
  const fileInput = h("input", { class: "input", type: "file", accept: ".xlsx", multiple: true });

  function rowReady(r) { return r.status === "ready" || (r.status === "conflict" && r.decision === "overwrite"); }
  function updateGoBtn() {
    const n = rows.filter(rowReady).length;
    goBtn.disabled = !n || rows.some(r => r.status === "checking" || r.status === "parsing" || r.status === "uploading");
    goBtn.replaceChildren(icon("upload", 16), n ? `นำเข้า ${n} เครื่อง` : "นำเข้า");
  }

  function drawRows() {
    listEl.replaceChildren(...(rows.length ? rows.map(r => {
      const sub = r.status === "error" ? h("span", { style: { color: C.bad } }, r.error)
        : r.status === "conflict" ? h("span", { style: { color: C.warn } },
            `มีข้อมูลสแกนจริงอยู่แล้ว (อัปเดตล่าสุด ${relTime(r.existing.updated_at)}) — `,
            h("button", { class: "btn small", type: "button", on: { click: () => { r.decision = "overwrite"; drawRows(); updateGoBtn(); } } }, r.decision === "overwrite" ? "✓ ทับข้อมูลเดิม" : "ทับข้อมูลเดิม"),
            " ",
            h("button", { class: "btn small ghost", type: "button", on: { click: () => { r.decision = "skip"; drawRows(); updateGoBtn(); } } }, r.decision === "skip" ? "✓ ข้ามเครื่องนี้" : "ข้ามเครื่องนี้"))
        : h("span", { class: "muted" }, { parsing: "กำลังอ่านไฟล์…", checking: "กำลังตรวจสอบซีเรียล…", ready: "พร้อมนำเข้า", uploading: "กำลังอัปโหลด…", done: "นำเข้าแล้ว" }[r.status] || "");
      return h("div", { class: "pick-row" },
        h("span", { class: "pick-main" }, h("b", null, r.hostname || r.file.name), h("span", { class: "muted" }, [r.owner?.firstName, r.owner?.lastName].filter(Boolean).join(" ") || "ยังไม่ระบุเจ้าของ")),
        h("span", { class: "mono muted" }, r.machineId || ""), sub);
    }) : [h("p", { class: "muted", style: { padding: "16px" } }, "ยังไม่ได้เลือกไฟล์")]));
  }

  fileInput.addEventListener("change", async () => {
    const files = [...fileInput.files];
    fileInput.value = "";
    for (const file of files) {
      const r = { file, status: "parsing", hostname: file.name, machineId: "", owner: null, data: null, error: null, existing: null, decision: null };
      rows.push(r);
      drawRows(); updateGoBtn();
      try {
        const parsed = await parseImportFile(file);
        Object.assign(r, parsed, { status: "checking" });
        drawRows();
        const { data: existing } = await client.from("computers").select("machine_id,updated_at").eq("machine_id", r.machineId);
        r.existing = existing && existing[0] ? existing[0] : null;
        r.status = r.existing ? "conflict" : "ready";
      } catch (e) {
        r.status = "error"; r.error = e.message || String(e);
      }
      drawRows(); updateGoBtn();
    }
  });

  goBtn.addEventListener("click", async () => {
    goBtn.disabled = true;
    const toUpload = rows.filter(rowReady);
    let ok = 0, fail = 0;
    for (const r of toUpload) {
      r.status = "uploading"; drawRows();
      try {
        await uploadMachine(r, { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY });
        r.status = "done"; ok++;
      } catch (e) {
        r.status = "error"; r.error = e.message || String(e); fail++;
      }
      drawRows(); updateGoBtn();
    }
    toast(`นำเข้าสำเร็จ ${ok} เครื่อง` + (fail ? ` (ล้มเหลว ${fail} เครื่อง)` : ""), fail && !ok ? "bad" : "ok");
    if (ok) refresh();
  });

  panel.replaceChildren(...heading,
    h("div", { class: "table-tools" },
      h("button", { class: "btn small", type: "button", on: { click: async () => download(await templateXlsx(), "เทมเพลตนำเข้าเครื่องเก่า.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") } },
        icon("download", 16), "ดาวน์โหลดเทมเพลต"),
      fileInput),
    listEl,
    h("div", { class: "modal-foot" }, h("button", { class: "btn ghost", type: "button", on: { click: closeImport } }, "ปิด"), goBtn));
  drawRows();
  updateGoBtn();
}

  return { openExport, closeExport, openImport, closeImport, exportMachines };
}
