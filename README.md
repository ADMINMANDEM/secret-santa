# Secret Santa (organiser-blind)

A reusable Secret Santa where the database never holds "who has whom" in plaintext, and the
reveal is timelocked to the party via drand.

## What's built

| Piece | File | Status |
|---|---|---|
| Schema (groups, members, exclusions, edges, guesses, reveal parts) | `src/db/schema.ts` + `drizzle/` | ✅ |
| Single-cycle draw with exclusions (randomised backtracking) | `src/lib/draw.ts` | ✅ property-tested |
| Blind drop-out / late-join splicing | `src/lib/draw.ts` | ✅ property-tested |
| Fragment-key crypto (HKDF auth/enc split, AES-GCM, AAD-bound) | `src/lib/crypto.ts` | ✅ tested |
| Timelock reveal (tlock-js / drand quicknet) | `src/lib/timelock.ts` | ✅ live round-trip tested |
| Service layer (create, join, draw, leave, guess, reveal), tested against real Postgres | `src/server/service.ts` | ✅ |
| API routes (all mutations are POST) | `src/app/api/` | ✅ |
| Email (Resend, dev-mode fallback shows links in the admin UI) | `src/server/mail.ts` | ✅ |
| Gift-idea prompt the giver pastes into their own AI (no server API, no key) | `src/lib/giftPrompt.ts` | ✅ |
| UI: create, admin, join, private link, party reveal | `src/app/`, `src/components/` | ✅ |
| Fix a typo'd email (before the draw) or start the draw over (before the reveal). A link can't be re-sent: the server never keeps keys | `src/server/service.ts` | ✅ |

```bash
createdb santa && createdb santa_test
cp .env.example .env.local   # then edit; DATABASE_URL=postgres://localhost/santa
set -a; . ./.env.local; set +a; npx drizzle-kit migrate   # and again with DATABASE_URL=$TEST_DATABASE_URL
npm run dev
npm test            # unit + property tests; DB tests run when TEST_DATABASE_URL is set
npm run test:drand  # live drand round-trip (~15s, needs network)
npm run typecheck
```

## Threat model, stated honestly

**Protects against:** anyone browsing the database (organiser included) learning pairings
before the reveal, and anyone at all decrypting the reveal before `revealAt`.

**Does not protect against:** the person running the server deliberately changing the code.
The draw happens in server memory, and each member's private-link token passes through it once, at draw time. "Blind at
rest, not blind in flight." Keep the repo public so cheating would at least be visible.

## How blindness works

```
edges:    (edge_id, receiver_id)                 <- plaintext, giver absent
members:  enc_edge_ref = AES-GCM(encKey, edge_id) <- only the member can open
link:     /m/<memberId>#k=<token>                 <- fragment: never sent to server or scanners
          token --HKDF--> authKey (sent, stored hashed) + encKey (stays in browser)
reveal:   timelock([{edge_id, giver_id}], revealAt) joined with edges at reveal time
```

- **Drop-out:** the leaver decrypts their own edge (L -> R). The edge pointing at L is found by
  receiver and redirected to R. L's Santa just sees a new name, and nobody learns who they are.
- **Late join:** cut a random edge A -> B into A -> new -> B. A's exclusions can't be checked
  (A is unknown, which is the point), only new -> B's.
- **Lost link = lost assignment**, by design. The email is the only copy of the key. Say so,
  loudly, in the email.

## Rules for whoever writes the routes (you)

1. **GETs have no side effects.** Defender Safe Links and similar scanners open every link in
   every email. Every mutation is a POST from a button.
2. Guesses are **insert-only** (PK on group + guesser). No update route exists.
3. Insert edges in the shuffled order `materialise()` returns.
4. Never log request bodies on edge or idea routes.
5. Gift ideas are a copy-paste prompt built in the browser (`giftPrompt.ts`), so the server never calls a model. The recipient's
   likes are fenced as data and stripped of `<`/`>`, because someone will put prompt injection in their likes box.

## Deploying (Vercel + Neon)

1. **Database.** Link the Neon project (`neon init`, `neon deploy`), which writes `DATABASE_URL` (pooled, host contains
   `-pooler`) and `DATABASE_URL_UNPOOLED` (direct) into `.env.local`. Migrate once from your machine, and again after any
   schema change. `drizzle.config.ts` automatically uses the **direct** URL, because migrations must not go through the pooler:
   ```bash
   set -a; . ./.env.local; set +a; npm run db:migrate
   ```
   Local `next dev` stays on your local Postgres via `.env.development.local` (git-ignored), so dev never writes to Neon.
2. **Email: nothing to configure.** By default the **organiser enters their own email account** (Gmail, Yahoo, iCloud or Outlook,
   with an app password) on the draw screen. It's used once to send that group's links and is never stored or logged, so you run
   no sender and carry no abuse risk. Only fixed provider hosts are allowed (no arbitrary SMTP host).
   - **Caveat, stated in the UI:** the provider keeps a copy of each email in the organiser's Sent folder, and each contains a
     private link. The organiser must not open them (a spare account avoids the temptation).
   - **Late joiners** are shown their link on the page right after joining (nothing is emailed). They must save it.
   - *Optional server-wide sender:* set `SMTP_USER` + `SMTP_PASS` (Gmail app password) or `RESEND_API_KEY` + `MAIL_FROM`, and
     organisers can leave the form blank. Don't do this on a public site: anyone could then send email from your account.
3. **Vercel project.** Import the repo and set these environment variables:

   | Var | Notes |
   |---|---|
   | `DATABASE_URL` | Neon **pooled** URL (the app runs on this). `DATABASE_URL_UNPOOLED` is only for migrations from your machine |
   | `APP_URL` | Public origin, e.g. `https://santa.example.com`. Every emailed link is built from it; the app errors without it in production |
   | `SMTP_*` / `RESEND_*` | Optional, see step 2. Leave unset so organisers use their own account |

4. **Smoke test after deploy:** create a group, join with 3 addresses you own, draw, open a link on your phone, and check the
   email arrives. Use a reveal time a couple of minutes ahead to see the drand reveal.

Notes:
- The server needs outbound HTTPS to `api.drand.sh`-family hosts (draw and reveal) and `api.resend.com` or `smtp.gmail.com:465`.
- Responses on `/m`, `/g`, `/join` and `/api` are `no-store` + `noindex`, and `Referrer-Policy: no-referrer` is set everywhere.
- Known gap: no rate limiting on group creation or late joins, so a leaked join code could be used to send link emails to arbitrary
  addresses. Put Vercel's firewall / rate limiting in front before sharing widely.
