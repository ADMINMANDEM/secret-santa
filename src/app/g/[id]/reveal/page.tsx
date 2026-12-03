import { Suspense } from "react";
import { RevealView } from "@/components/reveal-view";

async function Inner({ params }: PageProps<"/g/[id]/reveal">) {
  const { id } = await params;
  return <RevealView groupId={id} />;
}

export default function Page(props: PageProps<"/g/[id]/reveal">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Inner {...props} />
    </Suspense>
  );
}
