import { Suspense } from "react";
import { MemberView } from "@/components/member-view";

async function Inner({ params }: PageProps<"/m/[id]">) {
  const { id } = await params;
  return <MemberView memberId={id} />;
}

export default function Page(props: PageProps<"/m/[id]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Inner {...props} />
    </Suspense>
  );
}
