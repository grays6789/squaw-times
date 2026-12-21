import {verifyAttestation, fromBase64} from "./attest.mjs";
import {send} from "./board.mjs";

// Any genuine KT Times app on a real iPhone can join the board without an
// invitation. The app proves itself with Apple App Attest. The Worker then
// issues a random install token and keeps only its hash.

const enc = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const sha = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
const challengeLife = 5 * 60_000;
export const joinsPerSourceDay = 10;
// Tests replace the verifier because only Apple can sign a fresh attestation.
export const verifier = {verify: verifyAttestation};

export const installDigest = async token => hex(await sha("squaw-install/v1/" + token));
const appId = env => /^[A-Z0-9]{10}\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(env.APP_ATTEST_APP_ID || "") ? env.APP_ATTEST_APP_ID : "";

export async function isInstall(db, token) {
  if (!db) return false;
  return !!await db.prepare("SELECT 1 AS ok FROM ski_installs WHERE digest=?").bind(await installDigest(token)).first();
}

async function readJSON(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return null;
  const text = await request.text();
  if (text.length > 24_000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export async function join(request, env, now, day) {
  const db = env.DB, app = appId(env);
  if (!db || !app) return send({error: "Automatic sign-up is not available."}, 503);
  if ([...new URL(request.url).searchParams].length || request.headers.has("authorization"))
    return send({error: "Unexpected credentials."}, 400);
  if (request.method === "GET") {
    const challenge = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.batch([
      db.prepare("DELETE FROM ski_join_challenges WHERE expires<=?").bind(now),
      db.prepare("INSERT INTO ski_join_challenges (challenge,expires) VALUES (?,?)").bind(challenge, now + challengeLife),
    ]);
    return send({challenge});
  }
  if (request.method !== "POST") return send({error: "Use GET or POST."}, 405);
  // Limit attempts per network per day so one person cannot mint many members.
  const source = hex(await sha("squaw-join/" + day + "/" + (request.headers.get("cf-connecting-ip") || "unknown")));
  const seen = await db.prepare("SELECT attempts FROM ski_join_limits WHERE day=? AND source=?").bind(day, source).first();
  if ((seen?.attempts || 0) >= joinsPerSourceDay) return send({error: "Too many sign-ups from this network today."}, 429);
  await db.batch([
    db.prepare("DELETE FROM ski_join_limits WHERE day<>?").bind(day),
    db.prepare(`INSERT INTO ski_join_limits (day,source,attempts) VALUES (?,?,1)
      ON CONFLICT(day,source) DO UPDATE SET attempts=attempts+1`).bind(day, source),
  ]);
  const body = await readJSON(request);
  const {challenge, keyId, attestation} = body || {};
  if (!/^[a-f0-9]{64}$/.test(challenge || "") || !/^[A-Za-z0-9+/]{43}=$/.test(keyId || "") ||
      typeof attestation !== "string" || attestation.length > 20_000 || !/^[A-Za-z0-9+/]+=*$/.test(attestation))
    return send({error: "Invalid sign-up."}, 400);
  const fresh = await db.prepare("DELETE FROM ski_join_challenges WHERE challenge=? AND expires>? RETURNING challenge")
    .bind(challenge, now).first();
  if (!fresh) return send({error: "Sign-up expired. Try again."}, 401);
  let result;
  try {
    result = await verifier.verify({attestation: fromBase64(attestation), keyId, clientDataHash: await sha(challenge), appId: app, now});
  } catch { return send({error: "This copy of the app could not be verified."}, 401); }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  try {
    await db.prepare("INSERT INTO ski_installs (digest,key_id,created,production) VALUES (?,?,?,?)")
      .bind(await installDigest(token), result.keyId, now, result.production ? 1 : 0).run();
  } catch { return send({error: "This app key has already joined."}, 409); }
  return send({token});
}
