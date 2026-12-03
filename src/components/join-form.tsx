"use client";
import { useEffect, useState } from "react";
import { api, errMsg, money, when } from "@/lib/client";
import { Button, Card, ErrorNote, Field, H1, Muted, Page, TextArea } from "./ui";

type Group = { id: string; name: string; budgetMinor: number; currency: string; swapAt: string; revealAt: string; status: string };

export function JoinForm({ code }: { code: string }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ late: boolean; devLink?: string } | null>(null);

  useEffect(() => {
    api<Group>(`/api/join/${encodeURIComponent(code)}`).then(setGroup, (e) => setError(errMsg(e)));
  }, [code]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await api<{ late: boolean; devLink?: string }>(`/api/join/${encodeURIComponent(code)}`, {
        body: Object.fromEntries(f),
      });
      setDone(r);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  if (!group) return <Page>{error ? <ErrorNote>{error}</ErrorNote> : <Muted>Loading…</Muted>}</Page>;

  if (done)
    return (
      <Page>
        <H1>You&apos;re in 🎄</H1>
        {done.late ? (
          <Card>
            <p className="text-sm">The draw had already happened, so you&apos;ve been slotted in. Your private link is on its way to your inbox.</p>
            {done.devLink && (
              <Muted>
                Dev mode (no email key set): <a className="break-all underline" href={done.devLink}>{done.devLink}</a>
              </Muted>
            )}
          </Card>
        ) : (
          <Card>
            <p className="text-sm">
              When the organiser runs the draw, you&apos;ll get an email with a private link. <b>Keep that email</b>: the
              link is the only copy of your key.
            </p>
          </Card>
        )}
      </Page>
    );

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <H1>Join {group.name}</H1>
        <Muted>
          Budget {money(group.budgetMinor, group.currency)} · swap {when(group.swapAt)}
        </Muted>
      </div>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Your name" name="name" required maxLength={60} />
          <Field label="Email" name="email" type="email" required hint="Only used to send you your private link." />
          <TextArea label="Things you like" name="likes" maxLength={500} hint="Your Santa sees this." />
          <TextArea label="Things to avoid" name="dislikes" maxLength={500} />
          <ErrorNote>{error}</ErrorNote>
          <Button disabled={busy}>{busy ? "Joining…" : "Join"}</Button>
        </form>
      </Card>
    </Page>
  );
}
