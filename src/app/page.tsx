import { CreateGroupForm } from "@/components/create-group-form";

const steps = [
  {
    emoji: "🎁",
    title: "Set up a group",
    body: "Add names and any exclusions (partners, last year's match). Nobody sees the draw, organiser included.",
  },
  {
    emoji: "🔐",
    title: "Everyone gets a private link",
    body: "Each link holds the only key to one assignment. Lose it and the assignment is gone, by design.",
  },
  {
    emoji: "⏳",
    title: "Timelocked reveal",
    body: "At party time the pairings unlock for everyone at once, courtesy of drand.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col items-center bg-gradient-to-b from-red-50 via-zinc-50 to-emerald-50 font-sans dark:from-[#1c0709] dark:via-black dark:to-[#04160d]">
      <main className="flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-14 sm:gap-16 sm:px-16 sm:py-24">
        <header className="flex flex-col gap-5">
          <p className="text-sm font-medium uppercase tracking-widest text-red-700 dark:text-red-400">
            Secret Santa
          </p>
          <h1 className="text-3xl font-semibold leading-tight sm:text-4xl tracking-tight text-zinc-950 dark:text-zinc-50">
            A draw even the organiser can&apos;t peek at.
          </h1>
          <p className="max-w-xl text-lg leading-8 text-zinc-600 dark:text-zinc-400">
            Pairings are encrypted before they touch the database and timelocked
            until the party. No spoilers, no &ldquo;I accidentally saw the
            spreadsheet&rdquo;.
          </p>
        </header>

        <section id="create" className="flex flex-col gap-4 rounded-2xl border border-black/[.08] bg-white p-4 sm:p-6 dark:border-white/[.145] dark:bg-zinc-950">
          <h2 className="text-lg font-medium text-zinc-950 dark:text-zinc-50">Start a group</h2>
          <CreateGroupForm />
        </section>

        <ol className="grid gap-6 sm:grid-cols-3">
          {steps.map((s) => (
            <li
              key={s.title}
              className="flex flex-col gap-2 rounded-2xl border border-black/[.08] bg-white p-5 dark:border-white/[.145] dark:bg-zinc-950"
            >
              <span className="text-2xl">{s.emoji}</span>
              <h2 className="font-medium text-zinc-950 dark:text-zinc-50">
                {s.title}
              </h2>
              <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                {s.body}
              </p>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
