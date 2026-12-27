import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { SafetyClient } from "@/components/safety-client";

export default async function SafetyPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/safety");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <SafetyClient />
    </main>
  );
}
