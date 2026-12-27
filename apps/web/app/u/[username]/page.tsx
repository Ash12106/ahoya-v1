import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { PublicProfileClient } from "@/components/public-profile-client";

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  await connection();
  const { username: rawUsername } = await params;
  const username = rawUsername.toLowerCase();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect(`/signin?callbackUrl=${encodeURIComponent(`/u/${username}`)}`);
  if (!/^[a-z0-9_]{3,24}$/.test(username)) notFound();
  return (
    <main className="min-h-screen bg-surface text-ink">
      <AppNav />
      <PublicProfileClient username={username} />
    </main>
  );
}
