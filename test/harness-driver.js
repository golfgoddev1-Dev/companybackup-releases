// Drives the real dashboard (loaded with test/harness-mock.js) and writes the results as JSON into
// #results, which test/browser-check.mjs reads from the dumped DOM.
// The checks live in test/harness/*-checks.js, one file per page; they run in the order below, which
// is the order a user meets them (unlock the drawer first, leave through sign-out last).
(function () {
  const out = [];
  const errors = [];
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
  // Switch to one of the nav pages and say whether it came up.
  const openPage = async (page, id) => {
    document.querySelector(`.page-nav .chip[data-page="${page}"]`).click();
    await wait(600);
    return !$(id).classList.contains("hidden");
  };

  window.addEventListener("error", (e) => errors.push(String(e.message)));
  window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String(e.reason && String(e.reason.message || e.reason))));

  // What the dashboard would show after a scan on three machines.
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

  const ctx = { $, text, wait, check, errors, openCard, clickTab, openPage, inventory };
  const PAGES = ["fleet", "drawer", "export", "import", "pdf", "alerts", "usb", "licences", "checkup", "scan", "emails", "keyboard", "relock", "signout", "errors"];

  async function run() {
    await wait(2500); // app.js: getSession -> showApp -> refresh
    ctx.fleet = window.__fleet;
    check("app started (window.__fleet present)", !!ctx.fleet);
    if (!ctx.fleet) return finish();
    for (const name of PAGES) {
      const { run: runPage } = await import(`./harness/${name}-checks.js`);
      await runPage(ctx);
    }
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
