import { Suspense } from "react";
import { JoinForm } from "@/components/join-form";

async function Inner({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  return <JoinForm code={code} />;
}

export default function Page(props: PageProps<"/join/[code]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Inner {...props} />
    </Suspense>
  );
}
