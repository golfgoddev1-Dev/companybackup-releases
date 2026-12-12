// "Import" feature: load historical machines from the downloadable .xlsx template (same sheets
// as ITAssetChecker's real export, plus an Owner sheet) and report them through the same
// report_computer RPC the live scanner uses — so an imported machine behaves exactly like a
// scanned one (same table, same upsert-by-machine_id, same history snapshots).
import { parseXlsx, sheetsToAsset, ownerFromSheets } from "./xlsx.js";
import { encryptV2, importPublicKey } from "./crypto-v2.js";

// Non-secret: an RSA public key only encrypts; only whoever holds the matching private key can
// decrypt on the dashboard. Same value as every PC's publish-usb/config.json EncryptionPublicKey.
const PUBLIC_KEY_B64 =
  "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAw92Y7s7eQGad7ABu79MdkRybLGtxa/t1bJzEKOVIH5L4u3u6O6gTWLZngQzHITiReyGBQb+oAQmzH/0MroQUpDblpiyI75O9BX3PpfD3nlUgEgx6GM7eMrCXp2ld9/2jIVop+EkB7tQyLxgCdM8ZwSvs5eKS31PyH7gynDaCGXmk0i2fQK/jkvKLlmUNnt+W8620y+0mzmtEnGZFpmqMP+jO1DSmXTK3KQos/DknlBP7l95iqaf3E1swtBVhC0M0AaZtMFwiUc5mQ/31vYwJnVrBceucNl2QRbWvrhCDPVUftfn3MA+iLSJ+rufCX9fjyri2aXeE3AlhDIXemo/NU7e4oSpM/6IW2Ubxh96xcs8FSNs/7qf8I0Rhw80pUqLZbZxya1aM4bRR5FgVWxLWVGCtJYYpq+XndFn9rfqug+zdduXTPFve9qwVsQ9DNNUyuuxq3XQg7NPh6qL6N7KmnIH9JZ+ZsvyWEDr9kxmFKirpYDrn1ddrfYeehy0G6gCdAgMBAAE=";

// MUST stay identical to ITAssetChecker/Export/MachineId.cs (and UsbGuard's own copy).
const JUNK_SERIALS = [
  "To be filled by O.E.M.", "Default string", "System Serial Number", "Not Specified",
  "Not Applicable", "None", "Invalid", "Serial Number", "Chassis Serial Number",
  "Base Board Serial Number", "123456789", "0123456789",
];
function isUsableSerial(serial) {
  const s = (serial || "").trim();
  if (s.length < 4) return false;
  if ([...s].every(c => c === s[0])) return false;
  return !JUNK_SERIALS.some(j => j.toLowerCase() === s.toLowerCase());
}

// No MachineGuid for a manually-entered machine, so the fallback is the hostname — matches
// MachineId.Choose(biosSerial, machineGuid, hostname) with machineGuid empty.
export function machineIdOf(hardware) {
  return isUsableSerial(hardware.biosSerial) ? hardware.biosSerial.trim() : (hardware.computerName || "").trim();
}

// Mirrors SupabaseExporter.Fingerprint exactly (order-independent hash of RAM + disk sizes + software).
export async function fingerprintOf(data) {
  const parts = ["ram:" + (data.hardware.totalRAM || "").trim()];
  for (const d of data.disks) parts.push(`disk:${(d.driveLetter || "").trim().toUpperCase()}:${Math.round(d.totalGB)}`);
  for (const s of data.installedSoftware) parts.push(`app:${(s.name || "").trim().toLowerCase()}|${(s.version || "").trim()}`);
  const uniq = [...new Set(parts)].sort();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uniq.join("\n")));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** A filled-in template file -> { machineId, hostname, data, owner, fileName }. Throws with a
    user-facing Thai message if the file doesn't look like the template. */
export async function parseImportFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const sheets = await parseXlsx(buf);
  const data = sheetsToAsset(sheets);
  if (!data.hardware.computerName && !data.hardware.biosSerial) {
    throw new Error("ไม่พบ Computer Name หรือ BIOS Serial ในชีท Summary — ไฟล์นี้อาจไม่ตรงกับเทมเพลต");
  }
  const owner = ownerFromSheets(sheets);
  const machineId = machineIdOf(data.hardware);
  return { machineId, hostname: data.hardware.computerName || machineId, data, owner, fileName: file.name };
}

/** Uploads one parsed machine through report_computer, exactly as ITAssetChecker does. apikey-only
    (no Authorization header) is required: the RPC is only granted to the anon role, and a signed-in
    admin session would otherwise call it as 'authenticated', which has no grant and gets denied. */
export async function uploadMachine({ machineId, hostname, data, owner }, { supabaseUrl, anonKey }) {
  const pub = await importPublicKey(PUBLIC_KEY_B64);
  const payloadEnc = await encryptV2(JSON.stringify(data), pub);
  const fingerprint = await fingerprintOf(data);
  const body = {
    p_machine_id: machineId, p_hostname: hostname, p_payload_enc: payloadEnc, p_payload_iv: "",
    p_first_name: owner.firstName, p_last_name: owner.lastName, p_nickname: owner.nickname,
    p_department: owner.department, p_job_title: owner.jobTitle, p_fingerprint: fingerprint,
  };
  const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/report_computer`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: anonKey },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`อัปโหลดไม่สำเร็จ (${res.status}): ${await res.text()}`);
}
