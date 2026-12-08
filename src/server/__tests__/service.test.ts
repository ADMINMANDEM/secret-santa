import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "@/db";
import { deriveKeys, openEdgeRef } from "@/lib/crypto";
import { isSingleCycle } from "@/lib/draw";
import type { GiverRef } from "@/lib/draw";
import * as svc from "../service";
import { ServiceError, type Deps } from "../service";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("service (real Postgres)", () => {
  const { db, pool } = createDb(url ?? "postgres://localhost/none");
  let clock = new Date("2026-12-01T10:00:00Z");
  let sent: { to: string; name: string; link: string }[] = [];
  let failMail = false;
  let badLogin = false;
  let senderUsed: string[] = [];
  let sentViaSender: { to: string; link: string }[] = [];

  const deps: Deps = {
    db,
    appUrl: "http://app.test",
    now: () => clock,
    // Fake timelock: plaintext, but still only readable through openPart.
    sealPart: async (refs, at) => ({ drandRound: Math.floor(at.getTime() / 1000), ciphertext: JSON.stringify(refs) }),
    openPart: async (ct) => JSON.parse(ct) as GiverRef[],
    mailer: {
      configured: true,
      async send(m) {
        if (failMail) throw new Error("smtp down");
        sent.push({ to: m.to, name: m.name, link: m.link });
        return {};
      },
    },
    makeSenderMailer: (s) => {
      senderUsed.push(s.user);
      return {
        configured: true,
        verify: async () => {
          if (badLogin) throw new ServiceError(400, "Couldn't sign in to that email account");
        },
        async send(m) {
          sentViaSender.push({ to: m.to, link: m.link });
          return {};
        },
      };
    },
  };

  beforeEach(async () => {
    await db.execute(sql`truncate groups, members, exclusions, edges, guesses, reveal_parts cascade`);
    clock = new Date("2026-12-01T10:00:00Z");
    sent = [];
    failMail = false;
    badLogin = false;
    senderUsed = [];
    sentViaSender = [];
  });
  afterAll(() => pool.end());

  const names = ["Ann", "Bob", "Cat", "Dan", "Eve"];

  async function setup(n = 5) {
    const g = await svc.createGroup(deps, {
      name: "Office",
      budgetMinor: 2000,
      currency: "GBP",
      swapAt: new Date("2026-12-20T18:00:00Z"),
      revealAt: new Date("2026-12-20T19:00:00Z"),
    });
    const ids: string[] = [];
    for (const name of names.slice(0, n)) {
      const r = await svc.joinGroup(deps, g.joinCode, { name, email: `${name.toLowerCase()}@x.test`, likes: "tea", dislikes: "" });
      ids.push(r.memberId);
    }
    return { g, ids };
  }

  /** What a member's browser does with their emailed link. */
  async function asMember(link: string) {
    const [, rest] = link.split("/m/");
    const [memberId, token] = rest.split("#k=");
    const { authKey, encKey } = await deriveKeys(token, memberId);
    return {
      memberId,
      authKey,
      async edgeId() {
        const s = await svc.getSession(deps, memberId, authKey);
        return openEdgeRef(encKey, memberId, s.encEdgeRef);
      },
    };
  }
  const linkFor = (email: string) => sent.find((m) => m.to === email)!.link;

  async function drawn(n = 5) {
    const { g, ids } = await setup(n);
    await svc.draw(deps, g.groupId, g.adminToken);
    return { g, ids };
  }

  async function revealPairs(groupId: string) {
    clock = new Date("2026-12-20T19:30:00Z");
    const r = await svc.getReveal(deps, groupId);
    if (!r.revealed) throw new Error("not revealed");
    return r;
  }

  it("requires the admin token for admin actions", async () => {
    const { g } = await setup(3);
    await expect(svc.draw(deps, g.groupId, "nope")).rejects.toMatchObject({ status: 401 });
    await expect(svc.getAdminView(deps, g.groupId, g.adminToken.slice(1))).rejects.toMatchObject({ status: 401 });
  });

  it("refuses to draw fewer than 3 people", async () => {
    const { g } = await setup(2);
    await expect(svc.draw(deps, g.groupId, g.adminToken)).rejects.toMatchObject({ status: 422 });
  });

  it("rejects duplicate emails in a group", async () => {
    const { g } = await setup(3);
    await expect(
      svc.joinGroup(deps, g.joinCode, { name: "Ann2", email: "ANN@x.test", likes: "", dislikes: "" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("draws one cycle, emails everyone, and every member can open exactly their own edge", async () => {
    const { g, ids } = await drawn();
    expect(sent).toHaveLength(5);

    const received = new Set<string>();
    for (const n of names) {
      const me = await asMember(linkFor(`${n.toLowerCase()}@x.test`));
      const edge = await svc.getEdgeView(deps, await me.edgeId());
      received.add(edge.receiver.name);
      expect(edge.receiver.name).not.toBe(n);
    }
    expect(received).toEqual(new Set(names));

    const r = await revealPairs(g.groupId);
    expect(r.pairs).toHaveLength(5);
    expect(ids).toHaveLength(5);
    expect(r.cycleOk).toBe(true);
  });

  it("honours exclusions", async () => {
    const { g, ids } = await setup(5);
    await svc.addExclusion(deps, g.groupId, g.adminToken, ids[0], ids[1]);
    await svc.draw(deps, g.groupId, g.adminToken);
    const r = await revealPairs(g.groupId);
    for (const p of r.pairs) {
      const bad = (p.giver === "Ann" && p.receiver === "Bob") || (p.giver === "Bob" && p.receiver === "Ann");
      expect(bad).toBe(false);
    }
  });

  it("rejects a wrong key", async () => {
    await drawn();
    const me = await asMember(linkFor("ann@x.test"));
    await expect(svc.getSession(deps, me.memberId, "AAAA")).rejects.toMatchObject({ status: 401 });
  });

  it("rolls the draw back if an email fails", async () => {
    const { g } = await setup(4);
    failMail = true;
    await expect(svc.draw(deps, g.groupId, g.adminToken)).rejects.toBeInstanceOf(ServiceError);
    failMail = false;
    const view = await svc.getAdminView(deps, g.groupId, g.adminToken);
    expect(view.status).toBe("open");
    await expect(svc.draw(deps, g.groupId, g.adminToken)).resolves.toBeTruthy();
  });

  it("does not reveal before revealAt", async () => {
    const { g } = await drawn();
    const r = await svc.getReveal(deps, g.groupId);
    expect(r.revealed).toBe(false);
    expect(JSON.stringify(r)).not.toContain("receiver");
  });

  it("drop-out keeps a single cycle over the rest, blind", async () => {
    const { g } = await drawn(5);
    const bob = await asMember(linkFor("bob@x.test"));
    await svc.leave(deps, bob.memberId, bob.authKey, await bob.edgeId());

    const r = await revealPairs(g.groupId);
    expect(r.pairs).toHaveLength(4);
    expect(r.pairs.some((p) => p.giver === "Bob" || p.receiver === "Bob")).toBe(false);
    expect(r.cycleOk).toBe(true);
    // The leaver can't get back in.
    await expect(svc.getSession(deps, bob.memberId, bob.authKey)).rejects.toMatchObject({ status: 401 });
  });

  it("won't let the group drop below 3", async () => {
    await drawn(3);
    const ann = await asMember(linkFor("ann@x.test"));
    await expect(svc.leave(deps, ann.memberId, ann.authKey, await ann.edgeId())).rejects.toMatchObject({ status: 422 });
  });

  it("late join splices into the cycle and hands the newcomer their own link, with no email", async () => {
    const { g } = await drawn(4);
    sent = [];
    const joined = await svc.joinGroup(deps, g.joinCode, { name: "Eve", email: "eve@x.test", likes: "", dislikes: "" });
    expect(sent).toHaveLength(0);
    expect(joined.late && joined.link).toMatch(/\/m\/.+#k=/);
    const eve = await asMember((joined as { link: string }).link);
    const edge = await svc.getEdgeView(deps, await eve.edgeId());
    expect(edge.receiver.name).not.toBe("Eve");

    const r = await revealPairs(g.groupId);
    expect(r.pairs).toHaveLength(5);
    expect(r.cycleOk).toBe(true);
  });

  it("guesses are insert-only, locked at reveal, and scored", async () => {
    const { g, ids } = await drawn(4);
    const ann = await asMember(linkFor("ann@x.test"));
    await svc.submitGuess(deps, ann.memberId, ann.authKey, ids[1]);
    await expect(svc.submitGuess(deps, ann.memberId, ann.authKey, ids[2])).rejects.toMatchObject({ status: 409 });
    await expect(svc.submitGuess(deps, ann.memberId, ann.authKey, ann.memberId)).rejects.toMatchObject({ status: 422 });

    const session = await svc.getSession(deps, ann.memberId, ann.authKey);
    expect(session.guess?.guessedSantaId).toBe(ids[1]);

    const r = await revealPairs(g.groupId);
    const annGuess = r.guesses.find((x) => x.guesser === "Ann")!;
    expect(annGuess.guessed).toBe("Bob");
    const truth = r.pairs.find((p) => p.receiver === "Ann")!.giver;
    expect(annGuess.correct).toBe(truth === "Bob");

    const bob = await asMember(linkFor("bob@x.test"));
    await expect(svc.submitGuess(deps, bob.memberId, bob.authKey, ids[0])).rejects.toMatchObject({ status: 409 });
  });

  it("draws with the organiser's own account when given, and never touches the server mailer", async () => {
    const { g } = await setup(4);
    const r = await svc.draw(deps, g.groupId, g.adminToken, { provider: "gmail", user: "org@gmail.com", pass: "abcdabcdabcd" });
    expect(r.count).toBe(4);
    expect(senderUsed).toEqual(["org@gmail.com"]);
    expect(sentViaSender).toHaveLength(4);
    expect(sent).toHaveLength(0);
  });

  it("fails fast, saving nothing, if the organiser's login is wrong", async () => {
    const { g } = await setup(4);
    badLogin = true;
    await expect(
      svc.draw(deps, g.groupId, g.adminToken, { provider: "gmail", user: "org@gmail.com", pass: "wrongwrong" }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await svc.getAdminView(deps, g.groupId, g.adminToken)).status).toBe("open");
    expect(sentViaSender).toHaveLength(0);
  });

  it("needs a sender when the server has no mailer configured", async () => {
    const { g } = await setup(3);
    const bare: Deps = { ...deps, mailer: { configured: false, send: async () => Promise.reject(new Error("no")) } };
    await expect(svc.draw(bare, g.groupId, g.adminToken)).rejects.toMatchObject({ status: 400 });
    expect((await svc.getAdminView(bare, g.groupId, g.adminToken)).needsSender).toBe(true);
  });

  it("lets the organiser fix a typo'd email before the draw, with validation", async () => {
    const { g, ids } = await setup(3);
    await svc.updateMemberEmail(deps, g.groupId, g.adminToken, ids[0], "  ANN.Fixed@X.test ");
    const view = await svc.getAdminView(deps, g.groupId, g.adminToken);
    expect(view.members.find((m) => m.id === ids[0])?.email).toBe("ann.fixed@x.test");
    await expect(svc.updateMemberEmail(deps, g.groupId, g.adminToken, ids[0], "not-an-email")).rejects.toMatchObject({ status: 400 });
    await expect(svc.updateMemberEmail(deps, g.groupId, g.adminToken, ids[0], "bob@x.test")).rejects.toMatchObject({ status: 409 });
    await expect(svc.updateMemberEmail(deps, g.groupId, "nope", ids[0], "a@b.co")).rejects.toMatchObject({ status: 401 });
  });

  it("refuses to edit an email after the draw, since nothing would be resent", async () => {
    const { g, ids } = await drawn(3);
    await expect(svc.updateMemberEmail(deps, g.groupId, g.adminToken, ids[0], "new@x.test")).rejects.toMatchObject({ status: 409 });
  });

  it("starting over wipes the draw, kills old links, keeps people and exclusions, and allows a clean redraw", async () => {
    const { g, ids } = await setup(4);
    await svc.addExclusion(deps, g.groupId, g.adminToken, ids[0], ids[1]);
    await svc.draw(deps, g.groupId, g.adminToken);
    const oldAnn = await asMember(linkFor("ann@x.test"));
    await svc.submitGuess(deps, oldAnn.memberId, oldAnn.authKey, ids[1]);

    await svc.resetDraw(deps, g.groupId, g.adminToken);

    const view = await svc.getAdminView(deps, g.groupId, g.adminToken);
    expect(view.status).toBe("open");
    expect(view.members).toHaveLength(4);
    expect(view.exclusions).toHaveLength(1);
    // The old link, including the one that may have gone to a typo'd address, is dead.
    await expect(svc.getSession(deps, oldAnn.memberId, oldAnn.authKey)).rejects.toMatchObject({ status: 401 });

    // Fix a typo'd address, then redraw. Everyone gets a fresh link.
    await svc.updateMemberEmail(deps, g.groupId, g.adminToken, ids[2], "cat.fixed@x.test");
    sent = [];
    await svc.draw(deps, g.groupId, g.adminToken);
    expect(sent).toHaveLength(4);
    expect(sent.some((m) => m.to === "cat.fixed@x.test")).toBe(true);
    const newAnn = await asMember(linkFor("ann@x.test"));
    expect((await svc.getSession(deps, newAnn.memberId, newAnn.authKey)).guess).toBeNull();
    await expect(svc.getSession(deps, oldAnn.memberId, oldAnn.authKey)).rejects.toMatchObject({ status: 401 });

    const r = await revealPairs(g.groupId);
    expect(r.pairs).toHaveLength(4);
    expect(r.cycleOk).toBe(true);
    // Exclusion still honoured on the second draw.
    for (const p of r.pairs) expect((p.giver === "Ann" && p.receiver === "Bob") || (p.giver === "Bob" && p.receiver === "Ann")).toBe(false);
  });

  it("only allows starting over after a draw, before the reveal, and for the organiser", async () => {
    const { g } = await setup(3);
    await expect(svc.resetDraw(deps, g.groupId, g.adminToken)).rejects.toMatchObject({ status: 409 });
    await svc.draw(deps, g.groupId, g.adminToken);
    await expect(svc.resetDraw(deps, g.groupId, "nope")).rejects.toMatchObject({ status: 401 });
    clock = new Date("2026-12-21T00:00:00Z");
    await expect(svc.resetDraw(deps, g.groupId, g.adminToken)).rejects.toMatchObject({ status: 409 });
  });

  it("only lets joins pre-reveal", async () => {
    const { g } = await drawn(3);
    clock = new Date("2026-12-21T00:00:00Z");
    await expect(
      svc.joinGroup(deps, g.joinCode, { name: "Zed", email: "z@x.test", likes: "", dislikes: "" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("resolvePairs sanity: helper agrees with isSingleCycle", () => {
    expect(isSingleCycle(new Map([["a", "b"], ["b", "c"], ["c", "a"]]))).toBe(true);
  });
});
