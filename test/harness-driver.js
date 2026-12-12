// Drives the real dashboard (loaded with test/harness-mock.js) and writes the results as JSON into
// #results, which test/browser-check.mjs reads from the dumped DOM.
(function () {
  const out = [];
  const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail: detail == null ? "" : String(detail) });
  const $ = (s) => document.querySelector(s);
  const text = (s) => ($(s) ? $(s).textContent : "");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
    const card = [...$("#grid").children].find((c) => /PC-ACCOUNT-01/.test(c.textContent));
    check("drawer: card for SN-1 found", !!card);
    if (card) card.click();
    await wait(400);
    check("drawer: opens", $("#drawer") && $("#drawer").classList.contains("open"), $("#drawer") && $("#drawer").className);
    check("drawer: title is the hostname", text("#dTitle") === "PC-ACCOUNT-01", text("#dTitle"));
    check("drawer: tabs built", $("#dTabs") && $("#dTabs").children.length > 2, $("#dTabs") && $("#dTabs").children.length);
    check("drawer: overview shows specs", /สเปกเครื่อง/.test(text("#dBody")), text("#dBody").slice(0, 60));
    check("drawer: owner form filled", $("#ownerForm") && $("#ownerForm").elements.first_name.value === "สมชาย", $("#ownerForm") && $("#ownerForm").elements.first_name.value);
    const hwTab = [...document.querySelectorAll("#dTabs .tab")].find((b) => b.dataset.key === "hardware");
    if (hwTab) hwTab.click();
    await wait(200);
    check("drawer: hardware tab renders the inventory", /OptiPlex 7090/.test(text("#dBody")), text("#dBody").slice(0, 60));
    const histTab = [...document.querySelectorAll("#dTabs .tab")].find((b) => b.dataset.key === "history");
    if (histTab) histTab.click();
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
    check("usb: revoke button offered", /ถอนออก/.test(text("#usbList")), "");
    check("usb: empty hint hidden", $("#usbEmpty").classList.contains("hidden"), $("#usbEmpty").className);
    check("usb: machine without an allow-list says so", /ยังไม่ได้ส่งรายการอนุญาต/.test(text("#usbList")), "");

    // ---- relock (the menu on the lock chip) also drops the decrypted history
    $("#lockChip").click();
    await wait(300);
    const relockBtn = [...document.querySelectorAll("#unlockPop .btn")].find((b) => /ล็อคอีกครั้ง/.test(b.textContent));
    check("relock: menu offers the re-lock button", !!relockBtn);
    check("relock: cache holds history before", fleet.historySize() === 1, fleet.historySize());
    if (relockBtn) relockBtn.click();
    await wait(400);
    check("relock: drawer history cache is empty", fleet.historySize() === 0, fleet.historySize());
    check("relock: key is dropped", !fleet.state.key);

    // Fill the cache again, so the sign-out check below cannot pass on an empty cache.
    fleet.state.key = { legacy: null, priv: null };
    const card2 = [...$("#grid").children].find((c) => /PC-ACCOUNT-01/.test(c.textContent));
    if (card2) card2.click();
    await wait(400);
    const histTab2 = [...document.querySelectorAll("#dTabs .tab")].find((b) => b.dataset.key === "history");
    if (histTab2) histTab2.click();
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
