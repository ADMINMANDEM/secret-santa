/**
 * Pure draw + splice logic. No DB, no crypto: just graphs.
 *
 * The draw produces a single Hamiltonian cycle (A -> B -> C -> ... -> A):
 *   - nobody draws themselves
 *   - no closed sub-loops, so knowing one pair tells you nothing about the rest
 *   - a drop-out can be repaired locally without redrawing anyone else
 */

export type Rng = () => number; // uniform in [0, 1)

/** Crypto-grade RNG. Math.random is fine for a demo, not for something people will try to game. */
export const cryptoRng: Rng = () => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
};

export function shuffle<T>(items: readonly T[], rng: Rng = cryptoRng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type Exclusion = readonly [string, string];

export class DrawError extends Error {}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function exclusionSet(exclusions: readonly Exclusion[]): Set<string> {
  return new Set(exclusions.map(([a, b]) => pairKey(a, b)));
}

/**
 * Returns member IDs in giving order: cycle[i] gives to cycle[(i + 1) % n].
 *
 * Uses randomised backtracking rather than shuffle-and-retry, so tight-but-satisfiable
 * constraints (lots of couples in a small group) still resolve, and impossible ones fail
 * with a clear error instead of spinning.
 */
export function drawCycle(
  memberIds: readonly string[],
  exclusions: readonly Exclusion[] = [],
  rng: Rng = cryptoRng,
  maxSteps = 200_000,
): string[] {
  const ids = [...new Set(memberIds)];
  if (ids.length !== memberIds.length) throw new DrawError("Duplicate member IDs");
  if (ids.length < 3) {
    // With 2 people you know exactly who has you, which rather defeats the point.
    throw new DrawError("Need at least 3 people for a Secret Santa");
  }

  const banned = exclusionSet(exclusions);
  const ok = (a: string, b: string) => a !== b && !banned.has(pairKey(a, b));

  for (const id of ids) {
    const options = ids.filter((o) => ok(id, o)).length;
    if (options < 2) {
      // In a cycle everyone has a giver AND a receiver, and the two are different people
      // (for n >= 3), so everyone needs at least two allowed partners.
      throw new DrawError(`Member ${id} is excluded from almost everyone, so no valid draw exists`);
    }
  }

  // Start from a random member, so position 0 carries no information.
  const order = shuffle(ids, rng);
  const path: string[] = [order[0]];
  const used = new Set(path);
  let steps = 0;

  const extend = (): boolean => {
    if (++steps > maxSteps) throw new DrawError("Constraints too tight. Gave up searching for a valid draw");
    const last = path[path.length - 1];
    if (path.length === ids.length) return ok(last, path[0]);
    for (const next of shuffle(ids.filter((id) => !used.has(id) && ok(last, id)), rng)) {
      path.push(next);
      used.add(next);
      if (extend()) return true;
      path.pop();
      used.delete(next);
    }
    return false;
  };

  if (!extend()) throw new DrawError("No valid draw exists with these exclusions");
  return path;
}

// ---------------------------------------------------------------------------
// Edge model: what actually gets stored.
// ---------------------------------------------------------------------------

/** What the DB holds: receivers only. */
export type Edge = { id: string; receiverId: string };
/** What each giver holds (encrypted, client-side): which edge is theirs. */
export type GiverRef = { giverId: string; edgeId: string };

const newId = () => globalThis.crypto.randomUUID();

/**
 * Turns a cycle into storable edges + per-giver refs.
 * Edges are shuffled so insertion order doesn't leak the cycle.
 */
export function materialise(cycle: readonly string[], rng: Rng = cryptoRng): { edges: Edge[]; refs: GiverRef[] } {
  const refs: GiverRef[] = [];
  const edges: Edge[] = [];
  cycle.forEach((giverId, i) => {
    const id = newId();
    edges.push({ id, receiverId: cycle[(i + 1) % cycle.length] });
    refs.push({ giverId, edgeId: id });
  });
  return { edges: shuffle(edges, rng), refs: shuffle(refs, rng) };
}

export type SpliceOutResult = {
  /** Edge whose receiver changes (it pointed at the leaver). */
  updated: Edge;
  /** The leaver's own edge, to delete. */
  deletedEdgeId: string;
};

/**
 * Remove a member without learning who their Santa is.
 *
 * The leaver proves which edge is theirs by decrypting their own ref (`leaverEdgeId`).
 * The edge pointing AT the leaver is found by receiver, a plaintext lookup that reveals
 * nothing about who holds it. That edge is redirected to the leaver's old receiver.
 * Their Santa simply sees a new name next time they look.
 */
export function spliceOut(edges: readonly Edge[], leaverId: string, leaverEdgeId: string): SpliceOutResult {
  if (edges.length <= 3) {
    throw new DrawError("Can't drop below 3 people, or the remaining pair would know exactly who has whom");
  }
  const own = edges.find((e) => e.id === leaverEdgeId);
  if (!own) throw new DrawError("Leaver's edge not found. Wrong key or already removed");
  if (own.receiverId === leaverId) throw new DrawError("Corrupt state: self-assignment");
  const incoming = edges.find((e) => e.receiverId === leaverId);
  if (!incoming) throw new DrawError("Nobody is buying for the leaver. Corrupt state");
  if (incoming.id === own.id) throw new DrawError("Corrupt state");

  return {
    updated: { id: incoming.id, receiverId: own.receiverId },
    deletedEdgeId: own.id,
  };
}

export type SpliceInResult = {
  /** Existing edge redirected to the newcomer. */
  updated: Edge;
  /** Newcomer's own edge. */
  created: Edge;
  /** Newcomer's ref, to be encrypted to their fresh key. */
  ref: GiverRef;
};

/**
 * Add a late joiner by cutting a random edge A -> B into A -> new -> B.
 *
 * Blind trade-off: we can't check exclusions for A (we don't know who A is), only for
 * newcomer -> B. If your late joiner has exclusions, prefer a redraw while it's still early.
 */
export function spliceIn(
  edges: readonly Edge[],
  newcomerId: string,
  exclusions: readonly Exclusion[] = [],
  rng: Rng = cryptoRng,
): SpliceInResult {
  if (edges.some((e) => e.receiverId === newcomerId)) throw new DrawError("Already in the draw");
  const banned = exclusionSet(exclusions);
  const candidates = edges.filter((e) => !banned.has(pairKey(newcomerId, e.receiverId)));
  if (candidates.length === 0) throw new DrawError("Newcomer is excluded from everyone they could be given");
  const cut = candidates[Math.floor(rng() * candidates.length)];
  const created: Edge = { id: newId(), receiverId: cut.receiverId };
  return {
    updated: { id: cut.id, receiverId: newcomerId },
    created,
    ref: { giverId: newcomerId, edgeId: created.id },
  };
}

/**
 * Rebuild giver -> receiver pairs from edges + refs. Used by the reveal (refs come from the
 * timelock) and by tests. Throws unless the result is exactly one cycle over everyone.
 */
export function resolvePairs(edges: readonly Edge[], refs: readonly GiverRef[]): Map<string, string> {
  const receiverByEdge = new Map(edges.map((e) => [e.id, e.receiverId]));
  const pairs = new Map<string, string>();
  for (const r of refs) {
    const receiver = receiverByEdge.get(r.edgeId);
    if (receiver === undefined) continue; // edge deleted by a drop-out
    if (pairs.has(r.giverId)) throw new DrawError(`Giver ${r.giverId} holds two edges`);
    pairs.set(r.giverId, receiver);
  }
  return pairs;
}

export function isSingleCycle(pairs: ReadonlyMap<string, string>): boolean {
  if (pairs.size < 2) return false;
  const receivers = new Set(pairs.values());
  if (receivers.size !== pairs.size) return false;
  for (const r of receivers) if (!pairs.has(r)) return false;
  const start = pairs.keys().next().value as string;
  let cur = start;
  for (let i = 0; i < pairs.size; i++) {
    const next = pairs.get(cur)!;
    if (next === cur) return false;
    cur = next;
    if (cur === start) return i === pairs.size - 1;
  }
  return false;
}
