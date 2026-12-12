// Drives the real dashboard (loaded with test/harness-mock.js) and writes the results as JSON into
// #results, which test/browser-check.mjs reads from the dumped DOM.
(function () {
  const out = [];
  const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail: detail == null ? "" : String(detail) });
  const $ = (s) => document.querySelector(s);
  const text = (s) => ($(s) ? $(s).textContent : "");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const openCard = (host) => {
    const card = [...$("#grid").children].find((c) => c.textContent.includes(host));
    if (card) card.click();
    return !!card;
  };
  const clickTab = (key) => {
    const tab = [...document.querySelectorAll("#dTabs .tab")].find((b) => b.dataset.key === key);
    if (tab) tab.click();
    return !!tab;
  };
  const errors = [];
  window.addEventListener("error", (e) => errors.push(String(e.message)));
  window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String(e.reason && e.reason.message || e.reason)));

  const inventory = (os, owner) => ({
    hardware: { manufacturer: "Dell Inc.", model: "OptiPlex 7090", cpuName: "Intel Core i7-11700 (R)", cpuCores: 8, cpuThreads: 16, totalRAM: "16 GB",
      osCaption: os, osVersion: "10.0.22631", osBuild: "22631", biosSerial: "SN-1", gpUs: ["Intel UHD 750"] },
    disks: [{ driveLetter: "C:", label: "Windows", totalGB: 476, usedGB: 300, freeGB: 176, freePercent: 37, fileSystem: "NTFS" }],
    security: { firewallDomain: true, firewallPrivate: true, firewallPublic: true, defenderRealTime: true, uacEnabled: true, rdpEnabled: false, bitLocker: [{ driveLetter: "C:", protectionStatus: "On" }], latestHotfix: "KB5063878" },
    emailAccounts: [{ email: owner + "@company.co.th", source: "Windows", windowsUser: "user" }],
    installedSoftware: [{ name: "Microsoft Office Professional Plus 2019", publisher: "Microsoft", version: "16.0" }],
    licenses: [{ productName: "Windows", licenseStatus: "Licensed" }],
    localUsers: [{ name: "user", enabled: true, isAdmin: false }],
    startupPrograms: [{ name: "OneDrive", command: "onedrive.exe" }],
    risks: [],
    log: ["scan ok"],
  });

  async function run() {
    await wait(2500); // app.js: getSession -> showApp -> refresh
    const fleet = window.__fleet;
    check("app started (window.__fleet present)", !!fleet);
    if (!fleet) return finish();

    // ---- fleet page
    check("fleet: 3 machine cards", $("#grid") && $("#grid").children.length === 3, $("#grid") && $("#grid").children.length);
    check("fleet: 7 KPI cards", $("#kpis") && $("#kpis").children.length === 7, $("#kpis") && $("#kpis").children.length);
    check("fleet: filter chips rendered", $("#chips") && $("#chips").children.length >= 10, $("#chips") && $("#chips").children.length);
    check("fleet: hero summary counts machines", /3 เครื่อง/.test(text("#heroSub")), text("#heroSub"));
    check("fleet: card shows owner", /สมชาย ใจดี/.test($("#grid") ? $("#grid").textContent : ""), "");
    check("fleet: alert bell shows the pending block", text("#alertCount") === "1", text("#alertCount"));

    // ---- drawer (inventory needs decrypted data; inject it like an unlocked session would)
    fleet.state.key = { legacy: null, priv: null };
    fleet.state.inv.set("SN-1", { data: inventory("Windows 11 Pro", "somchai"), version: "v1" });
    fleet.state.inv.set("SN-2", { data: inventory("Windows 10 Pro", "piyaporn"), version: "v2" });
    fleet.state.inv.set("SN-3", { data: inventory("Windows 10 Pro", "factory"), version: "v3" });
    check("drawer: card for SN-1 found", openCard("PC-ACCOUNT-01"));
    await wait(400);
    check("drawer: opens", $("#drawer") && $("#drawer").classList.contains("open"), $("#drawer") && $("#drawer").className);
    check("drawer: title is the hostname", text("#dTitle") === "PC-ACCOUNT-01", text("#dTitle"));
    check("drawer: tabs built", $("#dTabs") && $("#dTabs").children.length > 2, $("#dTabs") && $("#dTabs").children.length);
    check("drawer: overview shows specs", /สเปกเครื่อง/.test(text("#dBody")), text("#dBody").slice(0, 60));
    check("drawer: owner form filled", $("#ownerForm") && $("#ownerForm").elements.first_name.value === "สมชาย", $("#ownerForm") && $("#ownerForm").elements.first_name.value);
    clickTab("hardware");
    await wait(200);
    check("drawer: hardware tab renders the inventory", /OptiPlex 7090/.test(text("#dBody")), text("#dBody").slice(0, 60));
    clickTab("history");
    await wait(500);
    check("drawer: history pane rendered", /ยังไม่พบการเปลี่ยนแปลง/.test(text("#dBody")), text("#dBody").slice(0, 60));
    check("drawer: history cache holds one machine", fleet.historySize() === 1, fleet.historySize());
    $("#drawerClose").click();
    await wait(300);

    // ---- export dialog
    $("#exportBtn").click();
    await wait(300);
    check("export: dialog opens", $("#exportModal") && !$("#exportModal").classList.contains("hidden"), $("#exportModal") && $("#exportModal").className);
    check("export: one row per machine", document.querySelectorAll("#exportPanel .pick-row").length === 3, document.querySelectorAll("#exportPanel .pick-row").length);
    check("export: counter text", /เลือก 0 จาก 3 เครื่อง/.test(text("#exportPanel")), text("#exportPanel").slice(0, 80));
    $("#exportPanel .modal-foot .btn.ghost").click();
    await wait(200);

    // ---- import dialog (old machines from the Excel template)
    const importErr = errors.length;
    $("#importBtn").click();
    await wait(300);
    check("import: dialog opens", $("#importModal") && !$("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);
    check("import: heading shown", /นำเข้าข้อมูลเครื่องเก่า/.test(text("#importPanel")), text("#importPanel").slice(0, 50));
    check("import: lists nothing before a file is picked", /ยังไม่ได้เลือกไฟล์/.test(text("#importPanel")), "");
    check("import: go button disabled without a file", $("#importPanel .modal-foot .btn.primary") && $("#importPanel .modal-foot .btn.primary").disabled, "");
    const tplBtn = [...document.querySelectorAll("#importPanel .table-tools .btn")].find((b) => /ดาวน์โหลดเทมเพลต/.test(b.textContent));
    check("import: template button offered", !!tplBtn);
    if (tplBtn) tplBtn.click();
    await wait(800);
    check("import: template click raises no error", errors.length === importErr, errors.slice(importErr).join(" | "));
    const tplFile = window.__downloads.at(-1) || {};
    check("import: template download was prepared", /เทมเพลตนำเข้าเครื่องเก่า\.xlsx$/.test(tplFile.name || ""), JSON.stringify(tplFile));
    check("import: dialog stays open after the template", !$("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);

    // Pick a file built from the template's own sheets (the Summary needs a serial number) and make
    // sure the row turns ready and the import button runs. fetch() is stubbed, so nothing is sent.
    const { assetSheets, ownerSheet, xlsxParts, zip } = await import("../xlsx.js");
    const asset = inventory("Windows 11 Pro", "somchai");
    asset.hardware.computerName = "PC-IMPORT-01";
    asset.hardware.biosSerial = "SN-IMPORT-9";
    const sheets = [...assetSheets(asset), ownerSheet({ firstName: "ประเสริฐ", lastName: "ใจดี" })];
    const bytes = await zip(xlsxParts(sheets).map(([name, xml]) => ({ name, data: new TextEncoder().encode(xml) })), { deflate: true });
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "เครื่องเก่า.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const fileInput = $("#importPanel input[type=file]");
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event("change"));
    await wait(1500);
    check("import: picked file shows the machine", /PC-IMPORT-01/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
    check("import: row is ready to import", /พร้อมนำเข้า/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
    const goBtn = $("#importPanel .modal-foot .btn.primary");
    check("import: go button enabled for a ready row", goBtn && !goBtn.disabled, "");
    if (goBtn) goBtn.click();
    await wait(2000);
    check("import: row is imported", /นำเข้าแล้ว/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
    check("import: one upload sent", window.__uploads === 1, window.__uploads);
    check("import: success toast", /นำเข้าสำเร็จ 1 เครื่อง/.test(text("#toasts")), text("#toasts").slice(0, 80));
    $("#importPanel .modal-foot .btn.ghost").click();
    await wait(200);
    check("import: close hides the dialog", $("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);

    // ---- PDF reports (print is stubbed by the mock)
    const before = window.__printCalls;
    $("#emailsPrint").click();
    await wait(300);
    check("pdf: email report built", /รายงานอีเมลผู้ใช้งาน/.test(text("#printReport")), text("#printReport").slice(0, 60));
    check("pdf: email rows present", /@company\.co\.th/.test(text("#printReport")), "");
    $("#licensesPrint").click();
    await wait(300);
    check("pdf: licence report built", /รายงานลิขสิทธิ์ซอฟต์แวร์/.test(text("#printReport")), text("#printReport").slice(0, 60));
    $("#checkupPrintAll").click();
    await wait(300);
    check("pdf: check-up slip built", /ใบนัดเข้าตรวจเช็ค/.test(text("#printReport")), text("#printReport").slice(0, 60));
    check("pdf: window.print called 3 times", window.__printCalls - before === 3, window.__printCalls - before);

    // ---- alerts popover (bell in the header; the pending block event from the mock)
    $("#alertBtn").click();
    await wait(300);
    check("alerts: popover opens", !$("#alertPop").classList.contains("hidden"), $("#alertPop").className);
    check("alerts: shows the blocked device", /SanDisk Cruzer/.test(text("#alertPop")), text("#alertPop").slice(0, 70));
    check("alerts: shows machine and owner", /PC-ACCOUNT-01 · สมชาย ใจดี/.test(text("#alertPop")), "");
    const actions = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")];
    check("alerts: three decision buttons", actions.length === 3, actions.length);
    check("alerts: allow buttons enabled for a current agent", actions[0] && !actions[0].disabled && actions[1] && !actions[1].disabled, actions.map((b) => b.disabled).join(","));
    const denyBtn = actions.find((b) => b.textContent.trim() === "ไม่อนุญาต");
    check("alerts: deny button found", !!denyBtn);
    if (denyBtn) denyBtn.click();
    await wait(500);
    check("alerts: deny clears the badge", text("#alertCount") === "0", text("#alertCount"));
    check("alerts: popover shows the empty text", /ไม่มีอุปกรณ์ที่รอตัดสินใจ/.test(text("#alertPop")), text("#alertPop").slice(0, 60));

    // ---- allow (confirm() answers yes in test/harness-mock.js)
    $("#alertBtn").click();
    await wait(200);
    await fleet.refresh(); // the mock still has the block pending, so the badge is back
    await wait(300);
    check("alerts: block comes back after a refresh", text("#alertCount") === "1", text("#alertCount"));
    $("#alertBtn").click();
    await wait(300);
    let confirmBefore = window.__confirmCalls;
    const allowBtn = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")].find((b) => b.textContent.trim() === "อนุญาต");
    check("alerts: allow button found", !!allowBtn);
    // Cancel first (confirm answers no): nothing may be sent and the block must stay pending.
    let writesBefore = window.__writes;
    window.__confirmAnswer = false;
    if (allowBtn) allowBtn.click();
    await wait(400);
    check("alerts: cancel asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
    check("alerts: cancel sends no write", window.__writes === writesBefore, window.__writes - writesBefore);
    check("alerts: cancel keeps the badge", text("#alertCount") === "1", text("#alertCount"));
    check("alerts: cancel keeps the button usable", allowBtn && !allowBtn.disabled);
    window.__confirmAnswer = true;
    confirmBefore = window.__confirmCalls;
    if (allowBtn) allowBtn.click();
    await wait(600);
    check("alerts: allow asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
    check("alerts: confirm names the device", /SanDisk Cruzer/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 60));
    check("alerts: allow clears the badge", text("#alertCount") === "0", text("#alertCount"));
    check("alerts: allow shows a toast", /อนุญาต SanDisk Cruzer แล้ว/.test(text("#toasts")), text("#toasts").slice(0, 70));

    // ---- allow for one hour (must send allow_hours: 1, not a plain allow)
    $("#alertBtn").click();
    await wait(200);
    await fleet.refresh();
    await wait(300);
    $("#alertBtn").click();
    await wait(300);
    const hourBtn = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")].find((b) => b.textContent.trim() === "อนุญาต 1 ชม.");
    check("alerts: one-hour button found", !!hourBtn);
    confirmBefore = window.__confirmCalls;
    if (hourBtn) hourBtn.click();
    await wait(600);
    const sent = window.__lastWrite || {};
    check("alerts: one hour asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
    check("alerts: one hour confirm says it expires", /1 ชั่วโมง/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 80));
    check("alerts: one hour sends allow_hours 1", sent.op === "update" && sent.payload && sent.payload.allow_hours === 1 && sent.payload.decision === "allow", JSON.stringify(sent.payload));
    check("alerts: one hour clears the badge", text("#alertCount") === "0", text("#alertCount"));
    $("#alertBtn").click();
    await wait(200);

    // ---- USB page (still in app.js: usbMachineSection / allowedTable / renderUsbPage)
    document.querySelector('.page-nav .chip[data-page="usb"]').click();
    await wait(600);
    check("usb: page visible", !$("#usbPage").classList.contains("hidden"), $("#usbPage").className);
    check("usb: one section per machine", $("#usbList").children.length === 3, $("#usbList").children.length);
    check("usb: machine with blocks sorts first", /PC-ACCOUNT-01/.test($("#usbList").children[0].textContent), $("#usbList").children[0].textContent.slice(0, 40));
    check("usb: allow-list table shows the device", /Kingston DT/.test(text("#usbList")), "");
    check("usb: allow-list row has requester and reason", /สมชาย/.test(text("#usbList")) && /สำรองข้อมูล/.test(text("#usbList")), "");
    check("usb: block history row", /SanDisk Cruzer/.test(text("#usbList")), "");
    const revokeBtn = [...document.querySelectorAll("#usbList .btn")].find((b) => b.textContent.trim() === "ถอนออก");
    check("usb: revoke button offered", !!revokeBtn, "");
    let revokeConfirmBefore = window.__confirmCalls;
    const revokeWritesBefore = window.__writes;
    // Cancel first (confirm answers no): no request, no pending row, button still usable.
    window.__confirmAnswer = false;
    if (revokeBtn) revokeBtn.click();
    await wait(500);
    check("usb: revoke cancel asks for confirmation", window.__confirmCalls === revokeConfirmBefore + 1, window.__confirmCalls - revokeConfirmBefore);
    check("usb: revoke cancel sends no write", window.__writes === revokeWritesBefore, window.__writes - revokeWritesBefore);
    check("usb: revoke cancel adds no pending row", !/กำลังถอน รอเครื่องรับคำสั่ง/.test(text("#usbList")), "");
    check("usb: revoke cancel keeps the button usable", revokeBtn && !revokeBtn.disabled);
    window.__confirmAnswer = true;
    revokeConfirmBefore = window.__confirmCalls;
    if (revokeBtn) revokeBtn.click();
    await wait(600);
    check("usb: revoke asks for confirmation", window.__confirmCalls === revokeConfirmBefore + 1, window.__confirmCalls - revokeConfirmBefore);
    check("usb: confirm names the device", /Kingston DT/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 60));
    check("usb: revoke marks the row as pending", /กำลังถอน รอเครื่องรับคำสั่ง/.test(text("#usbList")), "");
    check("usb: revoke shows a toast", /ส่งคำสั่งถอน Kingston DT แล้ว/.test(text("#toasts")), text("#toasts").slice(0, 70));
    check("usb: empty hint hidden", $("#usbEmpty").classList.contains("hidden"), $("#usbEmpty").className);
    check("usb: machine without an allow-list says so", /ยังไม่ได้ส่งรายการอนุญาต/.test(text("#usbList")), "");

    // ---- relock (the menu on the lock chip) also drops the decrypted history
    $("#lockChip").click();
    await wait(300);
    const relockBtn = [...document.querySelectorAll("#unlockPop .btn")].find((b) => /ล็อคอีกครั้ง/.test(b.textContent));
    check("relock: menu offers the re-lock button", !!relockBtn);
    if (relockBtn) relockBtn.click();
    await wait(400);
    check("relock: drawer history cache is empty", fleet.historySize() === 0, fleet.historySize());
    check("relock: key is dropped", !fleet.state.key);

    // Fill the cache again, so the sign-out check below cannot pass on an empty cache.
    fleet.state.key = { legacy: null, priv: null };
    openCard("PC-ACCOUNT-01");
    await wait(400);
    clickTab("history");
    await wait(500);
    $("#drawerClose").click();
    await wait(300);

    // ---- sign out (known risk: cardCache lives inside pages/fleet.js now)
    const errBefore = errors.length;
    const histBefore = fleet.historySize();
    $("#signOut").click();
    await wait(600);
    check("sign-out: no JS error", errors.length === errBefore, errors.slice(errBefore).join(" | "));
    check("sign-out: back on the login screen", $("#loginView") && !$("#loginView").classList.contains("hidden"), $("#loginView") && $("#loginView").className);
    check("sign-out: had cached history before", histBefore > 0, histBefore);
    check("sign-out: drawer history cache is empty", fleet.historySize() === 0, fleet.historySize());

    finish();
  }

  function finish() {
    const pre = document.createElement("pre");
    pre.id = "results";
    pre.textContent = JSON.stringify({ checks: out, errors }, null, 1);
    document.body.append(pre);
  }

  run().catch((e) => { errors.push("driver: " + e.message); finish(); });
})();
