import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { FeedClient } from "@/components/feed-client";

export default async function FeedPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/feed");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <FeedClient />
    </main>
  );
}
