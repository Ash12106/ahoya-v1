import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { OnboardingClient } from "@/components/onboarding-client";

export default async function OnboardingPage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/onboarding");
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <OnboardingClient />
    </main>
  );
}
