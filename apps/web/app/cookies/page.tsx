import Link from "next/link";
import { connection } from "next/server";

// Dynamic rendering lets Next attach the per-request CSP nonce to scripts;
// a static page would ship nonce-less scripts the CSP blocks, leaving
// hydration dead.
export default async function CookieDetailsPage() {
  await connection();
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-6 py-16 text-ink sm:px-10">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">Ahoya</p>
      <h1 className="mt-5 font-serif text-4xl font-medium tracking-[-0.04em] sm:text-5xl">
        Cookie details
      </h1>
      <p className="mt-6 max-w-2xl text-base leading-7 text-muted">
        Ahoya uses essential cookies to keep your sign-in session and protect account requests.
        These cookies are required for the service to work. Ahoya does not currently use optional
        analytics or advertising cookies.
      </p>
      <Link className="mt-8 inline-flex font-semibold text-brand underline underline-offset-4" href="/">
        Return to Ahoya
      </Link>
    </main>
  );
}
