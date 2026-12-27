import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { GroupsClient } from "@/components/groups-client";

export default async function GroupsPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/groups");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <GroupsClient />
    </main>
  );
}
