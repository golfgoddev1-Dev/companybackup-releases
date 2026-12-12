// Run: node test/test-licenses.mjs
import assert from "node:assert/strict";
import { windowsSupport, licenseIssues, appsToVerify } from "../license-rules.js";

assert.equal(windowsSupport(undefined), null);
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 7 Professional" }).sev, "bad");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 8.1 Pro" }).sev, "bad");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows Server 2012 R2 Standard" }).sev, "bad");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 10 Pro", osBuild: "19045" }).sev, "bad");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 11 Pro", osBuild: "22631" }).sev, "warn");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 11 Pro", osBuild: "10.0.26100" }), null);
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 11 Pro" }), null, "no build -> not flagged");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows Server 2022 Standard" }), null);

const issues = licenseIssues({
  hardware: { osCaption: "Microsoft Windows 10 Home", osBuild: "19045" },
  licenses: [
    { productName: "Office 16, Office16ProPlusR_Grace edition", licenseStatus: "Licensed", licenseCategory: "Permanent" },
    { humanReadableName: "Microsoft Office Word", licenseStatus: "No License", licenseCategory: "No license / no signature" },
    { humanReadableName: "Microsoft Office Word", licenseStatus: "No License", licenseCategory: "No license / no signature" },
    { productName: "Windows(R), Professional edition", licenseStatus: "Licensed", licenseCategory: "Permanent" },
  ],
});
assert.deepEqual(issues.map(i => i.key), ["windows", "license"], "duplicates merged; trial/Grace and healthy licences not flagged");
assert.equal(windowsSupport({ osCaption: "Microsoft Windows 10 Enterprise LTSC 2021", osBuild: "19044" }), null, "LTSC is still supported");
const noOffice = { productName: "Office", licenseStatus: "No License", licenseCategory: "No license / no signature", humanReadableName: "No Office license detected" };
assert.deepEqual(licenseIssues({ licenses: [noOffice], installedSoftware: [{ name: "7-Zip" }] }), [], "placeholder row ignored when Office is not installed");
assert.equal(licenseIssues({ licenses: [noOffice], installedSoftware: [{ name: "Microsoft Office Professional Plus 2019" }] })[0].key, "license");
assert.deepEqual(licenseIssues(undefined), []);
assert.deepEqual(licenseIssues({ hardware: { osCaption: "Microsoft Windows 11 Pro", osBuild: "26200" }, licenses: [] }), []);

const machines = [
  { id: "s2", hostname: "PC-2", data: { installedSoftware: [{ name: "Adobe Acrobat Pro", publisher: "Adobe", requiresLicenseVerification: true }, { name: "7-Zip" }] } },
  { id: "s1", hostname: "PC-1", owner: "แอน", data: { installedSoftware: [{ name: "adobe acrobat pro ", requiresLicenseVerification: true }, { name: "AutoCAD", requiresLicenseVerification: true }] } },
  { id: "s3", hostname: "PC-3", data: undefined },
];
let apps = appsToVerify(machines);
assert.equal(apps.length, 2);
assert.deepEqual(apps[0].machines.map(m => m.hostname), ["PC-1", "PC-2"]);
assert.equal(apps[0].open.length, 2);
assert.equal(apps[1].name, "AutoCAD");

apps = appsToVerify(machines, new Map([["s1|adobe acrobat pro", true], ["s2|adobe acrobat pro", false], ["s1|autocad", true]]));
const acro = apps.find(a => a.key === "adobe acrobat pro");
assert.deepEqual(acro.machines.map(m => m.status), ["licensed", "unlicensed"]);
assert.deepEqual(acro.open.map(m => m.hostname), ["PC-2"], "confirmed-licensed machines leave the open list");
assert.equal(apps.find(a => a.key === "autocad").open.length, 0);
assert.equal(apps[0].key, "adobe acrobat pro", "apps with open machines first");
console.log("test-licenses: all passed");
