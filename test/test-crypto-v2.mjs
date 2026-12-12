// Run: node test/test-crypto-v2.mjs   (throwaway keys only; fixture copied from ITAssetChecker's C# SelfTest output)
import fs from "node:fs";
import assert from "node:assert/strict";
import { isV2, decryptV2, importPrivateKey } from "../crypto-v2.js";

const fx = new URL("./TEST-ONLY-crypto-v2/", import.meta.url);
const read = f => fs.readFileSync(new URL(f, fx), "utf8");
const PASS = "test-only-passphrase-NOT-SECRET";
const { body, expected } = JSON.parse(read("blob-v2.json"));
const enc = body.p_payload_enc;
const bad = (p, l) => assert.rejects(p, /Decryption failed/, l);

const priv = await importPrivateKey(read("private.enc.pem"), PASS);
assert.equal(isV2(enc), true);
assert.equal(isV2("AAAA"), false); // legacy base64 -> legacy path
assert.equal(await decryptV2(enc, priv), expected); // C#-produced blob round trip

for (const f of ["ek", "iv", "tag", "ct"]) { // flip one byte
  const e = JSON.parse(enc), raw = Buffer.from(e[f], "base64"); raw[0] ^= 1; e[f] = raw.toString("base64");
  await bad(decryptV2(JSON.stringify(e), priv), "tamper " + f);
}
await bad(decryptV2(JSON.stringify({ ...JSON.parse(enc), alg: "x" }), priv), "alg");
await bad(importPrivateKey(read("private.enc.pem"), "wrong-passphrase-123"), "wrong passphrase");

// wrong private key: generate another pair with Node and load it through the same code path
const { generateKeyPairSync } = await import("node:crypto");
const other = generateKeyPairSync("rsa", { modulusLength: 3072, publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "other-test-passphrase" } });
await bad(decryptV2(enc, await importPrivateKey(other.privateKey, "other-test-passphrase")), "wrong key");
console.log("test-crypto-v2: OK");
