/**
 * Hits the real drand mainnet. Skipped unless DRAND_TESTS=1, so CI doesn't flake when the
 * internet does.
 */
import { describe, it, expect } from "vitest";
import { sealRevealPart, openRevealPart } from "../timelock";

const live = process.env.DRAND_TESTS === "1";

describe.skipIf(!live)("timelock (live drand)", () => {
  it("can't open before the round, can after", async () => {
    const refs = [
      { giverId: "a", edgeId: "e1" },
      { giverId: "b", edgeId: "e2" },
    ];
    const unlockAt = new Date(Date.now() + 6_000);
    const { ciphertext, drandRound } = await sealRevealPart(refs, unlockAt);
    expect(drandRound).toBeGreaterThan(0);

    await expect(openRevealPart(ciphertext)).rejects.toThrow();

    await new Promise((r) => setTimeout(r, 12_000));
    expect(await openRevealPart(ciphertext)).toEqual(refs);
  }, 30_000);
});
