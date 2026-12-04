"use client";
import { useEffect, useState } from "react";
import { api, errMsg, when } from "@/lib/client";
import { Confetti } from "./confetti";
import { Button, ErrorNote, H1, H2, Card, Muted, Page } from "./ui";

type Reveal =
  | { revealed: false; revealAt: string; groupName: string; pending: boolean }
  | {
      revealed: true;
      groupName: string;
      pairs: { giver: string; receiver: string }[];
      cycleOk: boolean;
      guesses: { guesser: string; guessed: string; correct: boolean }[];
    };

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((new Date(to).getTime() - now) / 1000));
  const parts = [
    [Math.floor(s / 86400), "d"],
    [Math.floor((s % 86400) / 3600), "h"],
    [Math.floor((s % 3600) / 60), "m"],
    [s % 60, "s"],
  ] as const;
  return (
    <p className="font-mono text-3xl tabular-nums sm:text-4xl text-zinc-950 dark:text-zinc-50">
      {parts.map(([n, u]) => `${n}${u}`).join(" ")}
    </p>
  );
}

export function RevealView({ groupId }: { groupId: string }) {
  const [data, setData] = useState<Reveal | null>(null);
  const [error, setError] = useState("");
  const [burst, setBurst] = useState(0);

  // Poll: while locked this also picks up the moment the reveal opens.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await api<Reveal>(`/api/groups/${groupId}/reveal`);
        if (stop) return;
        setData(r);
        setError("");
        if (!r.revealed) timer = setTimeout(tick, r.pending ? 5000 : 10000);
      } catch (e) {
        if (!stop) {
          setError(errMsg(e));
          timer = setTimeout(tick, 15000);
        }
      }
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [groupId]);

  if (!data) return <Page>{error ? <ErrorNote>{error}</ErrorNote> : <Muted>Loading…</Muted>}</Page>;

  if (!data.revealed)
    return (
      <Page>
        <H1>{data.groupName}</H1>
        <Card>
          <H2>🔒 Locked until {when(data.revealAt)}</H2>
          <Countdown to={data.revealAt} />
          <Muted>
            {data.pending
              ? "It's time, waiting on the drand network to publish the key. This can take a few seconds."
              : "The pairings are timelocked. Nobody, including the organiser, can open them early."}
          </Muted>
        </Card>
        <ErrorNote>{error}</ErrorNote>
      </Page>
    );

  const scored = data.guesses.filter((g) => g.correct);
  return (
    <Page>
      {/* Fires once when this view first shows revealed data, whether live or on arrival. */}
      <Confetti fire burst={burst} />
      <H1>🎁 {data.groupName}: the reveal</H1>
      <div>
        <Button variant="ghost" onClick={() => setBurst((n) => n + 1)}>🎉 Again!</Button>
      </div>
      {!data.cycleOk && <ErrorNote>The pairings don&apos;t form one clean loop. Someone may have dropped out mid-reveal.</ErrorNote>}
      <Card>
        <H2>Who had whom</H2>
        <ol className="flex flex-col gap-2 break-words text-base sm:text-sm">
          {data.pairs.map((p) => (
            <li key={p.giver}>
              <b>{p.giver}</b> <span className="text-zinc-400">🎁→</span> {p.receiver}
            </li>
          ))}
        </ol>
      </Card>
      <Card>
        <H2>🕵️ Guesses ({scored.length}/{data.guesses.length} right)</H2>
        {data.guesses.length === 0 && <Muted>Nobody guessed.</Muted>}
        <ul className="flex flex-col gap-2 break-words text-base sm:text-sm">
          {data.guesses.map((g) => (
            <li key={g.guesser}>
              {g.correct ? "🎯" : "❌"} <b>{g.guesser}</b> guessed {g.guessed}
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}
