import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";

import { auth, isSignInConfigured } from "@/auth";
import { AuthButtons } from "@/components/auth-buttons";

export default async function HomePage() {
  await connection();
  const session = process.env.AUTH_SECRET ? await auth() : null;

  return (
    <main className="flex min-h-screen flex-col bg-surface text-ink">
      <header className="flex h-20 items-center justify-between border-b border-line-cool px-6 sm:px-10">
        <Link className="rounded-sm" href="/" aria-label="Ahoya home">
          <Image
            src="/ahoya-logo.png"
            alt=""
            width={254}
            height={130}
            priority
            unoptimized
            className="h-10 w-auto sm:h-12"
          />
        </Link>
        {session ? (
          <nav aria-label="Primary" className="flex items-center gap-5 text-sm font-medium text-muted-soft">
            <Link className="hover:text-brand" href="/feed">Feed</Link>
            <Link className="hover:text-brand" href="/profile">Your profile</Link>
          </nav>
        ) : null}
      </header>

      <section className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-16 sm:px-10 lg:py-24">
        <div className="grid w-full gap-14 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.6fr)] lg:items-end">
          <div>
            <p className="mb-6 text-sm font-medium text-brand">Welcome to Ahoya</p>
            <h1 className="max-w-3xl text-5xl font-semibold leading-[1.04] tracking-[-0.055em] sm:text-7xl">
              Your place starts with a profile.
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-muted-soft">
              Sign in securely and set up your Ahoya account. Your profile settings are saved to the live MongoDB database.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              {session ? (
                <Link
                  className="rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover"
                  href="/profile"
                >
                  Open your profile
                </Link>
              ) : (
                <>
                  <Link
                    className="rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover"
                    href="/signup"
                  >
                    Create account
                  </Link>
                  <Link
                    className="rounded-full border border-line-cool-strong px-6 py-3 text-sm font-semibold transition hover:border-brand hover:text-brand"
                    href="/signin"
                  >
                    Sign in
                  </Link>
                  {isSignInConfigured ? (
                    <AuthButtons configured={isSignInConfigured} />
                  ) : null}
                </>
              )}
              {session ? <AuthButtons configured={isSignInConfigured} signedIn /> : null}
            </div>
          </div>

          <aside className="rounded-3xl border border-line bg-surface-warm p-6 shadow-[0_18px_45px_-28px_rgba(92,36,19,0.45)]" aria-label="Account setup status">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-soft">Account setup</p>
            <p className="mt-2 text-lg font-medium">{session ? "Signed in" : isSignInConfigured ? "Email or Google sign-in" : "Email sign-in"}</p>
            {session ? (
              <p className="mt-2 text-sm leading-6 text-muted-soft">
                Your application session is active. Continue to your private profile settings.
              </p>
            ) : (
              <p className="mt-2 text-sm leading-6 text-muted-soft">
                Create an account with email and password
                {isSignInConfigured ? ", or continue with Google" : ""}. Then set up your
                profile.
              </p>
            )}
          </aside>
        </div>
      </section>

      <footer className="border-t border-line-cool px-6 py-5 text-sm text-muted-soft sm:px-10">
        Ahoya account setup
      </footer>
    </main>
  );
}
