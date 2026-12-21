// Verifies Apple App Attest attestations so a genuine KT Times app on a real
// iPhone can join without an invitation. Follows Apple's "Validating apps that
// connect to your server" steps. No third-party libraries.

// Apple App Attestation Root CA, SHA-256 fingerprint
// 1C:B9:82:3B:A2:8B:A6:AD:2D:33:A0:06:94:1D:E2:AE:4F:51:3E:F1:D4:E8:31:B9:F7:E0:FA:7B:62:42:C9:32
export const APPLE_ROOT = "MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYwJAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwKQXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNaFw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlvbiBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9ybmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdhNbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9auYen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijVoyFraWVIyd/dganmrduC1bmTBGwD";

const enc = new TextEncoder();
const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const fromBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const fail = why => { throw new Error(why); };

// Minimal CBOR reader: unsigned ints, byte and text strings, arrays and maps.
function cbor(bytes) {
  let p = 0;
  const len = info => {
    if (info < 24) return info;
    const n = {24:1,25:2,26:4}[info] || fail("cbor length");
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + bytes[p++];
    return v;
  };
  const item = depth => {
    if (depth > 8 || p >= bytes.length) fail("cbor depth");
    const b = bytes[p++], type = b >> 5, n = len(b & 31);
    if (type === 0) return n;
    if (type === 2 || type === 3) {
      if (p + n > bytes.length) fail("cbor bounds");
      const v = bytes.subarray(p, p += n);
      return type === 2 ? v : new TextDecoder().decode(v);
    }
    if (type === 4) return Array.from({length:n}, () => item(depth + 1));
    if (type === 5) {
      const m = new Map();
      for (let i = 0; i < n; i++) m.set(item(depth + 1), item(depth + 1));
      return m;
    }
    fail("cbor type");
  };
  const v = item(0);
  if (p !== bytes.length) fail("cbor trailing");
  return v;
}

// Minimal DER reader.
function der(bytes, p = 0) {
  const tag = bytes[p];
  let n = bytes[p + 1], h = 2;
  if (n & 0x80) {
    const k = n & 0x7f;
    if (k < 1 || k > 3) fail("der length");
    n = 0;
    for (let i = 0; i < k; i++) n = n * 256 + bytes[p + 2 + i];
    h += k;
  }
  if (p + h + n > bytes.length) fail("der bounds");
  return {tag, start:p, body:p + h, end:p + h + n, all:bytes.subarray(p, p + h + n), value:bytes.subarray(p + h, p + h + n)};
}
function children(bytes, node) {
  const out = [];
  for (let p = node.body; p < node.end;) { const c = der(bytes, p); out.push(c); p = c.end; }
  return out;
}
const oid = v => {
  const parts = [Math.floor(v[0] / 40), v[0] % 40];
  let n = 0;
  for (const b of v.subarray(1)) { n = n * 128 + (b & 0x7f); if (!(b & 0x80)) { parts.push(n); n = 0; } }
  return parts.join(".");
};
function time(node) {
  const s = new TextDecoder().decode(node.value);
  const m = node.tag === 0x17 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(s) : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(s);
  if (!m) fail("cert time");
  let y = Number(m[1]);
  if (node.tag === 0x17) y += y < 50 ? 2000 : 1900;
  return Date.UTC(y, m[2] - 1, m[3], m[4], m[5], m[6]);
}

function certificate(bytes) {
  const top = der(bytes);
  if (top.tag !== 0x30 || top.end !== bytes.length) fail("cert");
  const [tbs, alg, sig] = children(bytes, top);
  const t = children(bytes, tbs);
  const i = t[0].tag === 0xa0 ? 1 : 0; // optional version
  const validity = children(bytes, t[i + 3]);
  const spki = t[i + 5];
  const ext = {};
  const extBlock = t.find(c => c.tag === 0xa3);
  if (extBlock) {
    for (const e of children(bytes, children(bytes, extBlock)[0])) {
      const parts = children(bytes, e);
      ext[oid(parts[0].value)] = parts[parts.length - 1].value;
    }
  }
  const spkiParts = children(bytes, spki);
  return {
    tbs: tbs.all, algorithm: oid(children(bytes, alg)[0].value),
    signature: sig.value.subarray(1), // drop BIT STRING unused-bits byte
    notBefore: time(validity[0]), notAfter: time(validity[1]),
    spki: spki.all, curve: oid(children(bytes, spkiParts[0])[1].value),
    point: spkiParts[1].value.subarray(1), ext,
  };
}

const curves = {"1.2.840.10045.3.1.7":["P-256",32], "1.3.132.0.34":["P-384",48]};
const hashes = {"1.2.840.10045.4.3.2":"SHA-256", "1.2.840.10045.4.3.3":"SHA-384"};

// DER ECDSA signature to the raw r||s form WebCrypto expects.
function rawSignature(sig, size) {
  const seq = der(sig), [r, s] = children(sig, seq);
  const out = new Uint8Array(size * 2);
  for (const [k, v] of [[0, r.value], [1, s.value]]) {
    const trimmed = v.subarray(Math.max(0, v.length - size));
    if (v.length > size && v.subarray(0, v.length - size).some(b => b)) fail("sig size");
    out.set(trimmed, k * size + size - trimmed.length);
  }
  return out;
}

async function signedBy(child, parent) {
  const curve = curves[parent.curve], hash = hashes[child.algorithm];
  if (!curve || !hash) fail("cert algorithm");
  const key = await crypto.subtle.importKey("spki", parent.spki, {name:"ECDSA", namedCurve:curve[0]}, false, ["verify"]);
  return crypto.subtle.verify({name:"ECDSA", hash}, key, rawSignature(child.signature, curve[1]), child.tbs);
}

const AAGUID_PRODUCTION = enc.encode("appattest\0\0\0\0\0\0\0");
const AAGUID_DEVELOPMENT = enc.encode("appattestdevelop");

/**
 * Returns {keyId, production} for a valid attestation, otherwise throws.
 * appId is "<TEAM ID>.<bundle id>". keyId is the base64 key identifier from the app.
 */
export async function verifyAttestation({attestation, keyId, clientDataHash, appId, now = Date.now(), root = APPLE_ROOT}) {
  const obj = cbor(attestation);
  if (!(obj instanceof Map) || obj.get("fmt") !== "apple-appattest") fail("format");
  const stmt = obj.get("attStmt"), authData = obj.get("authData");
  const x5c = stmt instanceof Map ? stmt.get("x5c") : null;
  if (!Array.isArray(x5c) || x5c.length !== 2 || !(authData instanceof Uint8Array) || authData.length < 55) fail("statement");
  // 1. The chain leads to Apple's App Attestation root and every certificate is current.
  const [leaf, middle] = x5c.map(certificate), top = certificate(fromBase64(root));
  for (const c of [leaf, middle]) if (now < c.notBefore || now > c.notAfter) fail("expired");
  if (!await signedBy(leaf, middle) || !await signedBy(middle, top)) fail("chain");
  // 2-4. The nonce in the leaf certificate binds authData to this server's challenge.
  const joined = new Uint8Array(authData.length + clientDataHash.length);
  joined.set(authData); joined.set(clientDataHash, authData.length);
  const nonce = await sha256(joined);
  const extension = leaf.ext["1.2.840.113635.100.8.2"] || fail("nonce missing");
  if (!same(extension.subarray(extension.length - 32), nonce)) fail("nonce");
  // 5. The key identifier is the hash of the attested public key.
  const id = fromBase64(keyId);
  if (leaf.curve !== "1.2.840.10045.3.1.7" || !same(await sha256(leaf.point), id)) fail("key id");
  // 6-9. authData names this app, starts at counter 0, is App Attest and carries this key.
  if (!same(authData.subarray(0, 32), await sha256(enc.encode(appId)))) fail("app id");
  if (authData.subarray(33, 37).some(b => b)) fail("counter");
  const aaguid = authData.subarray(37, 53);
  const production = same(aaguid, AAGUID_PRODUCTION);
  if (!production && !same(aaguid, AAGUID_DEVELOPMENT)) fail("aaguid");
  const n = authData[53] * 256 + authData[54];
  if (!same(authData.subarray(55, 55 + n), id)) fail("credential id");
  return {keyId, production};
}
