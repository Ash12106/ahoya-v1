import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AuthButtons } from "@/components/auth-buttons";
import { PrivacyRights } from "@/components/privacy-rights";
import { ProfileForm } from "@/components/profile-form";

export default async function ProfilePage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/signin?callbackUrl=/profile");

  return (
    <main className="flex min-h-screen flex-col bg-line-soft text-ink-strong">
      <header className="flex h-20 items-center justify-between border-b border-line-warm px-6 sm:px-10">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between">
          <Link className="rounded-sm" href="/" aria-label="Ahoya home">
            <Image
              src="/ahoya-logo.png"
              alt=""
              width={254}
              height={130}
              unoptimized
              className="h-10 w-auto sm:h-12"
            />
          </Link>
          <AuthButtons configured signedIn />
        </div>
      </header>
      <div className="mx-auto w-full max-w-7xl flex-1 px-5 py-10 sm:px-10 sm:py-16">
        <div className="flex items-start justify-center">
          <ProfileForm />
        </div>
        <PrivacyRights />
      </div>
    </main>
  );
}
