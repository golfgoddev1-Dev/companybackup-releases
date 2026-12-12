// Licence page: the summary counts (worked out from the decrypted inventories), and confirming one
// licence — the only write this page makes. This file fills all three inventories itself, so the
// numbers below do not depend on what another check file left behind.
export async function run({ $, text, check, wait, fleet, inventory, openPage }) {
  // A clean Windows 11: build 26100 is the oldest that still gets updates.
  const clean = () => {
    const data = inventory("Windows 11 Pro", "somchai");
    data.hardware.osVersion = "10.0.26100";
    data.hardware.osBuild = "26100";
    return data;
  };
  // SN-1 needs a look: Windows 7 is out of support, and an app asks for a licence check.
  const risky = inventory("Windows 7 Professional", "สมชาย");
  risky.installedSoftware = [{ name: "Adobe Acrobat Pro", publisher: "Adobe", requiresLicenseVerification: true }];

  // Versions match computers.updated_at, so the next poll keeps these entries.
  fleet.state.inv.set("SN-1", { data: risky, version: "v1" });
  fleet.state.inv.set("SN-2", { data: clean(), version: "v2" });
  fleet.state.inv.set("SN-3", { data: clean(), version: "v3" });

  check("licences: page visible", await openPage("licenses", "#licensesPage"), $("#licensesPage").className);
  check("licences: summary counts 1 machine, 1 Windows issue and 1 app",
    text("#licensesSummary").trim() === "1 เครื่องมีปัญหา · Windows หมดซัพพอร์ต 1 เครื่อง · โปรแกรมที่ยังต้องตรวจลิขสิทธิ์ 1 รายการ",
    text("#licensesSummary"));

  document.querySelector("#licensesList button.checkup-day").click(); // open the app section
  await wait(300);
  const okBtn = [...document.querySelectorAll("#licensesList .btn")].find((b) => b.textContent.trim() === "มีลิขสิทธิ์");
  if (okBtn) okBtn.click();
  await wait(400);
  const sent = window.__lastWrite || {};
  check("licences: confirming a licence saves it for that machine",
    sent.table === "software_licenses" && sent.op === "upsert" && sent.payload.machine_id === "SN-1" && sent.payload.licensed === true,
    JSON.stringify(sent.payload));
}
