import { Suspense } from "react";
import { AdminPanel } from "@/components/admin-panel";

async function Inner({ params }: PageProps<"/g/[id]/admin">) {
  const { id } = await params;
  return <AdminPanel groupId={id} />;
}

export default function Page(props: PageProps<"/g/[id]/admin">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading…</p>}>
      <Inner {...props} />
    </Suspense>
  );
}
