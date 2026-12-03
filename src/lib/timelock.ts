/**
 * Timelock encryption for the reveal, via drand (League of Entropy) and tlock-js.
 *
 * Sealing needs only the chain's public key. Opening needs the drand signature for the
 * target round, which the network doesn't publish until that time. Nobody can open it
 * early, the organiser included.
 *
 * If drand is down at reveal time, the reveal is DELAYED, not lost: ciphertexts don't expire.
 */
import { timelockEncrypt, timelockDecrypt, mainnetClient, roundAt, Buffer, type ChainClient } from "tlock-js";
import type { GiverRef } from "./draw";

let client: ChainClient | undefined;
const drand = () => (client ??= mainnetClient());

/** The first drand round published at or after `at`. */
export async function roundFor(at: Date, c: ChainClient = drand()): Promise<number> {
  const info = await c.chain().info();
  const r = roundAt(at.getTime(), info);
  // roundAt returns the latest round emitted by `at`, which may already be public slightly
  // before `at`. +1 means we unlock at most one period (3s on quicknet) late, never early.
  return r + 1;
}

export async function sealRevealPart(refs: readonly GiverRef[], at: Date, c: ChainClient = drand()) {
  const drandRound = await roundFor(at, c);
  // Pad to a fixed bucket so ciphertext length doesn't hint at the group size per part.
  const json = JSON.stringify(refs);
  const padded = json.padEnd(Math.ceil((json.length + 1) / 1024) * 1024, " ");
  const ciphertext = await timelockEncrypt(drandRound, Buffer.from(padded, "utf8"), c);
  return { drandRound, ciphertext };
}

export async function openRevealPart(ciphertext: string, c: ChainClient = drand()): Promise<GiverRef[]> {
  const pt = await timelockDecrypt(ciphertext, c);
  return JSON.parse(pt.toString("utf8").trimEnd()) as GiverRef[];
}
