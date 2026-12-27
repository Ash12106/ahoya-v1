import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { auth } from "@/auth";
import { AuthButtons } from "@/components/auth-buttons";
import { ProfileForm } from "@/components/profile-form";

export default async function ProfilePage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;
  if (!session) redirect("/");

  return (
    <main className="profile-page flex min-h-[100svh] flex-col bg-[#f3efe7] text-[#181715]">
      <header className="onboarding-header">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between">
          <Link className="brand-home rounded-sm" href="/" aria-label="Ahoya home">
            <Image
              src="/ahoya-logo.png"
              alt=""
              width={254}
              height={130}
              unoptimized
              className="h-9 w-auto sm:h-11"
            />
          </Link>
          <AuthButtons configured signedIn />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-7xl flex-1 items-start justify-center px-4 py-8 sm:px-8 sm:py-12 lg:px-10">
        <ProfileForm />
      </div>
    </main>
  );
}
