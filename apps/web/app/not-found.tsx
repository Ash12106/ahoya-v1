import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-16">
      <p className="text-sm font-medium text-success-strong">Ahoya</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">Page not found.</h1>
      <p className="mt-3 text-base leading-7 text-muted-soft">
        The address may have changed or the page may not exist yet.
      </p>
      <Link className="mt-7 w-fit rounded-md bg-success-strong px-4 py-2.5 text-sm font-medium text-white hover:bg-success-deep" href="/">
        Return home
      </Link>
    </main>
  );
}
