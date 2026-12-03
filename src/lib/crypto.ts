/**
 * Fragment-key crypto. Runs identically in the browser and Node (WebCrypto).
 *
 * Magic link shape:  https://santa.example/m/<memberId>#k=<token>
 *
 * Browsers never send the fragment (#...) to the server, and neither do link scanners
 * like Defender Safe Links. From the token, the browser derives two keys:
 *
 *   authKey = HKDF(token, info="santa/auth/v1")  -> sent to the server; it stores sha256(authKey)
 *   encKey  = HKDF(token, info="santa/enc/v1")   -> never leaves the browser
 *
 * The server sees the token exactly once, at draw time, in memory, to seal each member's
 * edge ref before emailing the link. Then it's gone.
 */

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 256 bits of randomness, base64url. This IS the member's key. Treat it like a password. */
export function generateToken(): string {
  return toB64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

export type DerivedKeys = {
  /** Proof of possession, sent to the server. */
  authKey: string;
  /** AES-GCM key for the member's edge ref. Non-extractable. */
  encKey: CryptoKey;
};

/** `salt` should be the memberId, so the same token can't be replayed across members. */
export async function deriveKeys(token: string, salt: string): Promise<DerivedKeys> {
  const ikm = await subtle().importKey("raw", fromB64Url(token), "HKDF", false, ["deriveBits", "deriveKey"]);
  const hkdf = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: enc.encode(salt), info: enc.encode(info) });

  const authBits = await subtle().deriveBits(hkdf("santa/auth/v1"), ikm, 256);
  const encKey = await subtle().deriveKey(hkdf("santa/enc/v1"), ikm, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  return { authKey: toB64Url(new Uint8Array(authBits)), encKey };
}

/** What the server stores. Constant-time comparison happens on the hex digests. */
export async function hashAuthKey(authKey: string): Promise<string> {
  const digest = await subtle().digest("SHA-256", fromB64Url(authKey));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Seal an edge ID for a member. The memberId is bound as AAD, so a ciphertext copied onto
 * another member's row won't decrypt.
 */
export async function sealEdgeRef(encKey: CryptoKey, memberId: string, edgeId: string): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(memberId) }, encKey, enc.encode(edgeId));
  const out = new Uint8Array(iv.length + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), iv.length);
  return toB64Url(out);
}

export async function openEdgeRef(encKey: CryptoKey, memberId: string, sealed: string): Promise<string> {
  const raw = fromB64Url(sealed);
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: raw.subarray(0, 12), additionalData: enc.encode(memberId) },
    encKey,
    raw.subarray(12),
  );
  return dec.decode(pt);
}

/** Everything the server needs to persist for one member at draw time, and nothing it shouldn't. */
export async function issueMemberCredentials(memberId: string, edgeId: string) {
  const token = generateToken();
  const { authKey, encKey } = await deriveKeys(token, memberId);
  return {
    /** Goes in the email link fragment, then is discarded. */
    token,
    authHash: await hashAuthKey(authKey),
    encEdgeRef: await sealEdgeRef(encKey, memberId, edgeId),
  };
}
