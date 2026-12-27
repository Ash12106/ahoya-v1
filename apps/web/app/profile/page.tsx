import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AppNav } from "@/components/app-nav";
import { PrivacyRights } from "@/components/privacy-rights";
import { ProfileForm } from "@/components/profile-form";

export default async function ProfilePage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/profile");

  return (
    <main className="flex min-h-screen flex-col bg-surface text-ink">
      <AppNav />
      <div className="mx-auto w-full max-w-7xl flex-1 px-5 py-10 sm:px-10 sm:py-16">
        <div className="flex items-start justify-center">
          <ProfileForm />
        </div>
        <PrivacyRights />
      </div>
    </main>
  );
}
