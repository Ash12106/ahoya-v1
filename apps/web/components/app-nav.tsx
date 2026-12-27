import Image from "next/image";
import Link from "next/link";

import { AuthButtons } from "@/components/auth-buttons";

export function AppNav() {
  return (
    <header className="border-b border-line-cool bg-surface">
      <div className="mx-auto flex min-h-16 w-full max-w-5xl flex-wrap items-center justify-between gap-x-5 gap-y-2 px-5 py-3 sm:px-8">
        <Link className="rounded-sm" href="/" aria-label="Ahoya home">
          <Image src="/ahoya-logo.png" alt="" width={254} height={130} unoptimized className="h-9 w-auto" />
        </Link>
        <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium text-muted-soft">
          <Link className="hover:text-brand" href="/feed">Feed</Link>
          <Link className="hover:text-brand" href="/groups">Groups</Link>
          <Link className="hover:text-brand" href="/stories">Stories</Link>
          <Link className="hover:text-brand" href="/messages">Messages</Link>
          <Link className="hover:text-brand" href="/safety">Safety</Link>
          <Link className="hover:text-brand" href="/profile">Your profile</Link>
          <AuthButtons configured signedIn />
        </nav>
      </div>
    </header>
  );
}
