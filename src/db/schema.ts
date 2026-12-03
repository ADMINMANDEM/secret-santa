/**
 * Data model for a reusable, organiser-blind Secret Santa.
 *
 * The one rule that everything else bends around:
 *   THE DATABASE NEVER STORES "giver -> receiver" IN PLAINTEXT.
 *
 * - `edges` knows who RECEIVES on each edge, but not who gives.
 * - Each member holds an encrypted pointer to their edge (`encEdgeRef`), sealed with a
 *   key derived from their magic-link token. The token lives in the URL fragment, so the
 *   server only ever sees it once, at draw time, and never stores it.
 * - The full cycle is also timelock-encrypted to the reveal moment (`reveals`), so the
 *   party screen can decrypt it when drand publishes that round, and not a second before.
 */
import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  pgEnum,
  primaryKey,
  index,
  uniqueIndex,
  bigint,
} from "drizzle-orm/pg-core";

export const groupStatus = pgEnum("group_status", ["open", "drawn", "revealed"]);

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Budget in minor units (pence) so nobody gets bitten by floats. */
  budgetMinor: integer("budget_minor").notNull(),
  currency: text("currency").notNull().default("GBP"),
  swapAt: timestamp("swap_at", { withTimezone: true }).notNull(),
  revealAt: timestamp("reveal_at", { withTimezone: true }).notNull(),
  status: groupStatus("status").notNull().default("open"),
  /** Hash of the organiser's admin token. The organiser can manage people, not see pairings. */
  adminAuthHash: text("admin_auth_hash").notNull(),
  /** Public join code for the pre-draw join link. Knowing it only lets you join. */
  joinCode: text("join_code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("groups_join_code_idx").on(t.joinCode)]);

export const members = pgTable("members", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  likes: text("likes").notNull().default(""),
  dislikes: text("dislikes").notNull().default(""),
  /** sha256(authKey). authKey = HKDF(token, "auth"). Set at draw time. */
  authHash: text("auth_hash"),
  /** AES-GCM(encKey, edgeId) with memberId as AAD. encKey = HKDF(token, "enc"), never leaves the browser. */
  encEdgeRef: text("enc_edge_ref"),
  leftAt: timestamp("left_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("members_group_idx").on(t.groupId),
  uniqueIndex("members_group_email_idx").on(t.groupId, t.email),
]);

/** Symmetric "these two must not draw each other" pairs. Stored with memberA < memberB. */
export const exclusions = pgTable("exclusions", {
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  memberA: uuid("member_a").notNull().references(() => members.id, { onDelete: "cascade" }),
  memberB: uuid("member_b").notNull().references(() => members.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.memberA, t.memberB] })]);

/**
 * One row per gift. Note what is NOT here: the giver.
 * IDs are random v4 UUIDs and rows are inserted in shuffled order, so physical row
 * order doesn't leak the cycle either.
 */
export const edges = pgTable("edges", {
  id: uuid("id").primaryKey(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  receiverId: uuid("receiver_id").notNull().references(() => members.id),
}, (t) => [index("edges_group_idx").on(t.groupId)]);

/** Locked on submit: one guess per member, no updates. Enforced by the PK + insert-only API. */
export const guesses = pgTable("guesses", {
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  guesserId: uuid("guesser_id").notNull().references(() => members.id, { onDelete: "cascade" }),
  guessedSantaId: uuid("guessed_santa_id").notNull().references(() => members.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.groupId, t.guesserId] })]);

/**
 * Timelocked "who holds which edge" maps: each part decrypts to [{ edgeId, giverId }].
 *
 * Why parts rather than one blob: after a splice the server doesn't know the cycle, so it
 * can't re-seal it. It doesn't need to. At reveal time we decrypt every part, then join
 * edgeId -> giverId (from the timelock) with edgeId -> receiverId (from `edges`, which IS
 * kept current by splices). Edges deleted by a drop-out simply don't join.
 *   - Draw:      one part covering every edge.
 *   - Late join: one extra part for the newcomer's new edge.
 */
export const revealParts = pgTable("reveal_parts", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  drandRound: bigint("drand_round", { mode: "number" }).notNull(),
  ciphertext: text("ciphertext").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("reveal_parts_group_idx").on(t.groupId)]);
