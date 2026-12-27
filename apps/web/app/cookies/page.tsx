import Link from "next/link";

export default function CookieDetailsPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-6 py-16 text-[#15191d] sm:px-10">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#a90000]">Ahoya</p>
      <h1 className="mt-5 font-serif text-4xl font-medium tracking-[-0.04em] sm:text-5xl">
        Cookie details
      </h1>
      <p className="mt-6 max-w-2xl text-base leading-7 text-[#51534f]">
        Ahoya uses essential cookies to keep your sign-in session and protect account requests.
        These cookies are required for the service to work. Ahoya does not currently use optional
        analytics or advertising cookies.
      </p>
      <Link className="mt-8 inline-flex font-semibold text-[#a90000] underline underline-offset-4" href="/">
        Return to Ahoya
      </Link>
    </main>
  );
}
