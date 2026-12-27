import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { StoriesClient } from "@/components/stories-client";

export default async function StoriesPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/stories");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <StoriesClient />
    </main>
  );
}
