/**
 * Application logic. No HTTP in here: route handlers are thin wrappers, and everything
 * the outside world touches (mail, drand, clock) is injected so it can be faked in tests.
 *
 * Blindness rules this file must keep:
 *  - Never persist or log a member token. It exists in memory between issueMemberCredentials
 *    and the email send, nowhere else.
 *  - Never write a giver -> receiver pair anywhere except the timelocked reveal part.
 *  - Nothing here returns an edge's receiver unless the caller presents that edge's ID.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import { edges, exclusions, groups, guesses, members, revealParts } from "@/db/schema";
import {
  generateToken,
  hashAuthKey,
  issueMemberCredentials,
  timingSafeEqualHex,
  toB64Url,
} from "@/lib/crypto";
import {
  DrawError,
  drawCycle,
  isSingleCycle,
  materialise,
  resolvePairs,
  spliceIn,
  spliceOut,
  type Edge,
  type GiverRef,
} from "@/lib/draw";

export class ServiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type MagicLinkMessage = { to: string; name: string; groupName: string; link: string };

export type Mailer = { configured: boolean; send: (m: MagicLinkMessage) => Promise<{ devLink?: string }> };
export type SenderMailer = Mailer & { verify: () => Promise<void> };
export type SenderInput = { provider: string; user: string; pass: string };

export type Deps = {
  db: Db;
  appUrl: string;
  now: () => Date;
  sealPart: (refs: GiverRef[], at: Date) => Promise<{ drandRound: number; ciphertext: string }>;
  openPart: (ciphertext: string) => Promise<GiverRef[]>;
  /** Server-wide mailer (optional in production). */
  mailer: Mailer;
  /** Builds a mailer that sends from the organiser's own account for one request. May throw on bad input. */
  makeSenderMailer: (s: SenderInput) => SenderMailer;
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Q = Db | Tx;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, message: string): never => {
  throw new ServiceError(status, message);
};
const requireUuid = (v: unknown, what = "id"): string =>
  typeof v === "string" && UUID.test(v) ? v : fail(400, `Invalid ${what}`);

function text(v: unknown, field: string, max: number, required = true): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) fail(400, `${field} is required`);
  if (s.length > max) fail(400, `${field} is too long (max ${max})`);
  return s;
}

/** Hash the presented key; malformed input is just "wrong key". */
async function hashKey(key: unknown): Promise<string | null> {
  if (typeof key !== "string" || key.length < 8 || key.length > 200) return null;
  try {
    return await hashAuthKey(key);
  } catch {
    return null;
  }
}

async function lockGroup(tx: Tx, groupId: string) {
  const [g] = await tx.select().from(groups).where(eq(groups.id, groupId)).for("update");
  return g ?? fail(404, "Group not found");
}

async function loadGroup(q: Q, groupId: string) {
  const [g] = await q.select().from(groups).where(eq(groups.id, requireUuid(groupId, "group id")));
  return g ?? fail(404, "Group not found");
}

async function requireAdmin(q: Q, groupId: string, adminKey: unknown) {
  const g = await loadGroup(q, groupId);
  const h = await hashKey(adminKey);
  if (!h || !timingSafeEqualHex(h, g.adminAuthHash)) fail(401, "Wrong admin key");
  return g;
}

/** Returns the member if the key matches. Same error for unknown, left, undrawn and wrong key. */
async function requireMember(q: Q, memberId: string, authKey: unknown) {
  const id = requireUuid(memberId, "member id");
  const [m] = await q.select().from(members).where(eq(members.id, id));
  const h = await hashKey(authKey);
  if (!m || m.leftAt || !m.authHash || !h || !timingSafeEqualHex(h, m.authHash)) fail(401, "This link isn't valid any more. If the organiser started the draw over, use the newest email.");
  return m;
}

const publicGroup = (g: typeof groups.$inferSelect) => ({
  id: g.id,
  name: g.name,
  budgetMinor: g.budgetMinor,
  currency: g.currency,
  swapAt: g.swapAt,
  revealAt: g.revealAt,
  status: g.status,
});

function cleanEmail(v: unknown): string {
  const e = text(v, "Email", 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, "That doesn't look like an email address");
  return e;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export async function createGroup(
  deps: Deps,
  input: { name: unknown; budgetMinor: unknown; currency: unknown; swapAt: unknown; revealAt: unknown },
) {
  const name = text(input.name, "Group name", 80);
  const budgetMinor = Number(input.budgetMinor);
  if (!Number.isInteger(budgetMinor) || budgetMinor < 100 || budgetMinor > 10_000_000) fail(400, "Budget out of range");
  const currency = text(input.currency, "Currency", 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) fail(400, "Currency must be a 3-letter code");
  const swapAt = new Date(input.swapAt as string);
  const revealAt = new Date(input.revealAt as string);
  if (isNaN(+swapAt) || isNaN(+revealAt)) fail(400, "Invalid dates");
  if (revealAt <= deps.now()) fail(400, "Reveal time must be in the future");

  const adminToken = generateToken();
  const joinCode = toB64Url(globalThis.crypto.getRandomValues(new Uint8Array(9)));
  const [g] = await deps.db
    .insert(groups)
    .values({ name, budgetMinor, currency, swapAt, revealAt, adminAuthHash: await hashAuthKey(adminToken), joinCode })
    .returning({ id: groups.id });
  return { groupId: g.id, joinCode, adminToken };
}

export async function getGroupByJoinCode(deps: Deps, code: string) {
  const [g] = await deps.db.select().from(groups).where(eq(groups.joinCode, String(code).slice(0, 40)));
  return g ? publicGroup(g) : fail(404, "No such group");
}

export async function getAdminView(deps: Deps, groupId: string, adminKey: unknown) {
  const g = await requireAdmin(deps.db, groupId, adminKey);
  const ms = await deps.db
    .select({ id: members.id, name: members.name, email: members.email, leftAt: members.leftAt })
    .from(members)
    .where(eq(members.groupId, g.id))
    .orderBy(asc(members.createdAt));
  const ex = await deps.db.select().from(exclusions).where(eq(exclusions.groupId, g.id));
  return {
    group: publicGroup(g),
    joinCode: g.joinCode,
    status: g.status,
    needsSender: !deps.mailer.configured,
    members: ms.filter((m) => !m.leftAt).map(({ id, name, email }) => ({ id, name, email })),
    leftCount: ms.filter((m) => m.leftAt).length,
    exclusions: ex.map((e) => ({ a: e.memberA, b: e.memberB })),
  };
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export type JoinInput = { name?: unknown; email?: unknown; likes?: unknown; dislikes?: unknown };

export async function joinGroup(deps: Deps, joinCode: string, input: JoinInput) {
  const name = text(input.name, "Name", 60);
  const email = cleanEmail(input.email);
  const likes = text(input.likes, "Likes", 500, false);
  const dislikes = text(input.dislikes, "Dislikes", 500, false);

  return deps.db.transaction(async (tx) => {
    const [found] = await tx.select({ id: groups.id }).from(groups).where(eq(groups.joinCode, String(joinCode).slice(0, 40)));
    if (!found) fail(404, "No such group");
    const g = await lockGroup(tx, found.id);
    if (g.revealAt <= deps.now()) fail(409, "This group's reveal has already happened");

    const active = await tx
      .select({ id: members.id, email: members.email, leftAt: members.leftAt })
      .from(members)
      .where(eq(members.groupId, g.id));
    if (active.some((m) => m.email === email && !m.leftAt)) fail(409, "That email has already joined");
    if (active.filter((m) => !m.leftAt).length >= 100) fail(409, "This group is full");

    const memberId = globalThis.crypto.randomUUID();
    // A previously-left address may rejoin; the unique index needs the old row gone.
    const stale = active.find((m) => m.email === email && m.leftAt);
    if (stale) await tx.update(members).set({ email: `${stale.id}@left.invalid` }).where(eq(members.id, stale.id));
    await tx.insert(members).values({ id: memberId, groupId: g.id, name, email, likes, dislikes });

    if (g.status === "open") return { memberId, late: false as const };

    // Late join: splice into the existing cycle. Blind, so the newcomer has no exclusions.
    const current: Edge[] = (await tx.select().from(edges).where(eq(edges.groupId, g.id))).map((e) => ({
      id: e.id,
      receiverId: e.receiverId,
    }));
    let splice;
    try {
      splice = spliceIn(current, memberId, []);
    } catch (e) {
      if (e instanceof DrawError) fail(422, e.message);
      throw e;
    }
    const creds = await issueMemberCredentials(memberId, splice.ref.edgeId);
    await tx.insert(edges).values({ id: splice.created.id, groupId: g.id, receiverId: splice.created.receiverId });
    await tx.update(edges).set({ receiverId: splice.updated.receiverId }).where(eq(edges.id, splice.updated.id));
    await tx.update(members).set({ authHash: creds.authHash, encEdgeRef: creds.encEdgeRef }).where(eq(members.id, memberId));
    const part = await deps.sealPart([splice.ref], g.revealAt);
    await tx.insert(revealParts).values({ groupId: g.id, ...part });

    // Hand the link straight back to the person who just joined. No email: the organiser's login is gone
    // after the draw, and the response goes to the joiner's own browser, not to the organiser.
    const link = `${deps.appUrl}/m/${memberId}#k=${creds.token}`;
    return { memberId, late: true as const, link };
  });
}

export async function addExclusion(deps: Deps, groupId: string, adminKey: unknown, a: unknown, b: unknown) {
  const g = await requireAdmin(deps.db, groupId, adminKey);
  if (g.status !== "open") fail(409, "The draw has happened; exclusions are locked");
  const ia = requireUuid(a, "member id");
  const ib = requireUuid(b, "member id");
  if (ia === ib) fail(400, "Pick two different people");
  const [lo, hi] = ia < ib ? [ia, ib] : [ib, ia];
  const found = await deps.db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.groupId, g.id), inArray(members.id, [lo, hi]), isNull(members.leftAt)));
  if (found.length !== 2) fail(404, "Member not found");
  await deps.db.insert(exclusions).values({ groupId: g.id, memberA: lo, memberB: hi }).onConflictDoNothing();
}

export async function removeExclusion(deps: Deps, groupId: string, adminKey: unknown, a: unknown, b: unknown) {
  const g = await requireAdmin(deps.db, groupId, adminKey);
  if (g.status !== "open") fail(409, "The draw has happened; exclusions are locked");
  const ia = requireUuid(a, "member id");
  const ib = requireUuid(b, "member id");
  const [lo, hi] = ia < ib ? [ia, ib] : [ib, ia];
  await deps.db
    .delete(exclusions)
    .where(and(eq(exclusions.groupId, g.id), eq(exclusions.memberA, lo), eq(exclusions.memberB, hi)));
}

/**
 * Pre-draw only. After the draw nothing can be re-sent (the server never keeps anyone's key), so an edit
 * would silently change nothing; the organiser should start over instead.
 */
export async function updateMemberEmail(deps: Deps, groupId: string, adminKey: unknown, memberId: unknown, email: unknown) {
  const g = await requireAdmin(deps.db, groupId, adminKey);
  if (g.status !== "open") fail(409, "The draw has happened, so nothing would be re-sent. Start the draw over to fix an address.");
  const id = requireUuid(memberId, "member id");
  const clean = cleanEmail(email);
  await deps.db.transaction(async (tx) => {
    await lockGroup(tx, g.id);
    const rows = await tx
      .select({ id: members.id, email: members.email, leftAt: members.leftAt })
      .from(members)
      .where(eq(members.groupId, g.id));
    const me = rows.find((m) => m.id === id && !m.leftAt);
    if (!me) fail(404, "Member not found");
    const clash = rows.find((m) => m.id !== id && m.email === clean);
    if (clash && !clash.leftAt) fail(409, "Someone in this group already has that email");
    // A previously-left address may be reused; the unique index needs the old row out of the way.
    if (clash) await tx.update(members).set({ email: `${clash.id}@left.invalid` }).where(eq(members.id, clash.id));
    await tx.update(members).set({ email: clean }).where(eq(members.id, id));
  });
}

/**
 * Discards the draw so the organiser can fix something (a typo'd email, a late exclusion) and draw again.
 * People and exclusions stay. Every old link dies, including any that went to a wrong address.
 * Before the reveal only: afterwards people have seen the result.
 */
export async function resetDraw(deps: Deps, groupId: string, adminKey: unknown) {
  await requireAdmin(deps.db, groupId, adminKey);
  await deps.db.transaction(async (tx) => {
    const g = await lockGroup(tx, groupId);
    if (g.status !== "drawn") fail(409, "There's no draw to start over");
    if (g.revealAt <= deps.now()) fail(409, "The reveal time has passed, so the draw can't be undone");
    await tx.delete(guesses).where(eq(guesses.groupId, g.id));
    await tx.delete(edges).where(eq(edges.groupId, g.id));
    await tx.delete(revealParts).where(eq(revealParts.groupId, g.id));
    await tx.update(members).set({ authHash: null, encEdgeRef: null }).where(eq(members.groupId, g.id));
    await tx.update(groups).set({ status: "open" }).where(eq(groups.id, g.id));
  });
}

/** Pre-draw only. After the draw, people remove themselves, because only they can prove their edge. */
export async function removeMember(deps: Deps, groupId: string, adminKey: unknown, memberId: unknown) {
  const g = await requireAdmin(deps.db, groupId, adminKey);
  if (g.status !== "open") fail(409, "After the draw, people must leave with their own link");
  await deps.db.delete(members).where(and(eq(members.groupId, g.id), eq(members.id, requireUuid(memberId, "member id"))));
}

// ---------------------------------------------------------------------------
// Draw
// ---------------------------------------------------------------------------

function buildSender(deps: Deps, sender: unknown): SenderMailer | null {
  if (sender === undefined || sender === null) return null;
  if (typeof sender !== "object") return fail(400, "Invalid sender");
  const s = sender as Record<string, unknown>;
  try {
    return deps.makeSenderMailer({ provider: String(s.provider ?? ""), user: String(s.user ?? ""), pass: String(s.pass ?? "") });
  } catch (e) {
    // Messages from the builder are fixed strings about the input; they never echo the password.
    return fail(400, e instanceof Error ? e.message : "Invalid sender");
  }
}

export async function draw(deps: Deps, groupId: string, adminKey: unknown, sender?: unknown) {
  await requireAdmin(deps.db, groupId, adminKey);
  const senderMailer = buildSender(deps, sender);
  if (!senderMailer && !deps.mailer.configured) {
    fail(400, "Enter the email account to send everyone's links from.");
  }
  // Check the login BEFORE touching the database, so a typo costs nothing.
  if (senderMailer) await senderMailer.verify().catch((e) => fail(400, e instanceof Error ? e.message : "Couldn't sign in"));
  const mailer: Mailer = senderMailer ?? deps.mailer;

  return deps.db.transaction(async (tx) => {
    const g = await lockGroup(tx, groupId);
    if (g.status !== "open") fail(409, "Already drawn");
    if (g.revealAt <= deps.now()) fail(409, "The reveal time has passed");

    const people = await tx.select().from(members).where(and(eq(members.groupId, g.id), isNull(members.leftAt)));
    const ex = await tx.select().from(exclusions).where(eq(exclusions.groupId, g.id));

    let cycle: string[];
    try {
      cycle = drawCycle(
        people.map((p) => p.id),
        ex.map((e) => [e.memberA, e.memberB] as const),
      );
    } catch (e) {
      if (e instanceof DrawError) fail(422, e.message);
      throw e;
    }

    const { edges: shuffled, refs } = materialise(cycle);
    const edgeByGiver = new Map(refs.map((r) => [r.giverId, r.edgeId]));
    const issued = await Promise.all(
      people.map(async (p) => ({ p, c: await issueMemberCredentials(p.id, edgeByGiver.get(p.id)!) })),
    );

    // Shuffled insertion order, so row order doesn't leak the cycle.
    await tx.insert(edges).values(shuffled.map((e) => ({ id: e.id, groupId: g.id, receiverId: e.receiverId })));
    for (const { p, c } of issued) {
      await tx.update(members).set({ authHash: c.authHash, encEdgeRef: c.encEdgeRef }).where(eq(members.id, p.id));
    }
    await tx.insert(revealParts).values({ groupId: g.id, ...(await deps.sealPart(refs, g.revealAt)) });
    await tx.update(groups).set({ status: "drawn" }).where(eq(groups.id, g.id));

    // Email last, still inside the transaction: if any send fails, nothing is committed.
    const results = await Promise.allSettled(
      issued.map(({ p, c }) =>
        mailer.send({
          to: p.email,
          name: p.name,
          groupName: g.name,
          link: `${deps.appUrl}/m/${p.id}#k=${c.token}`,
        }),
      ),
    );
    if (results.some((r) => r.status === "rejected")) {
      fail(502, "Couldn't email everyone, so the draw was cancelled. Nothing was saved. Try again.");
    }
    const devLinks = results.flatMap((r, i) =>
      r.status === "fulfilled" && r.value.devLink ? [{ name: issued[i].p.name, link: r.value.devLink }] : [],
    );
    return { count: people.length, devLinks };
  });
}

// ---------------------------------------------------------------------------
// Member-facing
// ---------------------------------------------------------------------------

export async function getSession(deps: Deps, memberId: string, authKey: unknown) {
  const m = await requireMember(deps.db, memberId, authKey);
  const g = await loadGroup(deps.db, m.groupId);
  const others = await deps.db
    .select({ id: members.id, name: members.name })
    .from(members)
    .where(and(eq(members.groupId, g.id), isNull(members.leftAt)))
    .orderBy(asc(members.name));
  const [guess] = await deps.db
    .select()
    .from(guesses)
    .where(and(eq(guesses.groupId, g.id), eq(guesses.guesserId, m.id)));
  return {
    member: { id: m.id, name: m.name },
    group: publicGroup(g),
    encEdgeRef: m.encEdgeRef!,
    people: others.filter((o) => o.id !== m.id),
    guess: guess ? { guessedSantaId: guess.guessedSantaId } : null,
  };
}

/** Capability lookup: whoever knows the edge ID may see who it points at. No session. */
export async function getEdgeView(deps: Deps, edgeId: string) {
  const id = requireUuid(edgeId, "edge id");
  const [row] = await deps.db
    .select({
      receiverName: members.name,
      likes: members.likes,
      dislikes: members.dislikes,
      groupId: edges.groupId,
    })
    .from(edges)
    .innerJoin(members, eq(members.id, edges.receiverId))
    .where(eq(edges.id, id));
  if (!row) return fail(404, "Not found");
  const g = await loadGroup(deps.db, row.groupId);
  return {
    receiver: { name: row.receiverName, likes: row.likes, dislikes: row.dislikes },
    group: publicGroup(g),
  };
}

export async function leave(deps: Deps, memberId: string, authKey: unknown, edgeId: unknown) {
  const own = requireUuid(edgeId, "edge id");
  const m = await requireMember(deps.db, memberId, authKey);

  await deps.db.transaction(async (tx) => {
    const g = await lockGroup(tx, m.groupId);
    if (g.revealAt <= deps.now()) fail(409, "Too late: the reveal has happened");
    const current: Edge[] = (await tx.select().from(edges).where(eq(edges.groupId, g.id))).map((e) => ({
      id: e.id,
      receiverId: e.receiverId,
    }));
    let result;
    try {
      result = spliceOut(current, m.id, own);
    } catch (e) {
      if (e instanceof DrawError) fail(422, e.message);
      throw e;
    }
    await tx.update(edges).set({ receiverId: result.updated.receiverId }).where(eq(edges.id, result.updated.id));
    await tx.delete(edges).where(eq(edges.id, result.deletedEdgeId));
    await tx.delete(guesses).where(and(eq(guesses.groupId, g.id), eq(guesses.guesserId, m.id)));
    await tx
      .update(members)
      .set({ leftAt: deps.now(), authHash: null, encEdgeRef: null })
      .where(eq(members.id, m.id));
  });
}

export async function submitGuess(deps: Deps, memberId: string, authKey: unknown, guessedSantaId: unknown) {
  const m = await requireMember(deps.db, memberId, authKey);
  const guessed = requireUuid(guessedSantaId, "member id");
  if (guessed === m.id) fail(422, "You can't be your own Santa");
  const g = await loadGroup(deps.db, m.groupId);
  if (g.revealAt <= deps.now()) fail(409, "Guessing is closed");
  const [target] = await deps.db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, guessed), eq(members.groupId, g.id), isNull(members.leftAt)));
  if (!target) fail(404, "Member not found");
  const inserted = await deps.db
    .insert(guesses)
    .values({ groupId: g.id, guesserId: m.id, guessedSantaId: guessed })
    .onConflictDoNothing()
    .returning({ g: guesses.guesserId });
  if (inserted.length === 0) fail(409, "You've already locked in a guess");
}

// ---------------------------------------------------------------------------
// Reveal
// ---------------------------------------------------------------------------

export type RevealResult =
  | { revealed: false; revealAt: Date; groupName: string; pending: boolean }
  | {
      revealed: true;
      groupName: string;
      revealAt: Date;
      pairs: { giver: string; receiver: string }[];
      cycleOk: boolean;
      guesses: { guesser: string; guessed: string; correct: boolean }[];
    };

export async function getReveal(deps: Deps, groupId: string): Promise<RevealResult> {
  const g = await loadGroup(deps.db, groupId);
  const early = { revealed: false as const, revealAt: g.revealAt, groupName: g.name };
  if (g.status === "open" || g.revealAt > deps.now()) return { ...early, pending: false };

  const parts = await deps.db.select().from(revealParts).where(eq(revealParts.groupId, g.id));
  let refs: GiverRef[];
  try {
    refs = (await Promise.all(parts.map((p) => deps.openPart(p.ciphertext)))).flat();
  } catch {
    // drand hasn't published the round yet (or is unreachable). Delayed, not lost.
    return { ...early, pending: true };
  }

  const es = await deps.db.select().from(edges).where(eq(edges.groupId, g.id));
  const people = await deps.db.select({ id: members.id, name: members.name }).from(members).where(eq(members.groupId, g.id));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const pairMap = resolvePairs(es.map((e) => ({ id: e.id, receiverId: e.receiverId })), refs);

  // Walk the cycle so the UI can show it as a chain.
  const ordered: [string, string][] = [];
  const seen = new Set<string>();
  for (const start of pairMap.keys()) {
    let cur = start;
    while (!seen.has(cur) && pairMap.has(cur)) {
      seen.add(cur);
      const next = pairMap.get(cur)!;
      ordered.push([cur, next]);
      cur = next;
    }
  }

  const gs = await deps.db.select().from(guesses).where(eq(guesses.groupId, g.id));
  return {
    revealed: true,
    groupName: g.name,
    revealAt: g.revealAt,
    pairs: ordered.map(([a, b]) => ({ giver: nameOf.get(a) ?? "?", receiver: nameOf.get(b) ?? "?" })),
    cycleOk: isSingleCycle(pairMap),
    guesses: gs.map((x) => ({
      guesser: nameOf.get(x.guesserId) ?? "?",
      guessed: nameOf.get(x.guessedSantaId) ?? "?",
      // Right if the person they named is, in fact, the one giving to them.
      correct: pairMap.get(x.guessedSantaId) === x.guesserId,
    })),
  };
}
