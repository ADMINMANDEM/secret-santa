"use client";
import { useEffect, useState } from "react";
import { deriveKeys, openEdgeRef } from "@/lib/crypto";
import { buildGiftPrompt } from "@/lib/giftPrompt";
import { api, errMsg, money, useFragmentKey, when } from "@/lib/client";
import { Button, Card, CopyArea, ErrorNote, H1, H2, Muted, Page, Select } from "./ui";

type Group = { id: string; name: string; budgetMinor: number; currency: string; swapAt: string; revealAt: string };
type Session = {
  member: { id: string; name: string };
  group: Group;
  encEdgeRef: string;
  people: { id: string; name: string }[];
  guess: { guessedSantaId: string } | null;
};
type EdgeView = {
  receiver: { name: string; likes: string; dislikes: string };
  group: Group;
};

export function MemberView({ memberId }: { memberId: string }) {
  const token = useFragmentKey();
  const [session, setSession] = useState<Session | null>(null);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [edge, setEdge] = useState<EdgeView | null>(null);
  const [authKey, setAuthKey] = useState("");
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(false);

  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const { authKey, encKey } = await deriveKeys(token, memberId);
        const s = await api<Session>(`/api/members/${memberId}/session`, { body: { authKey } });
        // The server can't read this. Only this browser, holding the fragment key, can.
        const id = await openEdgeRef(encKey, memberId, s.encEdgeRef);
        const e = await api<EdgeView>("/api/edge", { body: { edgeId: id } });
        setAuthKey(authKey);
        setSession(s);
        setEdgeId(id);
        setEdge(e);
      } catch (e) {
        setFatal(
          e instanceof DOMException
            ? "This link looks damaged. Make sure you copied everything, including the part after the #."
            : errMsg(e),
        );
      }
    })();
  }, [token, memberId]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (token === undefined) return <Page><Muted>Loading…</Muted></Page>;
  if (token === null)
    return (
      <Page>
        <H1>This link is missing its key</H1>
        <Muted>
          Your private link has a long part after a <code>#</code>. Some apps cut it off. Open the original email and use the link from there.
        </Muted>
      </Page>
    );
  if (fatal) return <Page><H1>Can&apos;t open this link</H1><ErrorNote>{fatal}</ErrorNote></Page>;
  if (left)
    return (
      <Page>
        <H1>You&apos;re out 👋</H1>
        <Muted>Your Santa has been quietly re-pointed to someone new. Nobody learned who you were buying for.</Muted>
      </Page>
    );
  if (!session || !edge || !edgeId) return <Page><Muted>Unlocking…</Muted></Page>;

  const g = session.group;
  const revealed = new Date(g.revealAt) <= new Date();

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <Muted>Hi {session.member.name} 👋 for {g.name}</Muted>
        <H1>You&apos;re buying for {edge.receiver.name}</H1>
        <Muted>
          Up to {money(g.budgetMinor, g.currency)} · swap {when(g.swapAt)}
        </Muted>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <Card>
        <H2>What {edge.receiver.name} says</H2>
        <div className="grid gap-3 break-words text-sm sm:grid-cols-2">
          <div>
            <p className="font-medium">👍 Likes</p>
            <p className="text-zinc-600 dark:text-zinc-400">{edge.receiver.likes || "Nothing given"}</p>
          </div>
          <div>
            <p className="font-medium">👎 Avoid</p>
            <p className="text-zinc-600 dark:text-zinc-400">{edge.receiver.dislikes || "Nothing given"}</p>
          </div>
        </div>
      </Card>

      <Card>
        <H2>💡 Stuck for ideas?</H2>
        <Muted>
          Paste this into your favourite AI (ChatGPT, Claude, Gemini…). It already knows the budget, the deadline and what{" "}
          {edge.receiver.name} likes, and it doesn&apos;t include their name.
        </Muted>
        <CopyArea
          value={buildGiftPrompt({
            likes: edge.receiver.likes,
            dislikes: edge.receiver.dislikes,
            budgetMinor: g.budgetMinor,
            currency: g.currency,
            swapAt: new Date(g.swapAt),
          })}
        />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a className="underline" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Open Claude</a>
          <a className="underline" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a>
          <a className="underline" href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Open Gemini</a>
        </div>
      </Card>

      <Card>
        <H2>🕵️ Who&apos;s your Santa?</H2>
        {session.guess ? (
          <Muted>
            Locked in: you guessed <b>{session.people.find((p) => p.id === session.guess!.guessedSantaId)?.name ?? "someone"}</b>.
            We&apos;ll see at the reveal.
          </Muted>
        ) : revealed ? (
          <Muted>Guessing is closed.</Muted>
        ) : (
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const pick = String(new FormData(e.currentTarget).get("santa"));
              run(async () => {
                await api(`/api/members/${memberId}/guess`, { body: { authKey, guessedSantaId: pick } });
                setSession({ ...session, guess: { guessedSantaId: pick } });
              });
            }}
          >
            <Select label="I think it's… (one guess, no take-backs)" name="santa" defaultValue={session.people[0]?.id}>
              {session.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Button disabled={busy}>Lock in</Button>
          </form>
        )}
      </Card>

      <a className="text-sm underline" href={`/g/${g.id}/reveal`}>Party reveal page →</a>

      {!revealed && (
        <Card>
          <H2>Can&apos;t make it?</H2>
          <Muted>Dropping out re-routes your Santa to someone new without anyone learning who you had.</Muted>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (!confirm("Drop out of the Secret Santa? This can't be undone.")) return;
              run(async () => {
                await api(`/api/members/${memberId}/leave`, { body: { authKey, edgeId } });
                setLeft(true);
              });
            }}
          >
            Drop out
          </Button>
        </Card>
      )}
    </Page>
  );
}
