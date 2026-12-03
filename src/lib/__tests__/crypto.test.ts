import { describe, it, expect } from "vitest";
import {
  generateToken,
  deriveKeys,
  hashAuthKey,
  sealEdgeRef,
  openEdgeRef,
  issueMemberCredentials,
  timingSafeEqualHex,
  toB64Url,
  fromB64Url,
} from "../crypto";

describe("fragment-key crypto", () => {
  it("base64url round-trips", () => {
    const bytes = crypto.getRandomValues(new Uint8Array(37));
    expect(fromB64Url(toB64Url(bytes))).toEqual(bytes);
  });

  it("server-issued credentials can be opened by the browser with only the token", async () => {
    const memberId = crypto.randomUUID();
    const edgeId = crypto.randomUUID();
    const { token, authHash, encEdgeRef } = await issueMemberCredentials(memberId, edgeId);

    // ...email sent, server forgets token. Later, in the browser:
    const { authKey, encKey } = await deriveKeys(token, memberId);
    expect(timingSafeEqualHex(await hashAuthKey(authKey), authHash)).toBe(true);
    expect(await openEdgeRef(encKey, memberId, encEdgeRef)).toBe(edgeId);
  });

  it("a ciphertext moved to another member's row won't decrypt (AAD binding)", async () => {
    const token = generateToken();
    const { encKey } = await deriveKeys(token, "alice");
    const sealed = await sealEdgeRef(encKey, "alice", "edge-1");
    await expect(openEdgeRef(encKey, "bob", sealed)).rejects.toThrow();
  });

  it("the wrong token can't decrypt", async () => {
    const a = await deriveKeys(generateToken(), "alice");
    const b = await deriveKeys(generateToken(), "alice");
    const sealed = await sealEdgeRef(a.encKey, "alice", "edge-1");
    await expect(openEdgeRef(b.encKey, "alice", sealed)).rejects.toThrow();
  });

  it("auth key reveals nothing usable about the enc key (different HKDF outputs)", async () => {
    const token = generateToken();
    const { authKey } = await deriveKeys(token, "alice");
    // Using the auth key as if it were a token gives a different enc key.
    const imposter = await deriveKeys(authKey, "alice");
    const { encKey } = await deriveKeys(token, "alice");
    const sealed = await sealEdgeRef(encKey, "alice", "edge-1");
    await expect(openEdgeRef(imposter.encKey, "alice", sealed)).rejects.toThrow();
  });

  it("enc key is non-extractable", async () => {
    const { encKey } = await deriveKeys(generateToken(), "alice");
    expect(encKey.extractable).toBe(false);
  });
});
