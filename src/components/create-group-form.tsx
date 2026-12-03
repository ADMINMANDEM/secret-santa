"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errMsg } from "@/lib/client";
import { Button, ErrorNote, Field, Select } from "./ui";

/** `datetime-local` value N days ahead at 19:00 local. */
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 864e5);
  d.setHours(19, 0, 0, 0);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function CreateGroupForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  // Defaults depend on "now", which Cache Components forbids during prerender, so fill them in after mount.
  useEffect(() => {
    const els = formRef.current?.elements as unknown as Record<string, HTMLInputElement>;
    for (const name of ["swapAt", "revealAt"]) if (els && !els[name].value) els[name].value = inDays(14);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await api<{ groupId: string; adminToken: string }>("/api/groups", {
        body: {
          name: f.get("name"),
          budgetMinor: Math.round(Number(f.get("budget")) * 100),
          currency: f.get("currency"),
          swapAt: new Date(String(f.get("swapAt"))).toISOString(),
          revealAt: new Date(String(f.get("revealAt"))).toISOString(),
        },
      });
      router.push(`/g/${r.groupId}/admin#k=${r.adminToken}`);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Group name" name="name" placeholder="Office Secret Santa" required maxLength={80} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Budget" name="budget" type="number" min="1" step="0.01" defaultValue="20" required />
        <Select label="Currency" name="currency" defaultValue="GBP">
          <option>GBP</option>
          <option>EUR</option>
          <option>USD</option>
        </Select>
      </div>
      <Field label="Gift swap" name="swapAt" type="datetime-local" required />
      <Field
        label="Reveal"
        name="revealAt"
        type="datetime-local"
       
        required
        hint="Who-had-whom is timelocked until then. Nobody can open it early, including you."
      />
      <ErrorNote>{error}</ErrorNote>
      <Button disabled={busy}>{busy ? "Creating…" : "Create group"}</Button>
    </form>
  );
}
