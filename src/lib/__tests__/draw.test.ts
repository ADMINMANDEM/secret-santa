import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  drawCycle,
  materialise,
  spliceOut,
  spliceIn,
  resolvePairs,
  isSingleCycle,
  DrawError,
  type Edge,
  type GiverRef,
  type Exclusion,
} from "../draw";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`);
const pairsOf = (cycle: string[]) => new Map(cycle.map((g, i) => [g, cycle[(i + 1) % cycle.length]]));

/** Seeded RNG so fast-check failures are reproducible. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe("drawCycle", () => {
  it("rejects fewer than 3 people", () => {
    expect(() => drawCycle(ids(2))).toThrow(DrawError);
  });

  it("always yields one cycle covering everyone, honouring exclusions (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 40 }),
        fc.array(fc.tuple(fc.nat(39), fc.nat(39)), { maxLength: 30 }),
        fc.integer(),
        (n, rawEx, seed) => {
          const members = ids(n);
          const ex: Exclusion[] = rawEx
            .map(([a, b]) => [a % n, b % n] as const)
            .filter(([a, b]) => a !== b)
            .map(([a, b]) => [members[a], members[b]] as const);
          let cycle: string[];
          try {
            cycle = drawCycle(members, ex, seeded(seed));
          } catch (e) {
            // Over-constrained inputs are allowed to fail, but only with a DrawError.
            expect(e).toBeInstanceOf(DrawError);
            return;
          }
          const pairs = pairsOf(cycle);
          expect(new Set(cycle).size).toBe(n);
          expect(isSingleCycle(pairs)).toBe(true);
          const banned = new Set(ex.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
          for (const [g, r] of pairs) expect(banned.has(`${g}|${r}`)).toBe(false);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("solves tight-but-possible constraints (couples everywhere)", () => {
    // 10 people as 5 couples: still very solvable, but shuffle-and-retry gets unlucky fast.
    const m = ids(10);
    const ex: Exclusion[] = [0, 2, 4, 6, 8].map((i) => [m[i], m[i + 1]] as const);
    for (let s = 0; s < 50; s++) expect(isSingleCycle(pairsOf(drawCycle(m, ex, seeded(s))))).toBe(true);
  });

  it("fails clearly when impossible", () => {
    const m = ids(4);
    // m0 excluded from everyone but m1: they'd need two distinct partners.
    expect(() => drawCycle(m, [[m[0], m[2]], [m[0], m[3]]])).toThrow(/excluded from almost everyone/);
  });

  it("is not biased towards obvious orderings", () => {
    // Crude sanity check: across many draws of 4 people, each of the 6 possible cycles turns up.
    const seen = new Set<string>();
    for (let s = 0; s < 400; s++) {
      const c = drawCycle(ids(4), [], seeded(s));
      const p = pairsOf(c);
      seen.add(["m0", "m1", "m2", "m3"].map((g) => p.get(g)).join(","));
    }
    expect(seen.size).toBe(6);
  });
});

describe("edge model + blind splicing", () => {
  it("materialise round-trips to the same pairs", () => {
    const cycle = drawCycle(ids(8));
    const { edges, refs } = materialise(cycle);
    expect(resolvePairs(edges, refs)).toEqual(pairsOf(cycle));
  });

  /**
   * The big one. Random sequences of drop-outs and late joins must ALWAYS leave a single
   * cycle over the current members, and the splice functions only ever see information
   * the server legitimately has: edges (receivers), plus the leaver's own decrypted ref.
   */
  it("survives arbitrary drop-out / join sequences (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 25 }),
        fc.array(fc.oneof(fc.constant("join" as const), fc.nat(1000).map((i) => ({ leave: i }))), { maxLength: 40 }),
        fc.integer(),
        (n, ops, seed) => {
          const rng = seeded(seed);
          let { edges, refs }: { edges: Edge[]; refs: GiverRef[] } = materialise(drawCycle(ids(n), [], rng), rng);
          let members = ids(n);
          let next = n;

          for (const op of ops) {
            if (op === "join") {
              const id = `m${next++}`;
              const r = spliceIn(edges, id, [], rng);
              edges = edges.map((e) => (e.id === r.updated.id ? r.updated : e)).concat(r.created);
              refs = refs.concat(r.ref);
              members = members.concat(id);
            } else {
              if (members.length <= 3) {
                expect(() => spliceOut(edges, members[0], refs.find((r) => r.giverId === members[0])!.edgeId)).toThrow();
                continue;
              }
              const leaver = members[op.leave % members.length];
              // The leaver decrypts their own ref. That's the only giver info the server gets.
              const own = refs.find((r) => r.giverId === leaver)!;
              const r = spliceOut(edges, leaver, own.edgeId);
              edges = edges.filter((e) => e.id !== r.deletedEdgeId).map((e) => (e.id === r.updated.id ? r.updated : e));
              refs = refs.filter((x) => x.giverId !== leaver);
              members = members.filter((m) => m !== leaver);
            }
            const pairs = resolvePairs(edges, refs);
            expect(pairs.size).toBe(members.length);
            expect(isSingleCycle(pairs)).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("drop-out: the leaver's Santa inherits the leaver's recipient", () => {
    const cycle = ["a", "b", "c", "d"]; // a->b->c->d->a
    const { edges, refs } = materialise(cycle);
    const bEdge = refs.find((r) => r.giverId === "b")!.edgeId;
    const r = spliceOut(edges, "b", bEdge);
    const aEdge = refs.find((x) => x.giverId === "a")!.edgeId;
    expect(r.updated).toEqual({ id: aEdge, receiverId: "c" });
    expect(r.deletedEdgeId).toBe(bEdge);
  });

  it("late join respects the newcomer's own exclusions", () => {
    const { edges } = materialise(["a", "b", "c", "d"]);
    for (let s = 0; s < 100; s++) {
      const r = spliceIn(edges, "z", [["z", "a"], ["z", "b"], ["z", "c"]], seeded(s));
      expect(r.created.receiverId).toBe("d");
    }
  });

  it("isSingleCycle rejects two disjoint loops", () => {
    expect(isSingleCycle(new Map([["a", "b"], ["b", "a"], ["c", "d"], ["d", "c"]]))).toBe(false);
  });
});
