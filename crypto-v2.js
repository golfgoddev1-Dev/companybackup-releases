// Envelope v2 decryption (see ITAssetChecker docs/DECRYPT-V2.md). Web Crypto only, so the same file runs in the
// browser and in Node (tests). The private key lives only as a non-extractable CryptoKey in memory.
// Every failure throws the same generic error and nothing is logged.
const subtle = globalThis.crypto.subtle;
const fail = () => new Error("Decryption failed");
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const ALG = "RSA-OAEP-256+A256GCM";

export function isV2(enc) {
  if (typeof enc !== "string" || !enc.trimStart().startsWith("{")) return false;
  try { return JSON.parse(enc).v === 2; } catch { return false; }
}

export async function decryptV2(enc, privateKey) {
  try {
    const e = JSON.parse(enc);
    if (e.v !== 2 || e.alg !== ALG) throw fail();
    const iv = b64(e.iv), tag = b64(e.tag), ct = b64(e.ct);
    if (iv.length !== 12 || tag.length !== 16) throw fail();
    const raw = await subtle.decrypt({ name: "RSA-OAEP" }, privateKey, b64(e.ek));
    if (raw.byteLength !== 32) throw fail();
    const aes = await subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const body = new Uint8Array(ct.length + 16); body.set(ct); body.set(tag, ct.length); // Web Crypto wants ct||tag
    return new TextDecoder().decode(await subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128 }, aes, body));
  } catch { throw fail(); }
}

// ---- passphrase-protected PKCS8 PEM (PBES2: PBKDF2 + AES-CBC, what `openssl`/Node write) ----
// Web Crypto cannot open this itself, so a minimal DER reader unwraps it first.
function der(b, p = 0) {
  let len = b[p + 1], o = p + 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[o++]; }
  return { tag: b[p], s: o, e: o + len, b };
}
function kids(n) { const out = []; for (let p = n.s; p < n.e;) { const c = der(n.b, p); out.push(c); p = c.e; } return out; }
const bytes = n => n.b.subarray(n.s, n.e);
const hex = n => [...bytes(n)].map(x => x.toString(16).padStart(2, "0")).join("");
const int = n => bytes(n).reduce((a, x) => a * 256 + x, 0);
const PRF = { 7: "SHA-1", 9: "SHA-256", 10: "SHA-384", 11: "SHA-512" }; // hmacWithSHA1/256/384/512 last OID arc

/** pem = text of private.enc.pem. Returns a non-extractable RSA-OAEP(SHA-256) decrypt CryptoKey. */
export async function importPrivateKey(pem, passphrase) {
  try {
    const buf = b64(pem.replace(/-----[^-]+-----|\s/g, ""));
    const [alg, data] = kids(der(buf));
    const [oid, params] = kids(alg);
    if (hex(oid) !== "2a864886f70d01050d") throw fail(); // PBES2
    const [kdf, cipher] = kids(params);
    const [, kdfParams] = kids(kdf);
    const [salt, iter, ...rest] = kids(kdfParams);
    const prf = rest.find(n => n.tag === 0x30);
    const hash = prf ? PRF[bytes(kids(prf)[0]).at(-1)] : "SHA-1";
    const [cOid, iv] = kids(cipher);
    const bits = { 0x2a: 256, 0x02: 128 }[bytes(cOid).at(-1)]; // aes-256-cbc / aes-128-cbc
    if (!hash || !bits || hex(cOid).slice(0, 16) !== "608648016503" + "0401") throw fail();
    const mat = await subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const k = await subtle.deriveKey({ name: "PBKDF2", salt: bytes(salt), iterations: int(iter), hash },
      mat, { name: "AES-CBC", length: bits }, false, ["decrypt"]);
    const pkcs8 = await subtle.decrypt({ name: "AES-CBC", iv: bytes(iv) }, k, bytes(data));
    return await subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
  } catch { throw fail(); }
}

// ---- v2 encryption (browser-side Import feature; mirrors SupabaseExporter.Encrypt in C#) ------
// base64 SPKI (what config.json's EncryptionPublicKey holds) or a full PEM -> non-extractable encrypt key.
export async function importPublicKey(key) {
  const der = b64(key.replace(/-----[^-]+-----|\s/g, ""));
  return subtle.importKey("spki", der, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
}

// Chunked base64 so a large ciphertext doesn't blow the String.fromCharCode argument limit.
function toB64(u) {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Random AES-256-GCM key per call, wrapped with RSA-OAEP-256 — same envelope decryptV2 reads. */
export async function encryptV2(plaintext, publicKey) {
  const aesKey = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ctAndTag = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, aesKey, new TextEncoder().encode(plaintext)));
  const ct = ctAndTag.subarray(0, ctAndTag.length - 16);
  const tag = ctAndTag.subarray(ctAndTag.length - 16);
  const rawKey = new Uint8Array(await subtle.exportKey("raw", aesKey));
  const ek = new Uint8Array(await subtle.encrypt({ name: "RSA-OAEP" }, publicKey, rawKey));
  return JSON.stringify({ v: 2, alg: ALG, ek: toB64(ek), iv: toB64(iv), tag: toB64(tag), ct: toB64(ct) });
}
