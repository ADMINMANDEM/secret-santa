"use client";
import { useCallback, useEffect, useState } from "react";
import { api, errMsg, money, useFragmentKey, when } from "@/lib/client";
import { Button, Card, CopyBox, ErrorNote, Field, H1, H2, Muted, Page, Select } from "./ui";

type View = {
  group: { name: string; budgetMinor: number; currency: string; swapAt: string; revealAt: string };
  joinCode: string;
  status: "open" | "drawn" | "revealed";
  needsSender: boolean;
  members: { id: string; name: string; email: string }[];
  leftCount: number;
  exclusions: { a: string; b: string }[];
};

export function AdminPanel({ groupId }: { groupId: string }) {
  const key = useFragmentKey();
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [devLinks, setDevLinks] = useState<{ name: string; link: string }[]>([]);
  const storeKey = `santa-devlinks-${groupId}`;


  const fetchView = useCallback(
    () => api<View>(`/api/groups/${groupId}/admin`, { adminKey: key ?? undefined }),
    [groupId, key],
  );

  useEffect(() => {
    if (!key) return;
    fetchView().then(setView, (e) => setError(errMsg(e)));
  }, [key, fetchView]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      setView(await fetchView());
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (key === undefined) return <Page><Muted>Loading…</Muted></Page>;
  if (key === null)
    return (
      <Page>
        <H1>Admin link needed</H1>
        <Muted>This page needs the full admin link, including the part after the #. It was shown when you created the group.</Muted>
      </Page>
    );
  if (!view) return <Page>{error ? <ErrorNote>{error}</ErrorNote> : <Muted>Loading…</Muted>}</Page>;

  const nameOf = (id: string) => view.members.find((m) => m.id === id)?.name ?? "?";
  const open = view.status === "open";
  // Dev-mode links are never stored server-side; keep them for this tab so a refresh doesn't lose them.
  // Safe to read here: the view only exists after a client-side fetch.
  const links = devLinks.length ? devLinks : (JSON.parse(sessionStorage.getItem(storeKey) ?? "[]") as typeof devLinks);
  // Only rendered after a client-side fetch, so window is always defined here.
  const joinUrl = `${window.location.origin}/join/${view.joinCode}`;

  return (
    <Page>
      <div className="flex flex-col gap-2">
        <H1>{view.group.name}</H1>
        <Muted>
          {money(view.group.budgetMinor, view.group.currency)} · swap {when(view.group.swapAt)} · reveal {when(view.group.revealAt)}
        </Muted>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <Card>
        <H2>🔖 Bookmark this page</H2>
        <Muted>
          The address bar holds your admin key. It can manage people but can never show who has whom, and it can&apos;t be
          recovered if lost.
        </Muted>
      </Card>

      <Card>
        <H2>Invite people</H2>
        <CopyBox value={joinUrl} />
        <Muted>{open ? "Anyone with this link can join until you draw." : "Joining after the draw slots people in blind."}</Muted>
      </Card>

      <Card>
        <H2>People ({view.members.length})</H2>
        {view.members.length === 0 && <Muted>Nobody yet. Share the invite link.</Muted>}
        <ul className="flex flex-col divide-y divide-black/[.06] dark:divide-white/[.1]">
          {view.members.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 py-2 text-sm">
              {editing === m.id ? (
                <form
                  className="flex flex-col gap-2 sm:flex-row sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const email = String(new FormData(e.currentTarget).get("email"));
                    act(async () => {
                      await api(`/api/groups/${groupId}/members/email`, { body: { memberId: m.id, email }, adminKey: key });
                      setEditing(null);
                    });
                  }}
                >
                  <Field label={`${m.name}'s email`} name="email" type="email" defaultValue={m.email} required autoFocus />
                  <div className="flex gap-2">
                    <Button disabled={busy}>Save</Button>
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words">
                    {m.name} <span className="break-all text-zinc-500">· {m.email}</span>
                  </span>
                  {open && (
                    <span className="flex gap-2">
                      <Button variant="ghost" className="h-10 px-4" disabled={busy} onClick={() => setEditing(m.id)}>
                        Edit email
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-10 px-4"
                        disabled={busy}
                        onClick={() => act(() => api(`/api/groups/${groupId}/members/remove`, { body: { memberId: m.id }, adminKey: key }))}
                      >
                        Remove
                      </Button>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {view.leftCount > 0 && <Muted>{view.leftCount} dropped out after the draw.</Muted>}
      </Card>

      {open && (
        <Card>
          <H2>Who shouldn&apos;t get each other?</H2>
          <Muted>Partners, housemates, last year&apos;s match. Works both ways.</Muted>
          {view.exclusions.map((x) => (
            <div key={`${x.a}${x.b}`} className="flex items-center justify-between gap-3 text-sm">
              <span>
                {nameOf(x.a)} ↔ {nameOf(x.b)}
              </span>
              <Button
                variant="ghost"
                className="h-10 px-4"
                disabled={busy}
                onClick={() => act(() => api(`/api/groups/${groupId}/exclusions`, { method: "DELETE", body: x, adminKey: key }))}
              >
                Remove
              </Button>
            </div>
          ))}
          {view.members.length >= 2 && (
            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                act(() => api(`/api/groups/${groupId}/exclusions`, { body: { a: f.get("a"), b: f.get("b") }, adminKey: key }));
              }}
            >
              <Select label="Person" name="a" defaultValue={view.members[0].id}>
                {view.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
              <Select label="Not" name="b" defaultValue={view.members[1].id}>
                {view.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
              <Button disabled={busy}>Add</Button>
            </form>
          )}
        </Card>
      )}

      {open ? (
        <Card>
          <H2>Run the draw</H2>
          <Muted>
            Everyone is emailed their own private link. There&apos;s no undo, and it needs at least 3 people.
          </Muted>
          <form
            className="flex flex-col gap-4"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const sender = view.needsSender || f.get("pass")
                ? { provider: f.get("provider"), user: f.get("user"), pass: f.get("pass") }
                : undefined;
              act(async () => {
                const r = await api<{ devLinks: { name: string; link: string }[] }>(`/api/groups/${groupId}/draw`, {
                  body: { sender },
                  adminKey: key,
                });
                setDevLinks(r.devLinks);
                if (r.devLinks.length) sessionStorage.setItem(storeKey, JSON.stringify(r.devLinks));
              });
            }}
          >
            <div className="flex flex-col gap-3 rounded-xl bg-zinc-100 p-3 dark:bg-zinc-900">
              <p className="text-sm font-medium">Send the emails from your own account</p>
              <Select label="Provider" name="provider" defaultValue="gmail">
                <option value="gmail">Gmail</option>
                <option value="yahoo">Yahoo</option>
                <option value="icloud">iCloud</option>
                <option value="outlook">Outlook</option>
              </Select>
              <Field label="Your email address" name="user" type="email" required={view.needsSender} autoComplete="off" />
              <Field
                label="App password"
                name="pass"
                type="password"
                required={view.needsSender}
                autoComplete="new-password"
                hint="Not your normal password. Create an app password in your account's security settings (Gmail needs 2-Step Verification on)."
              />
              <ul className="list-disc pl-5 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                <li>Used once to send these emails, then discarded. It&apos;s never saved or logged.</li>
                <li>
                  <b>Your Sent folder will keep a copy of every email, and each one contains someone&apos;s private link.</b>{" "}
                  Don&apos;t open them, or you&apos;ll see who has whom. Using a spare account avoids the temptation.
                </li>
              </ul>
              {!view.needsSender && <Muted>Optional: this server also has its own email set up, so you can leave these blank.</Muted>}
            </div>
            <Button disabled={busy || view.members.length < 3}>{busy ? "Signing in and drawing…" : "Draw names"}</Button>
          </form>
        </Card>
      ) : (
        <Card>
          <H2>✅ Drawn</H2>
          <Muted>{links.length > 0 ? "Links are below, so send each person theirs." : "Emails are out."} The reveal unlocks at the time above.</Muted>
          <a className="text-sm underline" href={`/g/${groupId}/reveal`}>Party reveal page →</a>
          <div className="flex flex-col gap-2 rounded-xl bg-zinc-100 p-3 dark:bg-zinc-900">
            <p className="text-sm font-medium">Someone didn&apos;t get their email?</p>
            <Muted>
              A link can&apos;t be re-sent: the server never keeps anyone&apos;s key, which is what keeps you blind. If an address was wrong,
              start the draw over, fix the email, and draw again. Everyone gets a new link and <b>all old links stop working</b>, including
              any that went to a wrong address. Anyone who already opened theirs will get a different person.
            </Muted>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (!confirm("Start the draw over? Every link sent so far stops working, and people who have already looked will get someone different.")) return;
                act(async () => {
                  await api(`/api/groups/${groupId}/reset`, { body: {}, adminKey: key });
                  setDevLinks([]);
                  sessionStorage.removeItem(storeKey);
                });
              }}
            >
              Start the draw over
            </Button>
          </div>
        </Card>
      )}

      {links.length > 0 && (
        <Card>
          <H2>✉️ Private links (dev mode: no email key set)</H2>
          <Muted>
            Nothing was emailed, so send each person their own link. Don&apos;t open them: whoever opens a link sees that
            person&apos;s assignment. With an email key set, this panel never exists.
          </Muted>
          <ul className="flex flex-col gap-3">
            {links.map((d) => (
              <li key={d.link} className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium">{d.name}</span>
                <CopyBox value={d.link} />
              </li>
            ))}
          </ul>
          <Button
            variant="ghost"
            onClick={() => navigator.clipboard?.writeText(links.map((d) => `${d.name}: ${d.link}`).join("\n"))}
          >
            Copy all
          </Button>
        </Card>
      )}
    </Page>
  );
}
