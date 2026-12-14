// Run: node test/test-xlsx.mjs   (or npm test)
// xlsx.js is a hand port of ITAssetChecker's ExcelExporter.cs, and a broken file only shows up when
// Excel refuses to open it. This pins the package structure, the shared-string escaping and the
// zip/unzip round trip, so a change here cannot silently break the export.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { assetSheets, ownerSheet, templateSheets, xlsxParts, zip, unzip, templateXlsx } from "../xlsx.js";

const utf8 = new TextEncoder();

// ---- sheet shape ------------------------------------------------------------------------------
const sheets = templateSheets();
assert.deepEqual(sheets[0][0], "Summary", "first sheet is the same Summary sheet ExcelExporter writes");
assert.deepEqual(sheets.at(-1)[0], "Owner", "template appends an Owner sheet");
assert.ok(sheets.length > 2, "asset sheets plus Owner");
for (const [name, rows] of sheets) {
  assert.equal(typeof name, "string");
  assert.ok(Array.isArray(rows) && rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string")), `${name}: rows are string[][]`);
}

const owner = ownerSheet({ firstName: "สมชาย", lastName: "ใจดี" });
assert.deepEqual(owner[0], "Owner");
assert.deepEqual(owner[1][0], ["Property", "Value"]);
assert.deepEqual(owner[1][1], ["First Name", "สมชาย"]);
assert.deepEqual(owner[1][2], ["Last Name", "ใจดี"]);

// ---- package parts ----------------------------------------------------------------------------
const parts = xlsxParts(sheets);
const names = parts.map(([n]) => n);
for (const required of ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml"]) {
  assert.ok(names.includes(required), `missing part ${required}`);
}
const sheetParts = names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
assert.equal(sheetParts.length, sheets.length, "one worksheet part per sheet");
assert.equal(new Set(names).size, names.length, "no duplicate part names");

const workbook = parts.find(([n]) => n === "xl/workbook.xml")[1];
for (const [name] of sheets) assert.ok(workbook.includes(`name="${name}"`), `workbook.xml lists ${name}`);
const contentTypes = parts.find(([n]) => n === "[Content_Types].xml")[1];
assert.ok(contentTypes.includes("spreadsheetml.sheet.main+xml"));

// Thai text survives, and XML special characters are escaped.
const thaiParts = xlsxParts([ownerSheet({ firstName: "สมชาย", department: "ฝ่ายไอที" })]);
const shared = thaiParts.find(([n]) => n === "xl/sharedStrings.xml")[1];
assert.ok(shared.includes("สมชาย") && shared.includes("ฝ่ายไอที"), "Thai text in sharedStrings (UTF-8)");
const exotic = xlsxParts([["S", [["A&B <C> \"D\""]]]]).find(([n]) => n === "xl/sharedStrings.xml")[1];
assert.ok(exotic.includes("A&amp;B &lt;C&gt;"), exotic);
assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(exotic), "no bare ampersand left in the XML");

// ---- zip round trip ---------------------------------------------------------------------------
const entries = parts.map(([name, xml]) => ({ name, data: utf8.encode(xml) }));
const packed = await zip(entries, { deflate: true });
const back = await unzip(packed);
assert.equal(back.size, entries.length, "every part comes back");
for (const [name, xml] of parts) {
  assert.equal(new TextDecoder().decode(back.get(name)), xml, `${name} round-trips byte for byte`);
}

// The real export path (templateXlsx deflates and writes a zip) gives the same parts.
const file = await templateXlsx();
assert.ok(file.length > 0 && file[0] === 0x50 && file[1] === 0x4b, "starts with the ZIP magic 'PK'");
assert.equal((await unzip(file)).size, parts.length);

// ---- golden file: every part of one machine's .xlsx, byte for byte ---------------------------
// One row per list and camelCase keys, like the upload JSON the dashboard decrypts. ExcelExporter.cs
// writes these parts from the same data, so this file is what a change to xlsx.js must not alter by
// accident: a renamed header, a reordered column or a changed attribute shows up as a diff here.
// After a real change to the format, re-check the same sample against the C# exporter and then run
// `node test/test-xlsx.mjs --update` to accept the new output.
const SAMPLE = {
  Hardware: {
    ComputerName: "PC-การเงิน-01", Manufacturer: "Dell Inc.", Model: "OptiPlex 7090", BIOSSerial: "ABC1234",
    OSCaption: "Microsoft Windows 11 Pro", OSVersion: "10.0.22631", OSBuild: "22631.4317",
    CPUName: "Intel(R) Core(TM) i5-11400", CPUCores: 6, CPUThreads: 12,
    GPUs: ["Intel UHD Graphics 730"], PhysicalDisks: ["Samsung SSD 512GB"], TotalRAM: "16 GB",
  },
  Disks: [{ DriveLetter: "C:", Label: "System", FileSystem: "NTFS", TotalGB: 476.94, UsedGB: 212.3456, FreeGB: 264.6, FreePercent: 55.47 },
    { DriveLetter: "D:", TotalGB: 1907.73, UsedGB: 1500 }], // a second row: row numbers, and a missing Label/FileSystem/Free %
  NetworkAdapters: [{ ConnectionName: "Ethernet", MACAddress: "AA:BB:CC:DD:EE:01", Status: "Up", IPv4: "10.0.0.15",
    SubnetMask: "255.255.255.0", Gateway: "10.0.0.1", DHCPEnabled: true, DHCPServer: "10.0.0.1", DNSServers: "10.0.0.1, 8.8.8.8" }],
  InstalledSoftware: [{ Name: "Microsoft 365 Apps", Version: "16.0.17928", Publisher: "Microsoft Corporation",
    InstallDate: "2024-03-05", RequiresLicenseVerification: true }],
  Licenses: [{ ProductName: "Windows", HumanReadableName: "Windows 11 Pro", LicenseCategory: "Operating System",
    LicenseStatus: "Licensed", Channel: "OEM", PartialProductKey: "XXXXX" }],
  EmailAccounts: [{ Source: "Outlook", WindowsUser: "somchai.j", Email: "somchai.j@example.co.th", Service: "Microsoft 365" }],
  LocalUsers: [{ Name: "somchai.j", FullName: "สมชาย ใจดี", Enabled: true, IsAdmin: false, LastLogon: "2024-10-01 09:12",
    PasswordRequired: true, Description: "พนักงานการเงิน", PasswordLastSet: "2024-08-12 13:00", IsCurrentUser: true }],
  Security: {
    FirewallDomain: true, FirewallPrivate: true, FirewallPublic: false, DefenderRealTime: true,
    DefenderSignatureVersion: "1.415.12.0", DefenderLastFullScan: "2024-10-01 02:00", LatestHotfix: "KB5043145",
    UACEnabled: true, RDPEnabled: false, BitLocker: [{ DriveLetter: "C:", ProtectionStatus: "On", EncryptionMethod: "XtsAes256" }],
    UacStandardUserPrompt: "Prompt for consent", UacAdminPrompt: "Prompt for credentials", UacEnableLua: 1,
    CurrentUserIsAdmin: false, EnabledAdminAccountsWithPassword: 1, EnabledStandardAccounts: 3,
    CollectorVersion: "1.4.0", CollectedAt: "2024-10-01T09:20:00+07:00",
  },
  StartupPrograms: [{ Name: "OneDrive", Command: "\"C:\\Program Files\\OneDrive\\OneDrive.exe\" /background", Location: "HKCU Run", User: "somchai.j" }],
  Risks: [{ Category: "Defender", Path: "C:\\Temp", Detail: "ปิดการป้องกัน" }],
};

const goldenFile = new URL("./fixtures/xlsx-golden.json", import.meta.url);
// Each part is stored as an array split in front of every "<", so a diff shows one XML element per
// line instead of one long line per part. join() gives back the exact string.
const splitTags = (xml) => xml.split(/(?=<)/);
const assetParts = Object.fromEntries(xlsxParts(assetSheets(SAMPLE)));
if (process.argv.includes("--update")) {
  writeFileSync(goldenFile, JSON.stringify(Object.fromEntries(Object.entries(assetParts).map(([n, xml]) => [n, splitTags(xml)])), null, 2) + "\n");
  console.log("test-xlsx: golden file written — check the diff before committing");
} else {
  // A part added or removed is a format change too, so the part list must match as well.
  const golden = JSON.parse(readFileSync(goldenFile, "utf8"));
  assert.deepEqual(Object.keys(assetParts), Object.keys(golden), "an .xlsx part was added or removed");
  // Part by part, so a failure names the part and quotes only the characters around the change.
  for (const [name, chunks] of Object.entries(golden)) {
    const want = chunks.join(""), got = assetParts[name];
    if (got === want) continue;
    let at = 0;
    while (got[at] === want[at]) at++; // stops at the first character only one side has
    const near = (s) => s.slice(Math.max(0, at - 40), at + 40);
    assert.equal(near(got), near(want),
      `${name} differs from test/fixtures/xlsx-golden.json at character ${at} — compare it with ExcelExporter.cs (--update accepts the change)`);
  }
}

console.log("test-xlsx: all passed");
