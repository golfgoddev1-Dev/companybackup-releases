// Browser port of ITAssetChecker's Export/ExcelExporter.cs: same sheets, headers, cell text,
// styles and XML, so a file exported from the dashboard matches one exported on the PC.
// Keep the two in sync — xlsx-check.mjs (scratch test) compares them part by part.
// Also holds a tiny ZIP writer (an .xlsx is a ZIP) so no third-party library sees the data.

// ---- AssetData -> sheets (mirrors ExcelExporter.Export) --------------------------------------
// Upload JSON is camelCase ("gpUs", "iPv4"...); look names up case-insensitively instead.
function pick(obj, name) {
  if (obj == null) return undefined;
  if (name in obj) return obj[name];
  const lower = name.toLowerCase();
  for (const k of Object.keys(obj)) if (k.toLowerCase() === lower) return obj[k];
  return undefined;
}
const str = v => (v == null ? "" : String(v));
const R = (...cells) => cells.map(str);
const list = (obj, name) => pick(obj, name) ?? [];
const yesNo = v => (v ? "Yes" : "No");
const fixed = (v, digits) => Number(v ?? 0).toFixed(digits);

export function assetSheets(data) {
  const hw = pick(data, "Hardware") ?? {};
  const h = n => pick(hw, n);
  const sheets = [];

  sheets.push(["Summary", [
    R("Property", "Value"),
    R("Computer Name", h("ComputerName")),
    R("Manufacturer", h("Manufacturer")),
    R("Model", h("Model")),
    R("BIOS Serial", h("BIOSSerial")),
    R("OS", h("OSCaption")),
    R("OS Version", h("OSVersion")),
    R("OS Build", h("OSBuild")),
    R("CPU", h("CPUName")),
    R("CPU Cores", h("CPUCores") ?? 0),
    R("CPU Threads", h("CPUThreads") ?? 0),
    R("GPU(s)", list(hw, "GPUs").join("; ")),
    R("Physical Disks", list(hw, "PhysicalDisks").join("; ")),
    R("Total RAM", h("TotalRAM")),
  ]]);

  sheets.push(["Disks", [R("Drive", "Label", "FileSystem", "Total GB", "Used GB", "Free GB", "Free %"),
    ...list(data, "Disks").map(d => R(pick(d, "DriveLetter"), pick(d, "Label"), pick(d, "FileSystem"),
      fixed(pick(d, "TotalGB"), 2), fixed(pick(d, "UsedGB"), 2), fixed(pick(d, "FreeGB"), 2), fixed(pick(d, "FreePercent"), 1)))]]);

  sheets.push(["Network", [R("Connection", "MAC", "Status", "IPv4", "Subnet", "Gateway", "DHCP", "DHCP Server", "DNS"),
    ...list(data, "NetworkAdapters").map(n => R(pick(n, "ConnectionName"), pick(n, "MACAddress"), pick(n, "Status"),
      pick(n, "IPv4"), pick(n, "SubnetMask"), pick(n, "Gateway"), yesNo(pick(n, "DHCPEnabled")), pick(n, "DHCPServer"), pick(n, "DNSServers")))]]);

  sheets.push(["Installed Software", [R("Name", "Version", "Publisher", "Install Date", "License Required"),
    ...list(data, "InstalledSoftware").map(s => R(pick(s, "Name"), pick(s, "Version"), pick(s, "Publisher"),
      pick(s, "InstallDate"), yesNo(pick(s, "RequiresLicenseVerification"))))]]);

  sheets.push(["Licenses", [R("Product", "Human-Readable Name", "Category", "Status", "Channel", "Partial Key"),
    ...list(data, "Licenses").map(l => R(pick(l, "ProductName"), pick(l, "HumanReadableName"), pick(l, "LicenseCategory"),
      pick(l, "LicenseStatus"), pick(l, "Channel"), pick(l, "PartialProductKey")))]]);

  sheets.push(["Email Accounts", [R("Source", "Windows User", "Email", "Service"),
    ...list(data, "EmailAccounts").map(e => R(pick(e, "Source"), pick(e, "WindowsUser"), pick(e, "Email"), pick(e, "Service")))]]);

  sheets.push(["Local Users", [R("Name", "Full Name", "Enabled", "Admin", "Last Logon", "Password Required", "Description", "Password Last Set", "Is Current User"),
    ...list(data, "LocalUsers").map(u => R(pick(u, "Name"), pick(u, "FullName"), yesNo(pick(u, "Enabled")), yesNo(pick(u, "IsAdmin")),
      pick(u, "LastLogon"), yesNo(pick(u, "PasswordRequired")), pick(u, "Description"), pick(u, "PasswordLastSet"), pick(u, "IsCurrentUser")))]]);

  const s = pick(data, "Security") ?? {};
  const g = n => pick(s, n);
  const enabled = v => (v ? "Enabled" : "Disabled");
  sheets.push(["Security", [
    R("Property", "Value"),
    R("Firewall (Domain)", g("FirewallDomain")),
    R("Firewall (Private)", g("FirewallPrivate")),
    R("Firewall (Public)", g("FirewallPublic")),
    R("Defender Real-Time", enabled(g("DefenderRealTime"))),
    R("Defender Signatures", g("DefenderSignatureVersion")),
    R("Defender Last Full Scan", g("DefenderLastFullScan")),
    R("Latest Hotfix", g("LatestHotfix")),
    R("UAC", enabled(g("UACEnabled"))),
    R("RDP", enabled(g("RDPEnabled"))),
    ...list(s, "BitLocker").map(b => R(`BitLocker ${str(pick(b, "DriveLetter"))}`, `${str(pick(b, "ProtectionStatus"))} (${str(pick(b, "EncryptionMethod"))})`)),
    R("UAC Standard User Prompt", g("UacStandardUserPrompt")),
    R("UAC Admin Prompt", g("UacAdminPrompt")),
    R("UAC Enabled (EnableLUA)", g("UacEnableLua")),
    R("Current User Is Admin", g("CurrentUserIsAdmin")),
    R("Enabled Admin Accounts With Password", g("EnabledAdminAccountsWithPassword")),
    R("Enabled Standard Accounts", g("EnabledStandardAccounts")),
    R("Collector Version", g("CollectorVersion")),
    R("Collected At", g("CollectedAt")),
  ]]);

  sheets.push(["Startup Programs", [R("Name", "Command", "Location", "User"),
    ...list(data, "StartupPrograms").map(p => R(pick(p, "Name"), pick(p, "Command"), pick(p, "Location"), pick(p, "User")))]]);

  sheets.push(["Risks", [R("Category", "Path", "Detail"),
    ...list(data, "Risks").map(r => R(pick(r, "Category"), pick(r, "Path"), pick(r, "Detail")))]]);

  return sheets;
}

// ---- sheets -> .xlsx parts (mirrors ExcelExporter.WriteXlsx) ---------------------------------
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
function colName(i) {
  let r = "";
  while (i >= 0) { r = String.fromCharCode(65 + (i % 26)) + r; i = Math.floor(i / 26) - 1; }
  return r;
}
const STYLES = XML +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  'mc:Ignorable="x14ac" ' +
  'xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac">' +
  '<fonts count="2" x14ac:knownFonts="1">' +
  '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
  '</fonts>' +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF4472C4"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="1">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>' +
  '</cellStyleXfs>' +
  '<cellXfs count="2">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1">' +
  '<cellStyle name="Normal" xfId="0" builtinId="0"/>' +
  '</cellStyles>' +
  '<dxfs count="0"/>' +
  '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>' +
  '</styleSheet>';

export function xlsxParts(sheets) {
  const parts = [];
  let ct = XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>';
  sheets.forEach((_, i) => { ct += `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`; });
  parts.push(["[Content_Types].xml", ct + "</Types>"]);

  parts.push(["_rels/.rels", XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>"]);

  let rels = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
  let rId = 1;
  sheets.forEach((_, i) => { rels += `<Relationship Id="rId${rId++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`; });
  rels += `<Relationship Id="rId${rId++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  rels += `<Relationship Id="rId${rId++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`;
  parts.push(["xl/_rels/workbook.xml.rels", rels + "</Relationships>"]);

  const strings = [], index = new Map();
  for (const [, rows] of sheets) for (const row of rows) for (const cell of row) {
    if (!index.has(cell)) { index.set(cell, strings.length); strings.push(cell); }
  }
  let ss = XML + `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">`;
  for (const s of strings) ss += `<si><t xml:space="preserve">${esc(s)}</t></si>`;
  parts.push(["xl/sharedStrings.xml", ss + "</sst>"]);

  parts.push(["xl/styles.xml", STYLES]);

  let wb = XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
  sheets.forEach(([name], i) => { wb += `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`; });
  parts.push(["xl/workbook.xml", wb + "</sheets></workbook>"]);

  sheets.forEach(([, rows], si) => {
    const colCount = rows.length ? rows[0].length : 1;
    const rowCount = rows.length;
    const lastCol = colName(colCount - 1);
    let ws = XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
    ws += `<dimension ref="A1:${lastCol}${rowCount}"/>`;
    ws += '<sheetViews><sheetView workbookViewId="0">' +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' +
      "</sheetView></sheetViews>";
    ws += '<sheetFormatPr defaultRowHeight="15"/>';
    ws += "<cols>";
    for (let c = 0; c < colCount; c++) {
      let maxLen = 8;
      for (const row of rows) if (c < row.length && row[c].length > maxLen) maxLen = row[c].length;
      ws += `<col min="${c + 1}" max="${c + 1}" width="${Math.min(maxLen + 2, 60)}" customWidth="1"/>`;
    }
    ws += "</cols><sheetData>";
    rows.forEach((row, r) => {
      ws += `<row r="${r + 1}" spans="1:${colCount}">`;
      row.forEach((cell, c) => {
        ws += r === 0
          ? `<c r="${colName(c)}${r + 1}" t="s" s="1"><v>${index.get(cell)}</v></c>`
          : `<c r="${colName(c)}${r + 1}" t="s"><v>${index.get(cell)}</v></c>`;
      });
      ws += "</row>";
    });
    ws += "</sheetData>";
    if (rowCount > 1) ws += `<autoFilter ref="A1:${lastCol}${rowCount}"/>`;
    parts.push([`xl/worksheets/sheet${si + 1}.xml`, ws + "</worksheet>"]);
  });
  return parts;
}

export async function assetXlsx(data) {
  const utf8 = new TextEncoder();
  return zip(xlsxParts(assetSheets(data)).map(([name, xml]) => ({ name, data: utf8.encode(xml) })), { deflate: true });
}

// ---- Import feature: an Owner sheet (not part of the real ITAssetChecker export) appended to a
// blank asset-sheet set, used only for the downloadable template and for reading it back. --------
export function ownerSheet(owner = {}) {
  const o = n => str(pick(owner, n));
  return ["Owner", [
    R("Property", "Value"),
    R("First Name", o("FirstName")),
    R("Last Name", o("LastName")),
    R("Nickname", o("Nickname")),
    R("Department", o("Department")),
    R("Job Title", o("JobTitle")),
  ]];
}

export function templateSheets() {
  return [...assetSheets({}), ownerSheet({})];
}

export async function templateXlsx() {
  const utf8 = new TextEncoder();
  return zip(xlsxParts(templateSheets()).map(([name, xml]) => ({ name, data: utf8.encode(xml) })), { deflate: true });
}

// ---- minimal ZIP reader: unzip() reads entries written either by zip() above or by real
// Excel/LibreOffice (which the user will have used to fill in and re-save the template) ---------
async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("เบราว์เซอร์นี้เปิดไฟล์ Excel แบบนี้ไม่ได้ (ไม่รองรับ DecompressionStream)");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** bytes of a .xlsx/.zip -> Map<entryName, Uint8Array> of each part's uncompressed bytes. */
export async function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let p = bytes.length - 22; p >= 0 && p >= bytes.length - 22 - 0xffff; p--) {
    if (dv.getUint32(p, true) === 0x06054b50) { eocd = p; break; }
  }
  if (eocd < 0) throw new Error("ไม่ใช่ไฟล์ .xlsx ที่ถูกต้อง (หา End Of Central Directory ไม่เจอ)");
  const entryCount = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let i = 0; i < entryCount; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = new TextDecoder("utf-8").decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = dv.getUint16(localOffset + 26, true);
    const lExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    out.set(name, method === 8 ? await inflateRaw(raw) : raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function xmlDoc(bytes) {
  return new DOMParser().parseFromString(new TextDecoder("utf-8").decode(bytes), "application/xml");
}

function sharedStringsOf(files) {
  const f = files.get("xl/sharedStrings.xml");
  if (!f) return [];
  const doc = xmlDoc(f);
  return [...doc.getElementsByTagName("si")].map(si => {
    const direct = si.querySelector(":scope > t");
    return direct ? direct.textContent : [...si.getElementsByTagName("t")].map(t => t.textContent).join("");
  });
}

function colIndexOf(ref) {
  const m = /^([A-Z]+)/.exec(ref);
  let n = 0;
  for (const c of m[1]) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(bytes, sharedStrings) {
  const doc = xmlDoc(bytes);
  const rows = [];
  for (const rowEl of doc.getElementsByTagName("row")) {
    const row = [];
    for (const c of rowEl.getElementsByTagName("c")) {
      const ref = c.getAttribute("r") || "";
      const idx = ref ? colIndexOf(ref) : row.length;
      const t = c.getAttribute("t");
      let v = "";
      if (t === "s") { const vEl = c.getElementsByTagName("v")[0]; v = vEl ? (sharedStrings[+vEl.textContent] ?? "") : ""; }
      else if (t === "inlineStr") { const isEl = c.getElementsByTagName("is")[0]; v = isEl ? [...isEl.getElementsByTagName("t")].map(t => t.textContent).join("") : ""; }
      else { const vEl = c.getElementsByTagName("v")[0]; v = vEl ? vEl.textContent : ""; }
      while (row.length < idx) row.push("");
      row[idx] = v;
    }
    rows.push(row);
  }
  return rows;
}

/** bytes of a filled-in template (.xlsx) -> [[sheetName, rows:string[][]], ...] in workbook order. */
export async function parseXlsx(bytes) {
  const files = await unzip(bytes);
  const wbDoc = xmlDoc(files.get("xl/workbook.xml"));
  const relsDoc = files.has("xl/_rels/workbook.xml.rels") ? xmlDoc(files.get("xl/_rels/workbook.xml.rels")) : null;
  const relTarget = new Map();
  if (relsDoc) for (const r of relsDoc.getElementsByTagName("Relationship")) relTarget.set(r.getAttribute("Id"), r.getAttribute("Target"));
  const shared = sharedStringsOf(files);
  const sheets = [];
  for (const sheetEl of wbDoc.getElementsByTagName("sheet")) {
    const name = sheetEl.getAttribute("name");
    const rId = sheetEl.getAttribute("r:id") || sheetEl.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const target = (relTarget.get(rId) || "").replace(/^\/?xl\//, "");
    const bytesForSheet = files.get(`xl/${target}`) || files.get(target);
    sheets.push([name, bytesForSheet ? sheetRows(bytesForSheet, shared) : []]);
  }
  return sheets;
}

function findSheet(sheets, name) {
  const s = sheets.find(([n]) => n.trim().toLowerCase() === name.toLowerCase());
  return s ? s[1] : [];
}
function propMap(rows) {
  const m = new Map();
  for (const row of rows.slice(1)) if (row[0]) m.set(row[0].trim(), row[1] ?? "");
  return m;
}
function listRows(rows) {
  const header = rows[0] || [];
  return rows.slice(1).filter(r => r.some(c => c !== "")).map(r => Object.fromEntries(header.map((hd, i) => [hd, r[i] ?? ""])));
}

export function ownerFromSheets(sheets) {
  const m = propMap(findSheet(sheets, "Owner"));
  return {
    firstName: (m.get("First Name") || "").trim(), lastName: (m.get("Last Name") || "").trim(),
    nickname: (m.get("Nickname") || "").trim(), department: (m.get("Department") || "").trim(),
    jobTitle: (m.get("Job Title") || "").trim(),
  };
}

/** Reverse of assetSheets(): sheet rows (from a filled-in template) -> AssetData-shaped object,
    keys camelCased to match what the dashboard reads from a decrypted payload (app.js: x.cpuName,
    x.totalRAM, x.biosSerial, ...). Numbers default to 0; text defaults to "". */
export function sheetsToAsset(sheets) {
  const sm = propMap(findSheet(sheets, "Summary"));
  const g = k => (sm.get(k) || "").trim();
  const num = v => Number(v) || 0;
  const yes = v => (v || "").trim().toLowerCase() === "yes";

  const disks = listRows(findSheet(sheets, "Disks")).map(r => ({
    driveLetter: r["Drive"] || "", label: r["Label"] || "", fileSystem: r["FileSystem"] || "",
    totalGB: num(r["Total GB"]), usedGB: num(r["Used GB"]), freeGB: num(r["Free GB"]), freePercent: num(r["Free %"]),
  }));

  const networkAdapters = listRows(findSheet(sheets, "Network")).map(r => ({
    connectionName: r["Connection"] || "", macAddress: r["MAC"] || "", status: r["Status"] || "",
    iPv4: r["IPv4"] || "", subnetMask: r["Subnet"] || "", gateway: r["Gateway"] || "",
    dhcpEnabled: yes(r["DHCP"]), dhcpServer: r["DHCP Server"] || "", dnsServers: r["DNS"] || "",
  }));

  const installedSoftware = listRows(findSheet(sheets, "Installed Software")).map(r => ({
    name: r["Name"] || "", version: r["Version"] || "", publisher: r["Publisher"] || "",
    installDate: r["Install Date"] || "", requiresLicenseVerification: yes(r["License Required"]),
  }));

  const licenses = listRows(findSheet(sheets, "Licenses")).map(r => ({
    productName: r["Product"] || "", humanReadableName: r["Human-Readable Name"] || "", licenseCategory: r["Category"] || "",
    licenseStatus: r["Status"] || "", channel: r["Channel"] || "", partialProductKey: r["Partial Key"] || "",
  }));

  const emailAccounts = listRows(findSheet(sheets, "Email Accounts")).map(r => ({
    source: r["Source"] || "", windowsUser: r["Windows User"] || "", email: r["Email"] || "", service: r["Service"] || "",
  }));

  const localUsers = listRows(findSheet(sheets, "Local Users")).map(r => ({
    name: r["Name"] || "", fullName: r["Full Name"] || "", enabled: yes(r["Enabled"]), isAdmin: yes(r["Admin"]),
    lastLogon: r["Last Logon"] || "", passwordRequired: yes(r["Password Required"]), description: r["Description"] || "",
    passwordLastSet: r["Password Last Set"] || "", isCurrentUser: r["Is Current User"] || "",
  }));

  const sm2 = propMap(findSheet(sheets, "Security"));
  const sg = k => (sm2.get(k) || "").trim();
  const enabled = v => v.trim().toLowerCase() === "enabled";
  // shortcut: BitLocker's per-drive rows use a dynamic "BitLocker <drive>" property name, so they
  // aren't reconstructed from a manual sheet here; a real re-scan fills bitLocker[] in normally.
  const security = {
    firewallDomain: sg("Firewall (Domain)"), firewallPrivate: sg("Firewall (Private)"), firewallPublic: sg("Firewall (Public)"),
    defenderRealTime: enabled(sg("Defender Real-Time")), defenderSignatureVersion: sg("Defender Signatures"),
    defenderLastFullScan: sg("Defender Last Full Scan"), bitLocker: [],
    latestHotfix: sg("Latest Hotfix"), uacEnabled: enabled(sg("UAC")), rdpEnabled: enabled(sg("RDP")),
    uacStandardUserPrompt: sg("UAC Standard User Prompt"), uacAdminPrompt: sg("UAC Admin Prompt"),
    uacEnableLua: sg("UAC Enabled (EnableLUA)"), currentUserIsAdmin: sg("Current User Is Admin"),
    enabledAdminAccountsWithPassword: sg("Enabled Admin Accounts With Password"), enabledStandardAccounts: sg("Enabled Standard Accounts"),
    collectorVersion: sg("Collector Version") || "manual-import", collectedAt: sg("Collected At") || new Date().toISOString(),
  };

  const startupPrograms = listRows(findSheet(sheets, "Startup Programs")).map(r => ({
    name: r["Name"] || "", command: r["Command"] || "", location: r["Location"] || "", user: r["User"] || "",
  }));

  const risks = listRows(findSheet(sheets, "Risks")).map(r => ({
    category: r["Category"] || "", path: r["Path"] || "", detail: r["Detail"] || "",
  }));

  const gpuList = s => (s ? s.split(";").map(x => x.trim()).filter(Boolean) : []);
  return {
    hardware: {
      computerName: g("Computer Name"), manufacturer: g("Manufacturer"), model: g("Model"), biosSerial: g("BIOS Serial"),
      osCaption: g("OS"), osVersion: g("OS Version"), osBuild: g("OS Build"), cpuName: g("CPU"),
      cpuCores: num(g("CPU Cores")), cpuThreads: num(g("CPU Threads")),
      gpUs: gpuList(g("GPU(s)")), physicalDisks: gpuList(g("Physical Disks")), totalRAM: g("Total RAM"),
    },
    disks, networkAdapters, installedSoftware, licenses, emailAccounts, localUsers, security, startupPrograms, risks,
    log: [],
  };
}

// ---- minimal ZIP writer -----------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function deflateRaw(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** entries: [{ name, data: Uint8Array }] -> ZIP bytes. deflate: compress where supported. */
export async function zip(entries, { deflate = false } = {}) {
  const utf8 = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks = [], central = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = utf8.encode(name);
    const compressed = deflate ? await deflateRaw(data) : null;
    const method = compressed ? 8 : 0;
    const body = compressed ?? data;
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names (Thai hostnames)
    local.setUint16(8, method, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, body);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, method, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, body.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);

    offset += 30 + nameBytes.length + body.length;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);

  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}
