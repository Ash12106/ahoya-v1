import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { MessagesClient } from "@/components/messages-client";

export default async function MessagesPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/messages");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <MessagesClient />
    </main>
  );
}
